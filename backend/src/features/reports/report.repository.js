const pool = require("../../config/db");
const { getOperationalSettings } = require("../../shared/utils/operational-settings");
const { onTransactionCommit } = require("../../shared/utils/branch-scope");

const REPORT_CACHE_TTL_MS = Math.max(0, Number(process.env.REPORT_CACHE_TTL_MS ?? 30000));
const REPORT_CACHE_MAX_ENTRIES = 64;
const reportCache = new Map();
const inFlightReportQueries = new Map();
let reportCacheTestMode = false;

const isReportCacheActive = () => {
  if (REPORT_CACHE_TTL_MS <= 0) return false;
  if (process.env.NODE_ENV === "test" && !reportCacheTestMode) return false;
  return true;
};

const clearReportCache = () => {
  reportCache.clear();
  inFlightReportQueries.clear();
};

onTransactionCommit(clearReportCache);

const setReportCacheTestMode = (enabled) => {
  reportCacheTestMode = Boolean(enabled);
  clearReportCache();
};

const withReportCache = async (cacheKey, loader) => {
  if (!isReportCacheActive()) {
    return loader();
  }

  const now = Date.now();
  const cached = reportCache.get(cacheKey);
  if (cached && now - cached.ts < REPORT_CACHE_TTL_MS) {
    return cached.value;
  }

  if (inFlightReportQueries.has(cacheKey)) {
    return inFlightReportQueries.get(cacheKey);
  }

  const pending = Promise.resolve()
    .then(loader)
    .then((value) => {
      if (reportCache.size >= REPORT_CACHE_MAX_ENTRIES) {
        const oldestKey = reportCache.keys().next().value;
        if (oldestKey) reportCache.delete(oldestKey);
      }
      reportCache.set(cacheKey, { ts: Date.now(), value });
      return value;
    })
    .finally(() => {
      inFlightReportQueries.delete(cacheKey);
    });

  inFlightReportQueries.set(cacheKey, pending);
  return pending;
};

const getDashboardStats = async (branchId = null) =>
  withReportCache(`dashboard:${branchId ?? "all"}`, async () => {
    const { near_expiry_days: nearExpiryDays } = await getOperationalSettings();
    const branchConditionInv = branchId ? `AND i.branch_id = ?` : ``;
    const branchParams = branchId ? [branchId] : [];

    const [[inventoryTotals]] = await pool.execute(
      `SELECT
         COUNT(DISTINCT m.medicine_id) AS tracked_medicines,
         COALESCE(SUM(i.quantity), 0) AS total_units,
         COALESCE(SUM(i.quantity - i.reserved_quantity), 0) AS available_units,
         COALESCE(SUM(i.quantity * b.purchase_price), 0) AS total_cost_value,
         COALESCE(SUM(i.quantity * b.selling_price), 0) AS total_retail_value,
         SUM(CASE WHEN i.quantity > 0 AND b.expiry_date <= CURDATE() THEN 1 ELSE 0 END) AS expired_batches_count,
         SUM(CASE WHEN i.quantity > 0 AND b.expiry_date > CURDATE() AND b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY) THEN 1 ELSE 0 END) AS expiring_soon_batches_count
       FROM inventory i
       INNER JOIN batches b ON i.batch_id = b.batch_id
       INNER JOIN medicines m ON b.medicine_id = m.medicine_id
       WHERE 1=1 ${branchConditionInv}`,
      [Number(nearExpiryDays), ...branchParams],
    );

    const [[pendingCounts]] = await pool.execute(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE account_status = 'pending' ${branchId ? "AND branch_id = ?" : ""}) AS pending_users,
         (SELECT COUNT(*) FROM purchases WHERE status = 'pending' ${branchId ? "AND branch_id = ?" : ""}) AS pending_purchases,
         (SELECT COUNT(*) FROM transfers WHERE status = 'pending' ${branchId ? "AND (source_branch_id = ? OR destination_branch_id = ?)" : ""}) AS pending_transfers`,
      branchId ? [branchId, branchId, branchId, branchId] : [],
    );

    const [[todaySales]] = await pool.execute(
      `SELECT
         COALESCE(SUM(sm.quantity), 0) AS units_sold_today,
         COALESCE(SUM(sm.quantity * b.selling_price), 0) AS revenue_today
       FROM stock_movements sm
       INNER JOIN batches b ON sm.batch_id = b.batch_id
       WHERE sm.movement_type = 'sale'
         AND DATE(sm.created_at) = CURDATE()
         ${branchId ? "AND sm.branch_id = ?" : ""}`,
      branchParams,
    );

    return {
      tracked_medicines: Number(inventoryTotals.tracked_medicines || 0),
      total_units: Number(inventoryTotals.total_units || 0),
      available_units: Number(inventoryTotals.available_units || 0),
      total_cost_value: Number(inventoryTotals.total_cost_value || 0),
      total_retail_value: Number(inventoryTotals.total_retail_value || 0),
      expired_batches_count: Number(inventoryTotals.expired_batches_count || 0),
      expiring_soon_batches_count: Number(inventoryTotals.expiring_soon_batches_count || 0),
      pending_users: Number(pendingCounts.pending_users || 0),
      pending_purchases: Number(pendingCounts.pending_purchases || 0),
      pending_transfers: Number(pendingCounts.pending_transfers || 0),
      units_sold_today: Number(todaySales.units_sold_today || 0),
      revenue_today: Number(todaySales.revenue_today || 0),
    };
  });

/**
 * Finds branch + medicine pairs where usable non-expired available stock <= effective minimum stock.
 * Scoped to medicines stocked in the branch (inventory) or configured with a branch_orderpoint,
 * avoiding expensive Cartesian CROSS JOINs across a 27k+ national drug catalog.
 */
const getLowStockReport = async (branchId = null) =>
  withReportCache(`low-stock:${branchId ?? "all"}`, async () => {
    const params = [];
    const invBranchClause = branchId ? `WHERE i2.branch_id = ?` : ``;
    const opBranchClause = branchId ? `AND op2.branch_id = ?` : ``;
    const stockBranchClause = branchId ? `WHERE i.branch_id = ?` : ``;
    const qBranchClause = branchId ? `AND ils.branch_id = ?` : ``;

    if (branchId) params.push(branchId);
    if (branchId) params.push(branchId);
    if (branchId) params.push(branchId);
    if (branchId) params.push(branchId);

    let branchWhere = `br.is_active = TRUE`;
    if (branchId) {
      branchWhere += ` AND br.branch_id = ?`;
      params.push(branchId);
    }

    const [rows] = await pool.execute(
      `SELECT
         br.branch_id,
         br.branch_name,
         m.medicine_id,
         m.medicine_name,
         m.unit,
         COALESCE(op.min_quantity, m.minimum_stock) AS minimum_stock,
         COALESCE(stock_agg.usable_available_quantity, 0) AS usable_available_quantity
       FROM (
         SELECT DISTINCT i2.branch_id, b2.medicine_id
         FROM inventory i2
         INNER JOIN batches b2 ON b2.batch_id = i2.batch_id
         ${invBranchClause}
         UNION
         SELECT op2.branch_id, op2.medicine_id
         FROM branch_orderpoints op2
         WHERE op2.is_active = 1
         ${opBranchClause}
       ) tracked
       INNER JOIN branches br ON br.branch_id = tracked.branch_id
       INNER JOIN medicines m ON m.medicine_id = tracked.medicine_id
       LEFT JOIN branch_orderpoints op
         ON op.branch_id = br.branch_id AND op.medicine_id = m.medicine_id AND op.is_active = 1
       LEFT JOIN (
         SELECT
           i.branch_id,
           b.medicine_id,
           SUM(
             CASE
               WHEN b.expiry_date > CURDATE()
                 AND COALESCE(
                   b.removal_date,
                   DATE_SUB(b.expiry_date, INTERVAL COALESCE(m2.removal_days_before_expiry, 0) DAY)
                 ) > CURDATE()
               THEN GREATEST(0, (i.quantity - i.reserved_quantity) - COALESCE(q.quarantined_qty, 0))
               ELSE 0
             END
           ) AS usable_available_quantity
         FROM inventory i
         INNER JOIN batches b ON b.batch_id = i.batch_id
         INNER JOIN medicines m2 ON m2.medicine_id = b.medicine_id
         LEFT JOIN (
           SELECT ils.branch_id, ils.batch_id, SUM(ils.quantity) AS quarantined_qty
           FROM inventory_location_stock ils
           INNER JOIN branch_locations bl
             ON bl.branch_id = ils.branch_id AND bl.location_id = ils.location_id
           WHERE bl.is_sellable = 0
           ${qBranchClause}
           GROUP BY ils.branch_id, ils.batch_id
         ) q ON q.branch_id = i.branch_id AND q.batch_id = i.batch_id
         ${stockBranchClause}
         GROUP BY i.branch_id, b.medicine_id
       ) stock_agg
         ON stock_agg.branch_id = br.branch_id AND stock_agg.medicine_id = m.medicine_id
       WHERE ${branchWhere}
         AND m.is_active = TRUE
       HAVING usable_available_quantity <= minimum_stock
       ORDER BY br.branch_id ASC, usable_available_quantity ASC, m.medicine_name ASC
       LIMIT 500`,
      params,
    );

    return rows.map((r) => ({
      ...r,
      minimum_stock: Number(r.minimum_stock),
      usable_available_quantity: Number(r.usable_available_quantity),
      shortage_amount: Math.max(0, Number(r.minimum_stock) - Number(r.usable_available_quantity)),
    }));
  });

/**
 * Finds branches holding transferable surplus non-expired stock above minimum_stock * multiplier.
 */
const getSurplusStockReport = async ({
  branchId = null,
  multiplier,
  minExcess = 1,
  limit = 50,
  offset = 0,
} = {}) => {
  const effectiveMultiplier =
    multiplier !== undefined && multiplier !== null
      ? Number(multiplier)
      : Number((await getOperationalSettings()).surplus_multiplier || 2);
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const params = [];
  const qBranchClause = branchId ? `AND ils.branch_id = ?` : ``;
  if (branchId) params.push(branchId);

  let branchWhere = `br.is_active = TRUE`;
  if (branchId) {
    branchWhere += ` AND br.branch_id = ?`;
    params.push(branchId);
  }
  params.push(effectiveMultiplier, Number(minExcess), safeLimit, safeOffset);

  const [rows] = await pool.execute(
    `SELECT
       br.branch_id,
       br.branch_name,
       m.medicine_id,
       m.medicine_name,
       m.unit,
       COALESCE(op.min_quantity, m.minimum_stock) AS minimum_stock,
       COALESCE(SUM(
         CASE
           WHEN b.expiry_date > CURDATE()
             AND (
               COALESCE(
                 b.removal_date,
                 CASE WHEN m.removal_days_before_expiry > 0
                   THEN DATE_SUB(b.expiry_date, INTERVAL m.removal_days_before_expiry DAY)
                   ELSE NULL END
               ) IS NULL
               OR COALESCE(
                 b.removal_date,
                 CASE WHEN m.removal_days_before_expiry > 0
                   THEN DATE_SUB(b.expiry_date, INTERVAL m.removal_days_before_expiry DAY)
                   ELSE NULL END
               ) > CURDATE()
             )
           THEN GREATEST(0, (i.quantity - i.reserved_quantity) - COALESCE(q.quarantined_qty, 0))
           ELSE 0
         END
       ), 0) AS usable_available_quantity
     FROM inventory i
     INNER JOIN branches br ON i.branch_id = br.branch_id
     INNER JOIN batches b ON i.batch_id = b.batch_id
     INNER JOIN medicines m ON b.medicine_id = m.medicine_id
     LEFT JOIN branch_orderpoints op
       ON op.branch_id = br.branch_id AND op.medicine_id = m.medicine_id AND op.is_active = 1
     LEFT JOIN (
       SELECT ils.branch_id, ils.batch_id, SUM(ils.quantity) AS quarantined_qty
       FROM inventory_location_stock ils
       INNER JOIN branch_locations bl
         ON bl.branch_id = ils.branch_id AND bl.location_id = ils.location_id
       WHERE bl.is_sellable = 0
       ${qBranchClause}
       GROUP BY ils.branch_id, ils.batch_id
     ) q ON q.branch_id = i.branch_id AND q.batch_id = i.batch_id
     WHERE ${branchWhere}
       AND m.is_active = TRUE
     GROUP BY br.branch_id, br.branch_name, m.medicine_id, m.medicine_name, m.unit, COALESCE(op.min_quantity, m.minimum_stock)
     HAVING usable_available_quantity >= (GREATEST(minimum_stock, 1) * ?)
        AND (usable_available_quantity - minimum_stock) >= ?
     ORDER BY (usable_available_quantity - minimum_stock) DESC, br.branch_id ASC
     LIMIT ? OFFSET ?`,
    params,
  );

  return rows.map((r) => {
    const usable = Number(r.usable_available_quantity);
    const minStock = Number(r.minimum_stock);
    return {
      ...r,
      minimum_stock: minStock,
      usable_available_quantity: usable,
      transferable_surplus: Math.max(0, usable - minStock),
    };
  });
};

const getExpiringBatchesReport = async ({
  branchId = null,
  days,
  includeExpired = true,
} = {}) => {
  const effectiveDays =
    days !== undefined && days !== null
      ? Number(days)
      : Number((await getOperationalSettings()).near_expiry_days || 30);
  const conditions = [`i.quantity > 0`, `b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`];
  const params = [effectiveDays];

  if (!includeExpired) {
    conditions.push(`b.expiry_date > CURDATE()`);
  }
  if (branchId) {
    conditions.push(`i.branch_id = ?`);
    params.push(branchId);
  }

  const [rows] = await pool.execute(
    `SELECT
       i.branch_id,
       br.branch_name,
       b.batch_id,
       b.batch_number,
       b.expiry_date,
       DATEDIFF(b.expiry_date, CURDATE()) AS days_until_expiry,
       (b.expiry_date <= CURDATE()) AS is_expired,
       m.medicine_id,
       m.medicine_name,
       m.unit,
       i.quantity,
       i.reserved_quantity,
       (i.quantity - i.reserved_quantity) AS available_quantity
     FROM inventory i
     INNER JOIN branches br ON i.branch_id = br.branch_id
     INNER JOIN batches b ON i.batch_id = b.batch_id
     INNER JOIN medicines m ON b.medicine_id = m.medicine_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY b.expiry_date ASC, i.branch_id ASC`,
    params,
  );

  return rows.map((r) => ({
    ...r,
    days_until_expiry: Number(r.days_until_expiry),
    is_expired: Boolean(r.is_expired),
    quantity: Number(r.quantity),
    reserved_quantity: Number(r.reserved_quantity),
    available_quantity: Number(r.available_quantity),
  }));
};

/**
 * Computes sales totals and historical average daily demand per medicine per branch.
 */
const getSalesSummaryReport = async ({ branchId = null, days = 30 } = {}) => {
  const conditions = [
    `sm.movement_type = 'sale'`,
    `sm.created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`,
  ];
  const params = [Number(days)];

  if (branchId) {
    conditions.push(`sm.branch_id = ?`);
    params.push(branchId);
  }

  const [rows] = await pool.execute(
    `SELECT
       sm.branch_id,
       br.branch_name,
       m.medicine_id,
       m.medicine_name,
       m.unit,
       SUM(sm.quantity) AS total_units_sold,
       ROUND(SUM(sm.quantity) / ?, 2) AS avg_daily_demand,
       ROUND(SUM(sm.quantity * b.selling_price), 2) AS total_revenue,
       COUNT(sm.movement_id) AS sale_transactions
     FROM stock_movements sm
     INNER JOIN branches br ON sm.branch_id = br.branch_id
     INNER JOIN batches b ON sm.batch_id = b.batch_id
     INNER JOIN medicines m ON b.medicine_id = m.medicine_id
     WHERE ${conditions.join(" AND ")}
     GROUP BY sm.branch_id, br.branch_name, m.medicine_id, m.medicine_name, m.unit
     ORDER BY total_units_sold DESC, sm.branch_id ASC`,
    [Number(days), ...params],
  );

  return rows.map((r) => ({
    ...r,
    total_units_sold: Number(r.total_units_sold),
    avg_daily_demand: Number(r.avg_daily_demand),
    total_revenue: Number(r.total_revenue),
    sale_transactions: Number(r.sale_transactions),
  }));
};

const getAuditLogs = async ({ action = null, entityType = null, limit = 100 } = {}) => {
  let sql = `
    SELECT
      al.log_id,
      al.user_id,
      u.full_name AS user_name,
      u.email AS user_email,
      al.action,
      al.entity_type,
      al.entity_id,
      al.details,
      al.created_at
    FROM audit_logs al
    LEFT JOIN users u ON al.user_id = u.user_id
  `;
  const conditions = [];
  const params = [];

  if (action) {
    conditions.push(`al.action = ?`);
    params.push(action);
  }
  if (entityType) {
    conditions.push(`al.entity_type = ?`);
    params.push(entityType);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY al.log_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const getInventoryValuationReport = async (branchId = null) =>
  withReportCache(`valuation:${branchId ?? "all"}`, async () => {
    const { near_expiry_days: nearExpiryDays } = await getOperationalSettings();
    const branchConditionInv = branchId ? `AND i.branch_id = ?` : ``;
    const branchParams = branchId ? [branchId] : [];

    const [branchRows] = await pool.execute(
      `SELECT
         br.branch_id,
         br.branch_name,
         COALESCE(SUM(i.quantity), 0) AS total_units,
         COALESCE(SUM(i.quantity * b.purchase_price), 0) AS cost_value,
         COALESCE(SUM(i.quantity * b.selling_price), 0) AS retail_value,
         COALESCE(SUM(CASE WHEN i.quantity > 0 AND b.expiry_date <= CURDATE() THEN i.quantity * b.purchase_price ELSE 0 END), 0) AS expired_cost_value,
         COALESCE(SUM(CASE WHEN i.quantity > 0 AND b.expiry_date > CURDATE() AND b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY) THEN i.quantity * b.purchase_price ELSE 0 END), 0) AS near_expiry_cost_value
       FROM branches br
       LEFT JOIN inventory i ON i.branch_id = br.branch_id
       LEFT JOIN batches b ON i.batch_id = b.batch_id
       WHERE br.is_active = TRUE ${branchId ? "AND br.branch_id = ?" : ""}
       GROUP BY br.branch_id, br.branch_name
       ORDER BY retail_value DESC, br.branch_name ASC`,
      [Number(nearExpiryDays), ...branchParams],
    );

    const [[realized30d]] = await pool.execute(
      `SELECT
         COALESCE(SUM(CASE WHEN sm.movement_type = 'sale' THEN sm.quantity * b.selling_price ELSE -sm.quantity * b.selling_price END), 0) AS net_revenue_30d,
         COALESCE(SUM(CASE WHEN sm.movement_type = 'sale' THEN sm.quantity * b.purchase_price ELSE -sm.quantity * b.purchase_price END), 0) AS net_cogs_30d
       FROM stock_movements sm
       INNER JOIN batches b ON sm.batch_id = b.batch_id
       WHERE sm.movement_type IN ('sale', 'return')
         AND sm.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
         ${branchConditionInv.replace("i.branch_id", "sm.branch_id")}`,
      branchParams,
    );

  const byBranch = branchRows.map((r) => {
    const cost = Number(r.cost_value || 0);
    const retail = Number(r.retail_value || 0);
    const profit = Math.max(0, retail - cost);
    const marginPct = retail > 0 ? Number(((profit / retail) * 100).toFixed(1)) : 0;
    const expiredCost = Number(r.expired_cost_value || 0);
    const nearExpiryCost = Number(r.near_expiry_cost_value || 0);
    return {
      branch_id: r.branch_id,
      branch_name: r.branch_name,
      total_units: Number(r.total_units || 0),
      cost_value: Number(cost.toFixed(2)),
      retail_value: Number(retail.toFixed(2)),
      potential_profit: Number(profit.toFixed(2)),
      margin_pct: marginPct,
      expired_cost_value: Number(expiredCost.toFixed(2)),
      near_expiry_cost_value: Number(nearExpiryCost.toFixed(2)),
      at_risk_cost_value: Number((expiredCost + nearExpiryCost).toFixed(2)),
    };
  });

  const totalCost = byBranch.reduce((s, b) => s + b.cost_value, 0);
  const totalRetail = byBranch.reduce((s, b) => s + b.retail_value, 0);
  const potentialProfit = Math.max(0, totalRetail - totalCost);
  const expiredCostValue = byBranch.reduce((s, b) => s + b.expired_cost_value, 0);
  const nearExpiryCostValue = byBranch.reduce((s, b) => s + b.near_expiry_cost_value, 0);

  const netRevenue30d = Math.max(0, Number(realized30d?.net_revenue_30d || 0));
  const netCogs30d = Math.max(0, Number(realized30d?.net_cogs_30d || 0));
  const grossProfit30d = netRevenue30d - netCogs30d;
  const grossMarginPct30d =
    netRevenue30d > 0 ? Number(((grossProfit30d / netRevenue30d) * 100).toFixed(1)) : 0;

  return {
    summary: {
      total_cost_value: Number(totalCost.toFixed(2)),
      total_retail_value: Number(totalRetail.toFixed(2)),
      potential_profit: Number(potentialProfit.toFixed(2)),
      expected_margin_pct: totalRetail > 0 ? Number(((potentialProfit / totalRetail) * 100).toFixed(1)) : 0,
      expired_cost_value: Number(expiredCostValue.toFixed(2)),
      near_expiry_cost_value: Number(nearExpiryCostValue.toFixed(2)),
      at_risk_cost_value: Number((expiredCostValue + nearExpiryCostValue).toFixed(2)),
      net_revenue_30d: Number(netRevenue30d.toFixed(2)),
      net_cogs_30d: Number(netCogs30d.toFixed(2)),
      gross_profit_30d: Number(grossProfit30d.toFixed(2)),
      gross_margin_pct_30d: grossMarginPct30d,
    },
    by_branch: byBranch,
  };
});

/**
 * Honest Anti-Double-Counting ROI Report over completed inter-branch transfers.
 *
 * Partition rules:
 * - Term A (realized_expiry_salvage_egp): ONLY near-expiry batches (days_to_expiry_at_transfer <= near_expiry_days)
 *   that were ACTUALLY sold before expiry -> min(sold_after_transfer, transferred_qty) * purchase_price.
 * - Term C (realized_stockout_margin_egp): ONLY non-near-expiry batches (strictly disjoint from Term A!)
 *   sold after transfer -> min(sold_after_transfer, transferred_qty) * max(0, selling_price - purchase_price).
 * - total_realized_pnl_impact_egp = Term A + Term C (safe because sets are disjoint).
 * - Term B (working_capital_freed_egp): balance-sheet cashflow metric (transferred_qty * purchase_price),
 *   NEVER summed into P&L impact.
 */
const getAiRoiSummary = async ({ branchId = null, days = 30, aiOnly = false } = {}) => {
  const { near_expiry_days: nearExpiryDays } = await getOperationalSettings();
  const windowDays = Number(days) || 30;

  const transferParams = [windowDays];
  let branchClause = "";
  if (branchId) {
    branchClause = "AND (t.destination_branch_id = ? OR t.source_branch_id = ?)";
    transferParams.push(branchId, branchId);
  }
  const aiClause = aiOnly ? "AND r.recommendation_id IS NOT NULL" : "";

  const [transferRows] = await pool.execute(
    `SELECT
       t.transfer_id,
       ti.batch_id,
       t.destination_branch_id,
       ti.quantity AS transferred_qty,
       b.purchase_price,
       b.selling_price,
       b.expiry_date,
       COALESCE(t.completed_at, t.requested_at) AS completed_at,
       DATEDIFF(b.expiry_date, DATE(COALESCE(t.completed_at, t.requested_at))) AS days_to_expiry_at_transfer,
       (r.recommendation_id IS NOT NULL) AS is_ai_recommended,
       COALESCE((
         SELECT GREATEST(0, SUM(
           CASE
             WHEN sm.movement_type = 'sale' THEN sm.quantity
             WHEN sm.movement_type = 'return' THEN -sm.quantity
             ELSE 0
           END
         ))
         FROM stock_movements sm
         WHERE sm.branch_id = t.destination_branch_id
           AND sm.batch_id = ti.batch_id
           AND sm.movement_type IN ('sale', 'return')
           AND sm.created_at >= COALESCE(t.completed_at, t.requested_at)
           AND DATE(sm.created_at) < b.expiry_date
       ), 0) AS sold_after_transfer
     FROM transfers t
     INNER JOIN transfer_items ti ON ti.transfer_id = t.transfer_id
     INNER JOIN batches b ON b.batch_id = ti.batch_id
     LEFT JOIN ai_recommendations r
       ON r.executed_entity_type = 'transfer' AND r.executed_entity_id = t.transfer_id
     WHERE t.status = 'completed'
       AND COALESCE(t.completed_at, t.requested_at) >= DATE_SUB(NOW(), INTERVAL ? DAY)
       ${branchClause}
       ${aiClause}
     ORDER BY COALESCE(t.completed_at, t.requested_at) ASC, t.transfer_id ASC`,
    transferParams,
  );

  // HIGH-03: Prevent cross-transfer double-counting when the same (destination_branch_id, batch_id)
  // is transferred multiple times in the window by capping cumulative attributed sales across transfers
  // to the actual total net sales observed since the earliest transfer of that (branch, batch).
  const remainingSalesPool = new Map();
  for (const row of transferRows || []) {
    const key = `${row.destination_branch_id}:${row.batch_id}`;
    const observed = Math.max(0, Number(row.sold_after_transfer || 0));
    if (!remainingSalesPool.has(key)) {
      // Because rows are ordered chronologically ASC, the earliest transfer's `sold_after_transfer`
      // is the exact upper bound of all net sales occurring after the first transfer of this batch.
      remainingSalesPool.set(key, observed);
    }
  }

  const writeOffParams = [];
  let writeOffBranchClause = "";
  if (branchId) {
    writeOffBranchClause = "AND i.branch_id = ?";
    writeOffParams.push(branchId);
  }
  const [[writeOffRow]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN i.quantity > 0 AND b.expiry_date <= CURDATE() THEN i.quantity * b.purchase_price ELSE 0 END), 0) AS expired_writeoff_cost
     FROM inventory i
     INNER JOIN batches b ON b.batch_id = i.batch_id
     WHERE 1=1 ${writeOffBranchClause}`,
    writeOffParams,
  );

  let termAExpirySalvage = 0;
  let termBWorkingCapitalFreed = 0;
  let termCStockoutMargin = 0;
  let salvagedUnits = 0;
  let marginUnits = 0;
  let totalTransferredUnits = 0;
  let aiTransferItemsCount = 0;

  for (const row of transferRows || []) {
    const key = `${row.destination_branch_id}:${row.batch_id}`;
    const qty = Math.max(0, Number(row.transferred_qty || 0));
    const purchasePrice = Math.max(0, Number(row.purchase_price || 0));
    const sellingPrice = Math.max(0, Number(row.selling_price || 0));
    const rowEligibleSales = Math.max(0, Number(row.sold_after_transfer || 0));
    const poolLeft = remainingSalesPool.get(key) ?? 0;
    const soldAttributed = Math.min(qty, rowEligibleSales, poolLeft);
    remainingSalesPool.set(key, Math.max(0, poolLeft - soldAttributed));
    const daysLeft = Number(row.days_to_expiry_at_transfer);
    const isNearExpiry = Number.isFinite(daysLeft) && daysLeft <= nearExpiryDays;

    totalTransferredUnits += qty;
    if (row.is_ai_recommended) aiTransferItemsCount += 1;

    // Term B: Balance-sheet cashflow metric (kept strictly separate from P&L)
    termBWorkingCapitalFreed += qty * purchasePrice;

    if (isNearExpiry) {
      // Term A ONLY: Realized salvage of near-expiry stock actually sold before expiry
      if (soldAttributed > 0) {
        termAExpirySalvage += soldAttributed * purchasePrice;
        salvagedUnits += soldAttributed;
      }
    } else if (soldAttributed > 0 && sellingPrice > purchasePrice) {
      // Term C ONLY: Realized gross margin on non-near-expiry replenishment (disjoint from Term A)
      termCStockoutMargin += soldAttributed * (sellingPrice - purchasePrice);
      marginUnits += soldAttributed;
    }
  }

  const realizedExpirySalvageEgp = Number(termAExpirySalvage.toFixed(2));
  const realizedStockoutMarginEgp = Number(termCStockoutMargin.toFixed(2));
  const totalRealizedPnlImpactEgp = Number((termAExpirySalvage + termCStockoutMargin).toFixed(2));
  const workingCapitalFreedEgp = Number(termBWorkingCapitalFreed.toFixed(2));
  const expiredWriteoffCostEgp = Number(Number(writeOffRow?.expired_writeoff_cost || 0).toFixed(2));

  return {
    window_days: windowDays,
    near_expiry_threshold_days: nearExpiryDays,
    scope_branch_id: branchId,
    ai_only: Boolean(aiOnly),
    completed_transfer_items_analyzed: (transferRows || []).length,
    ai_recommended_transfer_items: aiTransferItemsCount,
    total_transferred_units: totalTransferredUnits,
    salvaged_near_expiry_units_sold: salvagedUnits,
    regular_replenishment_units_sold: marginUnits,
    realized_expiry_salvage_egp: realizedExpirySalvageEgp,
    realized_stockout_margin_egp: realizedStockoutMarginEgp,
    total_realized_pnl_impact_egp: totalRealizedPnlImpactEgp,
    working_capital_freed_egp: workingCapitalFreedEgp,
    expired_writeoff_cost_egp: expiredWriteoffCostEgp,
    methodology: {
      double_counting_prevented: true,
      term_a_definition: "Realized expiry salvage: near-expiry transferred units actually sold before expiry * purchase_price.",
      term_c_definition: "Realized replenishment margin: non-near-expiry transferred units (disjoint from Term A) sold after transfer * (selling_price - purchase_price).",
      term_b_definition: "Working capital freed (cashflow metric, NOT summed into P&L): transferred_qty * purchase_price.",
    },
  };
};

/**
 * M7.2: Branch P&L (separates COGS, Scrap/Expiry loss, and Branch OPEX cleanly per branch).
 */
const getBranchPnlReport = async ({ branchId = null, fromDate = null, toDate = null } = {}) => {
  const startDate = fromDate || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const endDate = toDate || new Date().toISOString().slice(0, 10);
  const startTs = `${startDate} 00:00:00`;
  const endTs = `${endDate} 23:59:59`;

  const branchFilter = branchId ? `AND br.branch_id = ?` : ``;
  const branchParams = branchId ? [branchId] : [];

  const [branches] = await pool.execute(
    `SELECT br.branch_id, br.branch_name, br.branch_code
     FROM branches br
     WHERE br.is_active = TRUE ${branchFilter}
     ORDER BY br.branch_id ASC`,
    branchParams,
  );

  const [salesRows] = await pool.execute(
    `SELECT
       sm.branch_id,
       COALESCE(SUM(CASE WHEN sm.movement_type = 'sale' THEN sm.quantity * b.selling_price ELSE -sm.quantity * b.selling_price END), 0) AS revenue,
       COALESCE(SUM(CASE WHEN sm.movement_type = 'sale' THEN sm.quantity * b.purchase_price ELSE -sm.quantity * b.purchase_price END), 0) AS cogs
     FROM stock_movements sm
     INNER JOIN batches b ON b.batch_id = sm.batch_id
     WHERE sm.movement_type IN ('sale', 'return')
       AND sm.created_at BETWEEN ? AND ?
       ${branchId ? "AND sm.branch_id = ?" : ""}
     GROUP BY sm.branch_id`,
    [startTs, endTs, ...branchParams],
  );

  const [scrapRows] = await pool.execute(
    `SELECT
       sm.branch_id,
       COALESCE(SUM(sm.quantity * b.purchase_price), 0) AS scrap_loss
     FROM stock_movements sm
     INNER JOIN batches b ON b.batch_id = sm.batch_id
     WHERE sm.movement_type = 'scrap'
       AND sm.created_at BETWEEN ? AND ?
       ${branchId ? "AND sm.branch_id = ?" : ""}
     GROUP BY sm.branch_id`,
    [startTs, endTs, ...branchParams],
  );

  let opexRows = [];
  try {
    const startMonth = startDate.slice(0, 7);
    const endMonth = endDate.slice(0, 7);
    const [rows] = await pool.execute(
      `SELECT branch_id, COALESCE(SUM(amount), 0) AS total_opex
       FROM branch_opex
       WHERE (
         (period_month IS NOT NULL AND period_month BETWEEN ? AND ?)
         OR (period_month IS NULL AND created_at BETWEEN ? AND ?)
       )
         ${branchId ? "AND branch_id = ?" : ""}
       GROUP BY branch_id`,
      [startMonth, endMonth, startTs, endTs, ...branchParams],
    );
    opexRows = rows;
  } catch (err) {
    if (err?.code !== "ER_NO_SUCH_TABLE" && err?.errno !== 1146) throw err;
  }

  const salesMap = new Map(salesRows.map((r) => [Number(r.branch_id), r]));
  const scrapMap = new Map(scrapRows.map((r) => [Number(r.branch_id), Number(r.scrap_loss || 0)]));
  const opexMap = new Map(opexRows.map((r) => [Number(r.branch_id), Number(r.total_opex || 0)]));

  const items = branches.map((br) => {
    const id = Number(br.branch_id);
    const sr = salesMap.get(id);
    const revenue = Math.max(0, Number(Number(sr?.revenue || 0).toFixed(2)));
    const cogs = Math.max(0, Number(Number(sr?.cogs || 0).toFixed(2)));
    const grossProfit = Number((revenue - cogs).toFixed(2));
    const scrapLoss = Number((scrapMap.get(id) || 0).toFixed(2));
    const opex = Number((opexMap.get(id) || 0).toFixed(2));
    const netProfit = Number((revenue - cogs - scrapLoss - opex).toFixed(2));
    const netMarginPct = revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(1)) : 0;

    return {
      branch_id: id,
      branchId: id,
      branch_name: br.branch_name,
      branchName: br.branch_name,
      branch_code: br.branch_code,
      revenue,
      cogs,
      gross_profit: grossProfit,
      grossProfit,
      scrap_loss: scrapLoss,
      scrapLoss,
      opex,
      total_opex: opex,
      net_profit: netProfit,
      netProfit,
      net_margin_pct: netMarginPct,
      is_bleeding: netProfit < 0,
    };
  });

  return {
    from_date: startDate,
    to_date: endDate,
    items,
  };
};

const insertBranchOpex = async ({ branch_id, category = "other", amount, period_month = null, notes = null, recorded_by = null }) => {
  const [result] = await pool.execute(
    `INSERT INTO branch_opex (branch_id, category, amount, period_month, notes, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [branch_id, category, amount, period_month, notes, recorded_by],
  );
  return result.insertId;
};

const findBranchOpex = async ({ branchId = null, limit = 100 } = {}) => {
  const params = [];
  const whereSql = branchId ? "WHERE o.branch_id = ?" : "";
  if (branchId) params.push(branchId);
  params.push(Number(limit));

  const [rows] = await pool.execute(
    `SELECT o.opex_id, o.branch_id, br.branch_name, o.category, o.amount, o.period_month, o.notes,
            o.recorded_by, u.full_name AS recorded_by_name, o.created_at
     FROM branch_opex o
     INNER JOIN branches br ON br.branch_id = o.branch_id
     LEFT JOIN users u ON u.user_id = o.recorded_by
     ${whereSql}
     ORDER BY o.opex_id DESC
     LIMIT ?`,
    params,
  );
  return rows.map((r) => ({ ...r, amount: Number(r.amount || 0) }));
};

module.exports = {
  getDashboardStats,
  getLowStockReport,
  getSurplusStockReport,
  getExpiringBatchesReport,
  getSalesSummaryReport,
  getAuditLogs,
  getInventoryValuationReport,
  getAiRoiSummary,
  getBranchPnlReport,
  insertBranchOpex,
  findBranchOpex,
  clearReportCache,
  setReportCacheTestMode,
};
