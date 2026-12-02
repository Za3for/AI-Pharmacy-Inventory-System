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
      b.purchase_price,
      b.selling_price,
      m.medicine_id,
      m.medicine_name,
      m.generic_name,
      m.unit,
      m.minimum_stock,
      i.quantity,
      i.reserved_quantity,
      (i.quantity - i.reserved_quantity) AS available_quantity,
      (b.expiry_date <= CURDATE()) AS is_expired,
      i.updated_at
    FROM inventory i
    INNER JOIN branches br ON i.branch_id = br.branch_id
    INNER JOIN batches b ON i.batch_id = b.batch_id
    INNER JOIN medicines m ON b.medicine_id = m.medicine_id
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
    conditions.push(`(i.quantity - i.reserved_quantity) <= m.minimum_stock`);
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

module.exports = {
  findInventory,
  findMovements,
  lockInventoryRow,
  upsertInventoryDelta,
  insertStockMovement,
};
