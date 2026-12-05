# Security Audit Report

- **Timestamp:** 2026-12-06T00:04:47+02:00

## 1. AI Database Read-Only Verification (**PASS**)
- Verified via `SHOW GRANTS FOR CURRENT_USER()` on `ai_agents_ro@127.0.0.1`: strictly `GRANT SELECT ON pharmacy_inventory.*`.
- Verified via 5 live MySQL write probes (`INSERT inventory`, `UPDATE inventory`, `DELETE inventory`, `UPDATE batches`, `DELETE sales`): all 5 denied with MySQL error `1142`.
- Verified Node.js subprocess env sanitization in `audit.service.js` and `simulation.service.js` + `AI/.env` precedence in `run_audit_cli.py` & `run_simulation_cli.py`.

## 2. Authentication, RBAC & Branch Isolation (**PASS**)
- Unauthenticated protected endpoints return `401 Unauthorized`.
- Invalid credentials return `401`, pending/inactive users return `403`.
- Brute-force lockout and IP rate-limiting verified in `api.test.js`.
- Direct backend `403 Forbidden` verified for `manager`, `pharmacist`, and `inventory_staff` on privileged endpoints and cross-branch `branch_id` requests.

## 3. Input Validation & Error Safety (**PASS**)
- Invalid path IDs (`/branches/abc`) return `400`; malformed JSON returns `400`; unknown routes return `404`.
- No database passwords, JWT secrets, or stack traces exposed in API responses or generated reports.
