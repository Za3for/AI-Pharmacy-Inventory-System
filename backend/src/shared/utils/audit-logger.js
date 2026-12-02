const pool = require("../../config/db");

/**
 * Records an administrative or security-sensitive action in audit_logs.
 * Accepts an optional transaction connection so audit logs commit/roll back atomically.
 * @param {{ userId?: number|null, action: string, entityType: string, entityId?: number|null, details?: object|null }} entry
 * @param {import("mysql2/promise").Pool|import("mysql2/promise").PoolConnection} [executor=pool]
 */
const logAudit = async (
  { userId = null, action, entityType, entityId = null, details = null },
  executor = pool,
) => {
  await executor.execute(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?)`,
    [
      userId,
      action,
      entityType,
      entityId,
      details ? JSON.stringify(details) : null,
    ],
  );
};

module.exports = {
  logAudit,
};
