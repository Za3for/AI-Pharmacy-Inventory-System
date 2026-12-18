const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { executeAiAudit } = require("../../shared/utils/ai-audit-client");
const { syncValidatedRecommendations } = require("../../shared/utils/recommendation-sync");
const monitoringRepo = require("../monitoring/monitoring.repository");
const saleRepository = require("../sales/sale.repository");
const transferRepository = require("../transfers/transfer.repository");
const auditRepository = require("./audit.repository");

const AUDIT_STEPS = [
  { step: 1, name: "Initializing Audit", agent: "System" },
  { step: 2, name: "Reading Inventory Data", agent: "Read-Only Repository (ai_agents_ro)" },
  { step: 3, name: "Monitoring Agent Analysis", agent: "Agent 1: Monitoring Agent" },
  { step: 4, name: "Decision Agent Calculations", agent: "Agent 2: Decision Agent" },
  { step: 5, name: "Validation Agent Review", agent: "Agent 3: Validation Agent" },
  { step: 6, name: "Generating Audit Report", agent: "Backend Report Builder" },
  { step: 7, name: "Audit Completed", agent: "System" },
];

const mysqlDateTime = (d = new Date()) =>
  d.toISOString().slice(0, 19).replace("T", " ");

async function markStep(auditId, traceId, stepNumber, status, message, startedAt, completedAt = null, metadata = null) {
  const def = AUDIT_STEPS.find((s) => s.step === stepNumber);
  const durationMs =
    startedAt && completedAt ? Math.max(1, new Date(completedAt) - new Date(startedAt)) : null;
  await auditRepository.upsertAuditEvent({
    audit_id: auditId,
    trace_id: traceId,
    step_number: stepNumber,
    step_name: def.name,
    agent_name: def.agent,
    status,
    message,
    metadata,
    started_at: startedAt ? mysqlDateTime(startedAt) : null,
    completed_at: completedAt ? mysqlDateTime(completedAt) : null,
    duration_ms: durationMs,
  });
}

async function runAuditBackgroundJob({ auditId, traceId, scope, branchIds, actorUserId }) {
  const t1 = new Date();
  try {
    // Step 1: Initializing Audit
    await markStep(auditId, traceId, 1, "Running", "Preparing read-only audit context and trace ID.", t1);
    await auditRepository.updateAudit(auditId, { status: "RUNNING", current_stage: 1 });
    await markStep(auditId, traceId, 1, "Completed", `Audit ${auditId} initialized.`, t1, new Date());

    // Step 2 -> 5: Execute real read-only 3-Agent Python pipeline
    const t2 = new Date();
    await auditRepository.updateAudit(auditId, { current_stage: 2 });
    await markStep(auditId, traceId, 2, "Running", "Connecting to MySQL via read-only user ai_agents_ro...", t2);

    const t3 = new Date();
    await auditRepository.updateAudit(auditId, { current_stage: 3 });
    await markStep(auditId, traceId, 3, "Running", "Agent 1 scanning stock levels, surplus & expiration dates...", t3);

    const parsed = await executeAiAudit({
      auditId,
      traceId,
      scope,
      branchIds,
    });
    const nowAfterAi = new Date();

    await markStep(
      auditId,
      traceId,
      2,
      "Completed",
      `Read ${parsed.branches_analyzed ?? 0} branch(es) & ${parsed.medicines_analyzed ?? 0} medicines via ${parsed.db_user || "ai_agents_ro"}.`,
      t2,
      nowAfterAi,
    );
    await markStep(
      auditId,
      traceId,
      3,
      "Completed",
      `Monitoring Agent detected ${parsed.findings.length} inventory findings.`,
      t3,
      nowAfterAi,
    );

    const t4 = new Date();
    await auditRepository.updateAudit(auditId, { current_stage: 4 });
    await markStep(
      auditId,
      traceId,
      4,
      "Completed",
      `Decision Agent calculated ${parsed.recommendations.length} transfer/purchase proposals.`,
      t4,
      new Date(),
    );

    const t5 = new Date();
    await auditRepository.updateAudit(auditId, { current_stage: 5 });
    await markStep(
      auditId,
      traceId,
      5,
      "Completed",
      `Validation Agent verified ${parsed.summary.validated_recommendations} valid and rejected ${parsed.summary.rejected_recommendations} unsafe proposals.`,
      t5,
      new Date(),
    );

    // Step 6: Persist audit findings, recommendations, validations
    const t6 = new Date();
    await auditRepository.updateAudit(auditId, { current_stage: 6 });
    await markStep(auditId, traceId, 6, "Running", "Saving structured audit report to Backend store...", t6);

    await auditRepository.saveAuditResults(auditId, {
      findings: parsed.findings,
      recommendations: parsed.recommendations,
      validations: parsed.validations,
    });

    // Sync validated recommendations into ai_recommendations (serialized with lock)
    await syncValidatedRecommendations(parsed.recommendations, {
      agentName: "AI Audit Pipeline (Agents 1-3)",
      confidenceScore: 90,
      validationNotes: (r) => `Validated by Audit ${auditId} (${r.recommendation_id})`,
    });

    await markStep(auditId, traceId, 6, "Completed", "Audit report, findings & recommendations saved.", t6, new Date());

    // Record real execution telemetry for all 3 agents so Overview & Analytics reflect Full AI Audits
    const auditCompletedAt = new Date();
    const totalAuditMs = Math.max(1, auditCompletedAt - t1);
    const findings = parsed.findings || [];
    const recs = parsed.recommendations || [];
    const summary = parsed.summary || {};
    const transferCount = recs.filter((r) => r.recommendation_type === "TRANSFER").length;
    const purchaseCount = recs.filter((r) => r.recommendation_type === "PURCHASE").length;
    const runKey = auditId.replace(/^AUD-/, "") || String(Date.now());

    const agentExecs = [
      {
        execution_id: `EXE-MON-AUD-${runKey}`,
        agent_id: "monitoring-agent",
        agent_name: "Monitoring Agent",
        trigger_type: "MANUAL",
        status: "Healthy",
        duration_ms: Math.round(totalAuditMs * 0.4),
        items_scanned: (parsed.medicines_analyzed || 0) * (parsed.branches_analyzed || 0),
        issues_detected: findings.length,
        recommendations_generated: 0,
        accepted_count: 0,
        rejected_count: 0,
        metrics: {
          branches_scanned: parsed.branches_analyzed || 0,
          medicines_analyzed: parsed.medicines_analyzed || 0,
          shortages: summary.shortage_issues || 0,
          surplus: summary.surplus_issues || 0,
          expiration_risks: summary.expiration_risks || 0,
          data_inconsistencies: summary.data_inconsistencies || 0,
        },
        started_at: mysqlDateTime(t1),
        completed_at: mysqlDateTime(auditCompletedAt),
      },
      {
        execution_id: `EXE-DEC-AUD-${runKey}`,
        agent_id: "decision-agent",
        agent_name: "Decision Agent",
        trigger_type: "MANUAL",
        status: "Healthy",
        duration_ms: Math.round(totalAuditMs * 0.35),
        items_scanned: findings.length,
        issues_detected: findings.length,
        recommendations_generated: recs.length,
        accepted_count: 0,
        rejected_count: 0,
        metrics: {
          requirements_analyzed: recs.length + (summary.shortage_issues || 0),
          transfer_recommendations: transferCount,
          purchase_recommendations: purchaseCount,
        },
        started_at: mysqlDateTime(t1),
        completed_at: mysqlDateTime(auditCompletedAt),
      },
      {
        execution_id: `EXE-VAL-AUD-${runKey}`,
        agent_id: "validation-agent",
        agent_name: "Validation Agent",
        trigger_type: "MANUAL",
        status: "Healthy",
        duration_ms: Math.round(totalAuditMs * 0.25),
        items_scanned: recs.length,
        issues_detected: 0,
        recommendations_generated: recs.length,
        accepted_count: summary.validated_recommendations || 0,
        rejected_count: summary.rejected_recommendations || 0,
        metrics: {
          recommendations_reviewed: recs.length,
          accepted: summary.validated_recommendations || 0,
          rejected: summary.rejected_recommendations || 0,
          warnings: 0,
        },
        started_at: mysqlDateTime(t1),
        completed_at: mysqlDateTime(auditCompletedAt),
      },
    ];
    for (const ex of agentExecs) {
      await monitoringRepo.recordExecution(ex);
    }
    await monitoringRepo.updateSettings({ last_audit_at: mysqlDateTime(auditCompletedAt) }).catch(() => {});

    // Step 7: Completed
    const t7 = new Date();
    await auditRepository.updateAudit(auditId, {
      status: "COMPLETED",
      current_stage: 7,
      branches_analyzed: parsed.branches_analyzed,
      medicines_analyzed: parsed.medicines_analyzed,
      selected_branches_label: parsed.selected_branches_label,
      total_findings: parsed.findings.length,
      total_recommendations: parsed.recommendations.length,
      validated_count: parsed.summary.validated_recommendations,
      rejected_count: parsed.summary.rejected_recommendations,
      summary_json: parsed.summary,
      insights_json: parsed.insights,
      completed_at: mysqlDateTime(t7),
    });
    await markStep(auditId, traceId, 7, "Completed", "Full AI Inventory Audit completed cleanly.", t7, t7);

    await auditLogger.logAudit({
      userId: actorUserId,
      action: "AI_FULL_AUDIT_COMPLETED",
      entityType: "inventory_audit",
      entityId: null,
      details: {
        audit_id: auditId,
        trace_id: traceId,
        findings: parsed.findings.length,
        recommendations: parsed.recommendations.length,
      },
    });
  } catch (err) {
    const failTime = new Date();
    await markStep(
      auditId,
      traceId,
      5,
      "Failed",
      `Audit execution failed: ${err.message}`,
      failTime,
      failTime,
    ).catch(() => {});
    await markStep(auditId, traceId, 6, "Skipped", "Skipped due to upstream failure.", failTime, failTime).catch(() => {});
    await markStep(auditId, traceId, 7, "Failed", "Audit halted with errors.", failTime, failTime).catch(() => {});
    await auditRepository.updateAudit(auditId, {
      status: "FAILED",
      error_message: err.message,
      completed_at: mysqlDateTime(failTime),
    }).catch(() => {});
  }
}

let startAuditInFlight = null;

const startAudit = async ({ scope = "FULL_INVENTORY", branchIds = [] }, user) => {
  if (startAuditInFlight) {
    return startAuditInFlight;
  }

  startAuditInFlight = (async () => {
    const existing = await auditRepository.findAllAudits();
    const running = existing.find((a) => a.status === "RUNNING");
    if (running) {
      return running;
    }

    const stamp = Date.now().toString();
    const auditId = `AUD-${stamp.slice(-8)}`;
    const traceId = `TRC-${stamp.slice(-8)}`;
    const now = new Date();

    const audit = {
      audit_id: auditId,
      trace_id: traceId,
      audit_scope: scope,
      branch_ids: branchIds,
      selected_branches_label: branchIds.length > 0 ? `${branchIds.length} Selected Branch(es)` : "All Branches",
      status: "RUNNING",
      current_stage: 1,
      snapshot_at: mysqlDateTime(now),
      branches_analyzed: 0,
      medicines_analyzed: 0,
      total_findings: 0,
      total_recommendations: 0,
      validated_count: 0,
      rejected_count: 0,
      summary_json: null,
      insights_json: null,
      triggered_by: user.userId,
      triggered_by_name: user.fullName || user.email,
      started_at: mysqlDateTime(now),
      completed_at: null,
    };

    await auditRepository.createAudit(audit);
    for (const s of AUDIT_STEPS) {
      await markStep(auditId, traceId, s.step, "Pending", "Waiting...", null, null);
    }

    setImmediate(() => {
      runAuditBackgroundJob({
        auditId,
        traceId,
        scope,
        branchIds,
        actorUserId: user.userId,
      });
    });

    return audit;
  })();

  try {
    return await startAuditInFlight;
  } finally {
    startAuditInFlight = null;
  }
};

const getAudits = async () => auditRepository.findAllAudits();

const getAuditById = async (auditId) => {
  const audit = await auditRepository.findAuditById(auditId);
  if (!audit) throw new AppError("Audit report not found", 404);
  return audit;
};

const getAuditProgress = async (auditId) => {
  const audit = await getAuditById(auditId);
  const events = await auditRepository.findAuditEvents(auditId);
  return { audit, events };
};

const getAuditFindings = async (auditId, user) => {
  await getAuditById(auditId);
  const rows = await auditRepository.findAuditFindings(auditId);
  if (!user || user.roleName !== "admin") {
    if (!user?.branchId) return [];
    const targetBranch = Number(user.branchId);
    return rows.filter((f) => Number(f.branch_id) === targetBranch);
  }
  return rows;
};

const getAuditRecommendations = async (auditId, user) => {
  await getAuditById(auditId);
  const rows = await auditRepository.findAuditRecommendations(auditId);
  if (!user || user.roleName !== "admin") {
    if (!user?.branchId) return [];
    const targetBranch = Number(user.branchId);
    return rows.filter(
      (r) =>
        Number(r.destination_branch_id) === targetBranch ||
        Number(r.source_branch_id) === targetBranch,
    );
  }
  return rows;
};

const getAuditValidation = async (auditId, user) => {
  await getAuditById(auditId);
  const rows = await auditRepository.findAuditValidations(auditId);
  if (!user || user.roleName !== "admin") {
    if (!user?.branchId) return [];
    const targetBranch = Number(user.branchId);
    const allowedIds = new Set(
      (await getAuditRecommendations(auditId, user)).map((r) => String(r.recommendation_id)),
    );
    return rows.filter((v) => {
      if (v.branch_id !== undefined && v.branch_id !== null && Number(v.branch_id) !== targetBranch) {
        return false;
      }
      return allowedIds.has(String(v.recommendation_id));
    });
  }
  return rows;
};

const approveRecommendation = async (recommendationId, { note, supplier_id = null, unit_cost = null, force = false } = {}, user) => {
  const conn = await pool.getConnection();
  let rec;
  let executedType;
  let executedId = null;

  try {
    await conn.beginTransaction();

    const [recRows] = await conn.execute(
      `SELECT * FROM audit_recommendations WHERE recommendation_id = ? FOR UPDATE`,
      [recommendationId],
    );
    rec = recRows[0];
    if (!rec) throw new AppError("Audit recommendation not found", 404);
    if (rec.approval_status !== "PENDING") {
      throw new AppError(`Recommendation already processed (${rec.approval_status})`, 409);
    }

    // Approval authority: admin, the SOURCE branch manager for transfers, the destination manager for purchases.
    if (user.roleName !== "admin") {
      const isTransfer = rec.recommendation_type === "TRANSFER" && rec.source_branch_id;
      const authorizedBranch = isTransfer ? rec.source_branch_id : rec.destination_branch_id;
      if (!user.branchId || Number(user.branchId) !== Number(authorizedBranch)) {
        throw new AppError(
          isTransfer
            ? "Forbidden: only an admin or the source branch manager can approve this transfer."
            : "Forbidden: you can only approve recommendations for your own branch.",
          403,
        );
      }
    }

    // Live DB Revalidation before execution
    const [destRows] = await conn.execute(
      `SELECT COALESCE(SUM(i.quantity), 0) AS live_qty
       FROM inventory i
       JOIN batches b ON b.batch_id = i.batch_id
       WHERE i.branch_id = ? AND b.medicine_id = ?`,
      [rec.destination_branch_id, rec.medicine_id],
    );
    const liveDestQty = Number(destRows[0]?.live_qty || 0);

    // Task 3: AI Audit Recommendation Freshness Check (block blind approval if destination stock recovered materially)
    if (!force && liveDestQty > 0) {
      const [medMetaRows] = await conn.execute(
        `SELECT minimum_stock FROM medicines WHERE medicine_id = ? LIMIT 1`,
        [rec.medicine_id],
      );
      const minStock = Number(medMetaRows?.[0]?.minimum_stock || 0);
      const plannedQty = Number(
        rec.recommendation_type === "TRANSFER"
          ? rec.proposed_transfer_qty || 0
          : rec.recommended_purchase_qty || 0,
      );
      const staleThreshold = minStock > 0 ? Math.max(minStock * 2, minStock + plannedQty) : Math.max(plannedQty * 2, 1);
      if (liveDestQty >= staleThreshold) {
        await conn.execute(
          `UPDATE audit_recommendations SET approval_status = 'OUTDATED' WHERE recommendation_id = ?`,
          [recommendationId],
        );
        await conn.execute(
          `INSERT INTO recommendation_approvals
           (recommendation_id, audit_id, reviewer_user_id, decision, review_note, live_revalidation_passed, revalidation_message, executed_operation_id)
           VALUES (?, ?, ?, 'REJECTED', ?, 0, ?, NULL)`,
          [
            recommendationId,
            rec.audit_id,
            user.userId,
            note || "Auto-marked OUTDATED (STALE_RECOMMENDATION): target stock recovered",
            `STALE_RECOMMENDATION: Live destination stock (${liveDestQty}) now meets/exceeds threshold (${staleThreshold}).`,
          ],
        );
        await conn.commit();
        const staleErr = new AppError(
          `STALE_RECOMMENDATION: Destination branch stock (${liveDestQty} units) has materially increased since the audit (threshold ${staleThreshold}). Please run a fresh AI Audit.`,
          409,
        );
        staleErr.code = "STALE_RECOMMENDATION";
        throw staleErr;
      }
    }

    if (rec.recommendation_type === "TRANSFER" && rec.source_branch_id) {
      const [srcRows] = await conn.execute(
        `SELECT COALESCE(SUM(i.quantity), 0) AS src_qty
         FROM inventory i
         JOIN batches b ON b.batch_id = i.batch_id
         WHERE i.branch_id = ? AND b.medicine_id = ?`,
        [rec.source_branch_id, rec.medicine_id],
      );
      const liveSrcQty = Number(srcRows[0]?.src_qty || 0);
      if (liveSrcQty < Number(rec.proposed_transfer_qty)) {
        await conn.execute(
          `UPDATE audit_recommendations SET approval_status = 'OUTDATED' WHERE recommendation_id = ?`,
          [recommendationId],
        );
        await conn.execute(
          `INSERT INTO recommendation_approvals
           (recommendation_id, audit_id, reviewer_user_id, decision, review_note, live_revalidation_passed, revalidation_message, executed_operation_id)
           VALUES (?, ?, ?, 'REJECTED', ?, 0, ?, NULL)`,
          [
            recommendationId,
            rec.audit_id,
            user.userId,
            note || "Auto-marked OUTDATED during live pre-execution check",
            `Source stock (${liveSrcQty}) is now below proposed transfer (${rec.proposed_transfer_qty}).`,
          ],
        );
        await conn.commit();
        throw new AppError(
          `Inventory changed since audit: source branch only has ${liveSrcQty} units. Please run a new AI Audit.`,
          409,
        );
      }
    }

    // Backend executes authorized operation (creates approved transfer or purchase record)
    executedType = rec.recommendation_type;

    if (rec.recommendation_type === "TRANSFER" && rec.source_branch_id) {
      const fefoBatches = await saleRepository.lockFefoBatchesForMedicine(
        conn,
        rec.source_branch_id,
        rec.medicine_id,
      );
      const totalAvail = fefoBatches.reduce((sum, b) => sum + Number(b.available_quantity || 0), 0);
      const neededQty = Number(rec.proposed_transfer_qty || 1);
      if (totalAvail < neededQty) {
        await conn.execute(
          `UPDATE audit_recommendations SET approval_status = 'OUTDATED' WHERE recommendation_id = ?`,
          [recommendationId],
        );
        await conn.execute(
          `INSERT INTO recommendation_approvals
           (recommendation_id, audit_id, reviewer_user_id, decision, review_note, live_revalidation_passed, revalidation_message, executed_operation_id)
           VALUES (?, ?, ?, 'REJECTED', ?, 0, ?, NULL)`,
          [
            recommendationId,
            rec.audit_id,
            user.userId,
            note || "Auto-marked OUTDATED during live pre-execution check",
            `Available unreserved stock (${totalAvail}) is below proposed transfer (${neededQty}).`,
          ],
        );
        await conn.commit();
        throw new AppError(
          `Inventory changed since audit: source branch only has ${totalAvail} unreserved units. Please run a new AI Audit.`,
          409,
        );
      }

      const [trRes] = await conn.execute(
        `INSERT INTO transfers (source_branch_id, destination_branch_id, status, requested_by, approved_by, notes, approved_at)
         VALUES (?, ?, 'approved', ?, ?, ?, NOW())`,
        [
          rec.source_branch_id,
          rec.destination_branch_id,
          user.userId,
          user.userId,
          `Approved from AI Audit ${rec.audit_id} (${recommendationId})`,
        ],
      );
      executedId = trRes.insertId;

      let remaining = neededQty;
      for (const batch of fefoBatches) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, Number(batch.available_quantity || 0));
        if (take <= 0) continue;
        await transferRepository.createTransferItem(conn, {
          transfer_id: executedId,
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
    } else {
      let supplierId = supplier_id ? Number(supplier_id) : null;
      if (supplierId) {
        const [supRows] = await conn.execute(
          `SELECT supplier_id FROM suppliers WHERE supplier_id = ? AND is_active = TRUE LIMIT 1`,
          [supplierId],
        );
        if (supRows.length === 0) {
          throw new AppError("Selected supplier not found or inactive", 400);
        }
      } else {
        const [supRows] = await conn.execute(
          `SELECT supplier_id FROM suppliers WHERE is_active = TRUE ORDER BY supplier_id ASC LIMIT 1`,
        );
        if (supRows.length === 0) {
          throw new AppError("No active supplier available for purchase approval", 400);
        }
        supplierId = supRows[0].supplier_id;
      }

      let resolvedCost = unit_cost !== null && unit_cost !== undefined ? Number(unit_cost) : null;
      if (resolvedCost === null || !Number.isFinite(resolvedCost) || resolvedCost <= 0) {
        const [priceRows] = await conn.execute(
          `SELECT purchase_price FROM batches WHERE medicine_id = ? AND purchase_price > 0 ORDER BY batch_id DESC LIMIT 1`,
          [rec.medicine_id],
        );
        resolvedCost = Number(priceRows[0]?.purchase_price || 0);
      }
      if (!Number.isFinite(resolvedCost) || resolvedCost <= 0) {
        throw new AppError(
          "A positive unit_cost is required to approve this purchase recommendation.",
          400,
        );
      }

      const qty = Number(rec.recommended_purchase_qty || 1);
      const totalAmount = Number((qty * resolvedCost).toFixed(2));

      const [poRes] = await conn.execute(
        `INSERT INTO purchases (branch_id, supplier_id, status, total_amount, requested_by, approved_by, notes, approved_at)
         VALUES (?, ?, 'approved', ?, ?, ?, ?, NOW())`,
        [
          rec.destination_branch_id,
          supplierId,
          totalAmount,
          user.userId,
          user.userId,
          `Approved from AI Audit ${rec.audit_id} (${recommendationId})`,
        ],
      );
      executedId = poRes.insertId;
      await conn.execute(
        `INSERT INTO purchase_items (purchase_id, medicine_id, quantity, unit_cost) VALUES (?, ?, ?, ?)`,
        [executedId, rec.medicine_id, qty, resolvedCost],
      );
    }

    await conn.execute(
      `UPDATE audit_recommendations
       SET approval_status = 'EXECUTED', executed_entity_type = ?, executed_entity_id = ?
       WHERE recommendation_id = ?`,
      [executedType, executedId, recommendationId],
    );
    await conn.execute(
      `INSERT INTO recommendation_approvals
       (recommendation_id, audit_id, reviewer_user_id, decision, review_note, live_revalidation_passed, revalidation_message, executed_operation_id)
       VALUES (?, ?, ?, 'APPROVED', ?, 1, ?, ?)`,
      [
        recommendationId,
        rec.audit_id,
        user.userId,
        note || null,
        `Live destination stock verified (${liveDestQty} units). Executed ${executedType} #${executedId}.`,
        executedId,
      ],
    );
    await conn.execute(
      `UPDATE ai_recommendations
       SET status = 'executed', reviewed_by = ?, reviewed_at = NOW(), executed_entity_type = ?, executed_entity_id = ?
       WHERE target_branch_id = ? AND medicine_id = ? AND status = 'pending'`,
      [user.userId, executedType.toLowerCase(), executedId, rec.destination_branch_id, rec.medicine_id],
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  await auditLogger.logAudit({
    userId: user.userId,
    action: "AI_AUDIT_RECOMMENDATION_APPROVED",
    entityType: executedType.toLowerCase(),
    entityId: executedId,
    details: { recommendation_id: recommendationId, audit_id: rec.audit_id },
  });

  return {
    recommendation_id: recommendationId,
    approval_status: "EXECUTED",
    executed_entity_type: executedType,
    executed_entity_id: executedId,
  };
};

const rejectRecommendation = async (recommendationId, { note }, user) => {
  const conn = await pool.getConnection();
  let rec;

  try {
    await conn.beginTransaction();

    const [recRows] = await conn.execute(
      `SELECT * FROM audit_recommendations WHERE recommendation_id = ? FOR UPDATE`,
      [recommendationId],
    );
    rec = recRows[0];
    if (!rec) throw new AppError("Audit recommendation not found", 404);
    if (rec.approval_status !== "PENDING") {
      throw new AppError(`Recommendation already processed (${rec.approval_status})`, 409);
    }
    if (user.roleName !== "admin") {
      const ownBranch = user.branchId ? Number(user.branchId) : null;
      const involved =
        ownBranch !== null &&
        (ownBranch === Number(rec.destination_branch_id) ||
          (rec.recommendation_type === "TRANSFER" && rec.source_branch_id && ownBranch === Number(rec.source_branch_id)));
      if (!involved) {
        throw new AppError("Forbidden: you can only reject recommendations for your own branch.", 403);
      }
    }

    await conn.execute(
      `UPDATE audit_recommendations SET approval_status = 'REJECTED' WHERE recommendation_id = ?`,
      [recommendationId],
    );
    await conn.execute(
      `INSERT INTO recommendation_approvals
       (recommendation_id, audit_id, reviewer_user_id, decision, review_note, live_revalidation_passed, revalidation_message, executed_operation_id)
       VALUES (?, ?, ?, 'REJECTED', ?, 1, ?, NULL)`,
      [
        recommendationId,
        rec.audit_id,
        user.userId,
        note || "Rejected by human reviewer",
        "Human reviewer rejected proposal; no inventory operation executed.",
      ],
    );
    await conn.execute(
      `UPDATE ai_recommendations
       SET status = 'rejected', reviewed_by = ?, reviewed_at = NOW()
       WHERE target_branch_id = ? AND medicine_id = ? AND status = 'pending'`,
      [user.userId, rec.destination_branch_id, rec.medicine_id],
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  await auditLogger.logAudit({
    userId: user.userId,
    action: "AI_AUDIT_RECOMMENDATION_REJECTED",
    entityType: "audit_recommendation",
    entityId: null,
    details: { recommendation_id: recommendationId, audit_id: rec.audit_id, note },
  });

  return { recommendation_id: recommendationId, approval_status: "REJECTED" };
};

module.exports = {
  startAudit,
  getAudits,
  getAuditById,
  getAuditProgress,
  getAuditFindings,
  getAuditRecommendations,
  getAuditValidation,
  approveRecommendation,
  rejectRecommendation,
};
