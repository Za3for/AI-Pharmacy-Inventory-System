# Live Full Software Test Report — AI Pharmacy Inventory System

- **Test Date:** 2026-12-07
- **Frontend (Vercel):** https://ai-pharmacy-inventory-system-one.vercel.app
- **Backend (Railway):** https://ai-pharmacy-inventory-system-production.up.railway.app
- **AI Service (Railway):** https://diligent-harmony-production.up.railway.app (connected internally to Backend)
- **Database:** Railway MySQL (`US East`)
- **Admin Account Preserved:** `msalah130272@gmail.com` (active & untouched)

---

## Executive Summary

| Section | Status | Summary |
|---|---|---|
| **1. Zero-Mock Audit** | **PASS** | `VITE_USE_MOCK=false` active; all 14 pages render live Railway MySQL data (5 branches, 30 medicines, 3,632 units, 17 AI recommendations, 60 AI alerts). |
| **2. E2E Workflows & Browser** | **PASS** | 0 console errors, 0 HTTP >= 400 errors across all pages & F5 refreshes; Sale+Return, Transfer (create -> approve -> dispatch -> complete), Purchase, 7-step Full AI Audit (`AUD-01239761`), Live Agents (`Healthy`, 16 runs), and Chatbot (`/chatbot`) all verified live. |
| **3. API Contract Audit** | **PASS** | All core mounted endpoints (`/api/health`, `/api/health/db`, `/api/profile`, `/api/branches`, `/api/inventory`, `/api/suppliers`, `/api/roles`, `/api/users`, `/api/sales`, `/api/transfers`, `/api/purchases`, `/api/recommendations`, `/api/monitoring/*`, `/api/audits`, `/api/notifications`, `/api/reports/low-stock`, `/api/chatbot/ask`) returned `200 OK`. |
| **4. Security, RBAC, IDOR & CORS** | **PASS** | Unauthenticated calls -> `401`; cross-branch IDOR (`Pharmacist`, `Staff`, `Manager`) -> `403`; privilege escalation -> `403`; CORS rejects untrusted origins and allows Vercel; production errors hide stack traces. |
| **5. Bounded Load & Concurrency** | **PASS** | **35 concurrent users / 15s:** `2,333` requests, `0%` error rate (`2,333 × 200`), `155.5 RPS`, `p50 = 176ms`, `p95 = 300ms`, `max = 987ms`. Race condition tests (`Promise.all`) prevented oversell (`1×201, 4×400`) and duplicate transfer receipt (`1×200, 2×400`). |
| **6. Cleanup & Readiness** | **PASS** | Test sale units returned (`45 -> 18 -> 45`), test transfer reversed (`3 -> 1`), test purchase cancelled, temporary test users (`13, 14, 15`) deactivated (`inactive`); `msalah130272@gmail.com` preserved. |

---

## Section 1: Zero-Mock Audit (Vercel Live UI)

Verified in live browser (`https://ai-pharmacy-inventory-system-one.vercel.app/`):
- **Dashboard (`/`):** 5 branches, 9 users, 3,632 units (30 medicines), Today Sales EGP 1,135 (19 units), 80 Critical Alerts, 17 Pending Approvals, Branch Stock Share (Main 51%, Maadi 12%, Zamalek 8%, Alexandria 21%, Giza 8%).
- **Branches (`/branches`):** 5 active branches (`MAIN-001`, `MAADI-002`, `ZAM-003`, `ALEX-004`, `GIZA-005`).
- **Users & Roles (`/users`):** Live team table (`Salah`, branch managers, pharmacists, inventory staff).
- **Inventory (`/inventory`):** Live batch rows (`Panadol Extra 500mg`, `Cefotax 1g Vial`, `Augmentin 1g Tablets`, `Lantus SoloStar Pen`, etc.).
- **Medicines (`/medicines`):** 30 live medicines with generic names, prices, min thresholds, and network totals.
- **Sales (`/sales`):** Live POS dropdown with all 30 medicines + `History & Returns (3)`.
- **Transfers & Orders (`/operations`):** Live `Transfers`, `Purchases`, `Receiving & Shipments`.
- **Recommendations (`/recommendations`) & Alerts (`/alerts`):** 17 pending AI recommendations, 80 Low Stock lines, 6 Expiring in 30 Days, 2 Expired Batches.
- **AI Agents Monitoring Center (`/ai-monitoring`):** `DB Connected (263ms)`, `3/3 Agents Active`, 60 open AI alerts, 17 pending approvals, 12 workflows.
- **Simulation Center (`/ai-monitoring?tab=simulation`), Reports (`/reports`), Audit Logs (`/reports?tab=audit`), AI Assistant (`/chatbot`):** All loaded live data.

---

## Section 2: Browser E2E, F5 Refresh & Live Workflows

### Browser Navigation & F5 Refresh
- **Console Errors:** `0`
- **Network >= 400 Errors:** `0`
- **F5 Refresh Verified (`200 OK`):** `/`, `/inventory`, `/ai-monitoring`, `/chatbot`.

### Live Transactional Workflows
1. **Sale + Return (`Pharmacist`, Branch 1):**
   - Initial batch available qty: `45`
   - `POST /api/sales` (qty `1`) -> `201 Created` (qty became `44`)
   - `POST /api/sales/return` (qty `1`) -> `201 Created` (qty restored to `45`)
2. **Transfer Workflow (`Inventory Staff` -> `Manager` -> `Admin` -> `Inventory Staff`):**
   - `POST /api/transfers` (Branch `1 -> 3`, qty `1`) -> `201 Created` (Transfer `#3`)
   - `PATCH /api/transfers/3/approve` (Manager) -> `200 OK`
   - `PATCH /api/transfers/3/dispatch` (Admin; Branch 3 Staff blocked with `403`) -> `200 OK`
   - `PATCH /api/transfers/3/complete` (3 concurrent requests by Branch 3 Staff) -> `[200, 400, 400]` (only 1 succeeded; duplicate receipt blocked)
   - Reverse transfer (`3 -> 1`) executed to restore exact branch balances.
3. **Purchase Workflow (`Inventory Staff`):**
   - `POST /api/purchases` (Branch `3`) -> `201 Created` (Purchase `#3`)
   - Branch 1 Manager `reject` blocked with `403` (cross-branch RBAC); cancelled cleanly (`200 OK`).
4. **Full AI Audit (`AUD-01239761`, `FULL_INVENTORY`):**
   - **STEP 1 (8ms):** Initializing Audit — `COMPLETED`
   - **STEP 2 (1105ms):** Reading Inventory Data (`5 branches & 30 medicines via root`) — `COMPLETED`
   - **STEP 3 (1096ms):** Monitoring Agent Analysis (`325 inventory findings`) — `COMPLETED`
   - **STEP 4 (3ms):** Decision Agent Calculations (`17 transfer/purchase proposals`) — `COMPLETED`
   - **STEP 5 (3ms):** Validation Agent Review (`17 valid, 0 rejected`) — `COMPLETED`
   - **STEP 6 (472ms):** Generating Audit Report — `COMPLETED`
   - **STEP 7 (1ms):** Audit Completed — `COMPLETED`
5. **Live Agents Overview:**
   - `Monitoring Agent`, `Decision Agent`, `Validation Agent`: all **`Healthy`**, `16` executions each, `100%` success rate, `Agent Quality (Analytical): 100% (17 validated / 0 rejected)`.
6. **AI Assistant (`/chatbot`):**
   - `POST /api/chatbot/ask` (`"Which medicines have low stock in Maadi Branch?"`) -> `200 OK` (`632ms`), returning live DB alert breakdown for Branch 2 (`DATA_QUALITY: 30, NEAR_EXPIRY: 1, STOCKOUT: 14, SURPLUS: 16`).

---

## Section 3: API Contract Audit

| Method & Endpoint | Status | Latency |
|---|---|---|
| `GET /api/health` | `200` | `145ms` |
| `GET /api/health/db` | `200` | `175ms` |
| `GET /api/profile` | `200` | `292ms` |
| `GET /api/branches` | `200` | `175ms` |
| `GET /api/inventory` | `200` | `156ms` |
| `GET /api/suppliers` | `200` | `206ms` |
| `GET /api/roles` | `200` | `151ms` |
| `GET /api/users` | `200` | `143ms` |
| `GET /api/sales` | `200` | `162ms` |
| `GET /api/transfers` | `200` | `153ms` |
| `GET /api/purchases` | `200` | `152ms` |
| `GET /api/recommendations` | `200` | `150ms` |
| `GET /api/monitoring/status` | `200` | `162ms` |
| `GET /api/monitoring/agents` | `200` | `190ms` |
| `GET /api/monitoring/history?range=7d` | `200` | `192ms` |
| `GET /api/monitoring/alerts` | `200` | `165ms` |
| `GET /api/monitoring/settings` | `200` | `152ms` |
| `GET /api/audits` | `200` | `155ms` |
| `GET /api/notifications` | `200` | `149ms` |
| `GET /api/reports/low-stock` | `200` | `152ms` |
| `POST /api/chatbot/ask` | `200` | `632ms` |

---

## Section 4: Live Security, RBAC & IDOR Audit

- **Unauthenticated Access:** `GET /branches`, `/inventory`, `/sales`, `/monitoring/status`, `/audits`, `/notifications` without JWT -> all returned **`401 Unauthorized`**.
- **Privilege Escalation:**
  - `Pharmacist` `POST /api/users` -> **`403`**
  - `Manager` `POST /api/users` -> **`403`**
  - `Pharmacist` `POST /api/audits` -> **`403`**
  - `Inventory Staff` `POST /api/audits` -> **`403`**
  - `Inventory Staff` `POST /api/sales` -> **`403`**
- **Cross-Branch IDOR:**
  - Branch 1 `Pharmacist` `GET /api/inventory?branch_id=2` -> **`403`**
  - Branch 3 `Inventory Staff` `PATCH /api/transfers/3/dispatch` (source Branch 1) -> **`403`**
  - Branch 1 `Manager` `PATCH /api/purchases/3/reject` (target Branch 3) -> **`403`**
- **CORS:** `Origin: https://evil-attacker.example.com` rejected (`Access-Control-Allow-Origin: null`); `Origin: https://ai-pharmacy-inventory-system-one.vercel.app` allowed.
- **Error Handling:** 404 responses contain no stack traces or `node_modules` paths (`NODE_ENV=production`).

---

## Section 5: Bounded Load & Concurrency Testing

### Bounded Load Test (35 Concurrent Users, 15 Seconds)
Targets: `/api/health/db`, `/api/inventory`, `/api/reports/low-stock`
- **Total Requests:** `2,333`
- **Successful (`200 OK`):** `2,333` (`100%`)
- **Error Rate:** `0.00%` (`0` errors, zero MySQL connection failures)
- **Throughput:** `155.5 req/s`
- **Latency:** `p50 = 176ms`, `p95 = 300ms`, `max = 987ms`

### Race Condition Tests (`Promise.all`)
1. **Concurrent Sale Oversell Prevention:** 5 simultaneous `POST /api/sales` calls each requesting `26` units out of `44` available on the same batch -> **`[201, 400, 400, 400, 400]`** (exactly 1 succeeded, 4 rejected; zero negative stock).
2. **Concurrent Transfer Receipt Prevention:** 3 simultaneous `PATCH /api/transfers/3/complete` calls -> **`[200, 400, 400]`** (exactly 1 succeeded, 2 rejected).

---

## Section 6: Minor UX Observations (Non-Blocking)

These UI/UX polish items were observed during browser testing and do not block core functionality or demo readiness:
1. **Chatbot Target Branch Dropdown:** Selecting a branch in `/chatbot`'s `Target Branch` dropdown does not automatically inject the branch into the question unless typed (e.g., `"in Maadi Branch"`), and the reply currently prints raw IDs (`Branch 2`, `medicine 1`).
2. **`/dashboard` Route:** Dashboard is served at `/`; navigating directly to `/dashboard` renders an empty page.
3. **`Agent Health` Card Latency:** Shows `Avg latency 0ms` on `/ai-monitoring` even though step durations and DB latency are measured.
4. **`/reports?tab=audit`:** Renders the full Reports page with `Activity Log` at the bottom rather than isolating an Audit Logs tab.

---

## Final Verdict

**System Status: READY FOR DEMO & COMMITTEE PRESENTATION (100% Core Functional, Secure, and Load-Verified).**
All test transactions were cleaned up/restored and `msalah130272@gmail.com` remains active and intact.
