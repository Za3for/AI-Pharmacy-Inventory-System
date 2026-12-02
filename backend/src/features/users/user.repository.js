const pool = require("../../config/db");

/**
 * Finds a user by email including password hash and role name (used during authentication).
 * @param {string} email
 * @returns {Promise<object|null>}
 */
const findByEmail = async (email) => {
  const [rows] = await pool.execute(
    `SELECT
       u.user_id,
       u.branch_id,
       u.role_id,
       r.role_name,
       u.full_name,
       u.email,
       u.password_hash,
       u.account_status
     FROM users u
     LEFT JOIN roles r ON u.role_id = r.role_id
     WHERE u.email = ?
     LIMIT 1`,
    [email],
  );

  return rows[0] || null;
};

/**
 * Finds a user by ID without exposing password_hash.
 * @param {number} userId
 * @returns {Promise<object|null>}
 */
const findById = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT
       u.user_id,
       u.branch_id,
       u.role_id,
       r.role_name,
       u.full_name,
       u.email,
       u.account_status
     FROM users u
     LEFT JOIN roles r ON u.role_id = r.role_id
     WHERE u.user_id = ?
     LIMIT 1`,
    [userId],
  );

  return rows[0] || null;
};

/**
 * Inserts a new user with default 'pending' account status.
 * @param {{ branch_id: number, role_id: number, full_name: string, email: string, password_hash: string }} userData
 * @returns {Promise<number>} Inserted user_id.
 */
const createUser = async (userData) => {
  const { branch_id, role_id, full_name, email, password_hash } = userData;

  const [result] = await pool.execute(
    `INSERT INTO users
       (branch_id, role_id, full_name, email, password_hash, account_status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    [branch_id, role_id, full_name, email, password_hash],
  );

  return result.insertId;
};

/**
 * Finds a branch by ID.
 * @param {number} branchId
 * @returns {Promise<object|null>}
 */
const findBranchById = async (branchId) => {
  const [rows] = await pool.execute(
    `SELECT branch_id, branch_name, is_active
     FROM branches
     WHERE branch_id = ?
     LIMIT 1`,
    [branchId],
  );

  return rows[0] || null;
};

/**
 * Finds a role by ID.
 * @param {number} roleId
 * @returns {Promise<object|null>}
 */
const findRoleById = async (roleId) => {
  const [rows] = await pool.execute(
    `SELECT role_id, role_name
     FROM roles
     WHERE role_id = ?
     LIMIT 1`,
    [roleId],
  );

  return rows[0] || null;
};

/**
 * Returns all users, optionally filtered by account status.
 * @param {string|null} [accountStatus=null]
 * @returns {Promise<object[]>}
 */
const getAllUsers = async (accountStatus = null) => {
  let sql = `
    SELECT
      u.user_id,
      u.full_name,
      u.email,
      u.branch_id,
      b.branch_name,
      u.role_id,
      r.role_name,
      u.account_status,
      u.created_at
    FROM users u
    LEFT JOIN branches b ON u.branch_id = b.branch_id
    LEFT JOIN roles r ON u.role_id = r.role_id
  `;

  const params = [];

  if (accountStatus) {
    sql += ` WHERE u.account_status = ?`;
    params.push(accountStatus);
  }

  sql += ` ORDER BY u.user_id DESC`;

  const [rows] = await pool.execute(sql, params);

  return rows;
};

module.exports = {
  findByEmail,
  findById,
  createUser,
  findBranchById,
  findRoleById,
  getAllUsers,
};
