/**
 * Idempotently ensures Milestone M7 (Multi-Entity Branches, Branch P&L OPEX,
 * and Inter-Entity Settlements) additive schema objects exist on boot:
 * 1. `branches`: `tax_registration_no`, `gln_code`, `eta_pos_serial`, `eta_client_id`, `eta_client_secret_enc`
 * 2. `branch_opex`: monthly operating expenses per branch for Branch P&L
 * 3. `inter_entity_settlements`: Law 127/1955 cross-entity transfer settlement ledger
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

const ensureM11Schema = async (conn) => {
  try {
    // 1. Multi-Entity legal/tax/ETA fields on branches
    const branchCols = [
      ["tax_registration_no", "VARCHAR(64) NULL"],
      ["gln_code", "VARCHAR(64) NULL"],
      ["eta_pos_serial", "VARCHAR(128) NULL"],
      ["eta_client_id", "VARCHAR(255) NULL"],
      ["eta_client_secret_enc", "TEXT NULL"],
    ];
    for (const [col, def] of branchCols) {
      if (!(await hasColumn(conn, "branches", col))) {
        await conn.query(`ALTER TABLE branches ADD COLUMN ${col} ${def}`);
      }
    }

    // 2. Branch OPEX table (matched to AI sql_repository.py Branch P&L query)
    await conn.query(
      `CREATE TABLE IF NOT EXISTS branch_opex (
         opex_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NOT NULL,
         category VARCHAR(64) NOT NULL DEFAULT 'other',
         amount DECIMAL(12,2) NOT NULL,
         period_month CHAR(7) NULL,
         notes VARCHAR(500) NULL,
         recorded_by INT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_branch_opex_branch_date (branch_id, created_at),
         CONSTRAINT fk_branch_opex_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE,
         CONSTRAINT fk_branch_opex_user
           FOREIGN KEY (recorded_by) REFERENCES users(user_id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    // 3. Inter-Entity Transfer Settlements (Law 127/1955)
    await conn.query(
      `CREATE TABLE IF NOT EXISTS inter_entity_settlements (
         settlement_id INT AUTO_INCREMENT PRIMARY KEY,
         transfer_id INT NOT NULL,
         source_branch_id INT NOT NULL,
         destination_branch_id INT NOT NULL,
         source_tax_no VARCHAR(64) NULL,
         destination_tax_no VARCHAR(64) NULL,
         total_cost_value DECIMAL(12,2) NOT NULL DEFAULT 0.00,
         status ENUM('pending','settled') NOT NULL DEFAULT 'pending',
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         UNIQUE KEY uq_inter_entity_transfer (transfer_id),
         INDEX idx_inter_entity_branches (source_branch_id, destination_branch_id, status)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    // Upgrade pre-ebf3159 tables that lack UNIQUE KEY uq_inter_entity_transfer
    try {
      const [uqRows] = await conn.query(
        `SELECT COUNT(*) AS cnt
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'inter_entity_settlements'
           AND INDEX_NAME = 'uq_inter_entity_transfer'`,
      );
      if (Number(uqRows?.[0]?.cnt || 0) === 0) {
        await conn.query(
          `ALTER TABLE inter_entity_settlements ADD UNIQUE KEY uq_inter_entity_transfer (transfer_id)`,
        );
      }
    } catch (uqErr) {
      console.warn("[ensureM11Schema] Unique index check warning:", uqErr?.message || uqErr);
    }

    console.log("M11 (M7) schema verified (Multi-Entity branches, branch_opex, inter_entity_settlements)");
  } catch (err) {
    console.warn("[ensureM11Schema] Warning while checking M11 schema:", err?.message || err);
  }
};

module.exports = ensureM11Schema;
