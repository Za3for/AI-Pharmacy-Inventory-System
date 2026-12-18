const pool = require("../../config/db");
const realtimeHub = require("../../shared/utils/realtime-hub");

const findForUser = async ({
  userId,
  branchId,
  roleName,
  unreadOnly = false,
  limit = 50,
} = {}) => {
  const conditions = [];
  const params = [];

  if (roleName !== "admin") {
    const visibility = [`user_id = ?`];
    params.push(userId);

    if (branchId) {
      visibility.push(`(branch_id = ? AND (role_name IS NULL OR role_name = ?))`);
      params.push(branchId, roleName);
    }

    conditions.push(`(${visibility.join(" OR ")})`);
  }

  if (unreadOnly) {
    conditions.push(`is_read = FALSE`);
  }

  let sql = `
    SELECT
      notification_id,
      branch_id,
      user_id,
      role_name,
      title,
      message,
      entity_type,
      entity_id,
      is_read,
      created_at
    FROM notifications
  `;

  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(" AND ")}`;
  }

  sql += ` ORDER BY notification_id DESC LIMIT ?`;
  params.push(Number(limit));

  const [rows] = await pool.execute(sql, params);
  return rows;
};

const findById = async (notificationId) => {
  const [rows] = await pool.execute(
    `SELECT notification_id, branch_id, user_id, role_name, title, message, entity_type, entity_id, is_read, created_at
     FROM notifications
     WHERE notification_id = ?
     LIMIT 1`,
    [notificationId],
  );
  return rows[0] || null;
};

const createNotification = async (
  { branch_id = null, user_id = null, role_name = null, title, message, entity_type = null, entity_id = null },
  executor = pool,
) => {
  const [result] = await executor.execute(
    `INSERT INTO notifications (branch_id, user_id, role_name, title, message, entity_type, entity_id, is_read)
     VALUES (?, ?, ?, ?, ?, ?, ?, FALSE)`,
    [branch_id, user_id, role_name, title, message, entity_type, entity_id],
  );
  realtimeHub.publish({
    event: "notification_created",
    branchId: branch_id,
    userId: user_id,
    roleName: role_name,
    data: {
      notification_id: result.insertId,
      branch_id,
      role_name,
      title,
      message,
      entity_type,
      entity_id,
      created_at: new Date().toISOString(),
    },
  });
  return result.insertId;
};

const markRead = async (notificationId) => {
  const [result] = await pool.execute(
    `UPDATE notifications SET is_read = TRUE WHERE notification_id = ?`,
    [notificationId],
  );
  return result.affectedRows;
};

const markAllRead = async ({ userId, branchId, roleName }) => {
  if (roleName === "admin") {
    const [result] = await pool.execute(
      `UPDATE notifications
       SET is_read = TRUE
       WHERE is_read = FALSE
         AND (user_id = ? OR role_name = 'admin' OR (user_id IS NULL AND role_name IS NULL))`,
      [userId],
    );
    return result.affectedRows;
  }

  const conditions = [`user_id = ?`];
  const params = [userId];
  if (branchId) {
    conditions.push(`(branch_id = ? AND (role_name IS NULL OR role_name = ?))`);
    params.push(branchId, roleName);
  }

  const [result] = await pool.execute(
    `UPDATE notifications SET is_read = TRUE WHERE is_read = FALSE AND (${conditions.join(" OR ")})`,
    params,
  );
  return result.affectedRows;
};

const deleteById = async (notificationId) => {
  const [result] = await pool.execute(
    `DELETE FROM notifications WHERE notification_id = ?`,
    [notificationId],
  );
  return result.affectedRows;
};

const deleteAllForUser = async ({ userId, branchId, roleName, periodicOnly = false }) => {
  const periodicClause = periodicOnly
    ? `(entity_type = 'ai_monitoring' OR LOWER(title) LIKE '%periodic ai monitoring report%')`
    : `1=1`;

  if (roleName === "admin") {
    const [result] = await pool.execute(`DELETE FROM notifications WHERE ${periodicClause}`);
    return result.affectedRows;
  }

  const conditions = [`user_id = ?`];
  const params = [userId];
  if (branchId) {
    conditions.push(`(branch_id = ? AND (role_name IS NULL OR role_name = ?))`);
    params.push(branchId, roleName);
  }

  const [result] = await pool.execute(
    `DELETE FROM notifications WHERE (${conditions.join(" OR ")}) AND ${periodicClause}`,
    params,
  );
  return result.affectedRows;
};

module.exports = {
  findForUser,
  findById,
  createNotification,
  markRead,
  markAllRead,
  deleteById,
  deleteAllForUser,
};
