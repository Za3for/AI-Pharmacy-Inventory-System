-- Migration 012 (M8): Offline POS Idempotency Registry, Payment Splits, ETA e-Receipt Queue,
-- Medical Insurance Claims Aging, and Delivery Rider Custody
-- Safe to run by a DBA / CI migration user before starting the application under a least-privilege DML user.

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128) NULL,
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(32) NOT NULL DEFAULT 'cash',
  ADD COLUMN IF NOT EXISTS cash_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS card_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS insurance_copay DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS insurance_claim DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS sales_channel VARCHAR(32) NOT NULL DEFAULT 'POS_DIRECT';

CREATE TABLE IF NOT EXISTS sale_idempotency_keys (
  branch_id INT NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  sale_id INT NULL,
  response_json JSON NOT NULL,
  created_by INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (branch_id, idempotency_key),
  INDEX idx_sale_idem_branch_date (branch_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS eta_receipts_queue (
  queue_id INT AUTO_INCREMENT PRIMARY KEY,
  branch_id INT NOT NULL,
  sale_id INT NULL,
  receipt_uuid CHAR(36) NOT NULL,
  receipt_type ENUM('SALE','CREDIT_NOTE') NOT NULL DEFAULT 'SALE',
  total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  qr_payload TEXT NOT NULL,
  status ENUM('pending','submitted','valid','failed') NOT NULL DEFAULT 'pending',
  retry_count INT NOT NULL DEFAULT 0,
  last_error VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_eta_queue_branch_status (branch_id, status, created_at),
  CONSTRAINT fk_eta_queue_branch
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS insurance_claims (
  claim_id INT AUTO_INCREMENT PRIMARY KEY,
  branch_id INT NOT NULL,
  sale_id INT NULL,
  insurer_name VARCHAR(150) NOT NULL DEFAULT 'Medical Insurance',
  policy_number VARCHAR(100) NULL,
  copay_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  claim_amount DECIMAL(12,2) NOT NULL,
  collected_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status ENUM('pending','submitted','overdue','collected') NOT NULL DEFAULT 'pending',
  collected_at TIMESTAMP NULL,
  collected_by INT NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_insurance_claims_branch_status (branch_id, status, created_at),
  CONSTRAINT fk_insurance_claims_branch
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS delivery_custody (
  custody_id INT AUTO_INCREMENT PRIMARY KEY,
  branch_id INT NOT NULL,
  sale_id INT NULL,
  rider_name VARCHAR(150) NOT NULL DEFAULT 'Delivery Rider',
  delivery_code VARCHAR(32) NOT NULL,
  cod_amount DECIMAL(12,2) NOT NULL,
  settled_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status ENUM('out_for_delivery','delivered','settled') NOT NULL DEFAULT 'out_for_delivery',
  settled_at TIMESTAMP NULL,
  settled_by INT NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_delivery_custody_branch_status (branch_id, status, created_at),
  CONSTRAINT fk_delivery_custody_branch
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
