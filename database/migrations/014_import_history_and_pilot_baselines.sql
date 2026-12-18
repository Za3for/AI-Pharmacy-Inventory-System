-- Migration 014: Excel/CSV Onboarding Import History (`import_history`),
-- `opening_stock` movement type, and Pilot Baselines (`pilot_baselines`) for AI KPIs

ALTER TABLE stock_movements
  MODIFY COLUMN movement_type ENUM(
    'purchase',
    'transfer_in',
    'transfer_out',
    'sale',
    'adjustment',
    'adjustment_in',
    'adjustment_out',
    'return',
    'scrap',
    'expired',
    'cycle_count',
    'supplier_return',
    'opening_stock'
  ) NOT NULL;

CREATE TABLE IF NOT EXISTS import_history (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pilot_baselines (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
