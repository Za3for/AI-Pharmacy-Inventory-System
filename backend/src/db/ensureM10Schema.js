/**
 * Idempotently ensures Milestone M6 (Pre-Pilot POS, Bonus Net Cost, Lost Sales,
 * Active Ingredient, and Shifts/Blind Z-Report) additive schema objects exist on boot:
 * 1. `purchase_items`: `public_price`, `discount_percent`, `bonus_quantity`, `net_unit_cost`
 * 2. `medicines`: `active_ingredient` + index `idx_medicines_active_ingredient`
 * 3. `lost_sales_log` table (with branch/date & medicine/date indexes)
 * 4. `shifts` & `cash_ledger` tables (for Blind Z-Report shift reconciliation)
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

const hasIndex = async (conn, tableName, indexName) => {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND INDEX_NAME = ?`,
    [tableName, indexName],
  );
  return Number(rows?.[0]?.cnt || 0) > 0;
};

const ensureM10Schema = async (conn) => {
  try {
    // 1. M6.1: Purchase items bonus / discount / public price / net unit cost
    if (!(await hasColumn(conn, "purchase_items", "public_price"))) {
      await conn.query(
        `ALTER TABLE purchase_items ADD COLUMN public_price DECIMAL(12,2) NULL`,
      );
    }
    if (!(await hasColumn(conn, "purchase_items", "discount_percent"))) {
      await conn.query(
        `ALTER TABLE purchase_items ADD COLUMN discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00`,
      );
    }
    if (!(await hasColumn(conn, "purchase_items", "bonus_quantity"))) {
      await conn.query(
        `ALTER TABLE purchase_items ADD COLUMN bonus_quantity INT NOT NULL DEFAULT 0`,
      );
    }
    if (!(await hasColumn(conn, "purchase_items", "net_unit_cost"))) {
      await conn.query(
        `ALTER TABLE purchase_items ADD COLUMN net_unit_cost DECIMAL(12,4) NULL`,
      );
    }

    // 2. M6.2: Active ingredient on medicines + index for fast alternatives lookup
    if (!(await hasColumn(conn, "medicines", "active_ingredient"))) {
      await conn.query(
        `ALTER TABLE medicines ADD COLUMN active_ingredient VARCHAR(255) NULL`,
      );
    }
    if (!(await hasIndex(conn, "medicines", "idx_medicines_active_ingredient"))) {
      await conn.query(
        `CREATE INDEX idx_medicines_active_ingredient ON medicines (active_ingredient)`,
      );
    }

    // 3. M6.2: Lost sales log (matched to AI sql_repository.py & Frontend Sales.jsx)
    await conn.query(
      `CREATE TABLE IF NOT EXISTS lost_sales_log (
         lost_sale_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NOT NULL,
         medicine_id INT NULL,
         medicine_name VARCHAR(255) NULL,
         requested_quantity INT NOT NULL DEFAULT 1,
         notes VARCHAR(500) NULL,
         recorded_by INT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_lost_sales_branch_date (branch_id, created_at),
         INDEX idx_lost_sales_med_date (medicine_id, created_at),
         CONSTRAINT fk_lost_sales_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE,
         CONSTRAINT fk_lost_sales_medicine
           FOREIGN KEY (medicine_id) REFERENCES medicines(medicine_id) ON DELETE SET NULL,
         CONSTRAINT fk_lost_sales_user
           FOREIGN KEY (recorded_by) REFERENCES users(user_id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    // 4. M6.3: Cashier Shifts & Cash Ledger (Blind Z-Report)
    await conn.query(
      `CREATE TABLE IF NOT EXISTS shifts (
         shift_id INT AUTO_INCREMENT PRIMARY KEY,
         branch_id INT NOT NULL,
         opened_by INT NOT NULL,
         closed_by INT NULL,
         opening_cash DECIMAL(12,2) NOT NULL DEFAULT 0.00,
         expected_cash DECIMAL(12,2) NULL,
         actual_cash DECIMAL(12,2) NULL,
         variance DECIMAL(12,2) NULL,
         status ENUM('open','closed') NOT NULL DEFAULT 'open',
         notes VARCHAR(500) NULL,
         opened_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         closed_at TIMESTAMP NULL,
         INDEX idx_shifts_branch_status (branch_id, status, opened_at),
         INDEX idx_shifts_opener_status (opened_by, status),
         CONSTRAINT fk_shifts_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE,
         CONSTRAINT fk_shifts_opened_by
           FOREIGN KEY (opened_by) REFERENCES users(user_id) ON DELETE RESTRICT,
         CONSTRAINT fk_shifts_closed_by
           FOREIGN KEY (closed_by) REFERENCES users(user_id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    await conn.query(
      `CREATE TABLE IF NOT EXISTS cash_ledger (
         ledger_id INT AUTO_INCREMENT PRIMARY KEY,
         shift_id INT NOT NULL,
         branch_id INT NOT NULL,
         entry_type ENUM('opening_float','sale_cash','return_cash','petty_expense','closing_count','variance_adjustment') NOT NULL,
         amount DECIMAL(12,2) NOT NULL,
         reference_type VARCHAR(50) NULL,
         reference_id INT NULL,
         notes VARCHAR(500) NULL,
         created_by INT NULL,
         created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         INDEX idx_cash_ledger_shift (shift_id, created_at),
         CONSTRAINT fk_cash_ledger_shift
           FOREIGN KEY (shift_id) REFERENCES shifts(shift_id) ON DELETE CASCADE,
         CONSTRAINT fk_cash_ledger_branch
           FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE,
         CONSTRAINT fk_cash_ledger_user
           FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );

    console.log("M10 (M6) schema verified (purchase bonus, active_ingredient, lost_sales_log, shifts, cash_ledger)");
  } catch (err) {
    console.warn("[ensureM10Schema] Warning while checking M10 schema:", err?.message || err);
  }
};

module.exports = ensureM10Schema;
