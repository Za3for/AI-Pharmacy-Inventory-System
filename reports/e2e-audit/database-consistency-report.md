# Database Consistency Report

- **Host / Database:** `localhost` / `pharmacy_inventory` (MySQL `9.7.4`, `log_bin=ON`, `binlog_format=ROW`)
- **Smoke & Integrity Checks (`db.smoke.test.js` + `pharmacy-api.test.js`):** **PASS**
  - All 18+ core tables verified present (`branches`, `roles`, `users`, `categories`, `medicines`, `suppliers`, `batches`, `inventory`, `stock_movements`, `transfers`, `transfer_items`, `purchases`, `purchase_items`, `audit_logs`, `sales`, `sale_items`, `ai_recommendations`, `notifications`, plus audit/monitoring tables).
  - Atomic transactions verified for transfers, purchases, sales, and recommendation approvals (rejections/rollbacks leave inventory untouched).
  - Temporary E2E synthetic test users created during `e2e-rbac-live-audit.js` were cleanly removed in the `finally` block.
- **Replication / Failover / Cloud Backup:** **BLOCKED (Not Configured Locally)** — `SHOW REPLICA STATUS` returned 0 rows; no Standby DB or Cloud Backup storage configured in this local single-node environment.
