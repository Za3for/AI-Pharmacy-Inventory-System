# AI Pharmacy Inventory System — Master Roadmap

> **Last Updated:** 2026-12-14  
> **Live Production Baseline:** Commit `e132a0f` (`M1`–`M8` + Gemini Copilot + 27.6k Egyptian Catalog + `H1`–`H3` + `R1`–`R4` Live on Vercel + Railway)  
> **Audit Health Score:** `96 / 100` (0 Critical, 0 High, 0 Medium, 90/90 Backend Tests, 80 AI Tests + 1 xfail, 0 Production npm vulnerabilities, 0 Live HTTP 5xx, 0 Console Errors)

---

## Completed Foundation & Odoo-Grade ERP (`M1` – `M8`) ✅

- [x] **`M1` — Calculation & Workflow Integrity** (`66e4abb` / `a3a1f94`): Net Revenue (subtracting returns), Approved/Executed tab parity, audit deduplication, removed silent supplier/branch fallbacks.
- [x] **`M2` — Accessibility & UI/UX Polish** (`66e4abb` / `a3a1f94`): WCAG focus/skip-link/Escape/reduced-motion, 8-color DonutChart, compact topbar, Arabic headings.
- [x] **`M3` — Full CRUD & Suppliers Directory** (`66e4abb` / `a3a1f94`): Edit modals for Branches & Medicines + dedicated `/suppliers` page.
- [x] **`M4` — Inventory Valuation & Margin Reports** (`66e4abb` / `a3a1f94`): Branch-scoped `GET /api/reports/valuation` + IDOR unit tests + Valuation KPIs & per-branch table.
- [x] **Glassy Floating Overlay Sidebar & Global `ModalPortal`** (`a013fcc`, `cdcf16d`): 0px layout shift in LTR/RTL + viewport-centered modals directly under `document.body`.
- [x] **`M6` — POS Pro, Real USB Scanner, Multi-line Ops & Auth Recovery** (`af07914` / `1268f77`): Multi-item POS cart, hands-free HID barcode scanner, real WebUSB/Web Serial hardware detection (zero mock), XSS-safe receipt/waybill/PO printing, partial purchase receiving, Forgot/Reset Password UI, grouped AI monitoring notifications.
- [x] **Rebalance Deep-Link + Real EAN-13 Barcodes + 6 Doliprane Variants** (`0041405`, `2f9e65b`): Theme-aware deep-link highlight in `/recommendations`, valid GS1 Egypt EAN-13 barcodes on all products + 6 Doliprane variants seeded local & live.
- [x] **`M5` — Scrap / Expiry Write-off, Cycle Counts & Supplier Returns** (`244f8bd`): `Migration 006` (`ensureM5Schema.js`), atomic `FOR UPDATE` stock deductions, `adjustment_in`/`adjustment_out` movements, 3 new tabs in `/operations`.
- [x] **`M7` — Per-Branch Reordering Rules (`Orderpoints`), `removal_date` & `UoM`** (`116ccb0`): `Migration 007` (`ensureM7Schema.js`), per-branch `Min/Max/Multiple/Lead Time`, shelf removal date enforcement in POS & AI, UoM conversion units with single-default + cross-table barcode uniqueness + POS pack barcode scanning.
- [x] **`M8` — Internal Branch Sub-Locations (`Shelf / Fridge / Vault / Quarantine`)** (`5d70e4c`): `Migration 008` (`ensureM8Schema.js`) with Composite FKs `(branch_id, location_id)`, 4 auto-seeded locations per active branch, internal moves, and automatic Quarantine (`is_sellable = FALSE`) sale blocking in POS.

---

## Phase 1: Post-Audit Hardening & UI Polish (0 DB Migrations) ✅

- [x] **`H1` — Sync `inventory_location_stock` on Outbound Stock Deductions (`AUD-001` — High)** (`972f325` / `0be36d4`)
  - Added `reconcileSellableLocationsTx` inside transactions in `sale.service.js`, `inventory.service.js`, `purchase.service.js`, and `transfer.service.js` so `SUM(inventory_location_stock.quantity) <= inventory.quantity` is always preserved without touching `Quarantine`, plus Quarantine transfer guard & lock ordering.
- [x] **`H2` — Security Headers & Dependency Hardening (`AUD-002` CSP + `AUD-007`)** (`972f325` / `0be36d4`)
  - Tightened `Content-Security-Policy` & added `HSTS` in `frontend/web-dashboard/vercel.json` (removed `'unsafe-inline'` from `script-src`, removed `*.up.railway.app` & `localhost` from production `connect-src`, moved inline lang script to `public/lang-init.js`).
  - Added `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`, socket timeout & concurrency guard on the Railway AI service (`chatbot_service.py`).
  - Removed vulnerable `newman` from `backend/package.json` (`0` Production/Critical/High vulnerabilities), fail-closed `forgot-password`, RBAC on `/valuation` & `/sales-summary`, and allowlist validation on `POST /api/audits`.
- [x] **`H3` — Quick Dock Overlap, Table Responsiveness, AI 27.6k Performance & UX Polish** (`0be36d4`, `3c567e6`, `51e30c6`, `e132a0f`)
  - Eliminated AI N+1 & 165k-pair GIL freeze on 27.6k catalog (`SqlInventoryRepository` per-request snapshot caching + `get_tracked_medicine_ids` in `demand_average.py` & `tools.py`), restoring live `Gemini Copilot` Arabic/English responses (`~6–7s`) and `low-stock` (`168ms`).
  - Merged `Generic Name` under `Brand Name` in `Medicines.jsx`, cached medicines metadata for instant Page 2+ pagination (`FA-01`), cleaned Category dropdown to 150 items, grouped `Periodic AI Monitoring Report` in `AdminActionCenter.jsx`, fixed Mobile RTL Sidebar (`FA-02`), safe `**bold**` rendering in `Chatbot.jsx` (`FA-03`), dedicated bilingual `404` page, `<ScrollToTop />`, `#main-content`, and `--surface-1`/`--border-strong` modal tokens.

---

## Phase 2: Next-Gen AI Copilot & Smarter Agents

- [ ] **`AI-1` — Interactive LLM Chatbot (`Gemini Function Calling + Memory + Expanded Tools`)**
  - Replace rigid keyword routing with LLM Function Calling over safe, read-only DB tools (sales/profit comparisons, shortages, expiry risks, valuation, transfers, sub-locations, daily executive briefing) + multi-turn conversation memory (Egyptian Arabic & English).
- [ ] **`AI-2` — Chat-Driven Management via Confirmation Action Cards (`Human-in-the-Loop`)**
  - Allow branch/central managers to request approvals, transfers, or purchase orders from chat via interactive `Confirm / Cancel` cards executed with full RBAC & audit logging.
- [ ] **`AI-3` — Volatility-Resilient AI Agents (`Dynamic Safety Stock + Spike Freeze + Feedback Loop`)**
  - Compute Dynamic Safety Stock using demand standard deviation ($\sigma$) and lead time ($L$).
  - Freeze outbound transfer recommendations during sudden demand spikes (`UNUSUAL_CONSUMPTION`).
  - Full integration of `M7` (`order_multiple`, `max_quantity`, `lead_time_days`) & `M8` (`Quarantine` exclusion) + rejection-reason feedback loop + backtesting verification.

---

## Phase 3: Real-World Pharmacy Market Pilot (`Market Pilot Ready`)

- [ ] **`P1` — Excel / CSV Bulk Data Import Wizard**
  - Clean onboarding tool to import real pharmacy catalogs (medicines, barcodes, batches, expiry dates, stock quantities, cost/selling prices) into a clean non-demo database, followed by opening `Cycle Count`.
- [ ] **`P2` — POS Pro & Cashier Shifts (`Shift Closing / Z-Report`)**
  - Keyboard shortcuts (`F2` search, `F9` checkout), strip-level dispensing using `M7` UoM conversions, active-ingredient generic alternatives when out of stock, and end-of-shift cash/card/InstaPay reconciliation.
- [ ] **`P3` — Automated Manager Alerts (`WhatsApp / Telegram / Email`)**
  - Scheduled daily executive digest for owners/managers covering critical shortages, near-expiry stock, and pending approvals.
- [ ] **`P4` — Offline-First POS Queue**
  - Local `IndexedDB` sale queue so branches can keep selling if internet drops, with automatic reconciliation once connectivity returns.

---

## Phase 4: Commercial SaaS Scale

- [ ] **`S1` — Insurance, Corporate Contracts & Supplier Accounting**
  - Syndicate/insurance co-pay billing, customer credit accounts, and supplier ledger/payables.
- [ ] **`S2` — Egypt ETA E-Receipt Integration & 80mm Thermal Printing**
  - Egyptian Tax Authority (`ETA`) electronic receipt signing/submission + instant thermal printer & cash drawer trigger.
- [ ] **`S3` — Multi-Tenancy, Automated Daily Backups & Persistent Security Store (`H4`)**
  - Full `tenant_id` isolation for onboarding multiple pharmacy chains, automated daily DB backups, and persistent MySQL/Redis storage for brute-force lockouts & password reset tokens (plus optional `HttpOnly` cookie auth).
