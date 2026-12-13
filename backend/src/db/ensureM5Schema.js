const M5_TABLES = [
  "inventory_scraps",
  "cycle_counts",
  "cycle_count_items",
  "supplier_returns",
  "supplier_return_items",
];

// Mirrors database/migrations/006_m5_scrap_cycle_count_supplier_returns.sql
// Embedded here so Railway backend-only build contexts can auto-apply safely.
const M5_STATEMENTS = [
  `ALTER TABLE stock_movements
     MODIFY COLUMN movement_type ENUM(
       'purchase',
       'transfer_in',
       'transfer_out',
       'sale',
       'adjustment',
       'return',
       'scrap',
       'supplier_return',
       'adjustment_in',
       'adjustment_out'
     ) NOT NULL`,
  `CREATE TABLE IF NOT EXISTS inventory_scraps (
     scrap_id BIGINT AUTO_INCREMENT PRIMARY KEY,
     branch_id INT NOT NULL,
     batch_id INT NOT NULL,
     quantity INT NOT NULL,
     unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
     total_loss DECIMAL(14,2) NOT NULL DEFAULT 0,
     reason ENUM('expired', 'damaged', 'recalled', 'contaminated', 'other') NOT NULL DEFAULT 'expired',
     notes TEXT NULL,
     movement_id BIGINT NULL,
     performed_by INT NOT NULL,
     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT fk_scrap_branch FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
     CONSTRAINT fk_scrap_batch FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
     CONSTRAINT fk_scrap_movement FOREIGN KEY (movement_id) REFERENCES stock_movements(movement_id),
     CONSTRAINT fk_scrap_user FOREIGN KEY (performed_by) REFERENCES users(user_id),
     CONSTRAINT chk_scrap_qty CHECK (quantity > 0 AND unit_cost >= 0 AND total_loss >= 0),
     INDEX idx_scrap_branch_created (branch_id, created_at),
     INDEX idx_scrap_batch (batch_id),
     INDEX idx_scrap_reason (reason)
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS cycle_counts (
     count_id BIGINT AUTO_INCREMENT PRIMARY KEY,
     branch_id INT NOT NULL,
     status ENUM('draft', 'applied', 'cancelled') NOT NULL DEFAULT 'applied',
     total_items INT NOT NULL DEFAULT 0,
     total_variance_units INT NOT NULL DEFAULT 0,
     total_variance_value DECIMAL(14,2) NOT NULL DEFAULT 0,
     notes TEXT NULL,
     performed_by INT NOT NULL,
     applied_at DATETIME NULL,
     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT fk_cc_branch FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
     CONSTRAINT fk_cc_user FOREIGN KEY (performed_by) REFERENCES users(user_id),
     INDEX idx_cc_branch_created (branch_id, created_at),
     INDEX idx_cc_status (status)
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS cycle_count_items (
     count_item_id BIGINT AUTO_INCREMENT PRIMARY KEY,
     count_id BIGINT NOT NULL,
     batch_id INT NOT NULL,
     system_quantity INT NOT NULL,
     counted_quantity INT NOT NULL,
     variance_quantity INT NOT NULL,
     unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
     variance_value DECIMAL(14,2) NOT NULL DEFAULT 0,
     movement_id BIGINT NULL,
     notes VARCHAR(255) NULL,
     CONSTRAINT fk_cci_count FOREIGN KEY (count_id) REFERENCES cycle_counts(count_id) ON DELETE CASCADE,
     CONSTRAINT fk_cci_batch FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
     CONSTRAINT fk_cci_movement FOREIGN KEY (movement_id) REFERENCES stock_movements(movement_id),
     CONSTRAINT chk_cci_qty CHECK (counted_quantity >= 0 AND unit_cost >= 0),
     UNIQUE KEY uq_cycle_count_batch (count_id, batch_id)
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS supplier_returns (
     return_id BIGINT AUTO_INCREMENT PRIMARY KEY,
     branch_id INT NOT NULL,
     supplier_id INT NOT NULL,
     purchase_id BIGINT NULL,
     status ENUM('completed', 'cancelled') NOT NULL DEFAULT 'completed',
     reason ENUM('near_expiry', 'expired', 'damaged', 'wrong_item', 'overstock', 'recall', 'other') NOT NULL DEFAULT 'near_expiry',
     total_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
     notes TEXT NULL,
     performed_by INT NOT NULL,
     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT fk_sr_branch FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
     CONSTRAINT fk_sr_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id),
     CONSTRAINT fk_sr_purchase FOREIGN KEY (purchase_id) REFERENCES purchases(purchase_id),
     CONSTRAINT fk_sr_user FOREIGN KEY (performed_by) REFERENCES users(user_id),
     CONSTRAINT chk_sr_total CHECK (total_amount >= 0),
     INDEX idx_sr_branch_created (branch_id, created_at),
     INDEX idx_sr_supplier (supplier_id),
     INDEX idx_sr_purchase (purchase_id)
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS supplier_return_items (
     return_item_id BIGINT AUTO_INCREMENT PRIMARY KEY,
     return_id BIGINT NOT NULL,
     batch_id INT NOT NULL,
     quantity INT NOT NULL,
     unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
     line_total DECIMAL(14,2) NOT NULL DEFAULT 0,
     movement_id BIGINT NULL,
     CONSTRAINT fk_sri_return FOREIGN KEY (return_id) REFERENCES supplier_returns(return_id) ON DELETE CASCADE,
     CONSTRAINT fk_sri_batch FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
     CONSTRAINT fk_sri_movement FOREIGN KEY (movement_id) REFERENCES stock_movements(movement_id),
     CONSTRAINT chk_sri_qty CHECK (quantity > 0 AND unit_cost >= 0 AND line_total >= 0),
     UNIQUE KEY uq_supplier_return_batch (return_id, batch_id)
   ) ENGINE=InnoDB`,
];

const ensureM5Schema = async (conn) => {
  try {
    const [enumRows] = await conn.query(
      `SHOW COLUMNS FROM stock_movements LIKE 'movement_type'`,
    );
    const enumType = String(enumRows?.[0]?.Type || "");
    const hasEnumValues =
      enumType.includes("'scrap'") &&
      enumType.includes("'supplier_return'") &&
      enumType.includes("'adjustment_in'") &&
      enumType.includes("'adjustment_out'");

    const placeholders = M5_TABLES.map(() => "?").join(",");
    const [tableRows] = await conn.query(
      `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${placeholders})`,
      M5_TABLES,
    );
    const hasAllTables = tableRows.length === M5_TABLES.length;

    if (hasEnumValues && hasAllTables) {
      return { applied: false, status: "up_to_date" };
    }

    for (const stmt of M5_STATEMENTS) {
      await conn.query(stmt);
    }

    console.log("M5 schema migration (006) applied automatically.");
    return { applied: true, status: "applied" };
  } catch (err) {
    console.warn("M5 schema auto-check skipped/warning:", err.message);
    return { applied: false, status: "warning", error: err.message };
  }
};

module.exports = ensureM5Schema;
