-- ==========================================
-- Migration 008: M8 — Internal Branch Sub-Locations
-- (Shelf / Fridge / Vault / Quarantine / Storage)
-- Safe & 100% Additive with Composite Branch-Location FKs
-- ==========================================

-- 1. INTERNAL SUB-LOCATIONS PER BRANCH (Odoo stock.location)
CREATE TABLE IF NOT EXISTS branch_locations (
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
) ENGINE=InnoDB;

-- 2. PER-LOCATION BATCH ALLOCATION (Composite FK enforces same branch_id)
CREATE TABLE IF NOT EXISTS inventory_location_stock (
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
) ENGINE=InnoDB;

-- 3. INTERNAL LOCATION TRANSFER LOG (Composite FKs enforce same branch_id)
CREATE TABLE IF NOT EXISTS location_transfers (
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
) ENGINE=InnoDB;
