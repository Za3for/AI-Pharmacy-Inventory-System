# Final E2E Evidence Gap Analysis (No-Code-Change Audit)

- **Audit Timestamp:** 2026-12-06T00:08:38+02:00
- **Audit Mode:** Strictly Read-Only Verification (No code, database, or permission changes)
- **Honest Pre-Hackathon Verdict:** **READY WITH LIMITATIONS** *(Backend RBAC, Branch Isolation, Live AI 3-Agent Pipeline, Live Chatbot, and MySQL `ai_agents_ro` Security are genuinely verified live; however, full transactional business workflows in `ai-transfers-api.test.js` and `pharmacy-api.test.js` used mocked repositories, and authenticated multi-role browser UI click-throughs were not executed automatically.)*

---

## 1. Confirmed Live-Verified Workflows (`PASS` — Real HTTP + Real MySQL / AI)
| Workflow / Check | Account / Role | Actual Action & Endpoint / Script | Expected & Actual Result | Evidence Location |
|---|---|---|---|---|
| **User Creation → Approval → Login → RBAC** | `admin`, `manager`, `pharmacist`, `inventory_staff` (synthetic temp accounts on Branch 2) | `POST /api/users` → `PATCH /api/users/:id/approve` → `POST /api/auth/login` → 44 positive & negative (`403`) HTTP checks | **PASS:** All 44 RBAC assertions passed (`403` enforced directly by Backend on unauthorized create/delete branch, user list, audit start, simulation, sales, and approvals) | `backend/tests/integration/e2e-rbac-live-audit.js` |
| **Branch Isolation (Live MySQL)** | `manager`, `pharmacist`, `inventory_staff` (Branch 2) | `GET /api/inventory` & `GET /api/inventory?branch_id=1` | **PASS:** Returned strictly `branch_id=2` (`81` rows) and `403` when requesting `branch_id=1` | `backend/tests/integration/e2e-rbac-live-audit.js` |
| **AI 3-Agent Pipeline (Live MySQL RO)** | `ai_agents_ro` | `AI/run_audit_cli.py --scope FULL_INVENTORY` | **PASS:** Scanned `5` branches, `40` medicines → `271` Monitoring findings → `17` Decision recs → `17` Validation reviews under `db_user='ai_agents_ro'` | `AI/run_audit_cli.py` |
| **AI Read-Only DB Enforcement** | `ai_agents_ro@127.0.0.1` | `SHOW GRANTS` + 5 live write probes (`INSERT/UPDATE/DELETE`) | **PASS:** `GRANT SELECT` only; all 5 write attempts denied with MySQL error `1142` | `AI/run_simulation_cli.py` (`TEST_5`) |
| **Chatbot Live + Prompt-Injection** | `admin`, `pharmacist` | `POST /api/chatbot/ask` (4 queries including SQL `DELETE/UPDATE` injection) | **PASS:** 4/4 returned `HTTP 200` with read-only answers; DB untouched | `backend/tests/integration/e2e-rbac-live-audit.js` |
| **DB Schema & Live Read Smoke** | `pharmacy_app` | `db.smoke.test.js` | **PASS:** Connected to live MySQL and verified all core tables and read queries | `backend/tests/integration/db.smoke.test.js` |
| **Frontend Production Build & `/login` Load** | Unauthenticated | `npm run build` + browser check on `http://127.0.0.1:5173` | **PASS:** Build `exit code 0` (`656ms`), `/login` rendered with `0` console errors | `frontend/web-dashboard/dist/` |

---

## 2. Workflows Tested Only Through Mocked Repositories (`MOCKED`)
> **Important Gap Flagged:** In `reports/e2e-audit/workflow-test-results.md`, several full-transaction workflows were marked `PASS` based on `backend/tests/integration/ai-transfers-api.test.js` and `pharmacy-api.test.js`. Inspection confirms those integration suites **run real Express HTTP routes, middleware, controllers, and services, but mock `pool.getConnection` and `*Repository` methods** (`node:test` `mock.method`). Therefore, their end-to-end DB mutation coverage must be classified as **`MOCKED`** at the DB layer:

- **Transfer Recommendation → Approval → Execution → Inventory Update (`MOCKED` DB):** Tested end-to-end over HTTP in `ai-transfers-api.test.js` with mocked `pool.getConnection`, `transferRepository`, `recommendationRepository`, `notificationRepository`, and `auditLogger`.
- **Transfer Rejection → No Inventory Change (`MOCKED` DB / Unit):** Verified in `tests/unit/ai-and-transfers.test.js` and `ai-transfers-api.test.js` with mocked repositories.
- **Purchase Creation → Approval → Receive → Inventory Update (`MOCKED` DB):** Verified over HTTP in `pharmacy-api.test.js` with mocked repositories.
- **Sales Creation → FEFO Deduction → Return → Reports (`MOCKED` DB):** Verified over HTTP in `pharmacy-api.test.js` with mocked repositories.
- **Auth Rate-Limit / Brute-Force / Setup-Admin HTTP Pipeline (`MOCKED` DB):** Verified over HTTP in `api.test.js` with mocked repositories.

---

## 3. Workflows Not Tested (`NOT TESTED`) or Blocked (`BLOCKED`)
- **Authenticated Browser UI Walkthroughs by Role (`NOT TESTED`):**
  - `admin`, `manager`, `pharmacist`, and `inventory_staff` UI click-throughs in a live browser were **not** executed automatically because the browser subagent stopped at `/login` (`AUTH_REQUIRED`) without guessing credentials.
  - Specifically unverified via automated browser clicks: creating/approving a transfer in `/operations` UI, clicking Approve/Reject in `/recommendations` UI, recording a sale in `/sales` UI, and clicking `Run Full Simulation` in `/ai-monitoring` UI.
- **Live Non-Mocked Full Transactional E2E (`Recommendation Approve → MySQL Inventory Update → Audit Log`) (`NOT TESTED` against live MySQL):**
  - While each layer works individually and `ai-transfers-api.test.js` tests the full HTTP+Service flow with mocked DB, executing a full live `Approve` against `pharmacy_inventory` was intentionally avoided to preserve existing demo data.
- **Infrastructure Scenarios (`BLOCKED`):**
  - `TEST_6_DATABASE_REPLICATION` (no MySQL Read Replica provisioned)
  - `TEST_7_FAILOVER_AND_RECOVERY` (no Standby/Auto-Failover provisioned)
  - `TEST_8_BACKUP_AND_RESTORE` (no encrypted Cloud Backup Storage / staging restore target provisioned)

---

## 4. UI Coverage by Role
| Role | Routes Permitted (`Sidebar.jsx` & Backend) | Automated Browser Verified | Backend API Verified |
|---|---|---|---|
| **Unauthenticated** | `/login`, `/forgot-password`, `/reset-password` | **PASS** (`/login` rendered, 0 console errors) | **PASS** (`401` on `/api/users`) |
| **`admin`** | All routes (`/`, `/inventory`, `/medicines`, `/branches`, `/alerts`, `/operations`, `/recommendations`, `/reports`, `/sales`, `/chatbot`, `/users`, `/ai-monitoring`) | **NOT TESTED** | **PASS** (`6/6`) |
| **`manager`** | `/`, `/inventory`, `/medicines`, `/alerts`, `/operations`, `/recommendations`, `/reports`, `/sales`, `/chatbot` | **NOT TESTED** | **PASS** (`13/13`) |
| **`pharmacist`** | `/`, `/inventory`, `/medicines`, `/alerts`, `/operations`, `/recommendations`, `/reports`, `/sales`, `/chatbot` | **NOT TESTED** | **PASS** (`13/13`) |
| **`inventory_staff`** | `/`, `/inventory`, `/medicines`, `/alerts`, `/operations`, `/recommendations`, `/chatbot` | **NOT TESTED** | **PASS** (`12/12`) |

---

## 5. Live Data Synchronization Assessment
- **Mechanism Observed:** `AiMonitoringCenter.jsx` and `Recommendations.jsx` fetch data on mount (`useEffect`), on explicit action callbacks (`loadData()` / `load()` after Approve, Reject, Escalate, Report Shortage), and on manual `Refresh` clicks. `AiAuditPanel.jsx` uses short-interval polling (`getAuditProgressOnly`) **only while an AI Audit is `RUNNING`**.
- **Cross-Session Behavior:** There are **no WebSockets or Server-Sent Events (`EventSource`)** pushing changes across two separate logged-in browsers. Changes made by Staff (e.g., escalating a shortage) persist in MySQL immediately and appear in the Admin session when the Admin navigates to `/recommendations`, reloads, or clicks `Refresh`.

---

## 6. Remaining Risks Before Hackathon Demo
1. **Low/Medium Risk:** Authenticated UI interactions (forms, modals, button states) have not been clicked end-to-end by an automated browser across all 4 roles — recommended to do one quick manual click-through as Admin + Staff before the Hackathon demo.
2. **Low Risk:** Cross-user updates require page reload / `Refresh` click (not WebSocket push).
3. **Production-Only Blocker (Not Blocking Hackathon Demo):** Read Replica, Standby Failover, and Cloud Backup Storage are not provisioned locally.
