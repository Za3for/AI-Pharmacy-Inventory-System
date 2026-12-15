const pool = require("../../config/db");

const findAll = async ({ branchId = null, status = null } = {}) => {
  let sql = `
    SELECT
      t.transfer_id,
      t.source_branch_id,
      sb.branch_name AS source_branch_name,
      t.destination_branch_id,
      db.branch_name AS destination_branch_name,
      t.requested_by,
      req_u.full_name AS requested_by_name,
      t.approved_by,
      app_u.full_name AS approved_by_name,
      t.status,
      t.notes,
      t.requested_at,
      t.approved_at,
      t.completed_at,
      COALESCE(
        (SELECT SUM(ti.quantity) FROM transfer_items ti WHERE ti.transfer_id = t.transfer_id),
        0
      ) AS total_quantity,
      COALESCE(
        (SELECT m.medicine_name
         FROM transfer_items ti
         INNER JOIN batches b ON ti.batch_id = b.batch_id
         INNER JOIN medicines m ON b.medicine_id = m.medicine_id
         WHERE ti.transfer_id = t.transfer_id
         ORDER BY ti.transfer_item_id ASC
         LIMIT 1),
        CONCAT('Transfer #', t.transfer_id)
      ) AS medicine_name
    FROM transfers t
    INNER JOIN branches sb ON t.source_branch_id = sb.branch_id
    INNER JOIN branches db ON t.destination_branch_id = db.branch_id
    INNER JOIN users req_u ON t.requested_by = req_u.user_id
    LEFT JOIN users app_u ON t.approved_by = app_u.user_id
  `;

  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`(t.source_branch_id = ? OR t.destination_branch_id = ?)`);
    params.push(branchId, branchId);
  }
  if (status) {
    conditions.push(`t.status = ?`);
    params.push(status);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY t.transfer_id DESC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findById = async (transferId, executor = pool) => {
  const [rows] = await executor.execute(
    `SELECT
       t.transfer_id,
       t.source_branch_id,
       sb.branch_name AS source_branch_name,
       t.destination_branch_id,
       db.branch_name AS destination_branch_name,
       t.requested_by,
       req_u.full_name AS requested_by_name,
       t.approved_by,
       app_u.full_name AS approved_by_name,
       t.status,
       t.notes,
       t.requested_at,
       t.approved_at,
       t.completed_at
     FROM transfers t
     INNER JOIN branches sb ON t.source_branch_id = sb.branch_id
     INNER JOIN branches db ON t.destination_branch_id = db.branch_id
     INNER JOIN users req_u ON t.requested_by = req_u.user_id
     LEFT JOIN users app_u ON t.approved_by = app_u.user_id
     WHERE t.transfer_id = ?
     LIMIT 1`,
    [transferId],
  );
  return rows[0] || null;
};

const findItemsByTransferId = async (transferId, executor = pool) => {
  const [rows] = await executor.execute(
    `SELECT
       ti.transfer_item_id,
       ti.transfer_id,
       ti.batch_id,
       b.batch_number,
       b.expiry_date,
       m.medicine_id,
       m.medicine_name,
       m.unit,
       ti.quantity
     FROM transfer_items ti
     INNER JOIN batches b ON ti.batch_id = b.batch_id
     INNER JOIN medicines m ON b.medicine_id = m.medicine_id
     WHERE ti.transfer_id = ?
     ORDER BY ti.transfer_item_id ASC`,
    [transferId],
  );
  return rows;
};

const lockTransferForUpdate = async (conn, transferId) => {
  const [rows] = await conn.execute(
    `SELECT transfer_id, source_branch_id, destination_branch_id, requested_by, approved_by, status
     FROM transfers
     WHERE transfer_id = ?
     FOR UPDATE`,
    [transferId],
  );
  return rows[0] || null;
};

const lockTransferItemsForUpdate = async (conn, transferId) => {
  try {
    const [rows] = await conn.execute(
      `SELECT transfer_item_id, transfer_id, batch_id, quantity, requires_cold_chain
       FROM transfer_items
       WHERE transfer_id = ?
       ORDER BY batch_id ASC
       FOR UPDATE`,
      [transferId],
    );
    return rows;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [rows] = await conn.execute(
        `SELECT transfer_item_id, transfer_id, batch_id, quantity
         FROM transfer_items
         WHERE transfer_id = ?
         ORDER BY batch_id ASC
         FOR UPDATE`,
        [transferId],
      );
      return rows;
    }
    throw err;
  }
};

const lockSourceInventoryForTransfer = async (conn, branchId, batchId) => {
  const [rows] = await conn.execute(
    `SELECT
       i.inventory_id,
       i.quantity,
       i.reserved_quantity,
       GREATEST(
         0,
         (i.quantity - i.reserved_quantity) - COALESCE((
           SELECT SUM(ils.quantity)
           FROM inventory_location_stock ils
           INNER JOIN branch_locations bl
             ON bl.branch_id = ils.branch_id AND bl.location_id = ils.location_id
           WHERE ils.branch_id = i.branch_id
             AND ils.batch_id = i.batch_id
             AND bl.is_sellable = 0
         ), 0)
       ) AS available_quantity,
       COALESCE((
         SELECT SUM(ils.quantity)
         FROM inventory_location_stock ils
         INNER JOIN branch_locations bl
           ON bl.branch_id = ils.branch_id AND bl.location_id = ils.location_id
         WHERE ils.branch_id = i.branch_id
           AND ils.batch_id = i.batch_id
           AND bl.location_type = 'fridge'
       ), 0) AS fridge_quantity,
       b.batch_number,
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
       ) AS is_past_removal_date
     FROM inventory i
     INNER JOIN batches b ON i.batch_id = b.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE i.branch_id = ? AND i.batch_id = ?
     FOR UPDATE`,
    [branchId, batchId],
  );
  return rows[0] || null;
};

const findActiveFridgeLocationTx = async (conn, branchId) => {
  try {
    const [rows] = await conn.execute(
      `SELECT location_id, location_name
       FROM branch_locations
       WHERE branch_id = ? AND location_type = 'fridge' AND is_active = 1 AND is_sellable = 1
       ORDER BY is_default DESC, location_id ASC
       LIMIT 1`,
      [branchId],
    );
    return rows[0] || null;
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return null;
    throw err;
  }
};

const hasBatchInFridgeTx = async (conn, branchId, batchId) => {
  try {
    const [rows] = await conn.execute(
      `SELECT COALESCE(SUM(ils.quantity), 0) AS fridge_qty
       FROM inventory_location_stock ils
       INNER JOIN branch_locations bl
         ON bl.branch_id = ils.branch_id AND bl.location_id = ils.location_id
       WHERE ils.branch_id = ? AND ils.batch_id = ? AND bl.location_type = 'fridge'`,
      [branchId, batchId],
    );
    return Number(rows?.[0]?.fridge_qty || 0) > 0;
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return false;
    throw err;
  }
};

const createTransfer = async (
  conn,
  { source_branch_id, destination_branch_id, requested_by, notes },
) => {
  const [result] = await conn.execute(
    `INSERT INTO transfers (source_branch_id, destination_branch_id, requested_by, status, notes)
     VALUES (?, ?, ?, 'pending', ?)`,
    [source_branch_id, destination_branch_id, requested_by, notes ?? null],
  );
  return result.insertId;
};

const createTransferItem = async (conn, { transfer_id, batch_id, quantity, requires_cold_chain = 0 }) => {
  try {
    const [result] = await conn.execute(
      `INSERT INTO transfer_items (transfer_id, batch_id, quantity, requires_cold_chain)
       VALUES (?, ?, ?, ?)`,
      [transfer_id, batch_id, quantity, requires_cold_chain ? 1 : 0],
    );
    return result.insertId;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [result] = await conn.execute(
        `INSERT INTO transfer_items (transfer_id, batch_id, quantity)
         VALUES (?, ?, ?)`,
        [transfer_id, batch_id, quantity],
      );
      return result.insertId;
    }
    throw err;
  }
};

const updateTransferApproval = async (conn, transferId, status, approvedBy) => {
  const [result] = await conn.execute(
    `UPDATE transfers
     SET status = ?, approved_by = ?, approved_at = NOW()
     WHERE transfer_id = ?`,
    [status, approvedBy, transferId],
  );
  return result.affectedRows;
};

const updateTransferStatus = async (conn, transferId, status, { completed = false } = {}) => {
  const sql = completed
    ? `UPDATE transfers SET status = ?, completed_at = NOW() WHERE transfer_id = ?`
    : `UPDATE transfers SET status = ? WHERE transfer_id = ?`;
  const [result] = await conn.execute(sql, [status, transferId]);
  return result.affectedRows;
};

const reserveInventoryTx = async (conn, branchId, batchId, qty) => {
  await conn.execute(
    `UPDATE inventory
     SET reserved_quantity = reserved_quantity + ?
     WHERE branch_id = ? AND batch_id = ?`,
    [qty, branchId, batchId],
  );
};

const releaseReservedInventoryTx = async (conn, branchId, batchId, qty) => {
  await conn.execute(
    `UPDATE inventory
     SET reserved_quantity = GREATEST(0, reserved_quantity - ?)
     WHERE branch_id = ? AND batch_id = ?`,
    [qty, branchId, batchId],
  );
};

const dispatchInventoryTx = async (conn, branchId, batchId, qty) => {
  await conn.execute(
    `UPDATE inventory
     SET quantity = quantity - ?, reserved_quantity = reserved_quantity - ?
     WHERE branch_id = ? AND batch_id = ?`,
    [qty, qty, branchId, batchId],
  );
};

module.exports = {
  findAll,
  findById,
  findItemsByTransferId,
  lockTransferForUpdate,
  lockTransferItemsForUpdate,
  lockSourceInventoryForTransfer,
  findActiveFridgeLocationTx,
  hasBatchInFridgeTx,
  createTransfer,
  createTransferItem,
  updateTransferApproval,
  updateTransferStatus,
  reserveInventoryTx,
  releaseReservedInventoryTx,
  dispatchInventoryTx,
};
