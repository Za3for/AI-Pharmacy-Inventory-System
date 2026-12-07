-- Migration 005: Automatic AI Monitoring, Live Agent Executions & AI Alerts Center
-- All AI Agents remain strictly READ-ONLY (ai_agents_ro). Only Backend writes here.

CREATE TABLE IF NOT EXISTS monitoring_schedules (
  schedule_id INT PRIMARY KEY DEFAULT 1,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  is_paused TINYINT(1) NOT NULL DEFAULT 0,
  monitoring_interval_minutes INT UNSIGNED NOT NULL DEFAULT 15,
  expiry_interval_hours INT UNSIGNED NOT NULL DEFAULT 6,
  full_audit_interval_days INT UNSIGNED NOT NULL DEFAULT 7,
  included_branch_ids_json JSON NULL,
  near_expiry_days INT UNSIGNED NOT NULL DEFAULT 30,
  shortage_threshold_ratio DECIMAL(5, 2) NOT NULL DEFAULT 1.00,
  surplus_multiplier DECIMAL(5, 2) NOT NULL DEFAULT 2.00,
  auto_analyze_on_alert TINYINT(1) NOT NULL DEFAULT 1,
  last_run_at DATETIME NULL,
  next_run_at DATETIME NULL,
  last_audit_at DATETIME NULL,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS agent_executions (
  execution_id VARCHAR(48) PRIMARY KEY,
  agent_id VARCHAR(40) NOT NULL,
  agent_name VARCHAR(80) NOT NULL,
  trigger_type ENUM('SCHEDULED', 'EVENT', 'MANUAL') NOT NULL DEFAULT 'SCHEDULED',
  status ENUM('Healthy', 'Running', 'Idle', 'Delayed', 'Failed', 'Degraded') NOT NULL DEFAULT 'Healthy',
  duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  items_scanned INT UNSIGNED NOT NULL DEFAULT 0,
  issues_detected INT UNSIGNED NOT NULL DEFAULT 0,
  recommendations_generated INT UNSIGNED NOT NULL DEFAULT 0,
  accepted_count INT UNSIGNED NOT NULL DEFAULT 0,
  rejected_count INT UNSIGNED NOT NULL DEFAULT 0,
  metrics_json JSON NULL,
  error_message TEXT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  INDEX idx_agent_exec_agent_time (agent_id, started_at DESC)
);

CREATE TABLE IF NOT EXISTS inventory_alerts (
  alert_id VARCHAR(48) PRIMARY KEY,
  dedupe_key VARCHAR(120) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  medicine_id INT NOT NULL,
  branch_id INT NOT NULL,
  batch_number VARCHAR(80) NULL,
  detected_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
  expected_qty DECIMAL(12, 2) NULL,
  category ENUM(
    'STOCK_SHORTAGE',
    'SURPLUS_INVENTORY',
    'EXPIRATION_RISK',
    'TRANSFER_OPPORTUNITY',
    'PURCHASE_REQUIRED',
    'DATA_INCONSISTENCY',
    'UNUSUAL_CONSUMPTION',
    'AGENT_EXECUTION_FAILURE'
  ) NOT NULL,
  severity ENUM('Critical', 'High', 'Medium', 'Low', 'Informational') NOT NULL DEFAULT 'Medium',
  detecting_agent VARCHAR(80) NOT NULL DEFAULT 'Monitoring Agent',
  recommended_action VARCHAR(255) NULL,
  status ENUM('Open', 'Under Review', 'Resolved', 'Dismissed') NOT NULL DEFAULT 'Open',
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  calculation_details_json JSON NULL,
  related_recommendation_id VARCHAR(48) NULL,
  detected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  active_dedupe_key VARCHAR(120) GENERATED ALWAYS AS (
    CASE WHEN status IN ('Open', 'Under Review') THEN dedupe_key ELSE NULL END
  ) STORED,
  UNIQUE KEY uq_active_alert_dedupe (active_dedupe_key),
  INDEX idx_alerts_status_sev (status, severity, detected_at DESC)
);

CREATE TABLE IF NOT EXISTS monitoring_events (
  event_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  event_type VARCHAR(60) NOT NULL,
  actor_name VARCHAR(100) NULL,
  message VARCHAR(500) NOT NULL,
  metadata_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
