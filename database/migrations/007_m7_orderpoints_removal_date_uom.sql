-- ==========================================
-- Migration 007: M7 — Per-Branch Reordering Rules (Orderpoints),
-- Batch Shelf Removal Date (removal_date) & Units of Measure (UoM)
-- Safe & Backwards Compatible (Zero Breaking Changes)
-- Note: For idempotent re-runs on MySQL 8/9, run via backend/scripts/run-m7-migration.js
-- ==========================================

-- 1. PER-BRANCH REORDERING RULES (Odoo stock.warehouse.orderpoint)
CREATE TABLE IF NOT EXISTS branch_orderpoints (
  orderpoint_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  branch_id INT NOT NULL,
  medicine_id INT NOT NULL,
  min_quantity INT NOT NULL DEFAULT 0,
  max_quantity INT NOT NULL DEFAULT 0,
  order_multiple INT NOT NULL DEFAULT 1,
  lead_time_days INT NOT NULL DEFAULT 3,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  CONSTRAINT fk_op_branch FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
  CONSTRAINT fk_op_medicine FOREIGN KEY (medicine_id) REFERENCES medicines(medicine_id),
  CONSTRAINT fk_op_user FOREIGN KEY (updated_by) REFERENCES users(user_id),
  CONSTRAINT uq_branch_medicine_orderpoint UNIQUE (branch_id, medicine_id),
  CONSTRAINT chk_orderpoint_values CHECK (
    min_quantity >= 0
    AND max_quantity >= 0
    AND (max_quantity = 0 OR max_quantity >= min_quantity)
    AND order_multiple >= 1
    AND lead_time_days >= 0
  ),

  INDEX idx_op_medicine (medicine_id)
) ENGINE=InnoDB;

-- 2. SHELF REMOVAL DATE (pull stock before expiry)
ALTER TABLE medicines
  ADD COLUMN removal_days_before_expiry INT NOT NULL DEFAULT 0,
  ADD CONSTRAINT chk_med_removal_days CHECK (removal_days_before_expiry >= 0 AND removal_days_before_expiry <= 365);

ALTER TABLE batches
  ADD COLUMN removal_date DATE NULL,
  ADD CONSTRAINT chk_batch_removal_date CHECK (removal_date IS NULL OR removal_date <= expiry_date),
  ADD INDEX idx_batch_removal_date (removal_date);

-- 3. UNITS OF MEASURE & CONVERSIONS (Odoo uom.uom)
CREATE TABLE IF NOT EXISTS medicine_uoms (
  uom_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  medicine_id INT NOT NULL,
  uom_name VARCHAR(50) NOT NULL,
  conversion_factor DECIMAL(12,4) NOT NULL DEFAULT 1.0000,
  barcode VARCHAR(100) NULL UNIQUE,
  is_purchase_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_sale_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT fk_uom_medicine FOREIGN KEY (medicine_id) REFERENCES medicines(medicine_id) ON DELETE CASCADE,
  CONSTRAINT uq_medicine_uom_name UNIQUE (medicine_id, uom_name),
  CONSTRAINT chk_uom_factor CHECK (conversion_factor > 0)
) ENGINE=InnoDB;
