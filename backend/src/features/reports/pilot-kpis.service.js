const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { resolveScopedBranchId } = require("../../shared/utils/branch-scope");
const { parsePositiveInt } = require("../../shared/utils/validators");

/**
 * Pure forecast error calculator that separates active-demand items (actual > 0)
 * from intermittent / zero-demand items (actual === 0) to guarantee zero division-by-zero
 * and honest WAPE / MAE reporting.
 */
const computeForecastAccuracy = (rows = []) => {
  const active = [];
  const intermittentZero = [];

  for (const r of rows) {
    const actual = Number(r.actual_demand || 0);
    const forecast = Number(r.forecast_demand || 0);
    const absErr = Math.abs(forecast - actual);
    if (actual > 0) {
      active.push({ actual, forecast, absErr });
    } else {
      intermittentZero.push({ actual: 0, forecast, absErr });
    }
  }

  const activeActualSum = active.reduce((s, x) => s + x.actual, 0);
  const activeAbsErrSum = active.reduce((s, x) => s + x.absErr, 0);
  const zeroAbsErrSum = intermittentZero.reduce((s, x) => s + x.absErr, 0);

  return {
    active_demand: {
      item_count: active.length,
      total_actual_units: Number(activeActualSum.toFixed(2)),
      wape_pct: activeActualSum > 0 ? Number(((activeAbsErrSum / activeActualSum) * 100).toFixed(2)) : null,
      mae: active.length > 0 ? Number((activeAbsErrSum / active.length).toFixed(2)) : null,
    },
    intermittent_zero_demand: {
      item_count: intermittentZero.length,
      wape_pct: null, // Explicitly null: WAPE is undefined when actual_demand === 0
      mae: intermittentZero.length > 0 ? Number((zeroAbsErrSum / intermittentZero.length).toFixed(2)) : null,
      note: "Separated from active-demand WAPE to avoid division-by-zero distortion on slow/zero-moving SKUs.",
    },
  };
};

const getPilotKpis = async ({ branchId = null, days = 30 } = {}, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  const windowDays = Math.min(365, Math.max(7, Number(days) || 30));
  const branchParam = scopedBranchId ? [scopedBranchId] : [];
  const readDb = pool.readPool || pool;

  // 1. Forecast vs Actual (baseline moving average from previous window vs current window)
  const [forecastRows] = await readDb.execute(
    `SELECT
       m.medicine_id,
       COALESCE(curr.qty, 0) AS actual_demand,
       COALESCE(prev.qty, 0) AS forecast_demand
     FROM (
       SELECT DISTINCT b.medicine_id
       FROM inventory i
       INNER JOIN batches b ON b.batch_id = i.batch_id
       ${scopedBranchId ? "WHERE i.branch_id = ?" : ""}
     ) m
     LEFT JOIN (
       SELECT b.medicine_id, SUM(sm.quantity) AS qty
       FROM stock_movements sm
       INNER JOIN batches b ON b.batch_id = sm.batch_id
       WHERE sm.movement_type = 'sale'
         AND sm.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         ${scopedBranchId ? "AND sm.branch_id = ?" : ""}
       GROUP BY b.medicine_id
     ) curr ON curr.medicine_id = m.medicine_id
     LEFT JOIN (
       SELECT b.medicine_id, SUM(sm.quantity) AS qty
       FROM stock_movements sm
       INNER JOIN batches b ON b.batch_id = sm.batch_id
       WHERE sm.movement_type = 'sale'
         AND sm.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         AND sm.created_at < DATE_SUB(NOW(), INTERVAL ? DAY)
         ${scopedBranchId ? "AND sm.branch_id = ?" : ""}
       GROUP BY b.medicine_id
     ) prev ON prev.medicine_id = m.medicine_id`,
    [
      ...branchParam,
      windowDays,
      ...branchParam,
      windowDays * 2,
      windowDays,
      ...branchParam,
    ],
  );
  const forecastAccuracy = computeForecastAccuracy(forecastRows);

  // 2. Stockout Rate
  const [[stockoutRow]] = await readDb.execute(
    `SELECT
       COUNT(*) AS total_skus,
       SUM(CASE WHEN usable_qty <= 0 THEN 1 ELSE 0 END) AS stockout_skus
     FROM (
       SELECT i.branch_id, b.medicine_id,
              SUM(CASE WHEN b.expiry_date > CURDATE() THEN GREATEST(0, i.quantity - i.reserved_quantity) ELSE 0 END) AS usable_qty
       FROM inventory i
       INNER JOIN batches b ON b.batch_id = i.batch_id
       INNER JOIN medicines m ON m.medicine_id = b.medicine_id AND m.is_active = TRUE
       ${scopedBranchId ? "WHERE i.branch_id = ?" : ""}
       GROUP BY i.branch_id, b.medicine_id
     ) t`,
    branchParam,
  );
  const totalSkus = Number(stockoutRow?.total_skus || 0);
  const stockoutSkus = Number(stockoutRow?.stockout_skus || 0);
  const stockoutRatePct = totalSkus > 0 ? Number(((stockoutSkus / totalSkus) * 100).toFixed(2)) : 0;

  // 3. Expiry Loss Value (written-off scrap/expired) & Near-Expiry Exposure Value (next 90 days)
  const [[lossRow]] = await readDb.execute(
    `SELECT COALESCE(SUM(sm.quantity * b.purchase_price), 0) AS expiry_loss_value
     FROM stock_movements sm
     INNER JOIN batches b ON b.batch_id = sm.batch_id
     WHERE sm.movement_type IN ('scrap', 'expired')
       AND sm.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
       ${scopedBranchId ? "AND sm.branch_id = ?" : ""}`,
    [windowDays, ...branchParam],
  );
  const [[exposureRow]] = await readDb.execute(
    `SELECT COALESCE(SUM(i.quantity * b.purchase_price), 0) AS near_expiry_exposure_value
     FROM inventory i
     INNER JOIN batches b ON b.batch_id = i.batch_id
     WHERE i.quantity > 0
       AND b.expiry_date > CURDATE()
       AND b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL 90 DAY)
       ${scopedBranchId ? "AND i.branch_id = ?" : ""}`,
    branchParam,
  );

  // 4. Recommendation Acceptance Rate
  const [[recRow]] = await readDb.execute(
    `SELECT
       COUNT(*) AS total_recs,
       SUM(CASE WHEN status IN ('approved','executed') THEN 1 ELSE 0 END) AS accepted_recs,
       SUM(CASE WHEN status IN ('approved','executed','rejected','expired') THEN 1 ELSE 0 END) AS reviewed_recs
     FROM ai_recommendations
     WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
       ${scopedBranchId ? "AND (target_branch_id = ? OR source_branch_id = ?)" : ""}`,
    scopedBranchId ? [windowDays, scopedBranchId, scopedBranchId] : [windowDays],
  );
  const acceptedRecs = Number(recRow?.accepted_recs || 0);
  const reviewedRecs = Number(recRow?.reviewed_recs || 0);
  const acceptanceRatePct = reviewedRecs > 0 ? Number(((acceptedRecs / reviewedRecs) * 100).toFixed(2)) : null;

  // 5. False Alert Rate (dismissed / total resolved alerts)
  let dismissedAlerts = 0;
  let resolvedAlerts = 0;
  try {
    const [[alertRow]] = await readDb.execute(
      `SELECT
         SUM(CASE WHEN LOWER(status) IN ('dismissed','false_positive','ignored') THEN 1 ELSE 0 END) AS dismissed_alerts,
         SUM(CASE WHEN LOWER(status) IN ('dismissed','false_positive','ignored','resolved','acknowledged','actioned') THEN 1 ELSE 0 END) AS resolved_alerts
       FROM inventory_alerts
       WHERE detected_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         ${scopedBranchId ? "AND branch_id = ?" : ""}`,
      [windowDays, ...branchParam],
    );
    dismissedAlerts = Number(alertRow?.dismissed_alerts || 0);
    resolvedAlerts = Number(alertRow?.resolved_alerts || 0);
  } catch (err) {
    if (err?.code !== "ER_NO_SUCH_TABLE" && err?.errno !== 1146) throw err;
  }
  const falseAlertRatePct = resolvedAlerts > 0 ? Number(((dismissedAlerts / resolvedAlerts) * 100).toFixed(2)) : null;

  return {
    branch_id: scopedBranchId,
    period_days: windowDays,
    computed_at: new Date().toISOString(),
    forecast_accuracy: forecastAccuracy,
    stockout: {
      total_tracked_skus: totalSkus,
      stockout_skus: stockoutSkus,
      stockout_rate_pct: stockoutRatePct,
    },
    expiry: {
      expiry_loss_value: Number(Number(lossRow?.expiry_loss_value || 0).toFixed(2)),
      near_expiry_exposure_value: Number(Number(exposureRow?.near_expiry_exposure_value || 0).toFixed(2)),
    },
    ai_governance: {
      total_recommendations: Number(recRow?.total_recs || 0),
      reviewed_recommendations: reviewedRecs,
      accepted_recommendations: acceptedRecs,
      recommendation_acceptance_rate_pct: acceptanceRatePct,
      resolved_alerts: resolvedAlerts,
      dismissed_alerts: dismissedAlerts,
      false_alert_rate_pct: falseAlertRatePct,
    },
  };
};

const savePilotBaseline = async ({ branch_id = null, label, mode = "baseline", days = 30, notes = null } = {}, user) => {
  let parsedBranchId = null;
  if (branch_id !== undefined && branch_id !== null && String(branch_id).trim() !== "") {
    parsedBranchId = parsePositiveInt(branch_id);
    if (!parsedBranchId) throw new AppError("branch_id must be a positive integer.", 400);
  }
  const scopedBranchId = resolveScopedBranchId(user, parsedBranchId);
  const cleanMode = String(mode || "baseline").trim().toLowerCase();
  if (!["baseline", "shadow", "assisted"].includes(cleanMode)) {
    throw new AppError("mode must be 'baseline', 'shadow', or 'assisted'.", 400);
  }
  const cleanLabel = String(label || `${cleanMode.toUpperCase()} Snapshot ${new Date().toISOString().slice(0, 10)}`).trim().slice(0, 120);
  const metrics = await getPilotKpis({ branchId: scopedBranchId, days }, user);

  const [res] = await pool.execute(
    `INSERT INTO pilot_baselines (branch_id, label, mode, period_days, metrics_json, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      scopedBranchId,
      cleanLabel,
      cleanMode,
      metrics.period_days,
      JSON.stringify(metrics),
      notes ? String(notes).trim().slice(0, 500) : null,
      user.userId,
    ],
  );

  await auditLogger.logAudit({
    userId: user.userId,
    action: "PILOT_BASELINE_SAVED",
    entityType: "pilot_baseline",
    entityId: res.insertId,
    details: { branch_id: scopedBranchId, mode: cleanMode, label: cleanLabel },
  });

  return {
    baseline_id: res.insertId,
    branch_id: scopedBranchId,
    label: cleanLabel,
    mode: cleanMode,
    period_days: metrics.period_days,
    metrics,
  };
};

const getPilotBaselines = async ({ branchId = null } = {}, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  try {
    const params = scopedBranchId ? [scopedBranchId] : [];
    const where = scopedBranchId ? "WHERE pb.branch_id = ?" : "";
    const [rows] = await pool.execute(
      `SELECT pb.baseline_id, pb.branch_id, br.branch_name, pb.label, pb.mode, pb.period_days,
              pb.metrics_json, pb.notes, u.full_name AS created_by_name, pb.created_at
       FROM pilot_baselines pb
       LEFT JOIN branches br ON br.branch_id = pb.branch_id
       LEFT JOIN users u ON u.user_id = pb.created_by
       ${where}
       ORDER BY pb.baseline_id DESC
       LIMIT 30`,
      params,
    );
    const items = rows.map((r) => ({
      ...r,
      metrics: typeof r.metrics_json === "string" ? JSON.parse(r.metrics_json) : r.metrics_json,
    }));

    const baselineSnap = items.find((x) => x.mode === "baseline") || null;
    const latestFollowUp = items.find((x) => x.mode === "assisted" || x.mode === "shadow") || null;
    let comparison = null;
    if (baselineSnap && latestFollowUp) {
      const b = baselineSnap.metrics || {};
      const c = latestFollowUp.metrics || {};
      comparison = {
        baseline_label: baselineSnap.label,
        current_label: latestFollowUp.label,
        current_mode: latestFollowUp.mode,
        stockout_rate_delta_pct: Number(((c.stockout?.stockout_rate_pct ?? 0) - (b.stockout?.stockout_rate_pct ?? 0)).toFixed(2)),
        expiry_loss_delta_egp: Number(((c.expiry?.expiry_loss_value ?? 0) - (b.expiry?.expiry_loss_value ?? 0)).toFixed(2)),
        near_expiry_exposure_delta_egp: Number(((c.expiry?.near_expiry_exposure_value ?? 0) - (b.expiry?.near_expiry_exposure_value ?? 0)).toFixed(2)),
      };
    }

    return { items, comparison };
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) {
      return { items: [], comparison: null };
    }
    throw err;
  }
};

module.exports = {
  computeForecastAccuracy,
  getPilotKpis,
  savePilotBaseline,
  getPilotBaselines,
};
