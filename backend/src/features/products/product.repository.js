const pool = require("../../config/db");

// --- Categories ---

const findAllCategories = async () => {
  const [rows] = await pool.execute(
    `SELECT c.category_id, c.category_name, c.description, COUNT(m.medicine_id) AS medicine_count
     FROM categories c
     LEFT JOIN medicines m ON m.category_id = c.category_id
     GROUP BY c.category_id
     ORDER BY c.category_name ASC`,
  );
  return rows;
};

const findCategoryById = async (categoryId) => {
  const [rows] = await pool.execute(
    `SELECT category_id, category_name, description
     FROM categories
     WHERE category_id = ?
     LIMIT 1`,
    [categoryId],
  );
  return rows[0] || null;
};

const findCategoryByName = async (categoryName) => {
  const [rows] = await pool.execute(
    `SELECT category_id, category_name
     FROM categories
     WHERE category_name = ?
     LIMIT 1`,
    [categoryName],
  );
  return rows[0] || null;
};

const createCategory = async ({ category_name, description }) => {
  const [result] = await pool.execute(
    `INSERT INTO categories (category_name, description) VALUES (?, ?)`,
    [category_name, description ?? null],
  );
  return result.insertId;
};

const updateCategory = async (categoryId, fields) => {
  const allowed = ["category_name", "description"];
  const setClauses = [];
  const params = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      setClauses.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }
  if (setClauses.length === 0) return 0;

  params.push(categoryId);
  const [result] = await pool.execute(
    `UPDATE categories SET ${setClauses.join(", ")} WHERE category_id = ?`,
    params,
  );
  return result.affectedRows;
};

// --- Medicines ---

const buildMedicineWhere = ({ search = null, categoryId = null, categoryName = null, barcode = null, isActive = null } = {}) => {
  const conditions = [];
  const params = [];

  if (barcode) {
    conditions.push(`m.barcode = ?`);
    params.push(barcode);
  }
  if (search) {
    conditions.push(`(m.medicine_name LIKE ? OR m.generic_name LIKE ? OR m.barcode LIKE ?)`);
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (categoryId) {
    conditions.push(`m.category_id = ?`);
    params.push(categoryId);
  }
  if (categoryName) {
    conditions.push(`c.category_name = ?`);
    params.push(categoryName);
  }
  if (typeof isActive === "boolean") {
    conditions.push(`m.is_active = ?`);
    params.push(isActive ? 1 : 0);
  }

  return {
    whereSql: conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "",
    params,
  };
};

const countMedicines = async (filters = {}) => {
  const { whereSql, params } = buildMedicineWhere(filters);
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM medicines m
     LEFT JOIN categories c ON m.category_id = c.category_id
     ${whereSql}`,
    params,
  );
  return Number(rows?.[0]?.total || 0);
};

const findAllMedicines = async ({
  search = null,
  categoryId = null,
  categoryName = null,
  barcode = null,
  isActive = null,
  page = 1,
  limit = 100,
} = {}) => {
  const { whereSql, params } = buildMedicineWhere({
    search,
    categoryId,
    categoryName,
    barcode,
    isActive,
  });
  const safeLimit = Math.max(1, Math.min(500, Math.trunc(Number(limit) || 100)));
  const safePage = Math.max(1, Math.trunc(Number(page) || 1));
  const safeOffset = (safePage - 1) * safeLimit;

  const sql = `
    SELECT
      m.medicine_id,
      m.category_id,
      c.category_name,
      m.medicine_name,
      m.generic_name,
      m.barcode,
      m.manufacturer,
      m.unit,
      m.minimum_stock,
      m.removal_days_before_expiry,
      m.is_active,
      m.created_at
    FROM medicines m
    LEFT JOIN categories c ON m.category_id = c.category_id
    ${whereSql}
    ORDER BY m.medicine_name ASC
    LIMIT ${safeLimit} OFFSET ${safeOffset}
  `;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findMedicineFullByBarcode = async (barcode) => {
  const [rows] = await pool.execute(
    `SELECT
       m.medicine_id,
       m.category_id,
       c.category_name,
       m.medicine_name,
       m.generic_name,
       m.barcode,
       m.manufacturer,
       m.unit,
       m.minimum_stock,
       m.removal_days_before_expiry,
       m.is_active
     FROM medicines m
     LEFT JOIN categories c ON m.category_id = c.category_id
     WHERE m.barcode = ?
     LIMIT 1`,
    [barcode],
  );
  return rows[0] || null;
};

const findMedicineById = async (medicineId) => {
  const [rows] = await pool.execute(
    `SELECT
       m.medicine_id,
       m.category_id,
       c.category_name,
       m.medicine_name,
       m.generic_name,
       m.barcode,
       m.manufacturer,
       m.unit,
       m.minimum_stock,
       m.removal_days_before_expiry,
       m.is_active,
       m.created_at
     FROM medicines m
     LEFT JOIN categories c ON m.category_id = c.category_id
     WHERE m.medicine_id = ?
     LIMIT 1`,
    [medicineId],
  );
  return rows[0] || null;
};

const findMedicineByBarcode = async (barcode) => {
  const [rows] = await pool.execute(
    `SELECT medicine_id, barcode FROM medicines WHERE barcode = ? LIMIT 1`,
    [barcode],
  );
  return rows[0] || null;
};

const createMedicine = async (data) => {
  const [result] = await pool.execute(
    `INSERT INTO medicines
       (category_id, medicine_name, generic_name, barcode, manufacturer, unit, minimum_stock, removal_days_before_expiry, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
    [
      data.category_id ?? null,
      data.medicine_name,
      data.generic_name ?? null,
      data.barcode ?? null,
      data.manufacturer ?? null,
      data.unit || "piece",
      data.minimum_stock ?? 0,
      data.removal_days_before_expiry ?? 0,
    ],
  );
  return result.insertId;
};

const updateMedicine = async (medicineId, fields) => {
  const allowed = [
    "category_id",
    "medicine_name",
    "generic_name",
    "barcode",
    "manufacturer",
    "unit",
    "minimum_stock",
    "removal_days_before_expiry",
    "is_active",
  ];
  const setClauses = [];
  const params = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      setClauses.push(`${key} = ?`);
      params.push(
        key === "is_active" ? (fields[key] ? 1 : 0) : fields[key],
      );
    }
  }
  if (setClauses.length === 0) return 0;

  params.push(medicineId);
  const [result] = await pool.execute(
    `UPDATE medicines SET ${setClauses.join(", ")} WHERE medicine_id = ?`,
    params,
  );
  return result.affectedRows;
};

// --- Batches ---

const findAllBatches = async ({
  medicineId = null,
  expiringBefore = null,
  includeExpired = true,
} = {}) => {
  let sql = `
    SELECT
      b.batch_id,
      b.medicine_id,
      m.medicine_name,
      m.unit,
      b.batch_number,
      b.expiry_date,
      b.purchase_price,
      b.selling_price,
      b.created_at,
      (b.expiry_date <= CURDATE()) AS is_expired
    FROM batches b
    INNER JOIN medicines m ON b.medicine_id = m.medicine_id
  `;
  const conditions = [];
  const params = [];

  if (medicineId) {
    conditions.push(`b.medicine_id = ?`);
    params.push(medicineId);
  }
  if (expiringBefore) {
    conditions.push(`b.expiry_date <= ?`);
    params.push(expiringBefore);
  }
  if (!includeExpired) {
    conditions.push(`b.expiry_date > CURDATE()`);
  }

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY b.expiry_date ASC, b.batch_id ASC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findBatchById = async (batchId) => {
  const [rows] = await pool.execute(
    `SELECT
       b.batch_id,
       b.medicine_id,
       m.medicine_name,
       m.unit,
       b.batch_number,
       b.expiry_date,
       b.purchase_price,
       b.selling_price,
       b.created_at,
       (b.expiry_date <= CURDATE()) AS is_expired
     FROM batches b
     INNER JOIN medicines m ON b.medicine_id = m.medicine_id
     WHERE b.batch_id = ?
     LIMIT 1`,
    [batchId],
  );
  return rows[0] || null;
};

const findBatchByMedicineAndNumber = async (medicineId, batchNumber) => {
  const [rows] = await pool.execute(
    `SELECT batch_id, medicine_id, batch_number
     FROM batches
     WHERE medicine_id = ? AND batch_number = ?
     LIMIT 1`,
    [medicineId, batchNumber],
  );
  return rows[0] || null;
};

const createBatch = async (data) => {
  const [result] = await pool.execute(
    `INSERT INTO batches
       (medicine_id, batch_number, expiry_date, removal_date, purchase_price, selling_price)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      data.medicine_id,
      data.batch_number,
      data.expiry_date,
      data.removal_date ?? null,
      data.purchase_price ?? 0,
      data.selling_price ?? 0,
    ],
  );
  return result.insertId;
};

const updateBatch = async (batchId, fields) => {
  const allowed = ["expiry_date", "removal_date", "purchase_price", "selling_price"];
  const setClauses = [];
  const params = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      setClauses.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }
  if (setClauses.length === 0) return 0;

  params.push(batchId);
  const [result] = await pool.execute(
    `UPDATE batches SET ${setClauses.join(", ")} WHERE batch_id = ?`,
    params,
  );
  return result.affectedRows;
};

const findUoms = async ({ medicineId = null, barcode = null } = {}) => {
  const conditions = [];
  const params = [];
  if (medicineId) {
    conditions.push(`u.medicine_id = ?`);
    params.push(medicineId);
  }
  if (barcode) {
    conditions.push(`u.barcode = ?`);
    params.push(barcode);
  }
  let sql = `
    SELECT
      u.uom_id,
      u.medicine_id,
      m.medicine_name,
      m.unit AS base_unit,
      u.uom_name,
      u.conversion_factor,
      u.barcode,
      u.is_purchase_default,
      u.is_sale_default,
      u.is_active,
      u.created_at
    FROM medicine_uoms u
    INNER JOIN medicines m ON m.medicine_id = u.medicine_id
  `;
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY u.medicine_id ASC, u.conversion_factor ASC`;
  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findUomById = async (uomId) => {
  const [rows] = await pool.execute(
    `SELECT * FROM medicine_uoms WHERE uom_id = ? LIMIT 1`,
    [uomId],
  );
  return rows[0] || null;
};

const findUomByBarcode = async (barcode) => {
  const [rows] = await pool.execute(
    `SELECT uom_id, medicine_id, uom_name, conversion_factor, barcode
     FROM medicine_uoms
     WHERE barcode = ?
     LIMIT 1`,
    [barcode],
  );
  return rows[0] || null;
};

const clearUomDefaultTx = async (conn, medicineId, columnName) => {
  if (!["is_purchase_default", "is_sale_default"].includes(columnName)) return;
  await conn.execute(
    `UPDATE medicine_uoms SET ${columnName} = FALSE WHERE medicine_id = ?`,
    [medicineId],
  );
};

const createUomTx = async (
  conn,
  { medicine_id, uom_name, conversion_factor, barcode, is_purchase_default, is_sale_default },
) => {
  const [result] = await conn.execute(
    `INSERT INTO medicine_uoms
       (medicine_id, uom_name, conversion_factor, barcode, is_purchase_default, is_sale_default, is_active)
     VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
    [
      medicine_id,
      uom_name,
      conversion_factor,
      barcode ?? null,
      is_purchase_default ? 1 : 0,
      is_sale_default ? 1 : 0,
    ],
  );
  return result.insertId;
};

const deleteUom = async (uomId) => {
  const [result] = await pool.execute(`DELETE FROM medicine_uoms WHERE uom_id = ?`, [uomId]);
  return result.affectedRows;
};

/**
 * M6.2: Finds in-stock alternatives sharing the same active_ingredient (or generic_name fallback)
 * in the user's branch, plus nearby active branches stocking the exact requested medicine.
 */
const findMedicineAlternatives = async (medicineId, branchId = null) => {
  const [[target]] = await pool.execute(
    `SELECT medicine_id, medicine_name, generic_name, active_ingredient, category_id, unit
     FROM medicines
     WHERE medicine_id = ?
     LIMIT 1`,
    [medicineId],
  );
  if (!target) return null;

  const ingredient = (target.active_ingredient || target.generic_name || "").trim();
  let branchAlternatives = [];

  if (ingredient) {
    const branchFilter = branchId ? `AND i.branch_id = ?` : ``;
    const params = [medicineId, ingredient, ingredient];
    if (branchId) params.push(branchId);

    const [altRows] = await pool.execute(
      `SELECT
         m.medicine_id,
         m.medicine_name,
         COALESCE(m.active_ingredient, m.generic_name) AS active_ingredient,
         m.unit,
         i.branch_id,
         br.branch_name,
         SUM(GREATEST(0, i.quantity - i.reserved_quantity)) AS available_quantity,
         MIN(b.selling_price) AS selling_price,
         MIN(b.expiry_date) AS nearest_expiry
       FROM medicines m
       INNER JOIN batches b ON b.medicine_id = m.medicine_id AND b.expiry_date > CURDATE()
       INNER JOIN inventory i ON i.batch_id = b.batch_id
       INNER JOIN branches br ON br.branch_id = i.branch_id AND br.is_active = TRUE
       WHERE m.is_active = TRUE
         AND m.medicine_id <> ?
         AND (
           LOWER(TRIM(COALESCE(m.active_ingredient, ''))) = LOWER(?)
           OR LOWER(TRIM(COALESCE(m.generic_name, ''))) = LOWER(?)
         )
         ${branchFilter}
       GROUP BY m.medicine_id, m.medicine_name, active_ingredient, m.unit, i.branch_id, br.branch_name
       HAVING available_quantity > 0
       ORDER BY available_quantity DESC, selling_price ASC
       LIMIT 15`,
      params,
    );

    branchAlternatives = altRows.map((r) => ({
      medicine_id: r.medicine_id,
      medicine_name: r.medicine_name,
      active_ingredient: r.active_ingredient,
      unit: r.unit,
      branch_id: r.branch_id,
      branch_name: r.branch_name,
      available_quantity: Number(r.available_quantity || 0),
      selling_price: Number(r.selling_price || 0),
      nearest_expiry: r.nearest_expiry,
    }));
  }

  // Nearby active branches stocking the exact requested medicine
  const nearbyParams = [medicineId];
  const excludeSelf = branchId ? `AND i.branch_id <> ?` : ``;
  if (branchId) nearbyParams.push(branchId);

  const [nearbyRows] = await pool.execute(
    `SELECT
       br.branch_id,
       br.branch_name,
       SUM(GREATEST(0, i.quantity - i.reserved_quantity)) AS available_quantity,
       MIN(b.selling_price) AS selling_price
     FROM inventory i
     INNER JOIN batches b ON b.batch_id = i.batch_id AND b.expiry_date > CURDATE()
     INNER JOIN branches br ON br.branch_id = i.branch_id AND br.is_active = TRUE
     WHERE b.medicine_id = ?
       ${excludeSelf}
     GROUP BY br.branch_id, br.branch_name
     HAVING available_quantity > 0
     ORDER BY available_quantity DESC
     LIMIT 10`,
    nearbyParams,
  );

  const nearbyBranches = nearbyRows.map((r) => ({
    branch_id: r.branch_id,
    branch_name: r.branch_name,
    available_quantity: Number(r.available_quantity || 0),
    selling_price: Number(r.selling_price || 0),
  }));

  return {
    medicine_id: target.medicine_id,
    medicine_name: target.medicine_name,
    active_ingredient: ingredient || null,
    branchAlternatives,
    alternatives: branchAlternatives,
    nearbyBranches,
  };
};

module.exports = {
  findAllCategories,
  findCategoryById,
  findCategoryByName,
  createCategory,
  updateCategory,
  findAllMedicines,
  countMedicines,
  findMedicineById,
  findMedicineByBarcode,
  findMedicineFullByBarcode,
  createMedicine,
  updateMedicine,
  findAllBatches,
  findBatchById,
  findBatchByMedicineAndNumber,
  createBatch,
  updateBatch,
  findUoms,
  findUomById,
  findUomByBarcode,
  clearUomDefaultTx,
  createUomTx,
  deleteUom,
  findMedicineAlternatives,
};
