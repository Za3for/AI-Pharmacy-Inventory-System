/**
 * Idempotently ensures M9 / Production-Hardening additive schema objects exist on boot:
 * 1. `operational_settings` table (Migration 009 — live AI/report policy config without redeploy).
 * 2. `transfer_items.requires_cold_chain` column (HIGH-04 — preserves fridge routing after full-batch dispatch).
 * 3. `users.token_version` column (MED-05 — instant JWT revocation upon password change/reset).
 */
const hasColumn = async (conn, tableName, columnName) => {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?`,
    [tableName, columnName],
  );
  return Number(rows?.[0]?.cnt || 0) > 0;
};

const ensureM9Schema = async (conn) => {
  try {
    await conn.query(
      `CREATE TABLE IF NOT EXISTS operational_settings (
         setting_key VARCHAR(64) PRIMARY KEY,
         setting_value VARCHAR(255) NOT NULL,
         updated_by INT NULL,
         updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
         CONSTRAINT fk_operational_settings_user
           FOREIGN KEY (updated_by) REFERENCES users(user_id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    if (!(await hasColumn(conn, "transfer_items", "requires_cold_chain"))) {
      await conn.query(
        `ALTER TABLE transfer_items
         ADD COLUMN requires_cold_chain TINYINT(1) NOT NULL DEFAULT 0`,
      );
    }

    if (!(await hasColumn(conn, "users", "token_version"))) {
      await conn.query(
        `ALTER TABLE users
         ADD COLUMN token_version INT NOT NULL DEFAULT 1`,
      );
    }

    console.log("M9 production hardening schema verified (operational_settings, cold-chain flag, token_version)");
  } catch (err) {
    console.warn("[ensureM9Schema] Warning while checking M9 schema:", err?.message || err);
  }
};

module.exports = ensureM9Schema;
