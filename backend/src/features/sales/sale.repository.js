const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");

const findSales = async ({
  branchId = null,
  type = null,
  from = null,
  to = null,
  limit = 100,
} = {}) => {
  let sql = `
    SELECT
      sm.movement_id,
      sm.branch_id,
      br.branch_name,
      sm.batch_id,
      b.batch_number,
      b.expiry_date,
      b.selling_price,
      m.medicine_id,
      m.medicine_name,
      m.unit,
      sm.movement_type,
      sm.quantity,
      ROUND(sm.quantity * b.selling_price, 2) AS line_total,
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

  const conditions = [
    type ? `sm.movement_type = ?` : `sm.movement_type IN ('sale', 'return')`,
  ];
  const params = type ? [type] : [];

  if (branchId) {
    conditions.push(`sm.branch_id = ?`);
    params.push(branchId);
  }
  if (from) {
    conditions.push(`DATE(sm.created_at) >= ?`);
    params.push(from);
  }
  if (to) {
    conditions.push(`DATE(sm.created_at) <= ?`);
    params.push(to);
  }

  sql += ` WHERE ${conditions.join(" AND ")} ORDER BY sm.movement_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const lockBatchInventoryForSale = async (conn, branchId, batchId) => {
  const [rows] = await conn.execute(
    `SELECT
       i.inventory_id,
       i.branch_id,
       i.batch_id,
       i.quantity,
       i.reserved_quantity,
       COALESCE((
         SELECT SUM(ils.quantity)
         FROM inventory_location_stock ils
         INNER JOIN branch_locations bl ON bl.location_id = ils.location_id
         WHERE ils.branch_id = i.branch_id AND ils.batch_id = i.batch_id AND bl.is_sellable = 0
       ), 0) AS quarantined_quantity,
       GREATEST(0, i.quantity - i.reserved_quantity - COALESCE((
         SELECT SUM(ils.quantity)
         FROM inventory_location_stock ils
         INNER JOIN branch_locations bl ON bl.location_id = ils.location_id
         WHERE ils.branch_id = i.branch_id AND ils.batch_id = i.batch_id AND bl.is_sellable = 0
       ), 0)) AS available_quantity,
       b.medicine_id,
       b.batch_number,
       b.expiry_date,
       b.removal_date,
       b.selling_price,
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

const lockFefoBatchesForMedicine = async (conn, branchId, medicineId) => {
  const [rows] = await conn.execute(
    `SELECT
       i.inventory_id,
       i.branch_id,
       i.batch_id,
       i.quantity,
       i.reserved_quantity,
       GREATEST(0, i.quantity - i.reserved_quantity - COALESCE((
         SELECT SUM(ils.quantity)
         FROM inventory_location_stock ils
         INNER JOIN branch_locations bl ON bl.location_id = ils.location_id
         WHERE ils.branch_id = i.branch_id AND ils.batch_id = i.batch_id AND bl.is_sellable = 0
       ), 0)) AS available_quantity,
       b.medicine_id,
       b.batch_number,
       b.expiry_date,
       b.selling_price
     FROM inventory i
     INNER JOIN batches b ON i.batch_id = b.batch_id
     INNER JOIN medicines m ON m.medicine_id = b.medicine_id
     WHERE i.branch_id = ?
       AND b.medicine_id = ?
       AND b.expiry_date > CURDATE()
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
       AND GREATEST(0, i.quantity - i.reserved_quantity - COALESCE((
         SELECT SUM(ils.quantity)
         FROM inventory_location_stock ils
         INNER JOIN branch_locations bl ON bl.location_id = ils.location_id
         WHERE ils.branch_id = i.branch_id AND ils.batch_id = i.batch_id AND bl.is_sellable = 0
       ), 0)) > 0
     ORDER BY b.expiry_date ASC, b.batch_id ASC
     FOR UPDATE`,
    [branchId, medicineId],
  );
  return rows;
};

const deductInventoryQuantity = async (conn, inventoryId, qty) => {
  await conn.execute(
    `UPDATE inventory SET quantity = quantity - ? WHERE inventory_id = ?`,
    [qty, inventoryId],
  );
};

const createSaleInvoice = async (
  conn,
  {
    branch_id,
    sold_by,
    total_amount,
    notes,
    idempotency_key = null,
    payment_method = "cash",
    cash_amount = 0,
    card_amount = 0,
    insurance_copay = 0,
    insurance_claim = 0,
    sales_channel = "POS_DIRECT",
  },
) => {
  try {
    const [result] = await conn.execute(
      `INSERT INTO sales (
         branch_id, sold_by, total_amount, notes,
         idempotency_key, payment_method, cash_amount, card_amount,
         insurance_copay, insurance_claim, sales_channel
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        branch_id,
        sold_by,
        total_amount,
        notes ?? null,
        idempotency_key ?? null,
        payment_method || "cash",
        Number(cash_amount || 0),
        Number(card_amount || 0),
        Number(insurance_copay || 0),
        Number(insurance_claim || 0),
        sales_channel || "POS_DIRECT",
      ],
    );
    return result.insertId;
  } catch (error) {
    if (error.code === "ER_NO_SUCH_TABLE") {
      return null;
    }
    if (error.code === "ER_BAD_FIELD_ERROR") {
      const [fallback] = await conn.execute(
        `INSERT INTO sales (branch_id, sold_by, total_amount, notes)
         VALUES (?, ?, ?, ?)`,
        [branch_id, sold_by, total_amount, notes ?? null],
      );
      return fallback.insertId;
    }
    throw error;
  }
};

const createSaleItem = async (
  conn,
  { sale_id, batch_id, quantity, unit_price, line_total },
) => {
  if (!sale_id) return null;
  const [result] = await conn.execute(
    `INSERT INTO sale_items (sale_id, batch_id, quantity, unit_price, line_total)
     VALUES (?, ?, ?, ?, ?)`,
    [sale_id, batch_id, quantity, unit_price, line_total],
  );
  return result.insertId;
};

const updateMovementReferenceId = async (conn, movementIds, referenceId) => {
  if (!referenceId || !movementIds.length) return;
  const placeholders = movementIds.map(() => "?").join(", ");
  await conn.execute(
    `UPDATE stock_movements SET reference_id = ? WHERE movement_id IN (${placeholders})`,
    [referenceId, ...movementIds],
  );
};

const updateSaleInvoiceTotal = async (conn, saleId, totalAmount, paymentSplit = null) => {
  if (!saleId) return;
  if (paymentSplit) {
    try {
      await conn.execute(
        `UPDATE sales
         SET total_amount = ?,
             cash_amount = ?,
             card_amount = ?,
             insurance_copay = ?,
             insurance_claim = ?
         WHERE sale_id = ?`,
        [
          totalAmount,
          Number(paymentSplit.cash_amount || 0),
          Number(paymentSplit.card_amount || 0),
          Number(paymentSplit.insurance_copay || 0),
          Number(paymentSplit.insurance_claim || 0),
          saleId,
        ],
      );
      return;
    } catch (error) {
      if (error.code !== "ER_BAD_FIELD_ERROR") throw error;
    }
  }
  await conn.execute(`UPDATE sales SET total_amount = ? WHERE sale_id = ?`, [
    totalAmount,
    saleId,
  ]);
};

const insertLostSale = async ({
  branch_id,
  medicine_id = null,
  medicine_name = null,
  requested_quantity = 1,
  notes = null,
  recorded_by = null,
}) => {
  const [result] = await pool.execute(
    `INSERT INTO lost_sales_log (
       branch_id, medicine_id, medicine_name, requested_quantity, notes, recorded_by
     )
     VALUES (?, ?, ?, ?, ?, ?)`,
    [branch_id, medicine_id ?? null, medicine_name ?? null, requested_quantity, notes ?? null, recorded_by ?? null],
  );
  return result.insertId;
};

const findLostSales = async ({ branchId = null, days = 30, limit = 100 } = {}) => {
  const conditions = [`l.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)`];
  const params = [Number(days)];
  if (branchId) {
    conditions.push(`l.branch_id = ?`);
    params.push(branchId);
  }
  params.push(Number(limit));

  const [rows] = await pool.execute(
    `SELECT
       l.lost_sale_id,
       l.branch_id,
       br.branch_name,
       l.medicine_id,
       COALESCE(m.medicine_name, l.medicine_name) AS medicine_name,
       l.requested_quantity,
       l.notes,
       l.recorded_by,
       u.full_name AS recorded_by_name,
       l.created_at
     FROM lost_sales_log l
     INNER JOIN branches br ON br.branch_id = l.branch_id
     LEFT JOIN medicines m ON m.medicine_id = l.medicine_id
     LEFT JOIN users u ON u.user_id = l.recorded_by
     WHERE ${conditions.join(" AND ")}
     ORDER BY l.lost_sale_id DESC
     LIMIT ?`,
    params,
  );

  return rows.map((r) => ({
    ...r,
    requested_quantity: Number(r.requested_quantity || 0),
  }));
};

const findIdempotentSale = async (idempotencyKey, branchId, executor = pool, { forUpdate = false } = {}) => {
  if (!idempotencyKey) return null;
  try {
    const lockClause = forUpdate ? " FOR UPDATE" : "";
    const [rows] = await executor.execute(
      `SELECT idempotency_key, branch_id, sale_id, response_json
       FROM sale_idempotency_keys
       WHERE idempotency_key = ? AND branch_id = ?
       LIMIT 1${lockClause}`,
      [idempotencyKey, branchId],
    );
    if (!rows[0]) return null;
    const raw = rows[0].response_json;
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) {
      throw new AppError(
        "POS idempotency store (sale_idempotency_keys) is not initialized. Apply migration 012 before accepting idempotent sales.",
        503,
      );
    }
    throw err;
  }
};

const reserveIdempotentSaleTx = async (conn, { idempotency_key, branch_id, created_by }) => {
  if (!idempotency_key) return { alreadyExists: false, existing: null };
  try {
    await conn.execute(
      `INSERT INTO sale_idempotency_keys (branch_id, idempotency_key, sale_id, response_json, created_by)
       VALUES (?, ?, NULL, '{}', ?)`,
      [branch_id, idempotency_key, created_by ?? null],
    );
    return { alreadyExists: false, existing: null };
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) {
      throw new AppError(
        "POS idempotency store (sale_idempotency_keys) is not initialized. Apply migration 012 before accepting idempotent sales.",
        503,
      );
    }
    if (err?.code === "ER_DUP_ENTRY" || err?.errno === 1062) {
      const existing = await findIdempotentSale(idempotency_key, branch_id, conn, { forUpdate: true });
      return { alreadyExists: true, existing };
    }
    throw err;
  }
};

const saveIdempotentSaleTx = async (conn, { idempotency_key, branch_id, sale_id, response, created_by }) => {
  if (!idempotency_key) return;
  try {
    await conn.execute(
      `INSERT INTO sale_idempotency_keys (branch_id, idempotency_key, sale_id, response_json, created_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE sale_id = VALUES(sale_id), response_json = VALUES(response_json)`,
      [branch_id, idempotency_key, sale_id ?? null, JSON.stringify(response), created_by ?? null],
    );
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) return;
    throw err;
  }
};

module.exports = {
  findSales,
  lockBatchInventoryForSale,
  lockFefoBatchesForMedicine,
  deductInventoryQuantity,
  createSaleInvoice,
  createSaleItem,
  updateMovementReferenceId,
  updateSaleInvoiceTotal,
  insertLostSale,
  findLostSales,
  findIdempotentSale,
  reserveIdempotentSaleTx,
  saveIdempotentSaleTx,
};
