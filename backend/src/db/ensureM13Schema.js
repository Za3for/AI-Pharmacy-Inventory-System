/**
 * Idempotently ensures M13 (Excel/CSV Onboarding `import_history`, `opening_stock`
 * movement type, and `pilot_baselines` for Pilot KPIs) schema objects exist on boot.
 */
const ensureM13Schema = async (conn) => {
  try {
    // 1. Ensure stock_movements.movement_type ENUM includes ALL movement types
    // (preserving M5 adjustment_in/adjustment_out + M13 opening_stock)
    try {
      const [colRows] = await conn.query(
        `SELECT COLUMN_TYPE
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'stock_movements'
           AND COLUMN_NAME = 'movement_type'`,
      );
      const colType = String(colRows?.[0]?.COLUMN_TYPE || "");
      const needsEnumUpgrade =
        colType &&
        (!colType.includes("opening_stock") ||
          !colType.includes("adjustment_in") ||
          !colType.includes("adjustment_out"));
      if (needsEnumUpgrade) {
        await conn.query(
          `ALTER TABLE stock_movements
           MODIFY COLUMN movement_type ENUM(
             'purchase','transfer_in','transfer_out','sale','adjustment',
             'adjustment_in','adjustment_out','return','scrap','expired',
             'cycle_count','supplier_return','opening_stock'
           ) NOT NULL`,
        );
      }
    } catch (enumErr) {
      console.warn("[ensureM13Schema] movement_type ENUM check warning:", enumErr?.message || enumErr);
    }

    // 2. Onboarding Import History
    await conn.query(
      `CREATE TABLE IF NOT EXISTS import_history (
         import_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NOT NULL,
         file_name VARCHAR(255) NOT NULL,
         file_hash CHAR(64) NOT NULL,
         total_rows INT NOT NULL DEFAULT 0,
         valid_rows INT NOT NULL DEFAULT 0,
         error_rows INT NOT NULL DEFAULT 0,
         status ENUM('committed','failed') NOT NULL DEFAULT 'committed',
         summary_json JSON NULL,
         imported_by INT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_import_history_branch_date (branch_id, created_at),
         INDEX idx_import_history_hash (branch_id, file_hash),
         CONSTRAINT fk_import_history_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE,
         CONSTRAINT fk_import_history_user
           FOREIGN KEY (imported_by) REFERENCES users(user_id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    // 3. Pilot Baselines & Shadow/Assisted Snapshots
    await conn.query(
      `CREATE TABLE IF NOT EXISTS pilot_baselines (
         baseline_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NULL,
         label VARCHAR(120) NOT NULL,
         mode ENUM('baseline','shadow','assisted') NOT NULL DEFAULT 'baseline',
         period_days INT NOT NULL DEFAULT 30,
         metrics_json JSON NOT NULL,
         notes VARCHAR(500) NULL,
         created_by INT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_pilot_baselines_branch_date (branch_id, created_at),
         CONSTRAINT fk_pilot_baselines_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE,
         CONSTRAINT fk_pilot_baselines_user
           FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    console.log("M13 schema verified (import_history, pilot_baselines, opening_stock)");
  } catch (err) {
    console.warn("[ensureM13Schema] Warning while checking M13 schema:", err?.message || err);
  }
};

module.exports = ensureM13Schema;
