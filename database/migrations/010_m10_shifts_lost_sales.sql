-- Migration 010 (M6): Purchase Bonus Net Cost, Active Ingredient, Lost Sales Log, Shifts & Cash Ledger
-- Safe to run by a DBA / CI migration user before starting the application under a least-privilege DML user.

ALTER TABLE purchase_items
  ADD COLUMN IF NOT EXISTS public_price DECIMAL(12,2) NULL,
  ADD COLUMN IF NOT EXISTS discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS bonus_quantity INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_unit_cost DECIMAL(12,4) NULL;

ALTER TABLE medicines
  ADD COLUMN IF NOT EXISTS active_ingredient VARCHAR(255) NULL;

CREATE INDEX idx_medicines_active_ingredient ON medicines (active_ingredient);

CREATE TABLE IF NOT EXISTS lost_sales_log (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shifts (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cash_ledger (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
