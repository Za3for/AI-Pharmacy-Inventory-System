const crypto = require("crypto");
const pool = require("../../config/db");

const GENESIS_HASH = "0".repeat(64);

/**
 * Computes a SHA-256 hash chain entry for tamper-evident audit_logs (schema v1.1+).
 */
const computeEntryHash = (prevHash, { userId, action, entityType, entityId, detailsJson }) =>
  crypto
    .createHash("sha256")
    .update(
      `${prevHash}|${userId ?? ""}|${action}|${entityType}|${entityId ?? ""}|${detailsJson ?? ""}`,
    )
    .digest("hex");

/**
 * Records an administrative or security-sensitive action in audit_logs.
 * Supports both schema v1.1 hash-chained audit_logs (prev_hash, entry_hash)
 * and earlier schemas without hash columns.
 * @param {{ userId?: number|null, action: string, entityType: string, entityId?: number|null, details?: object|null }} entry
 * @param {import("mysql2/promise").Pool|import("mysql2/promise").PoolConnection} [executor=pool]
 */
const logAudit = async (
  { userId = null, action, entityType, entityId = null, details = null },
  executor = pool,
) => {
  const detailsJson = details ? JSON.stringify(details) : null;

  try {
    const [latest] = await executor.execute(
      `SELECT entry_hash FROM audit_logs ORDER BY log_id DESC LIMIT 1 FOR UPDATE`,
    );
    const prevHash = latest[0]?.entry_hash || GENESIS_HASH;
    const entryHash = computeEntryHash(prevHash, {
      userId,
      action,
      entityType,
      entityId,
      detailsJson,
    });

    await executor.execute(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, prev_hash, entry_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, action, entityType, entityId, detailsJson, prevHash, entryHash],
    );
  } catch (error) {
    if (error.code === "ER_BAD_FIELD_ERROR") {
      await executor.execute(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
         VALUES (?, ?, ?, ?, ?)`,
        [userId, action, entityType, entityId, detailsJson],
      );
      return;
    }
    throw error;
  }
};

module.exports = {
  logAudit,
};
