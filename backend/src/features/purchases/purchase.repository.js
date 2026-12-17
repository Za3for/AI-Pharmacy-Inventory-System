const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");

const findAll = async ({ branchId = null, supplierId = null, status = null } = {}) => {
  let sql = `
    SELECT
      p.purchase_id,
      p.branch_id,
      br.branch_name,
      p.supplier_id,
      s.supplier_name,
      p.requested_by,
      req_u.full_name AS requested_by_name,
      p.approved_by,
      app_u.full_name AS approved_by_name,
      p.status,
      p.total_amount,
      p.notes,
      p.created_at,
      p.approved_at,
      COALESCE(
        (SELECT SUM(pi.quantity) FROM purchase_items pi WHERE pi.purchase_id = p.purchase_id),
        0
      ) AS total_quantity,
      COALESCE(
        (SELECT m.medicine_name
         FROM purchase_items pi
         INNER JOIN medicines m ON pi.medicine_id = m.medicine_id
         WHERE pi.purchase_id = p.purchase_id
         ORDER BY pi.purchase_item_id ASC
         LIMIT 1),
        CONCAT('Purchase #', p.purchase_id)
      ) AS medicine_name
    FROM purchases p
    INNER JOIN branches br ON p.branch_id = br.branch_id
    INNER JOIN suppliers s ON p.supplier_id = s.supplier_id
    INNER JOIN users req_u ON p.requested_by = req_u.user_id
    LEFT JOIN users app_u ON p.approved_by = app_u.user_id
  `;
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`p.branch_id = ?`);
    params.push(branchId);
  }
  if (supplierId) {
    conditions.push(`p.supplier_id = ?`);
    params.push(supplierId);
  }
  if (status) {
    conditions.push(`p.status = ?`);
    params.push(status);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY p.purchase_id DESC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findById = async (purchaseId, executor = pool) => {
  const [rows] = await executor.execute(
    `SELECT
       p.purchase_id,
       p.branch_id,
       br.branch_name,
       p.supplier_id,
       s.supplier_name,
       p.requested_by,
       req_u.full_name AS requested_by_name,
       p.approved_by,
       app_u.full_name AS approved_by_name,
       p.status,
       p.total_amount,
       p.notes,
       p.created_at,
       p.approved_at
     FROM purchases p
     INNER JOIN branches br ON p.branch_id = br.branch_id
     INNER JOIN suppliers s ON p.supplier_id = s.supplier_id
     INNER JOIN users req_u ON p.requested_by = req_u.user_id
     LEFT JOIN users app_u ON p.approved_by = app_u.user_id
     WHERE p.purchase_id = ?
     LIMIT 1`,
    [purchaseId],
  );
  return rows[0] || null;
};

const findItemsByPurchaseId = async (purchaseId, executor = pool) => {
  const [rows] = await executor.execute(
    `SELECT
       pi.purchase_item_id,
       pi.purchase_id,
       pi.medicine_id,
       m.medicine_name,
       m.unit,
       pi.quantity,
       pi.received_quantity,
       pi.unit_cost,
       pi.public_price,
       pi.discount_percent,
       pi.bonus_quantity,
       pi.net_unit_cost
     FROM purchase_items pi
     INNER JOIN medicines m ON pi.medicine_id = m.medicine_id
     WHERE pi.purchase_id = ?
     ORDER BY pi.purchase_item_id ASC`,
    [purchaseId],
  );
  return rows;
};

const lockPurchaseForUpdate = async (conn, purchaseId) => {
  const [rows] = await conn.execute(
    `SELECT purchase_id, branch_id, supplier_id, requested_by, approved_by, status, total_amount
     FROM purchases
     WHERE purchase_id = ?
     FOR UPDATE`,
    [purchaseId],
  );
  return rows[0] || null;
};

const lockPurchaseItemsForUpdate = async (conn, purchaseId) => {
  const [rows] = await conn.execute(
    `SELECT purchase_item_id, purchase_id, medicine_id, quantity, received_quantity, unit_cost,
            public_price, discount_percent, bonus_quantity, net_unit_cost
     FROM purchase_items
     WHERE purchase_id = ?
     FOR UPDATE`,
    [purchaseId],
  );
  return rows;
};

const createPurchase = async (conn, { branch_id, supplier_id, requested_by, total_amount, notes }) => {
  const [result] = await conn.execute(
    `INSERT INTO purchases (branch_id, supplier_id, requested_by, status, total_amount, notes)
     VALUES (?, ?, ?, 'pending', ?, ?)`,
    [branch_id, supplier_id, requested_by, total_amount, notes ?? null],
  );
  return result.insertId;
};

const createPurchaseItem = async (
  conn,
  {
    purchase_id,
    medicine_id,
    quantity,
    unit_cost,
    public_price = null,
    discount_percent = 0,
    bonus_quantity = 0,
    net_unit_cost = null,
  },
) => {
  const [result] = await conn.execute(
    `INSERT INTO purchase_items (
       purchase_id, medicine_id, quantity, received_quantity, unit_cost,
       public_price, discount_percent, bonus_quantity, net_unit_cost
     )
     VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)`,
    [
      purchase_id,
      medicine_id,
      quantity,
      unit_cost,
      public_price ?? null,
      Number(discount_percent || 0),
      Number(bonus_quantity || 0),
      net_unit_cost ?? unit_cost,
    ],
  );
  return result.insertId;
};

const updatePurchaseApproval = async (conn, purchaseId, status, approvedBy) => {
  const [result] = await conn.execute(
    `UPDATE purchases
     SET status = ?, approved_by = ?, approved_at = NOW()
     WHERE purchase_id = ?`,
    [status, approvedBy, purchaseId],
  );
  return result.affectedRows;
};

const updatePurchaseStatus = async (conn, purchaseId, status) => {
  const [result] = await conn.execute(
    `UPDATE purchases SET status = ? WHERE purchase_id = ?`,
    [status, purchaseId],
  );
  return result.affectedRows;
};

const incrementPurchaseItemReceived = async (conn, purchaseItemId, delta) => {
  const [result] = await conn.execute(
    `UPDATE purchase_items
     SET received_quantity = received_quantity + ?
     WHERE purchase_item_id = ?`,
    [delta, purchaseItemId],
  );
  return result.affectedRows;
};

const findOrCreateBatchTx = async (
  conn,
  { medicine_id, batch_number, expiry_date, purchase_price, selling_price },
) => {
  const [existing] = await conn.execute(
    `SELECT batch_id, DATE_FORMAT(expiry_date, '%Y-%m-%d') AS expiry_date
     FROM batches
     WHERE medicine_id = ? AND batch_number = ?
     LIMIT 1`,
    [medicine_id, batch_number],
  );
  if (existing.length > 0) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const existingExpiry = String(existing[0].expiry_date || "").slice(0, 10);
    if (existingExpiry && existingExpiry <= todayIso) {
      throw new AppError(
        `Batch ${batch_number} is already expired (${existingExpiry}) and cannot receive stock.`,
        400,
      );
    }
    const requestedExpiry = String(expiry_date || "").slice(0, 10);
    if (existingExpiry && requestedExpiry && existingExpiry !== requestedExpiry) {
      throw new AppError(
        `Batch ${batch_number} already exists with expiry_date ${existingExpiry}.`,
        409,
      );
    }
    return existing[0].batch_id;
  }

  const [inserted] = await conn.execute(
    `INSERT INTO batches (medicine_id, batch_number, expiry_date, purchase_price, selling_price)
     VALUES (?, ?, ?, ?, ?)`,
    [medicine_id, batch_number, expiry_date, purchase_price, selling_price],
  );
  return inserted.insertId;
};

const findSupplierReturns = async ({ branchId, supplierId, limit = 100 } = {}) => {
  const conditions = [];
  const params = [];

  if (branchId) {
    conditions.push(`sr.branch_id = ?`);
    params.push(branchId);
  }
  if (supplierId) {
    conditions.push(`sr.supplier_id = ?`);
    params.push(supplierId);
  }

  let sql = `
    SELECT
      sr.return_id,
      sr.branch_id,
      br.branch_name,
      sr.supplier_id,
      sup.supplier_name,
      sr.purchase_id,
      sr.status,
      sr.reason,
      sr.total_amount,
      sr.notes,
      sr.performed_by,
      u.full_name AS performed_by_name,
      sr.created_at
    FROM supplier_returns sr
    INNER JOIN branches br ON br.branch_id = sr.branch_id
    INNER JOIN suppliers sup ON sup.supplier_id = sr.supplier_id
    LEFT JOIN users u ON u.user_id = sr.performed_by
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY sr.return_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [returns] = await pool.execute(sql, params);
  if (returns.length === 0) return [];

  const returnIds = returns.map((r) => r.return_id);
  const placeholders = returnIds.map(() => "?").join(",");
  const [items] = await pool.execute(
    `SELECT
       sri.return_item_id,
       sri.return_id,
       sri.batch_id,
       b.batch_number,
       b.expiry_date,
       m.medicine_id,
       m.medicine_name,
       sri.quantity,
       sri.unit_cost,
       sri.line_total,
       sri.movement_id
     FROM supplier_return_items sri
     INNER JOIN batches b ON b.batch_id = sri.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE sri.return_id IN (${placeholders})
     ORDER BY sri.return_item_id ASC`,
    returnIds,
  );

  const itemsByReturn = new Map();
  for (const item of items) {
    const key = Number(item.return_id);
    if (!itemsByReturn.has(key)) itemsByReturn.set(key, []);
    itemsByReturn.get(key).push({
      ...item,
      quantity: Number(item.quantity),
      unit_cost: Number(item.unit_cost),
      line_total: Number(item.line_total),
    });
  }

  return returns.map((r) => ({
    ...r,
    total_amount: Number(r.total_amount),
    items: itemsByReturn.get(Number(r.return_id)) || [],
  }));
};

const insertSupplierReturn = async (
  conn,
  { branch_id, supplier_id, purchase_id, reason, total_amount, notes, performed_by },
) => {
  const [result] = await conn.execute(
    `INSERT INTO supplier_returns
       (branch_id, supplier_id, purchase_id, status, reason, total_amount, notes, performed_by)
     VALUES (?, ?, ?, 'completed', ?, ?, ?, ?)`,
    [branch_id, supplier_id, purchase_id ?? null, reason, total_amount, notes ?? null, performed_by],
  );
  return result.insertId;
};

const insertSupplierReturnItem = async (
  conn,
  { return_id, batch_id, quantity, unit_cost, line_total, movement_id },
) => {
  const [result] = await conn.execute(
    `INSERT INTO supplier_return_items
       (return_id, batch_id, quantity, unit_cost, line_total, movement_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [return_id, batch_id, quantity, unit_cost, line_total, movement_id ?? null],
  );
  return result.insertId;
};

module.exports = {
  findAll,
  findById,
  findItemsByPurchaseId,
  lockPurchaseForUpdate,
  lockPurchaseItemsForUpdate,
  createPurchase,
  createPurchaseItem,
  updatePurchaseApproval,
  updatePurchaseStatus,
  incrementPurchaseItemReceived,
  findOrCreateBatchTx,
  findSupplierReturns,
  insertSupplierReturn,
  insertSupplierReturnItem,
};
