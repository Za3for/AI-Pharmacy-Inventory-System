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
 * Finds branch + medicine pairs where usable non-expired available stock <= minimum_stock.
 * Includes branches with 0 stock for active medicines when branchId is filtered or across active branches.
 */
const getLowStockReport = async (branchId = null) => {
  const params = [];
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
       m.minimum_stock,
       COALESCE(SUM(
         CASE
           WHEN b.expiry_date > CURDATE() THEN (i.quantity - i.reserved_quantity)
           ELSE 0
         END
       ), 0) AS usable_available_quantity
     FROM branches br
     CROSS JOIN medicines m
     LEFT JOIN batches b ON b.medicine_id = m.medicine_id
     LEFT JOIN inventory i ON i.branch_id = br.branch_id AND i.batch_id = b.batch_id
     WHERE ${branchWhere}
       AND m.is_active = TRUE
     GROUP BY br.branch_id, br.branch_name, m.medicine_id, m.medicine_name, m.unit, m.minimum_stock
     HAVING usable_available_quantity <= m.minimum_stock
     ORDER BY br.branch_id ASC, usable_available_quantity ASC, m.medicine_name ASC`,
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

module.exports = {
  getDashboardStats,
  getLowStockReport,
  getSurplusStockReport,
  getExpiringBatchesReport,
  getSalesSummaryReport,
  getAuditLogs,
};
