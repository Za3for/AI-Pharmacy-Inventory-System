const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const {
  resolveScopedBranchId,
  withTransaction,
} = require("../../shared/utils/branch-scope");
const userRepository = require("../users/user.repository");
const inventoryRepository = require("../inventory/inventory.repository");
const notificationRepository = require("../notifications/notification.repository");
const transferRepository = require("./transfer.repository");

const assertTransferParticipant = (user, transfer, requiredSide = "either") => {
  if (user.roleName === "admin") return;
  if (!user.branchId) {
    throw new AppError("User is not assigned to a branch.", 403);
  }

  const isSource = user.branchId === transfer.source_branch_id;
  const isDest = user.branchId === transfer.destination_branch_id;

  if (requiredSide === "source" && !isSource) {
    throw new AppError("Only the source branch or an admin can perform this action.", 403);
  }
  if (requiredSide === "destination" && !isDest) {
    throw new AppError("Only the destination branch or an admin can perform this action.", 403);
  }
  if (requiredSide === "either" && !isSource && !isDest) {
    throw new AppError("Access denied. Transfer does not involve your branch.", 403);
  }
};

const formatTransfer = (transfer, items = null) => ({
  ...transfer,
  ...(items && {
    items: items.map((i) => ({ ...i, quantity: Number(i.quantity) })),
  }),
});

const getTransfers = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  const rows = await transferRepository.findAll({
    ...filters,
    branchId: scopedBranchId,
  });
  return rows.map((t) => formatTransfer(t));
};

const getTransferById = async (transferId, user) => {
  const transfer = await transferRepository.findById(transferId);
  if (!transfer) throw new AppError("Transfer not found", 404);

  assertTransferParticipant(user, transfer, "either");
  const items = await transferRepository.findItemsByTransferId(transferId);
  return formatTransfer(transfer, items);
};

const createTransfer = async (
  { source_branch_id, destination_branch_id, items, notes },
  user,
) => {
  if (
    user.roleName !== "admin" &&
    user.branchId !== source_branch_id &&
    user.branchId !== destination_branch_id
  ) {
    throw new AppError(
      "Access denied. Transfer must involve your assigned branch.",
      403,
    );
  }

  const sourceBranch = await userRepository.findBranchById(source_branch_id);
  if (!sourceBranch || !sourceBranch.is_active) {
    throw new AppError("Source branch not found or inactive", 400);
  }

  const destBranch = await userRepository.findBranchById(destination_branch_id);
  if (!destBranch || !destBranch.is_active) {
    throw new AppError("Destination branch not found or inactive", 400);
  }

  const sortedItems = [...items].sort((a, b) => Number(a.batch_id) - Number(b.batch_id));
  const transferId = await withTransaction(pool, async (conn) => {
    const coldChainBatchIds = new Set();
    for (const item of sortedItems) {
      const inv = await transferRepository.lockSourceInventoryForTransfer(
        conn,
        source_branch_id,
        item.batch_id,
      );

      if (!inv) {
        throw new AppError(
          `Batch ${item.batch_id} is not stocked in source branch ${source_branch_id}.`,
          400,
        );
      }

      if (inv.is_expired) {
        throw new AppError(
          `Batch ${inv.batch_number} is expired and cannot be transferred.`,
          400,
        );
      }

      if (inv.is_past_removal_date) {
        const remDate = inv.effective_removal_date
          ? String(inv.effective_removal_date).slice(0, 10)
          : "";
        throw new AppError(
          `Batch ${inv.batch_number} has reached its shelf removal date${remDate ? ` (${remDate})` : ""} and cannot be transferred.`,
          400,
        );
      }

      if (Number(inv.fridge_quantity || 0) > 0) {
        coldChainBatchIds.add(Number(item.batch_id));
        const destFridge = await transferRepository.findActiveFridgeLocationTx?.(
          conn,
          destination_branch_id,
        );
        if (!destFridge) {
          throw new AppError(
            `Batch ${inv.batch_number} requires cold-chain (fridge) storage, but destination branch ${destination_branch_id} has no active fridge location.`,
            400,
          );
        }
      }

      if (Number(inv.available_quantity) < item.quantity) {
        throw new AppError(
          `Insufficient available stock for batch ${inv.batch_number}. Available: ${inv.available_quantity}.`,
          400,
        );
      }
    }

    const createdId = await transferRepository.createTransfer(conn, {
      source_branch_id,
      destination_branch_id,
      requested_by: user.userId,
      notes,
    });

    for (const item of items) {
      await transferRepository.createTransferItem(conn, {
        transfer_id: createdId,
        batch_id: item.batch_id,
        quantity: item.quantity,
        requires_cold_chain: coldChainBatchIds.has(Number(item.batch_id)) ? 1 : 0,
      });
      await transferRepository.reserveInventoryTx(
        conn,
        source_branch_id,
        item.batch_id,
        item.quantity,
      );
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "TRANSFER_REQUESTED",
        entityType: "transfer",
        entityId: createdId,
        details: {
          source_branch_id,
          destination_branch_id,
          items_count: items.length,
        },
      },
      conn,
    );

    const totalQty = items.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
    const routeLabel = `${sourceBranch.branch_name} → ${destBranch.branch_name}`;
    const requesterLabel = user.fullName || user.email || `User #${user.userId}`;
    const notifTitle = `طلب تحويل جديد #${createdId} | New Transfer Request #${createdId}`;
    const notifMessage = `طلب ${requesterLabel} تحويل ${totalQty} وحدة (${routeLabel}). | ${requesterLabel} requested transfer of ${totalQty} unit(s) (${routeLabel}).`;

    await notificationRepository.createNotification(
      {
        branch_id: source_branch_id,
        role_name: "manager",
        title: notifTitle,
        message: `${notifMessage} مطلوب موافقة الفرع المُرسِل.`,
        entity_type: "transfer",
        entity_id: createdId,
      },
      conn,
    );

    if (destination_branch_id !== source_branch_id) {
      await notificationRepository.createNotification(
        {
          branch_id: destination_branch_id,
          role_name: "manager",
          title: notifTitle,
          message: `${notifMessage} بانتظار موافقة الفرع المُرسِل أو الأدمن.`,
          entity_type: "transfer",
          entity_id: createdId,
        },
        conn,
      );
    }

    await notificationRepository.createNotification(
      {
        branch_id: destination_branch_id,
        role_name: "admin",
        title: notifTitle,
        message: notifMessage,
        entity_type: "transfer",
        entity_id: createdId,
      },
      conn,
    );

    return createdId;
  });

  return getTransferById(transferId, user);
};

const approveTransfer = async (transferId, user) => {
  await withTransaction(pool, async (conn) => {
    const transfer = await transferRepository.lockTransferForUpdate(conn, transferId);
    if (!transfer) throw new AppError("Transfer not found", 404);

    assertTransferParticipant(user, transfer, "source");

    if (transfer.status !== "pending") {
      throw new AppError("Only pending transfers can be approved.", 400);
    }

    const sourceBranch = await userRepository.findBranchById(transfer.source_branch_id);
    const destBranch = await userRepository.findBranchById(transfer.destination_branch_id);
    if (!sourceBranch?.is_active || !destBranch?.is_active) {
      throw new AppError("Both source and destination branches must be active to approve.", 400);
    }

    await transferRepository.updateTransferApproval(conn, transferId, "approved", user.userId);
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "TRANSFER_APPROVED",
        entityType: "transfer",
        entityId: transferId,
        details: { source_branch_id: transfer.source_branch_id },
      },
      conn,
    );
  });

  return getTransferById(transferId, user);
};

const rejectTransfer = async (transferId, user) => {
  await withTransaction(pool, async (conn) => {
    const transfer = await transferRepository.lockTransferForUpdate(conn, transferId);
    if (!transfer) throw new AppError("Transfer not found", 404);

    assertTransferParticipant(user, transfer, "source");

    if (transfer.status !== "pending") {
      throw new AppError("Only pending transfers can be rejected.", 400);
    }

    const items = await transferRepository.lockTransferItemsForUpdate(conn, transferId);
    for (const item of items) {
      await transferRepository.releaseReservedInventoryTx(
        conn,
        transfer.source_branch_id,
        item.batch_id,
        Number(item.quantity),
      );
    }

    await transferRepository.updateTransferApproval(conn, transferId, "rejected", user.userId);
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "TRANSFER_REJECTED",
        entityType: "transfer",
        entityId: transferId,
        details: { released_items: items.length },
      },
      conn,
    );
  });

  return getTransferById(transferId, user);
};

const cancelTransfer = async (transferId, user) => {
  await withTransaction(pool, async (conn) => {
    const transfer = await transferRepository.lockTransferForUpdate(conn, transferId);
    if (!transfer) throw new AppError("Transfer not found", 404);

    assertTransferParticipant(user, transfer, "either");

    if (!["pending", "approved"].includes(transfer.status)) {
      throw new AppError(
        `Cannot cancel transfer with status '${transfer.status}'.`,
        400,
      );
    }

    const items = await transferRepository.lockTransferItemsForUpdate(conn, transferId);
    for (const item of items) {
      await transferRepository.releaseReservedInventoryTx(
        conn,
        transfer.source_branch_id,
        item.batch_id,
        Number(item.quantity),
      );
    }

    await transferRepository.updateTransferStatus(conn, transferId, "cancelled");
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "TRANSFER_CANCELLED",
        entityType: "transfer",
        entityId: transferId,
        details: { previous_status: transfer.status },
      },
      conn,
    );
  });

  return getTransferById(transferId, user);
};

const dispatchTransfer = async (transferId, user) => {
  await withTransaction(pool, async (conn) => {
    const transfer = await transferRepository.lockTransferForUpdate(conn, transferId);
    if (!transfer) throw new AppError("Transfer not found", 404);

    assertTransferParticipant(user, transfer, "source");

    if (transfer.status !== "approved") {
      throw new AppError("Only approved transfers can be dispatched.", 400);
    }

    const items = [...(await transferRepository.lockTransferItemsForUpdate(conn, transferId))].sort(
      (a, b) => Number(a.batch_id) - Number(b.batch_id),
    );
    for (const item of items) {
      const qty = Number(item.quantity);
      const inv = await transferRepository.lockSourceInventoryForTransfer(
        conn,
        transfer.source_branch_id,
        item.batch_id,
      );
      if (!inv || Number(inv.quantity) < qty || Number(inv.reserved_quantity) < qty) {
        throw new AppError(
          `Reserved inventory mismatch for batch ${item.batch_id}.`,
          400,
        );
      }
      if (inv.is_expired) {
        throw new AppError(
          `Batch ${inv.batch_number || item.batch_id} expired before dispatch and cannot be shipped.`,
          400,
        );
      }
      if (inv.is_past_removal_date) {
        throw new AppError(
          `Batch ${inv.batch_number || item.batch_id} passed shelf removal date before dispatch and cannot be shipped.`,
          400,
        );
      }

      await transferRepository.dispatchInventoryTx(
        conn,
        transfer.source_branch_id,
        item.batch_id,
        qty,
      );
      await inventoryRepository.reconcileSellableLocationsTx?.(
        conn,
        transfer.source_branch_id,
        item.batch_id,
        Number(inv.quantity) - qty,
      );
      await inventoryRepository.insertStockMovement(conn, {
        branch_id: transfer.source_branch_id,
        batch_id: item.batch_id,
        movement_type: "transfer_out",
        quantity: qty,
        reference_type: "transfer",
        reference_id: transferId,
        performed_by: user.userId,
        notes: `Dispatched to branch #${transfer.destination_branch_id}`,
      });
    }

    await transferRepository.updateTransferStatus(conn, transferId, "in_transit");
    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "TRANSFER_DISPATCHED",
        entityType: "transfer",
        entityId: transferId,
        details: { source_branch_id: transfer.source_branch_id },
      },
      conn,
    );
  });

  return getTransferById(transferId, user);
};

const completeTransfer = async (transferId, user) => {
  await withTransaction(pool, async (conn) => {
    const transfer = await transferRepository.lockTransferForUpdate(conn, transferId);
    if (!transfer) throw new AppError("Transfer not found", 404);

    assertTransferParticipant(user, transfer, "destination");

    if (transfer.status !== "in_transit") {
      throw new AppError("Only in_transit transfers can be completed.", 400);
    }

    const destBranch = await userRepository.findBranchById(transfer.destination_branch_id);
    if (!destBranch?.is_active) {
      throw new AppError("Destination branch is inactive.", 400);
    }

    const items = await transferRepository.lockTransferItemsForUpdate(conn, transferId);
    let destFridgeCache = undefined;
    for (const item of items) {
      const qty = Number(item.quantity);
      await inventoryRepository.upsertInventoryDelta(
        conn,
        transfer.destination_branch_id,
        item.batch_id,
        qty,
      );
      const isColdChain =
        Boolean(item.requires_cold_chain) ||
        Boolean(
          await transferRepository.hasBatchInFridgeTx?.(
            conn,
            transfer.source_branch_id,
            item.batch_id,
          ),
        );
      if (isColdChain) {
        if (destFridgeCache === undefined) {
          destFridgeCache =
            (await transferRepository.findActiveFridgeLocationTx?.(
              conn,
              transfer.destination_branch_id,
            )) || null;
        }
        const upsertLocFn =
          inventoryRepository.upsertLocationStockDeltaTx || inventoryRepository.upsertLocationStockDelta;
        if (destFridgeCache && typeof upsertLocFn === "function") {
          await upsertLocFn(
            conn,
            transfer.destination_branch_id,
            destFridgeCache.location_id,
            item.batch_id,
            qty,
          );
        }
      }
      await inventoryRepository.insertStockMovement(conn, {
        branch_id: transfer.destination_branch_id,
        batch_id: item.batch_id,
        movement_type: "transfer_in",
        quantity: qty,
        reference_type: "transfer",
        reference_id: transferId,
        performed_by: user.userId,
        notes: `Received from branch #${transfer.source_branch_id}`,
      });
    }

    await transferRepository.updateTransferStatus(conn, transferId, "completed", {
      completed: true,
    });

    // HIGH-03: Law 127/1955 — record inter-entity settlement when source and destination have distinct tax IDs
    try {
      const [brRows] = await conn.execute(
        `SELECT branch_id, tax_registration_no FROM branches WHERE branch_id IN (?, ?)`,
        [transfer.source_branch_id, transfer.destination_branch_id],
      );
      const taxMap = new Map((brRows || []).map((r) => [Number(r.branch_id), r.tax_registration_no || null]));
      const srcTax = taxMap.get(Number(transfer.source_branch_id));
      const dstTax = taxMap.get(Number(transfer.destination_branch_id));
      if (srcTax && dstTax && srcTax !== dstTax) {
        const [[costRow]] = await conn.execute(
          `SELECT COALESCE(SUM(ti.quantity * COALESCE(b.purchase_price, 0)), 0) AS total_cost
           FROM transfer_items ti
           INNER JOIN batches b ON b.batch_id = ti.batch_id
           WHERE ti.transfer_id = ?`,
          [transferId],
        );
        await conn.execute(
          `INSERT INTO inter_entity_settlements (
             transfer_id, source_branch_id, destination_branch_id,
             source_tax_no, destination_tax_no, total_cost_value, status
           )
           VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
          [
            transferId,
            transfer.source_branch_id,
            transfer.destination_branch_id,
            srcTax,
            dstTax,
            Number(costRow?.total_cost || 0),
          ],
        );
      }
    } catch (err) {
      if (
        err?.code !== "ER_NO_SUCH_TABLE" &&
        err?.code !== "ER_BAD_FIELD_ERROR" &&
        err?.errno !== 1146 &&
        err?.errno !== 1054
      ) {
        throw err;
      }
    }

    await auditLogger.logAudit(
      {
        userId: user.userId,
        action: "TRANSFER_COMPLETED",
        entityType: "transfer",
        entityId: transferId,
        details: { destination_branch_id: transfer.destination_branch_id },
      },
      conn,
    );
  });

  return getTransferById(transferId, user);
};

module.exports = {
  getTransfers,
  getTransferById,
  createTransfer,
  approveTransfer,
  rejectTransfer,
  cancelTransfer,
  dispatchTransfer,
  completeTransfer,
};
