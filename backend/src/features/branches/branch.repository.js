const pool = require("../../config/db");

/**
 * Returns all branches with assigned user counts, optionally filtered by is_active.
 * @param {boolean|null} [isActive=null]
 */
const findAll = async (isActive = null) => {
  let sql = `
    SELECT
      b.branch_id,
      b.branch_name,
      b.branch_code,
      b.address,
      b.phone,
      b.is_active,
      b.created_at,
      COUNT(u.user_id) AS user_count
    FROM branches b
    LEFT JOIN users u ON u.branch_id = b.branch_id
  `;
  const params = [];

  if (typeof isActive === "boolean") {
    sql += ` WHERE b.is_active = ?`;
    params.push(isActive ? 1 : 0);
  }

  sql += ` GROUP BY b.branch_id ORDER BY b.branch_id ASC`;

  const [rows] = await pool.execute(sql, params);
  return rows;
};

/**
 * Finds a branch by ID including assigned user count.
 * @param {number} branchId
 */
const findById = async (branchId) => {
  const [rows] = await pool.execute(
    `SELECT
       b.branch_id,
       b.branch_name,
       b.branch_code,
       b.address,
       b.phone,
       b.is_active,
       b.created_at,
       COUNT(u.user_id) AS user_count
     FROM branches b
     LEFT JOIN users u ON u.branch_id = b.branch_id
     WHERE b.branch_id = ?
     GROUP BY b.branch_id
     LIMIT 1`,
    [branchId],
  );

  return rows[0] || null;
};

/**
 * Finds a branch by its unique branch_code.
 * @param {string} branchCode
 */
const findByCode = async (branchCode) => {
  const [rows] = await pool.execute(
    `SELECT branch_id, branch_name, branch_code, is_active
     FROM branches
     WHERE branch_code = ?
     LIMIT 1`,
    [branchCode],
  );

  return rows[0] || null;
};

/**
 * Inserts a new active branch.
 */
const createBranch = async ({ branch_name, branch_code, address, phone }) => {
  const [result] = await pool.execute(
    `INSERT INTO branches (branch_name, branch_code, address, phone, is_active)
     VALUES (?, ?, ?, ?, TRUE)`,
    [branch_name, branch_code, address ?? null, phone ?? null],
  );

  return result.insertId;
};

/**
 * Updates branch metadata fields.
 */
const updateBranch = async (branchId, fields) => {
  const allowed = ["branch_name", "branch_code", "address", "phone"];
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

  params.push(branchId);
  const [result] = await pool.execute(
    `UPDATE branches SET ${setClauses.join(", ")} WHERE branch_id = ?`,
    params,
  );

  return result.affectedRows;
};

/**
 * Updates branch active status.
 */
const updateBranchStatus = async (branchId, isActive) => {
  const [result] = await pool.execute(
    `UPDATE branches SET is_active = ? WHERE branch_id = ?`,
    [isActive ? 1 : 0, branchId],
  );

  return result.affectedRows;
};

/**
 * Checks database connectivity for readiness/availability probes.
 */
const pingDatabase = async () => {
  await pool.query("SELECT 1 AS ok");
  return true;
};

module.exports = {
  findAll,
  findById,
  findByCode,
  createBranch,
  updateBranch,
  updateBranchStatus,
  pingDatabase,
};
