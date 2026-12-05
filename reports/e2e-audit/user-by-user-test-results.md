# User-by-User Live RBAC Test Results

Executed live against `http://127.0.0.1:5000/api` (`backend/tests/integration/e2e-rbac-live-audit.js`) using isolated synthetic test users assigned to Branch 2 (`Maadi Branch`), approved via `PATCH /api/users/:id/approve`, logged in via `POST /api/auth/login`, and cleaned up afterwards.

## 1. `admin` — **6 / 6 PASS**
- `GET /api/users` → 200 (**PASS**)
- `GET /api/branches` → 200 (**PASS**)
- `GET /api/inventory` (All branches) → 200 (**PASS**)
- `GET /api/inventory?branch_id=2` → 200 (**PASS**)
- `GET /api/simulation/infra` → 200 (**PASS**)
- `GET /api/reports/audit-logs` → 200 (**PASS**)

## 2. `manager` (Branch 2) — **13 / 13 PASS**
- Allowed: `GET /branches` (200), `GET /inventory` (200), `GET /sales` (200), `GET /transfers` (200), `GET /audits` (200)
- Denied (Backend `403` verified directly): `POST /branches`, `DELETE /branches/1`, `GET /users`, `POST /audits`, `GET /simulation/runs`, `GET /reports/audit-logs`, `GET /inventory?branch_id=1`
- Branch isolation: `GET /inventory` returned **only** `branch_id=2` (`81 rows`, 0 leaks) (**PASS**)

## 3. `pharmacist` (Branch 2) — **13 / 13 PASS**
- Allowed: `GET /inventory` (200), `GET /sales` (200), `GET /recommendations` (200)
- Denied (Backend `403` verified directly): `GET /users`, `GET /branches`, `DELETE /branches/1`, `POST /products/medicines`, `PATCH /transfers/1/approve`, `PATCH /purchases/1/approve`, `PATCH /recommendations/1/approve`, `POST /inventory/adjust`, `GET /inventory?branch_id=1`
- Branch isolation: `GET /inventory` returned **only** `branch_id=2` (`81 rows`, 0 leaks) (**PASS**)

## 4. `inventory_staff` (Branch 2) — **12 / 12 PASS**
- Allowed: `GET /inventory` (200), `GET /transfers` (200), `GET /purchases` (200)
- Denied (Backend `403` verified directly): `GET /users`, `GET /branches`, `DELETE /branches/1`, `GET /sales`, `PATCH /transfers/1/approve`, `PATCH /purchases/1/approve`, `PATCH /recommendations/1/approve`, `GET /inventory?branch_id=1`
- Branch isolation: `GET /inventory` returned **only** `branch_id=2` (`81 rows`, 0 leaks) (**PASS**)
