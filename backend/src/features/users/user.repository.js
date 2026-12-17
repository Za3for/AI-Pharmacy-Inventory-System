const pool = require("../../config/db");

/**
 * Finds a user by email including password hash, role name, and branch availability.
 * @param {string} email
 * @returns {Promise<object|null>}
 */
const findByEmail = async (email) => {
  try {
    const [rows] = await pool.execute(
      `SELECT
         u.user_id,
         u.branch_id,
         b.branch_name,
         b.is_active AS branch_is_active,
         u.role_id,
         r.role_name,
         u.full_name,
         u.email,
         u.password_hash,
         u.account_status,
         u.token_version,
         u.created_at
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.role_id
       LEFT JOIN branches b ON u.branch_id = b.branch_id
       WHERE u.email = ?
       LIMIT 1`,
      [email],
    );
    return rows[0] || null;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [rows] = await pool.execute(
        `SELECT
           u.user_id, u.branch_id, b.branch_name, b.is_active AS branch_is_active,
           u.role_id, r.role_name, u.full_name, u.email, u.password_hash,
           u.account_status, u.created_at
         FROM users u
         LEFT JOIN roles r ON u.role_id = r.role_id
         LEFT JOIN branches b ON u.branch_id = b.branch_id
         WHERE u.email = ?
         LIMIT 1`,
        [email],
      );
      return rows[0] || null;
    }
    throw err;
  }
};

/**
 * Finds a user by ID without exposing password_hash.
 * @param {number} userId
 * @returns {Promise<object|null>}
 */
const findById = async (userId) => {
  try {
    const [rows] = await pool.execute(
      `SELECT
         u.user_id,
         u.branch_id,
         b.branch_name,
         b.is_active AS branch_is_active,
         u.role_id,
         r.role_name,
         u.full_name,
         u.email,
         u.account_status,
         u.token_version,
         u.created_at
       FROM users u
       LEFT JOIN roles r ON u.role_id = r.role_id
       LEFT JOIN branches b ON u.branch_id = b.branch_id
       WHERE u.user_id = ?
       LIMIT 1`,
      [userId],
    );
    return rows[0] || null;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [rows] = await pool.execute(
        `SELECT
           u.user_id, u.branch_id, b.branch_name, b.is_active AS branch_is_active,
           u.role_id, r.role_name, u.full_name, u.email,
           u.account_status, u.created_at
         FROM users u
         LEFT JOIN roles r ON u.role_id = r.role_id
         LEFT JOIN branches b ON u.branch_id = b.branch_id
         WHERE u.user_id = ?
         LIMIT 1`,
        [userId],
      );
      return rows[0] || null;
    }
    throw err;
  }
};

/**
 * Finds a user by ID including password_hash (for password change/reset verification).
 * @param {number} userId
 * @returns {Promise<object|null>}
 */
const findByIdWithPassword = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT
       u.user_id,
       u.branch_id,
       b.is_active AS branch_is_active,
       u.role_id,
       r.role_name,
       u.full_name,
       u.email,
       u.password_hash,
       u.account_status
     FROM users u
     LEFT JOIN roles r ON u.role_id = r.role_id
     LEFT JOIN branches b ON u.branch_id = b.branch_id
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

/**
 * Updates a user's account_status.
 */
const updateAccountStatus = async (userId, accountStatus) => {
  try {
    const [result] = await pool.execute(
      `UPDATE users SET account_status = ?, token_version = token_version + 1 WHERE user_id = ?`,
      [accountStatus, userId],
    );
    return result.affectedRows;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [result] = await pool.execute(
        `UPDATE users SET account_status = ? WHERE user_id = ?`,
        [accountStatus, userId],
      );
      return result.affectedRows;
    }
    throw err;
  }
};

/**
 * Updates a user's role_id and revokes existing tokens.
 */
const updateUserRole = async (userId, roleId) => {
  try {
    const [result] = await pool.execute(
      `UPDATE users SET role_id = ?, token_version = token_version + 1 WHERE user_id = ?`,
      [roleId, userId],
    );
    return result.affectedRows;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [result] = await pool.execute(
        `UPDATE users SET role_id = ? WHERE user_id = ?`,
        [roleId, userId],
      );
      return result.affectedRows;
    }
    throw err;
  }
};

/**
 * Updates a user's branch_id and revokes existing tokens.
 */
const updateUserBranch = async (userId, branchId) => {
  try {
    const [result] = await pool.execute(
      `UPDATE users SET branch_id = ?, token_version = token_version + 1 WHERE user_id = ?`,
      [branchId, userId],
    );
    return result.affectedRows;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [result] = await pool.execute(
        `UPDATE users SET branch_id = ? WHERE user_id = ?`,
        [branchId, userId],
      );
      return result.affectedRows;
    }
    throw err;
  }
};

/**
 * Updates own profile fields (full_name and/or email).
 */
const updateProfile = async (userId, fields) => {
  const allowed = ["full_name", "email"];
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

  params.push(userId);
  const [result] = await pool.execute(
    `UPDATE users SET ${setClauses.join(", ")} WHERE user_id = ?`,
    params,
  );
  return result.affectedRows;
};

/**
 * Updates a user's password_hash.
 */
const updatePassword = async (userId, passwordHash) => {
  try {
    const [result] = await pool.execute(
      `UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE user_id = ?`,
      [passwordHash, userId],
    );
    return result.affectedRows;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      const [result] = await pool.execute(
        `UPDATE users SET password_hash = ? WHERE user_id = ?`,
        [passwordHash, userId],
      );
      return result.affectedRows;
    }
    throw err;
  }
};

const incrementTokenVersion = async (userId) => {
  try {
    const [result] = await pool.execute(
      `UPDATE users SET token_version = token_version + 1 WHERE user_id = ?`,
      [userId],
    );
    return result.affectedRows;
  } catch (err) {
    if (err?.code === "ER_BAD_FIELD_ERROR" || err?.errno === 1054) {
      return 0;
    }
    throw err;
  }
};

const countAdmins = async () => {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS admin_count
     FROM users u
     INNER JOIN roles r ON u.role_id = r.role_id
     WHERE r.role_name = 'admin'`,
  );
  return Number(rows[0]?.admin_count || 0);
};

const lockAdminRoleForSetup = async (conn) => {
  const [rows] = await conn.execute(
    `SELECT role_id, role_name FROM roles WHERE role_name = 'admin' LIMIT 1 FOR UPDATE`,
  );
  return rows[0] || null;
};

const countAdminsTx = async (conn, adminRoleId) => {
  const [rows] = await conn.execute(
    `SELECT COUNT(*) AS admin_count FROM users WHERE role_id = ? FOR UPDATE`,
    [adminRoleId],
  );
  return Number(rows[0]?.admin_count || 0);
};

const createActiveAdminTx = async (
  conn,
  { branch_id, role_id, full_name, email, password_hash },
) => {
  const [result] = await conn.execute(
    `INSERT INTO users
       (branch_id, role_id, full_name, email, password_hash, account_status)
     VALUES (?, ?, ?, ?, ?, 'active')`,
    [branch_id ?? null, role_id, full_name, email, password_hash],
  );
  return result.insertId;
};

module.exports = {
  findByEmail,
  findById,
  findByIdWithPassword,
  createUser,
  findBranchById,
  findRoleById,
  getAllUsers,
  updateAccountStatus,
  updateUserRole,
  updateUserBranch,
  updateProfile,
  updatePassword,
  incrementTokenVersion,
  countAdmins,
  lockAdminRoleForSetup,
  countAdminsTx,
  createActiveAdminTx,
};
