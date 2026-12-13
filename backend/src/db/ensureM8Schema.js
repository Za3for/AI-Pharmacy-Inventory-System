const M8_TABLES = [
  "branch_locations",
  "inventory_location_stock",
  "location_transfers",
];

const M8_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS branch_locations (
     location_id INT AUTO_INCREMENT PRIMARY KEY,
     branch_id INT NOT NULL,
     location_code VARCHAR(40) NOT NULL,
     location_name VARCHAR(120) NOT NULL,
     location_type ENUM('shelf', 'fridge', 'vault', 'quarantine', 'storage') NOT NULL DEFAULT 'shelf',
     temperature_range VARCHAR(40) NULL,
     is_sellable BOOLEAN NOT NULL DEFAULT TRUE,
     is_default BOOLEAN NOT NULL DEFAULT FALSE,
     is_active BOOLEAN NOT NULL DEFAULT TRUE,
     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT fk_loc_branch FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
     CONSTRAINT uq_branch_location_code UNIQUE (branch_id, location_code),
     CONSTRAINT uq_branch_loc_pair UNIQUE (branch_id, location_id),
     INDEX idx_loc_type (location_type)
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS inventory_location_stock (
     loc_stock_id BIGINT AUTO_INCREMENT PRIMARY KEY,
     branch_id INT NOT NULL,
     location_id INT NOT NULL,
     batch_id INT NOT NULL,
     quantity INT NOT NULL DEFAULT 0,
     updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
     CONSTRAINT fk_ls_branch_location FOREIGN KEY (branch_id, location_id)
       REFERENCES branch_locations(branch_id, location_id),
     CONSTRAINT fk_ls_batch FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
     CONSTRAINT uq_location_batch UNIQUE (location_id, batch_id),
     CONSTRAINT chk_ls_qty CHECK (quantity >= 0),
     INDEX idx_ls_branch_batch (branch_id, batch_id)
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS location_transfers (
     move_id BIGINT AUTO_INCREMENT PRIMARY KEY,
     branch_id INT NOT NULL,
     batch_id INT NOT NULL,
     from_location_id INT NULL,
     to_location_id INT NOT NULL,
     quantity INT NOT NULL,
     notes VARCHAR(255) NULL,
     performed_by INT NOT NULL,
     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT fk_lt_from_branch_loc FOREIGN KEY (branch_id, from_location_id)
       REFERENCES branch_locations(branch_id, location_id),
     CONSTRAINT fk_lt_to_branch_loc FOREIGN KEY (branch_id, to_location_id)
       REFERENCES branch_locations(branch_id, location_id),
     CONSTRAINT fk_lt_batch FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
     CONSTRAINT fk_lt_user FOREIGN KEY (performed_by) REFERENCES users(user_id),
     CONSTRAINT chk_lt_qty CHECK (quantity > 0),
     CONSTRAINT chk_lt_diff CHECK (from_location_id IS NULL OR from_location_id <> to_location_id),
     INDEX idx_lt_branch_created (branch_id, created_at)
   ) ENGINE=InnoDB`,
];

const DEFAULT_LOCATIONS = [
  { code: "SHELF-MAIN", name: "Main Dispensing Shelf", type: "shelf", temp: "15°C - 25°C", sellable: 1, isDefault: 1 },
  { code: "FRIDGE-01", name: "Cold-Chain Fridge", type: "fridge", temp: "2°C - 8°C", sellable: 1, isDefault: 0 },
  { code: "VAULT-01", name: "Controlled Narcotics Vault", type: "vault", temp: "15°C - 25°C", sellable: 1, isDefault: 0 },
  { code: "QUARANTINE-01", name: "Expiry & Recall Quarantine", type: "quarantine", temp: "15°C - 25°C", sellable: 0, isDefault: 0 },
];

const seedDefaultBranchLocations = async (conn) => {
  const [branches] = await conn.query(`SELECT branch_id FROM branches WHERE is_active = 1`);
  for (const b of branches) {
    const [existing] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM branch_locations WHERE branch_id = ?`,
      [b.branch_id],
    );
    if (Number(existing?.[0]?.cnt || 0) > 0) continue;

    for (const loc of DEFAULT_LOCATIONS) {
      await conn.query(
        `INSERT IGNORE INTO branch_locations
           (branch_id, location_code, location_name, location_type, temperature_range, is_sellable, is_default, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [b.branch_id, loc.code, loc.name, loc.type, loc.temp, loc.sellable, loc.isDefault],
      );
    }
  }
};

const ensureM8Schema = async (conn) => {
  try {
    const placeholders = M8_TABLES.map(() => "?").join(",");
    const [tableRows] = await conn.query(
      `SELECT TABLE_NAME FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${placeholders})`,
      M8_TABLES,
    );
    const hasAllTables = tableRows.length === M8_TABLES.length;

    if (!hasAllTables) {
      for (const stmt of M8_STATEMENTS) {
        await conn.query(stmt);
      }
      await seedDefaultBranchLocations(conn);
      console.log("M8 schema migration (008) applied and default branch locations seeded.");
      return { applied: true, status: "applied" };
    }

    // Ensure any newly created active branch also gets default sub-locations
    await seedDefaultBranchLocations(conn);
    return { applied: false, status: "up_to_date" };
  } catch (err) {
    console.warn("M8 schema auto-check skipped/warning:", err.message);
    return { applied: false, status: "warning", error: err.message };
  }
};

module.exports = ensureM8Schema;
