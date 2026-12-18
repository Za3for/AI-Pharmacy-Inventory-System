const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const {
  resolveScopedBranchId,
  withTransaction,
} = require("../../shared/utils/branch-scope");
const userRepository = require("../users/user.repository");
const productRepository = require("../products/product.repository");
const supplierRepository = require("../suppliers/supplier.repository");
const saleRepository = require("../sales/sale.repository");
const transferRepository = require("../transfers/transfer.repository");
const purchaseRepository = require("../purchases/purchase.repository");
const notificationRepository = require("../notifications/notification.repository");
const recommendationRepository = require("./recommendation.repository");

const formatRecommendation = (r) => ({
  ...r,
  recommended_quantity: Number(r.recommended_quantity),
  estimated_daily_demand: Number(r.estimated_daily_demand || 0),
  current_stock_snapshot: Number(r.current_stock_snapshot || 0),
  confidence_score:
    r.confidence_score === null || r.confidence_score === undefined
      ? null
      : Number(r.confidence_score),
});

const getRecommendations = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await recommendationRepository.findAll({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map(formatRecommendation);
};

const getRecommendationById = async (recommendationId, user) => {
  const rec = await recommendationRepository.findById(recommendationId);
  if (!rec) throw new AppError("Recommendation not found", 404);

  if (user.roleName !== "admin") {
    const ownBranch = user.branchId === null || user.branchId === undefined ? null : Number(user.branchId);
    if (
      ownBranch === null ||
      (ownBranch !== Number(rec.target_branch_id) &&
        (rec.source_branch_id === null || ownBranch !== Number(rec.source_branch_id)))
    ) {
      throw new AppError("Access denied.", 403);
    }
  }

  return formatRecommendation(rec);
};

const createRecommendation = async (data, actor) => {
  if (!actor.isAiAgent && actor.roleName !== "admin") {
    throw new AppError("Only AI Agents or admins can submit recommendations.", 403);
  }

  const targetBranch = await userRepository.findBranchById(data.target_branch_id);
  if (!targetBranch || !targetBranch.is_active) {
    throw new AppError("Target branch not found or inactive", 400);
  }

  if (data.source_branch_id) {
    const sourceBranch = await userRepository.findBranchById(data.source_branch_id);
    if (!sourceBranch || !sourceBranch.is_active) {
      throw new AppError("Source branch not found or inactive", 400);
    }
  }

  const medicine = await productRepository.findMedicineById(data.medicine_id);
  if (!medicine || !medicine.is_active) {
    throw new AppError("Medicine not found or inactive", 400);
  }

  const recommendationId = await withTransaction(pool, async (conn) => {
    const recId = await recommendationRepository.createRecommendation(data, conn);

    await notificationRepository.createNotification(
      {
        branch_id: data.target_branch_id,
        role_name: "manager",
        title: `توصية ذكاء اصطناعي جديدة (${data.recommendation_type === "transfer" ? "تحويل" : "شراء"}) | New AI ${data.recommendation_type === "transfer" ? "Transfer" : "Purchase"} Recommendation`,
        message: `${medicine.medicine_name}: مقترح ${data.recommended_quantity} ${medicine.unit}. ${data.reason}`,
        entity_type: "ai_recommendation",
        entity_id: recId,
      },
      conn,
    );

    await auditLogger.logAudit(
      {
        userId: actor.userId ?? null,
        action: "RECOMMENDATION_SUBMITTED",
        entityType: "ai_recommendation",
        entityId: recId,
        details: {
          type: data.recommendation_type,
          target_branch_id: data.target_branch_id,
          source_branch_id: data.source_branch_id,
          medicine_id: data.medicine_id,
          recommended_quantity: data.recommended_quantity,
          via_ai_agent: Boolean(actor.isAiAgent),
        },
      },
      conn,
    );

    return recId;
  });

  return formatRecommendation(await recommendationRepository.findById(recommendationId));
};

/**
 * Approval authority for AI recommendations:
 * - admin: any recommendation.
 * - transfer: ONLY the manager of the SOURCE branch (the branch giving up stock).
 * - purchase: the manager of the TARGET branch (the branch that receives the purchase).
 */
const sameBranch = (a, b) =>
  a !== null && a !== undefined && b !== null && b !== undefined && Number(a) === Number(b);

const assertCanApprove = (user, rec) => {
  if (user.roleName === "admin") return;
  if (!user.branchId) {
    throw new AppError("Branch assignment is required to review recommendations.", 403);
  }
  if (rec.recommendation_type === "transfer") {
    if (!sameBranch(user.branchId, rec.source_branch_id)) {
      throw new AppError(
        "Only an admin or the source branch manager can approve this transfer recommendation.",
        403,
      );
    }
    return;
  }
  if (!sameBranch(user.branchId, rec.target_branch_id)) {
    throw new AppError(
      "Only an admin or the target branch manager can approve this purchase recommendation.",
      403,
    );
  }
};

const assertCanReject = (user, rec) => {
  if (user.roleName === "admin") return;
  if (!user.branchId) throw new AppError("Access denied.", 403);
  const involved =
    sameBranch(user.branchId, rec.target_branch_id) ||
    (rec.recommendation_type === "transfer" && sameBranch(user.branchId, rec.source_branch_id));
  if (!involved) throw new AppError("Access denied.", 403);
};

/**
 * Approves a pending AI recommendation, re-validates live DB inventory,
 * and automatically executes a Transfer or Purchase workflow inside a transaction.
 */
const approveRecommendation = async (recommendationId, options, user) => {
  const executed = await withTransaction(pool, async (conn) => {
    const rec = await recommendationRepository.lockForUpdate(conn, recommendationId);
    if (!rec) throw new AppError("Recommendation not found", 404);

    assertCanApprove(user, rec);

    if (rec.status !== "pending") {
      throw new AppError("Only pending recommendations can be approved.", 400);
    }

    // Task 3: AI Recommendation Freshness Check (prevent blind execution if target stock already recovered)
    if (!options?.force && rec.target_branch_id && typeof saleRepository.lockFefoBatchesForMedicine === "function") {
      const targetBatches = await saleRepository.lockFefoBatchesForMedicine(
        conn,
        rec.target_branch_id,
        rec.medicine_id,
      );
      const liveTargetAvailable = Array.isArray(targetBatches)
        ? targetBatches.reduce((sum, b) => sum + Number(b.available_quantity || 0), 0)
        : 0;
      const medMeta =
        typeof productRepository.findMedicineById === "function"
          ? await productRepository.findMedicineById(rec.medicine_id)
          : null;
      const minStock = Number(rec.minimum_stock ?? medMeta?.minimum_stock ?? 0);
      const recQty = Number(rec.recommended_quantity || 0);
      const staleThreshold = minStock > 0 ? Math.max(minStock * 2, minStock + recQty) : Math.max(recQty * 2, 1);

      if (liveTargetAvailable > 0 && liveTargetAvailable >= staleThreshold) {
        await recommendationRepository.markReviewedStatus(conn, recommendationId, {
          status: "expired",
          reviewedBy: user.userId,
        });
        await auditLogger.logAudit(
          {
            userId: user.userId,
            action: "RECOMMENDATION_MARKED_STALE",
            entityType: "ai_recommendation",
            entityId: recommendationId,
            details: {
              code: "STALE_RECOMMENDATION",
              target_branch_id: rec.target_branch_id,
              live_target_available: liveTargetAvailable,
              stale_threshold: staleThreshold,
              recommended_quantity: recQty,
            },
          },
          conn,
        );
        return {
          expired: true,
          statusCode: 409,
          code: "STALE_RECOMMENDATION",
          message: `STALE_RECOMMENDATION: Live stock in target branch ${rec.target_branch_id} (${liveTargetAvailable} available) has materially increased above threshold (${staleThreshold}). Recommendation marked as expired — please refresh AI recommendations.`,
        };
      }
    }

    if (rec.recommendation_type === "transfer") {
      const batches = await saleRepository.lockFefoBatchesForMedicine(
        conn,
        rec.source_branch_id,
        rec.medicine_id,
      );
      const totalAvailable = batches.reduce(
        (sum, b) => sum + Number(b.available_quantity),
        0,
      );

      if (totalAvailable < Number(rec.recommended_quantity)) {
        // Persist the 'expired' status (the transaction COMMITS), then raise the 400 after it.
        await recommendationRepository.markReviewedStatus(conn, recommendationId, {
          status: "expired",
          reviewedBy: user.userId,
        });
        return {
          expired: true,
          message: `Live stock in source branch ${rec.source_branch_id} is insufficient (${totalAvailable} available, ${rec.recommended_quantity} needed). Recommendation marked as expired.`,
        };
      }

      // Task 3 (Transfer Source Freshness): verify source branch still retains surplus above minimum_stock
      if (!options?.force) {
        const medMeta =
          typeof productRepository.findMedicineById === "function"
            ? await productRepository.findMedicineById(rec.medicine_id)
            : null;
        const sourceMinStock = Number(rec.source_minimum_stock ?? rec.minimum_stock ?? medMeta?.minimum_stock ?? 0);
        const remainingAfterTransfer = totalAvailable - Number(rec.recommended_quantity);
        if (sourceMinStock > 0 && remainingAfterTransfer < sourceMinStock) {
          await recommendationRepository.markReviewedStatus(conn, recommendationId, {
            status: "expired",
            reviewedBy: user.userId,
          });
          await auditLogger.logAudit(
            {
              userId: user.userId,
              action: "RECOMMENDATION_MARKED_STALE",
              entityType: "ai_recommendation",
              entityId: recommendationId,
              details: {
                code: "STALE_RECOMMENDATION",
                source_branch_id: rec.source_branch_id,
                source_available: totalAvailable,
                recommended_quantity: Number(rec.recommended_quantity),
                source_minimum_stock: sourceMinStock,
              },
            },
            conn,
          );
          return {
            expired: true,
            statusCode: 409,
            code: "STALE_RECOMMENDATION",
            message: `STALE_RECOMMENDATION: Source branch ${rec.source_branch_id} surplus disappeared (${totalAvailable} available, transferring ${rec.recommended_quantity} would drop below minimum stock ${sourceMinStock}). Recommendation marked as expired.`,
          };
        }
      }

      const transferId = await transferRepository.createTransfer(conn, {
        source_branch_id: rec.source_branch_id,
        destination_branch_id: rec.target_branch_id,
        requested_by: user.userId,
        notes: options.notes || `Auto-created from AI Recommendation #${recommendationId}`,
      });
      await transferRepository.updateTransferApproval(
        conn,
        transferId,
        "approved",
        user.userId,
      );

      let remaining = Number(rec.recommended_quantity);
      for (const batch of batches) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, Number(batch.available_quantity));
        await transferRepository.createTransferItem(conn, {
          transfer_id: transferId,
          batch_id: batch.batch_id,
          quantity: take,
        });
        await transferRepository.reserveInventoryTx(
          conn,
          rec.source_branch_id,
          batch.batch_id,
          take,
        );
        remaining -= take;
      }

      await recommendationRepository.markExecuted(conn, recommendationId, {
        reviewedBy: user.userId,
        entityType: "transfer",
        entityId: transferId,
      });

      await auditLogger.logAudit(
        {
          userId: user.userId,
          action: "RECOMMENDATION_APPROVED_AND_EXECUTED",
          entityType: "ai_recommendation",
          entityId: recommendationId,
          details: { executed_entity_type: "transfer", executed_entity_id: transferId },
        },
        conn,
      );

      return { entityType: "transfer", entityId: transferId };
    }

    // Purchase recommendation
    if (!options.supplier_id || options.unit_cost === undefined) {
      throw new AppError(
        "supplier_id and unit_cost are required to approve a purchase recommendation.",
        400,
      );
    }

    const supplier = await supplierRepository.findById(options.supplier_id);
    if (!supplier || !supplier.is_active) {
      throw new AppError("Supplier not found or inactive", 400);
    }

    const totalAmount = Number(
      (Number(rec.recommended_quantity) * options.unit_cost).toFixed(2),
    );
    const purchaseId = await purchaseRepository.createPurchase(conn, {
      branch_id: rec.target_branch_id,
      supplier_id: options.supplier_id,
      requested_by: user.userId,
      total_amount: totalAmount,
      notes: options.notes || `Auto-created from AI Recommendation #${recommendationId}`,
    });
    await purchaseRepository.updatePurchaseApproval(
      conn,
      purchaseId,
      "approved",
      user.userId,
    );
    await purchaseRepository.createPurchaseItem(conn, {
      purchase_id: purchaseId,
      medicine_id: rec.medicine_id,
      quantity: Number(rec.recommended_quantity),
      unit_cost: options.unit_cost,
    });

    await recommendationRepository.markExecuted(conn, recommendationId, {
      reviewedBy: user.userId,
      entityType: "purchase",
      entityId: purchaseId,
    });

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "RECOMMENDATION_APPROVED_AND_EXECUTED",
        entityType: "ai_recommendation",
        entityId: recommendationId,
        details: { executed_entity_type: "purchase", executed_entity_id: purchaseId },
      },
      conn,
    );

    return { entityType: "purchase", entityId: purchaseId };
  });

  if (executed?.expired) {
    const err = new AppError(executed.message, executed.statusCode || 400);
    if (executed.code) err.code = executed.code;
    throw err;
  }

  const updated = await getRecommendationById(recommendationId, user);
  return {
    recommendation: updated,
    executed_workflow: executed,
  };
};

const rejectRecommendation = async (recommendationId, user, rejectionReason = null) => {
  const cleanReason =
    typeof rejectionReason === "string" && rejectionReason.trim()
      ? rejectionReason.trim().slice(0, 200)
      : null;

  await withTransaction(pool, async (conn) => {
    const rec = await recommendationRepository.lockForUpdate(conn, recommendationId);
    if (!rec) throw new AppError("Recommendation not found", 404);

    assertCanReject(user, rec);

    if (rec.status !== "pending") {
      throw new AppError("Only pending recommendations can be rejected.", 400);
    }

    await recommendationRepository.markReviewedStatus(conn, recommendationId, {
      status: "rejected",
      reviewedBy: user.userId,
      ...(cleanReason && { validationNotesAppend: `[REJECT_REASON: ${cleanReason}]` }),
    });

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "RECOMMENDATION_REJECTED",
        entityType: "ai_recommendation",
        entityId: recommendationId,
        ...(cleanReason && { details: { rejection_reason: cleanReason } }),
      },
      conn,
    );
  });

  return getRecommendationById(recommendationId, user);
};

const sendToAdmin = async (recommendationId, notes, user) => {
  const rec = await getRecommendationById(recommendationId, user);
  const sender = await userRepository.findById(user.userId);
  const senderName = sender?.full_name || `User #${user.userId}`;
  const senderEmail = sender?.email || "";
  const branch = await userRepository.findBranchById(rec.target_branch_id);
  const branchLabel = branch?.branch_name || `Branch #${rec.target_branch_id}`;
  const noteText = typeof notes === "string" ? notes.trim() : "";

  const escalationLine = `Sent to Admin by ${senderName}${senderEmail ? ` (${senderEmail})` : ""} from ${branchLabel}${noteText ? `: ${noteText}` : ""}`;
  const updatedNotes = rec.validation_notes
    ? `${rec.validation_notes} | ${escalationLine}`
    : escalationLine;

  await withTransaction(pool, async (conn) => {
    await conn.execute(
      `UPDATE ai_recommendations SET validation_notes = ? WHERE recommendation_id = ?`,
      [updatedNotes.slice(0, 1000), recommendationId],
    );

    await notificationRepository.createNotification(
      {
        branch_id: rec.target_branch_id,
        role_name: "admin",
        title: `طلب نواقص / توصية من ${senderName} | Shortage Request`,
        message: `أرسل ${senderName} (${branchLabel}) التوصية #${recommendationId} لصنف ${rec.medicine_name} (${rec.recommended_quantity} ${rec.unit}): ${noteText || rec.reason}`,
        entity_type: "ai_recommendation",
        entity_id: recommendationId,
      },
      conn,
    );

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "RECOMMENDATION_SENT_TO_ADMIN",
        entityType: "ai_recommendation",
        entityId: recommendationId,
        details: { senderName, branchLabel, notes: noteText || null },
      },
      conn,
    );
  });

  return getRecommendationById(recommendationId, user);
};

const reportBranchShortage = async ({ medicine_id, recommended_quantity, notes }, user) => {
  const targetBranchId = resolveScopedBranchId(user, null);
  if (!targetBranchId) {
    throw new AppError("Branch assignment is required to report a branch shortage.", 400);
  }
  const medId = Number(medicine_id);
  const qty = Number(recommended_quantity);
  if (!Number.isInteger(medId) || medId <= 0 || !Number.isInteger(qty) || qty <= 0) {
    throw new AppError("Valid medicine_id and positive recommended_quantity are required.", 400);
  }

  const medicine = await productRepository.findMedicineById(medId);
  if (!medicine || !medicine.is_active) {
    throw new AppError("Medicine not found or inactive", 400);
  }

  const sender = await userRepository.findById(user.userId);
  const senderName = sender?.full_name || `User #${user.userId}`;
  const senderEmail = sender?.email || "";
  const branch = await userRepository.findBranchById(targetBranchId);
  const branchLabel = branch?.branch_name || `Branch #${targetBranchId}`;
  const noteText = typeof notes === "string" && notes.trim() ? notes.trim() : `Shortage reported by ${senderName}`;

  const recId = await withTransaction(pool, async (conn) => {
    const newId = await recommendationRepository.createRecommendation(
      {
        recommendation_type: "purchase",
        target_branch_id: targetBranchId,
        source_branch_id: null,
        medicine_id: medId,
        recommended_quantity: qty,
        estimated_daily_demand: 0,
        current_stock_snapshot: 0,
        confidence_score: 90,
        reason: noteText,
        validation_notes: `Sent to Admin by ${senderName}${senderEmail ? ` (${senderEmail})` : ""} from ${branchLabel}`,
        agent_name: `Branch Staff (${senderName})`,
      },
      conn,
    );

    await notificationRepository.createNotification(
      {
        branch_id: targetBranchId,
        role_name: "admin",
        title: `بلاغ نواقص فرع من ${senderName} | Branch Shortage Request`,
        message: `أبلغ ${senderName} (${branchLabel}) عن نقص في ${medicine.medicine_name} (${qty} ${medicine.unit}): ${noteText}`,
        entity_type: "ai_recommendation",
        entity_id: newId,
      },
      conn,
    );

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "SHORTAGE_REPORTED_TO_ADMIN",
        entityType: "ai_recommendation",
        entityId: newId,
        details: { senderName, branchLabel, medicine_id: medId, quantity: qty, notes: noteText },
      },
      conn,
    );

    return newId;
  });

  return getRecommendationById(recId, user);
};

module.exports = {
  getRecommendations,
  getRecommendationById,
  createRecommendation,
  approveRecommendation,
  rejectRecommendation,
  sendToAdmin,
  reportBranchShortage,
};
