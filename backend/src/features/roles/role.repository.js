const pool = require("../../config/db");

const findAll = async () => {
  const [rows] = await pool.execute(
    `SELECT
       r.role_id,
       r.role_name,
       r.description,
       COUNT(u.user_id) AS user_count
     FROM roles r
     LEFT JOIN users u ON u.role_id = r.role_id
     GROUP BY r.role_id
     ORDER BY r.role_id ASC`,
  );
  return rows;
};

const findById = async (roleId) => {
  const [rows] = await pool.execute(
    `SELECT
       r.role_id,
       r.role_name,
       r.description,
       COUNT(u.user_id) AS user_count
     FROM roles r
     LEFT JOIN users u ON u.role_id = r.role_id
     WHERE r.role_id = ?
     GROUP BY r.role_id
     LIMIT 1`,
    [roleId],
  );
  return rows[0] || null;
};

const findByName = async (roleName) => {
  const [rows] = await pool.execute(
    `SELECT role_id, role_name, description
     FROM roles
     WHERE role_name = ?
     LIMIT 1`,
    [roleName],
  );
  return rows[0] || null;
};

const createRole = async ({ role_name, description }) => {
  const [result] = await pool.execute(
    `INSERT INTO roles (role_name, description) VALUES (?, ?)`,
    [role_name, description ?? null],
  );
  return result.insertId;
};

const updateRole = async (roleId, fields) => {
  const allowed = ["role_name", "description"];
  const setClauses = [];
  const params = [];

  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      setClauses.push(`${key} = ?`);
      params.push(fields[key]);
    }
  }

  if (setClauses.length === 0) {
    return 0;
  }

  params.push(roleId);
  const [result] = await pool.execute(
    `UPDATE roles SET ${setClauses.join(", ")} WHERE role_id = ?`,
    params,
  );
  return result.affectedRows;
};

module.exports = {
  findAll,
  findById,
  findByName,
  createRole,
  updateRole,
};
