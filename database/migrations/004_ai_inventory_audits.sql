-- Migration 004: AI Inventory Audit & Analysis System Tables
-- Strictly separated from operational inventory tables.
-- AI Agents remain READ-ONLY; only the Backend writes to these audit tables.

CREATE TABLE IF NOT EXISTS inventory_audits (
  audit_id VARCHAR(40) PRIMARY KEY,
  trace_id VARCHAR(64) NOT NULL,
  audit_scope ENUM(
    'FULL_INVENTORY',
    'STOCK_SHORTAGE',
    'SURPLUS_INVENTORY',
    'EXPIRATION_RISK',
    'STOCK_DISTRIBUTION'
  ) NOT NULL DEFAULT 'FULL_INVENTORY',
  branch_ids_json JSON NULL,
  selected_branches_label VARCHAR(255) NOT NULL DEFAULT 'All Branches',
  status ENUM('PENDING', 'RUNNING', 'COMPLETED', 'PARTIALLY_FAILED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  current_stage TINYINT UNSIGNED NOT NULL DEFAULT 1,
  snapshot_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  branches_analyzed INT UNSIGNED NOT NULL DEFAULT 0,
  medicines_analyzed INT UNSIGNED NOT NULL DEFAULT 0,
  total_findings INT UNSIGNED NOT NULL DEFAULT 0,
  total_recommendations INT UNSIGNED NOT NULL DEFAULT 0,
  validated_count INT UNSIGNED NOT NULL DEFAULT 0,
  rejected_count INT UNSIGNED NOT NULL DEFAULT 0,
  summary_json JSON NULL,
  insights_json JSON NULL,
  error_message TEXT NULL,
  triggered_by INT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  CONSTRAINT fk_audit_triggered_by FOREIGN KEY (triggered_by) REFERENCES users(user_id) ON DELETE SET NULL,
  INDEX idx_audits_status_started (status, started_at DESC)
);

CREATE TABLE IF NOT EXISTS audit_events (
  event_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  audit_id VARCHAR(40) NOT NULL,
  trace_id VARCHAR(64) NOT NULL,
  step_number TINYINT UNSIGNED NOT NULL,
  step_name VARCHAR(80) NOT NULL,
  agent_name VARCHAR(60) NULL,
  status ENUM('Pending', 'Running', 'Completed', 'Failed', 'Skipped') NOT NULL DEFAULT 'Pending',
  message VARCHAR(500) NULL,
  metadata_json JSON NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  duration_ms INT UNSIGNED NULL,
  CONSTRAINT fk_event_audit FOREIGN KEY (audit_id) REFERENCES inventory_audits(audit_id) ON DELETE CASCADE,
  INDEX idx_audit_events_audit_step (audit_id, step_number)
);

CREATE TABLE IF NOT EXISTS audit_findings (
  finding_id VARCHAR(48) PRIMARY KEY,
  audit_id VARCHAR(40) NOT NULL,
  medicine_id INT NOT NULL,
  branch_id INT NOT NULL,
  problem_category ENUM(
    'STOCK_SHORTAGE',
    'SURPLUS_INVENTORY',
    'EXPIRATION_RISK',
    'EXPIRED_STOCK',
    'DISTRIBUTION_IMBALANCE',
    'DATA_INCONSISTENCY'
  ) NOT NULL,
  current_stock DECIMAL(12, 2) NOT NULL DEFAULT 0,
  required_stock DECIMAL(12, 2) NOT NULL DEFAULT 0,
  variance_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
  severity ENUM('CRITICAL', 'WARNING', 'INFO') NOT NULL DEFAULT 'INFO',
  supporting_evidence TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_finding_audit FOREIGN KEY (audit_id) REFERENCES inventory_audits(audit_id) ON DELETE CASCADE,
  CONSTRAINT fk_finding_medicine FOREIGN KEY (medicine_id) REFERENCES medicines(medicine_id),
  CONSTRAINT fk_finding_branch FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
  INDEX idx_findings_audit_cat (audit_id, problem_category, severity)
);

CREATE TABLE IF NOT EXISTS audit_recommendations (
  recommendation_id VARCHAR(48) PRIMARY KEY,
  audit_id VARCHAR(40) NOT NULL,
  medicine_id INT NOT NULL,
  source_branch_id INT NULL,
  destination_branch_id INT NOT NULL,
  recommendation_type ENUM('TRANSFER', 'PURCHASE', 'HOLD') NOT NULL DEFAULT 'TRANSFER',
  proposed_transfer_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
  recommended_purchase_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
  avg_daily_demand DECIMAL(12, 4) NULL,
  safety_stock_qty DECIMAL(12, 2) NULL,
  calculation_explanation TEXT NULL,
  expected_impact VARCHAR(500) NULL,
  priority ENUM('HIGH', 'MEDIUM', 'LOW') NOT NULL DEFAULT 'MEDIUM',
  validation_status ENUM('VALIDATED', 'REJECTED', 'WARNING') NOT NULL DEFAULT 'VALIDATED',
  approval_status ENUM('PENDING', 'APPROVED', 'REJECTED', 'OUTDATED', 'EXECUTED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  inventory_snapshot_qty DECIMAL(12, 2) NULL,
  executed_entity_type VARCHAR(40) NULL,
  executed_entity_id INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_rec_audit FOREIGN KEY (audit_id) REFERENCES inventory_audits(audit_id) ON DELETE CASCADE,
  CONSTRAINT fk_audit_rec_med FOREIGN KEY (medicine_id) REFERENCES medicines(medicine_id),
  CONSTRAINT fk_audit_rec_src FOREIGN KEY (source_branch_id) REFERENCES branches(branch_id),
  CONSTRAINT fk_audit_rec_dst FOREIGN KEY (destination_branch_id) REFERENCES branches(branch_id),
  INDEX idx_audit_recs_status (audit_id, approval_status, validation_status)
);

CREATE TABLE IF NOT EXISTS recommendation_validations (
  validation_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  audit_id VARCHAR(40) NOT NULL,
  recommendation_id VARCHAR(48) NOT NULL,
  is_valid TINYINT(1) NOT NULL DEFAULT 1,
  validation_status ENUM('ACCEPTED', 'REJECTED', 'WARNING') NOT NULL DEFAULT 'ACCEPTED',
  recalculated_qty DECIMAL(12, 2) NULL,
  source_stock_verified TINYINT(1) NOT NULL DEFAULT 1,
  safety_stock_verified TINYINT(1) NOT NULL DEFAULT 1,
  expiry_verified TINYINT(1) NOT NULL DEFAULT 1,
  rejection_reason TEXT NULL,
  warnings_json JSON NULL,
  validated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_val_audit FOREIGN KEY (audit_id) REFERENCES inventory_audits(audit_id) ON DELETE CASCADE,
  CONSTRAINT fk_val_rec FOREIGN KEY (recommendation_id) REFERENCES audit_recommendations(recommendation_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS recommendation_approvals (
  approval_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  recommendation_id VARCHAR(48) NOT NULL,
  audit_id VARCHAR(40) NOT NULL,
  reviewer_user_id INT NOT NULL,
  decision ENUM('APPROVED', 'REJECTED') NOT NULL,
  review_note TEXT NULL,
  live_revalidation_passed TINYINT(1) NOT NULL DEFAULT 1,
  revalidation_message VARCHAR(500) NULL,
  executed_operation_id INT NULL,
  reviewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_app_rec FOREIGN KEY (recommendation_id) REFERENCES audit_recommendations(recommendation_id) ON DELETE CASCADE,
  CONSTRAINT fk_app_audit FOREIGN KEY (audit_id) REFERENCES inventory_audits(audit_id) ON DELETE CASCADE,
  CONSTRAINT fk_app_user FOREIGN KEY (reviewer_user_id) REFERENCES users(user_id)
);
