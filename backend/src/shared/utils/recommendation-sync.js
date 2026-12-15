const pool = require("../../config/db");

let syncQueue = Promise.resolve();

const normalizeConfidenceScore = (score, fallback = 90) => {
  const n = Number(score);
  if (!Number.isFinite(n) || n < 0) return fallback;
  const scaled = n > 0 && n <= 1 ? n * 100 : n;
  return Number(Math.min(100, Math.max(0, scaled)).toFixed(2));
};

/**
 * Serializes insertion of validated AI recommendations into `ai_recommendations`
 * using both an in-process queue and a MySQL advisory lock, preventing duplicate
 * pending rows when periodic monitoring and manual audits finish concurrently.
 */
const syncValidatedRecommendations = (
  recommendations = [],
  { agentName = "Automatic AI Monitoring", confidenceScore = 92, validationNotes = null } = {},
) => {
  const run = async () => {
    const validated = (Array.isArray(recommendations) ? recommendations : []).filter(
      (r) => r && r.validation_status === "VALIDATED",
    );
    if (validated.length === 0) return { inserted: 0 };

    const score = normalizeConfidenceScore(confidenceScore, 90);
    const conn = await pool.getConnection();
    let lockAcquired = false;
    let inserted = 0;

    try {
      let lockChecked = false;
      try {
        const [lockRows] = await conn.execute(`SELECT GET_LOCK('autonomix_sync_recs', 5) AS locked`);
        if (Array.isArray(lockRows) && lockRows.length > 0 && lockRows[0]?.locked !== undefined) {
          lockChecked = true;
          lockAcquired = Number(lockRows[0].locked) === 1;
        }
      } catch {
        // Non-MySQL mock or driver without GET_LOCK: in-process queue still serializes local calls.
      }
      if (lockChecked && !lockAcquired) {
        return { inserted: 0, skippedLockTimeout: true };
      }

      for (const r of validated) {
        const recType = String(r.recommendation_type || "purchase").toLowerCase();
        const srcBranchId = r.source_branch_id ? Number(r.source_branch_id) : 0;
        const [existingPending] = await conn.execute(
          `SELECT recommendation_id FROM ai_recommendations
           WHERE target_branch_id = ?
             AND medicine_id = ?
             AND recommendation_type = ?
             AND COALESCE(source_branch_id, 0) = ?
             AND status = 'pending'
           LIMIT 1`,
          [r.destination_branch_id, r.medicine_id, recType, srcBranchId],
        );
        if (existingPending.length > 0) continue;

        const [inFlightTransfer] = await conn.execute(
          `SELECT t.transfer_id
           FROM transfers t
           JOIN transfer_items ti ON ti.transfer_id = t.transfer_id
           JOIN batches b ON b.batch_id = ti.batch_id
           WHERE t.destination_branch_id = ?
             AND b.medicine_id = ?
             AND t.status IN ('pending', 'approved', 'in_transit')
           LIMIT 1`,
          [r.destination_branch_id, r.medicine_id],
        );
        if (inFlightTransfer.length > 0) continue;

        const [inFlightPurchase] = await conn.execute(
          `SELECT p.purchase_id
           FROM purchases p
           JOIN purchase_items pi ON pi.purchase_id = p.purchase_id
           WHERE p.branch_id = ?
             AND pi.medicine_id = ?
             AND p.status IN ('pending', 'approved', 'ordered')
           LIMIT 1`,
          [r.destination_branch_id, r.medicine_id],
        );
        if (inFlightPurchase.length > 0) continue;

        const recQty =
          r.recommendation_type === "TRANSFER"
            ? r.proposed_transfer_qty
            : r.recommended_purchase_qty;
        const notes =
          typeof validationNotes === "function"
            ? validationNotes(r)
            : validationNotes || "Validated automatically by Validation Agent (read-only)";

        await conn.execute(
          `INSERT INTO ai_recommendations
           (recommendation_type, target_branch_id, source_branch_id, medicine_id, recommended_quantity, estimated_daily_demand, current_stock_snapshot, confidence_score, reason, validation_notes, agent_name, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
          [
            String(r.recommendation_type || "purchase").toLowerCase(),
            r.destination_branch_id,
            r.source_branch_id || null,
            r.medicine_id,
            recQty || 1,
            r.avg_daily_demand || 0,
            r.inventory_snapshot_qty || 0,
            score,
            r.calculation_explanation || "AI replenishment recommendation",
            notes,
            agentName,
          ],
        );
        inserted += 1;
      }

      return { inserted };
    } finally {
      if (lockAcquired) {
        await conn.execute(`SELECT RELEASE_LOCK('autonomix_sync_recs')`).catch(() => {});
      }
      conn.release();
    }
  };

  const task = syncQueue.then(run, run);
  syncQueue = task.catch(() => {});
  return task;
};

module.exports = {
  syncValidatedRecommendations,
  normalizeConfidenceScore,
};
