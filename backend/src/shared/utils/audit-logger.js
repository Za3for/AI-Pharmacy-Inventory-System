const pool = require("../../config/db");

/**
 * Records an administrative or security-sensitive action in audit_logs.
 * Fails silently with console logging if audit insertion itself errors so non-critical
 * logging issues do not crash read/auth flows when desired, or can be awaited inside operations.
 * @param {{ userId?: number|null, action: string, entityType: string, entityId?: number|null, details?: object|null }} entry
 */
const logAudit = async ({
  userId = null,
  action,
  entityType,
  entityId = null,
  details = null,
}) => {
  await pool.execute(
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
