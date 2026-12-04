# AI Pharmacy Inventory System — Backend API Contract

Base URL (Local): `http://localhost:5000`

## Authentication & Security
- **JWT Auth (Frontend / Users):** `Authorization: Bearer <token>`
- **AI Agents Read-Only Auth:** `X-Agent-Api-Key: <AI_AGENT_API_KEY>` (configured in `backend/.env`, never committed to Git).
  - Allowed on read-only endpoints (`GET /api/products/*`, `GET /api/suppliers*`, `GET /api/inventory*`, `GET /api/reports/*` except `audit-logs`, `GET /api/transfers*`, `GET /api/recommendations*`) and `POST /api/recommendations` (for Agent 2/3 validated recommendations).
  - Strictly blocked from modifying inventory, purchases, transfers, sales, or users.
- **CORS:** Configured via `CORS_ORIGIN` in `backend/.env` (comma-separated origins, e.g. `http://localhost:5173,http://localhost:3000`).
- **Rate Limits:**
  - `POST /api/auth/login`: 5 requests/minute per IP + 5-failure temporary account/IP lockout (15 min) + progressive throttling.
  - `POST /api/users`: 10 requests/15 min per IP.
  - Password endpoints (`/api/auth/change-password`, `/forgot-password`, `/reset-password`): 10 requests/15 min per IP.
  - General `/api`: 100 requests/15 min per IP.
- **Branch Isolation:** Non-`admin` users (`manager`, `pharmacist`, `inventory_staff`) are automatically scoped to their `branch_id` and receive `403` when accessing another branch.

## Endpoints Summary

### Health & Availability
- `GET /api/health` — Liveness probe (`200`)
- `GET /api/health/db` — Database readiness probe (`200` connected / `503` unavailable)
- `GET /api/protected` — Token verification test route

### Initial System Setup (One-Time Admin Bootstrap)
- `GET /api/auth/setup-status` — Returns `{ initialized: boolean, setup_required: boolean }` (call on Frontend startup to decide whether to show `/setup` or `/login`).
- `POST /api/auth/setup-admin` — `{ setup_secret, full_name, email, password, branch_id? }` -> `{ token, user }`.
  - Requires `ADMIN_SETUP_SECRET` in `.env` (fails closed with `403` if unset).
  - Rate limited to 5 requests/15 min per IP.
  - Permanently returns `403` once any `admin` user exists in the database.

### Auth & Password Management
- `POST /api/auth/login` — `{ email, password }` -> `{ token, user }`
- `PATCH /api/auth/change-password` — Auth required `{ current_password, new_password }`
- `POST /api/auth/forgot-password` — `{ email }`
- `POST /api/auth/reset-password` — `{ token, new_password }` (single-use cryptographic token)

### Profile
- `GET /api/profile` — Current user's profile
- `PATCH /api/profile` — Update own `full_name` and/or `email`

### Users, Approval & Roles (Admin Only)
- `GET /api/users?status=pending|active|inactive`
- `GET /api/users/:id`
- `POST /api/users` — `{ branch_id, role_id, full_name, email, password }` (created as `pending`)
- `PATCH /api/users/:id/approve` | `reject`
- `PATCH /api/users/:id/status` — `{ account_status: "active" | "inactive" }`
- `PATCH /api/users/:id/role` — `{ role_id }`
- `PATCH /api/users/:id/branch` — `{ branch_id }`
- `PATCH /api/users/:id/reset-password` — `{ new_password }`
- `GET /api/roles` | `GET /api/roles/:id` | `POST /api/roles` | `PATCH /api/roles/:id`

### Branches & Availability
- `GET /api/branches?is_active=true|false` (Admin/Manager)
- `GET /api/branches/:id` (Admin/Manager)
- `GET /api/branches/:id/availability` (Any authenticated user)
- `POST /api/branches` | `PATCH /api/branches/:id` | `PATCH /api/branches/:id/status` (Admin only)

### Products & Suppliers
- `GET /api/products/categories` | `POST /api/products/categories` | `PATCH /api/products/categories/:id`
- `GET /api/products/medicines?search=&category_id=&is_active=` | `GET /api/products/medicines/:id` | `POST` | `PATCH` | `PATCH /:id/status`
- `GET /api/products/batches?medicine_id=&expiring_before=&include_expired=` | `GET /api/products/batches/:id` | `POST` | `PATCH`
- `GET /api/suppliers?search=&is_active=` | `GET /api/suppliers/:id` | `POST` | `PATCH` | `PATCH /:id/status`

### Inventory & Movements
- `GET /api/inventory?branch_id=&medicine_id=&low_stock=&expiring_within_days=&include_expired=`
- `GET /api/inventory/movements?branch_id=&batch_id=&medicine_id=&movement_type=&limit=`
- `POST /api/inventory/adjust` — `{ branch_id?, batch_id, delta, reason }` (transactional)

### Purchases
- `GET /api/purchases?branch_id=&supplier_id=&status=` | `GET /api/purchases/:id`
- `POST /api/purchases` — `{ branch_id?, supplier_id, items: [{ medicine_id, quantity, unit_cost }], notes? }`
- `PATCH /api/purchases/:id/approve` | `reject` | `cancel` | `receive`

### Transfers (Inter-Branch Stock Rebalancing)
- `GET /api/transfers?branch_id=&status=` | `GET /api/transfers/:id`
- `POST /api/transfers` — `{ source_branch_id, destination_branch_id, items: [{ batch_id, quantity }], notes? }` (reserves `reserved_quantity`)
- `PATCH /api/transfers/:id/approve` | `reject` | `cancel` | `dispatch` | `complete`

### Sales & Returns (Real-Time FEFO Inventory Deduction)
- `GET /api/sales?branch_id=&type=sale|return&from=&to=&limit=`
- `POST /api/sales` — `{ branch_id?, items: [{ medicine_id, batch_id?, quantity }], notes? }`
- `POST /api/sales/return` — `{ branch_id?, batch_id, quantity, notes? }`

### Reports & AI Analytics
- `GET /api/reports/dashboard?branch_id=`
- `GET /api/reports/low-stock?branch_id=`
- `GET /api/reports/surplus-stock?branch_id=&multiplier=&min_excess=`
- `GET /api/reports/expiring-batches?branch_id=&days=&include_expired=`
- `GET /api/reports/sales-summary?branch_id=&days=` (includes `avg_daily_demand`)
- `GET /api/reports/audit-logs?action=&entity_type=&limit=` (Admin JWT only)

### AI Recommendations, Notifications & Read-Only Chatbot
- `GET /api/recommendations?branch_id=&type=&status=` | `GET /api/recommendations/:id`
- `POST /api/recommendations` (AI Agent key or Admin)
- `PATCH /api/recommendations/:id/approve` (re-checks live stock & executes Transfer or Purchase) | `reject`
- `GET /api/notifications?unread_only=true|false` | `PATCH /api/notifications/:id/read` | `PATCH /api/notifications/read-all`
- `POST /api/chatbot/ask` — `{ question, branch_id? }` (strictly read-only, branch-scoped)

## Postman Testing
Import `docs/postman/AI-Pharmacy-Inventory.postman_collection.json` and `docs/postman/AI-Pharmacy-Inventory.postman_environment.json`, or run automated suite:
```bash
cd backend
npm run test:all
```
