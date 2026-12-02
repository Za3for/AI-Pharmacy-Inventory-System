const pool = require("../../config/db");

const findAll = async ({ search = null, isActive = null } = {}) => {
  let sql = `
    SELECT supplier_id, supplier_name, contact_person, phone, email, address, is_active, created_at
    FROM suppliers
  `;
  const conditions = [];
  const params = [];

  if (search) {
    conditions.push(`(supplier_name LIKE ? OR contact_person LIKE ? OR email LIKE ?)`);
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (typeof isActive === "boolean") {
    conditions.push(`is_active = ?`);
    params.push(isActive ? 1 : 0);
  }
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }
  sql += ` ORDER BY supplier_name ASC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findById = async (supplierId) => {
  const [rows] = await pool.execute(
    `SELECT supplier_id, supplier_name, contact_person, phone, email, address, is_active, created_at
     FROM suppliers
     WHERE supplier_id = ?
     LIMIT 1`,
    [supplierId],
  );
  return rows[0] || null;
};

const createSupplier = async (data) => {
  const [result] = await pool.execute(
    `INSERT INTO suppliers (supplier_name, contact_person, phone, email, address, is_active)
     VALUES (?, ?, ?, ?, ?, TRUE)`,
    [
      data.supplier_name,
      data.contact_person ?? null,
      data.phone ?? null,
      data.email ?? null,
      data.address ?? null,
    ],
  );
  return result.insertId;
};

const updateSupplier = async (supplierId, fields) => {
  const allowed = ["supplier_name", "contact_person", "phone", "email", "address", "is_active"];
  const setClauses = [];
  const params = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      setClauses.push(`${key} = ?`);
      params.push(key === "is_active" ? (fields[key] ? 1 : 0) : fields[key]);
    }
  }
  if (setClauses.length === 0) return 0;

  params.push(supplierId);
  const [result] = await pool.execute(
    `UPDATE suppliers SET ${setClauses.join(", ")} WHERE supplier_id = ?`,
    params,
  );
  return result.affectedRows;
};

module.exports = {
  findAll,
  findById,
  createSupplier,
  updateSupplier,
};
