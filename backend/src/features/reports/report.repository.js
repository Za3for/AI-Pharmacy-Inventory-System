const pool = require("../../config/db");

const getDashboardStats = async (branchId = null) => {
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
       SUM(CASE WHEN i.quantity > 0 AND b.expiry_date > CURDATE() AND b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS expiring_soon_batches_count
     FROM inventory i
     INNER JOIN batches b ON i.batch_id = b.batch_id
     INNER JOIN medicines m ON b.medicine_id = m.medicine_id
     WHERE 1=1 ${branchConditionInv}`,
    branchParams,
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
};

/**
 * Finds branch + medicine pairs where usable non-expired available stock <= effective minimum stock.
 * Scoped to medicines stocked in the branch (inventory) or configured with a branch_orderpoint,
 * avoiding expensive Cartesian CROSS JOINs across a 27k+ national drug catalog.
 */
const getLowStockReport = async (branchId = null) => {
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
};

/**
 * Finds branches holding transferable surplus non-expired stock above minimum_stock * multiplier.
 */
const getSurplusStockReport = async ({
  branchId = null,
  multiplier = 2,
  minExcess = 1,
} = {}) => {
  const params = [];
  let branchWhere = `br.is_active = TRUE`;
  if (branchId) {
    branchWhere += ` AND br.branch_id = ?`;
    params.push(branchId);
  }
  params.push(Number(multiplier), Number(minExcess));

  const [rows] = await pool.execute(
    `SELECT
       br.branch_id,
       br.branch_name,
       m.medicine_id,
       m.medicine_name,
       m.unit,
       m.minimum_stock,
       COALESCE(SUM(
         CASE
           WHEN b.expiry_date > CURDATE() THEN (i.quantity - i.reserved_quantity)
           ELSE 0
         END
       ), 0) AS usable_available_quantity
     FROM inventory i
     INNER JOIN branches br ON i.branch_id = br.branch_id
     INNER JOIN batches b ON i.batch_id = b.batch_id
     INNER JOIN medicines m ON b.medicine_id = m.medicine_id
     WHERE ${branchWhere}
       AND m.is_active = TRUE
     GROUP BY br.branch_id, br.branch_name, m.medicine_id, m.medicine_name, m.unit, m.minimum_stock
     HAVING usable_available_quantity >= (GREATEST(m.minimum_stock, 1) * ?)
        AND (usable_available_quantity - m.minimum_stock) >= ?
     ORDER BY (usable_available_quantity - m.minimum_stock) DESC, br.branch_id ASC`,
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
  days = 30,
  includeExpired = true,
} = {}) => {
  const conditions = [`i.quantity > 0`, `b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`];
  const params = [Number(days)];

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

const getInventoryValuationReport = async (branchId = null) => {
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
       COALESCE(SUM(CASE WHEN i.quantity > 0 AND b.expiry_date > CURDATE() AND b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) THEN i.quantity * b.purchase_price ELSE 0 END), 0) AS near_expiry_cost_value
     FROM branches br
     LEFT JOIN inventory i ON i.branch_id = br.branch_id
     LEFT JOIN batches b ON i.batch_id = b.batch_id
     WHERE br.is_active = TRUE ${branchId ? "AND br.branch_id = ?" : ""}
     GROUP BY br.branch_id, br.branch_name
     ORDER BY retail_value DESC, br.branch_name ASC`,
    branchParams,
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
};

module.exports = {
  getDashboardStats,
  getLowStockReport,
  getSurplusStockReport,
  getExpiringBatchesReport,
  getSalesSummaryReport,
  getAuditLogs,
  getInventoryValuationReport,
};
