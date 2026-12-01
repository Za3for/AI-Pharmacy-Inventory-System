const pool = require("../config/db");

// Find user by email
const findByEmail = async (email) => {
  const [rows] = await pool.execute(
    `SELECT
       user_id,
       branch_id,
       role_id,
       full_name,
       email,
       password_hash,
       account_status
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [email],
  );

  return rows[0] || null;
};

// Find user by ID
const findById = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT
       user_id,
       branch_id,
       role_id,
       full_name,
       email,
       account_status
     FROM users
     WHERE user_id = ?
     LIMIT 1`,
    [userId],
  );

  return rows[0] || null;
};

// Create new user with pending status by default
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

// Find branch by ID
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

// Find role by ID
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

// Get all users
// Get all users, optionally filtered by account status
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
