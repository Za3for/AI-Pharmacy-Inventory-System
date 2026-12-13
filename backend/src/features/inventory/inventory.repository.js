const pool = require("../../config/db");

const findInventory = async ({
  branchId = null,
  medicineId = null,
  expiringWithinDays = null,
  includeExpired = true,
  lowStockOnly = false,
} = {}) => {
  let sql = `
    SELECT
      i.inventory_id,
      i.branch_id,
      br.branch_name,
      i.batch_id,
      b.batch_number,
      b.expiry_date,
      b.removal_date,
      b.purchase_price,
      b.selling_price,
      m.medicine_id,
      m.medicine_name,
      m.generic_name,
      m.barcode,
      m.unit,
      m.minimum_stock,
      m.removal_days_before_expiry,
      COALESCE(op.min_quantity, m.minimum_stock) AS effective_min_stock,
      op.max_quantity AS orderpoint_max_quantity,
      COALESCE(op.order_multiple, 1) AS order_multiple,
      COALESCE(op.lead_time_days, 3) AS lead_time_days,
      i.quantity,
      i.reserved_quantity,
      (i.quantity - i.reserved_quantity) AS available_quantity,
      (b.expiry_date <= CURDATE()) AS is_expired,
      COALESCE(
        b.removal_date,
        CASE WHEN m.removal_days_before_expiry > 0
          THEN DATE_SUB(b.expiry_date, INTERVAL m.removal_days_before_expiry DAY)
          ELSE NULL END
      ) AS effective_removal_date,
      (
        COALESCE(
          b.removal_date,
          CASE WHEN m.removal_days_before_expiry > 0
            THEN DATE_SUB(b.expiry_date, INTERVAL m.removal_days_before_expiry DAY)
            ELSE NULL END
        ) <= CURDATE()
      ) AS is_past_removal_date,
      i.updated_at
    FROM inventory i
    INNER JOIN branches br ON i.branch_id = br.branch_id
    INNER JOIN batches b ON i.batch_id = b.batch_id
    INNER JOIN medicines m ON b.medicine_id = m.medicine_id
    LEFT JOIN branch_orderpoints op
      ON op.branch_id = i.branch_id AND op.medicine_id = m.medicine_id AND op.is_active = 1
  `;

  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`i.branch_id = ?`);
    params.push(branchId);
  }
  if (medicineId) {
    conditions.push(`m.medicine_id = ?`);
    params.push(medicineId);
  }
  if (!includeExpired) {
    conditions.push(`b.expiry_date > CURDATE()`);
  }
  if (typeof expiringWithinDays === "number") {
    conditions.push(`b.expiry_date <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`);
    params.push(expiringWithinDays);
  }
  if (lowStockOnly) {
    conditions.push(`(i.quantity - i.reserved_quantity) <= COALESCE(op.min_quantity, m.minimum_stock)`);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY i.branch_id ASC, b.expiry_date ASC, m.medicine_name ASC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findMovements = async ({
  branchId = null,
  batchId = null,
  medicineId = null,
  movementType = null,
  limit = 100,
} = {}) => {
  let sql = `
    SELECT
      sm.movement_id,
      sm.branch_id,
      br.branch_name,
      sm.batch_id,
      b.batch_number,
      m.medicine_id,
      m.medicine_name,
      sm.movement_type,
      sm.quantity,
      sm.reference_type,
      sm.reference_id,
      sm.performed_by,
      u.full_name AS performed_by_name,
      sm.notes,
      sm.created_at
    FROM stock_movements sm
    INNER JOIN branches br ON sm.branch_id = br.branch_id
    INNER JOIN batches b ON sm.batch_id = b.batch_id
    INNER JOIN medicines m ON b.medicine_id = m.medicine_id
    LEFT JOIN users u ON sm.performed_by = u.user_id
  `;

  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`sm.branch_id = ?`);
    params.push(branchId);
  }
  if (batchId) {
    conditions.push(`sm.batch_id = ?`);
    params.push(batchId);
  }
  if (medicineId) {
    conditions.push(`m.medicine_id = ?`);
    params.push(medicineId);
  }
  if (movementType) {
    conditions.push(`sm.movement_type = ?`);
    params.push(movementType);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY sm.movement_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const lockInventoryRow = async (conn, branchId, batchId) => {
  const [rows] = await conn.execute(
    `SELECT inventory_id, branch_id, batch_id, quantity, reserved_quantity
     FROM inventory
     WHERE branch_id = ? AND batch_id = ?
     FOR UPDATE`,
    [branchId, batchId],
  );
  return rows[0] || null;
};

const upsertInventoryDelta = async (conn, branchId, batchId, delta) => {
  if (Number(delta) < 0) {
    await conn.execute(
      `UPDATE inventory
       SET quantity = quantity + ?
       WHERE branch_id = ? AND batch_id = ?`,
      [delta, branchId, batchId],
    );
    return;
  }

  await conn.execute(
    `INSERT INTO inventory (branch_id, batch_id, quantity, reserved_quantity)
     VALUES (?, ?, ?, 0)
     ON DUPLICATE KEY UPDATE quantity = quantity + ?`,
    [branchId, batchId, delta, delta],
  );
};

const insertStockMovement = async (
  conn,
  { branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes },
) => {
  const [result] = await conn.execute(
    `INSERT INTO stock_movements
       (branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      branch_id,
      batch_id,
      movement_type,
      quantity,
      reference_type ?? null,
      reference_id ?? null,
      performed_by ?? null,
      notes ?? null,
    ],
  );
  return result.insertId;
};

const findScraps = async ({ branchId, reason, limit = 100 } = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`s.branch_id = ?`);
    params.push(branchId);
  }
  if (reason) {
    conditions.push(`s.reason = ?`);
    params.push(reason);
  }

  let sql = `
    SELECT
      s.scrap_id,
      s.branch_id,
      br.branch_name,
      s.batch_id,
      b.batch_number,
      b.expiry_date,
      m.medicine_id,
      m.medicine_name,
      s.quantity,
      s.unit_cost,
      s.total_loss,
      s.reason,
      s.notes,
      s.movement_id,
      s.performed_by,
      u.full_name AS performed_by_name,
      s.created_at
    FROM inventory_scraps s
    INNER JOIN branches br ON br.branch_id = s.branch_id
    INNER JOIN batches b ON b.batch_id = s.batch_id
    INNER JOIN medicines m ON m.medicine_id = b.medicine_id
    LEFT JOIN users u ON u.user_id = s.performed_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY s.scrap_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const insertScrap = async (
  conn,
  { branch_id, batch_id, quantity, unit_cost, total_loss, reason, notes, performed_by },
) => {
  const [result] = await conn.execute(
    `INSERT INTO inventory_scraps
       (branch_id, batch_id, quantity, unit_cost, total_loss, reason, notes, movement_id, performed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [branch_id, batch_id, quantity, unit_cost, total_loss, reason, notes ?? null, performed_by],
  );
  return result.insertId;
};

const updateScrapMovementId = async (conn, scrapId, movementId) => {
  await conn.execute(
    `UPDATE inventory_scraps SET movement_id = ? WHERE scrap_id = ?`,
    [movementId, scrapId],
  );
};

const findCycleCounts = async ({ branchId, limit = 100 } = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`cc.branch_id = ?`);
    params.push(branchId);
  }

  let sql = `
    SELECT
      cc.count_id,
      cc.branch_id,
      br.branch_name,
      cc.status,
      cc.total_items,
      cc.total_variance_units,
      cc.total_variance_value,
      cc.notes,
      cc.performed_by,
      u.full_name AS performed_by_name,
      cc.applied_at,
      cc.created_at
    FROM cycle_counts cc
    INNER JOIN branches br ON br.branch_id = cc.branch_id
    LEFT JOIN users u ON u.user_id = cc.performed_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY cc.count_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [counts] = await pool.execute(sql, params);
  if (counts.length === 0) return [];

  const countIds = counts.map((c) => c.count_id);
  const placeholders = countIds.map(() => "?").join(",");
  const [items] = await pool.execute(
    `SELECT
       cci.count_item_id,
       cci.count_id,
       cci.batch_id,
       b.batch_number,
       b.expiry_date,
       m.medicine_id,
       m.medicine_name,
       cci.system_quantity,
       cci.counted_quantity,
       cci.variance_quantity,
       cci.unit_cost,
       cci.variance_value,
       cci.movement_id,
       cci.notes
     FROM cycle_count_items cci
     INNER JOIN batches b ON b.batch_id = cci.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE cci.count_id IN (${placeholders})
     ORDER BY cci.count_item_id ASC`,
    countIds,
  );

  const itemsByCount = new Map();
  for (const item of items) {
    const key = Number(item.count_id);
    if (!itemsByCount.has(key)) itemsByCount.set(key, []);
    itemsByCount.get(key).push({
      ...item,
      system_quantity: Number(item.system_quantity),
      counted_quantity: Number(item.counted_quantity),
      variance_quantity: Number(item.variance_quantity),
      unit_cost: Number(item.unit_cost),
      variance_value: Number(item.variance_value),
    });
  }

  return counts.map((c) => ({
    ...c,
    total_items: Number(c.total_items),
    total_variance_units: Number(c.total_variance_units),
    total_variance_value: Number(c.total_variance_value),
    items: itemsByCount.get(Number(c.count_id)) || [],
  }));
};

const insertCycleCount = async (
  conn,
  { branch_id, status, total_items, total_variance_units, total_variance_value, notes, performed_by },
) => {
  const [result] = await conn.execute(
    `INSERT INTO cycle_counts
       (branch_id, status, total_items, total_variance_units, total_variance_value, notes, performed_by, applied_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
    [branch_id, status, total_items, total_variance_units, total_variance_value, notes ?? null, performed_by],
  );
  return result.insertId;
};

const insertCycleCountItem = async (
  conn,
  {
    count_id,
    batch_id,
    system_quantity,
    counted_quantity,
    variance_quantity,
    unit_cost,
    variance_value,
    movement_id,
    notes,
  },
) => {
  const [result] = await conn.execute(
    `INSERT INTO cycle_count_items
       (count_id, batch_id, system_quantity, counted_quantity, variance_quantity, unit_cost, variance_value, movement_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      count_id,
      batch_id,
      system_quantity,
      counted_quantity,
      variance_quantity,
      unit_cost,
      variance_value,
      movement_id ?? null,
      notes ?? null,
    ],
  );
  return result.insertId;
};

const findOrderpoints = async ({ branchId = null, medicineId = null } = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`op.branch_id = ?`);
    params.push(branchId);
  }
  if (medicineId) {
    conditions.push(`op.medicine_id = ?`);
    params.push(medicineId);
  }

  let sql = `
    SELECT
      op.orderpoint_id,
      op.branch_id,
      br.branch_name,
      op.medicine_id,
      m.medicine_name,
      m.unit,
      m.minimum_stock AS global_minimum_stock,
      op.min_quantity,
      op.max_quantity,
      op.order_multiple,
      op.lead_time_days,
      op.is_active,
      op.updated_by,
      u.full_name AS updated_by_name,
      op.updated_at
    FROM branch_orderpoints op
    INNER JOIN branches br ON br.branch_id = op.branch_id
    INNER JOIN medicines m ON m.medicine_id = op.medicine_id
    LEFT JOIN users u ON u.user_id = op.updated_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY br.branch_name ASC, m.medicine_name ASC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findOrderpointById = async (orderpointId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM branch_orderpoints WHERE orderpoint_id = ? LIMIT 1`,
    [orderpointId],
  );
  return rows[0] || null;
};

const upsertOrderpoint = async ({
  branch_id,
  medicine_id,
  min_quantity,
  max_quantity,
  order_multiple,
  lead_time_days,
  is_active,
  updated_by,
}) => {
  await pool.execute(
    `INSERT INTO branch_orderpoints
       (branch_id, medicine_id, min_quantity, max_quantity, order_multiple, lead_time_days, is_active, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       min_quantity = VALUES(min_quantity),
       max_quantity = VALUES(max_quantity),
       order_multiple = VALUES(order_multiple),
       lead_time_days = VALUES(lead_time_days),
       is_active = VALUES(is_active),
       updated_by = VALUES(updated_by)`,
    [
      branch_id,
      medicine_id,
      min_quantity,
      max_quantity,
      order_multiple,
      lead_time_days,
      is_active ? 1 : 0,
      updated_by,
    ],
  );
  const [rows] = await pool.execute(
    `SELECT
       op.*, br.branch_name, m.medicine_name, m.unit
     FROM branch_orderpoints op
     INNER JOIN branches br ON br.branch_id = op.branch_id
     INNER JOIN medicines m ON m.medicine_id = op.medicine_id
     WHERE op.branch_id = ? AND op.medicine_id = ?
     LIMIT 1`,
    [branch_id, medicine_id],
  );
  return rows[0] || null;
};

const deleteOrderpoint = async (orderpointId) => {
  const [result] = await pool.execute(
    `DELETE FROM branch_orderpoints WHERE orderpoint_id = ?`,
    [orderpointId],
  );
  return result.affectedRows;
};

module.exports = {
  findInventory,
  findMovements,
  lockInventoryRow,
  upsertInventoryDelta,
  insertStockMovement,
  findScraps,
  insertScrap,
  updateScrapMovementId,
  findCycleCounts,
  insertCycleCount,
  insertCycleCountItem,
  findOrderpoints,
  findOrderpointById,
  upsertOrderpoint,
  deleteOrderpoint,
};
