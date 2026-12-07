# Comprehensive Read-Only Bug Bounty & QA Audit Report — AI Pharmacy Inventory System

- **Audit Date:** 2026-12-07
- **Scope:** Full read-only forensic audit across `backend/`, `AI/`, `database/`, and `frontend/web-dashboard/`
- **Constraint Compliance:** Zero files modified in `backend/`, `frontend/`, `AI/`, or `database/`; no configuration changed; nothing pushed to GitHub; no leftover test data or temporary scripts.
- **Findings Summary:** `0 Critical` | `2 High` | `4 Medium` | `2 Low` | `1 Info` (**Total: 9 Findings**, ordered from most severe to least)

---

## Summary Table

| ID | Severity | Category | Location | Title |
|---|---|---|---|---|
| **BB-01** | **High** | Code / Logic | `backend/src/features/sales/sale.service.js:209-262` | Unbounded sales returns exceeding originally sold quantity |
| **BB-02** | **High** | Flow / DB | `backend/src/features/audits/audit.service.js:440-467` | Audit recommendation approval creates `approved` transfer without reserving stock (`reserved_quantity`) or splitting FEFO batches |
| **BB-03** | **Medium** | Code / Reports | `backend/src/features/sales/sale.validator.js:23-31` | Inverted date range (`from > to`) accepted silently in sales query |
| **BB-04** | **Medium** | Frontend / Reports | `frontend/web-dashboard/src/pages/Sales.jsx:85-87` | POS estimated unit price falls back to `0 EGP` when medicine is absent from latest 100 sales |
| **BB-05** | **Medium** | Security | `frontend/web-dashboard/src/services/authStore.js:1-24` | JWT access token stored in `sessionStorage` (XSS-accessible vs `httpOnly` cookie) |
| **BB-06** | **Medium** | Reports | `frontend/web-dashboard/src/pages/Reports.jsx:1-172` | Reports page lacks date-range filters, pagination, and CSV/PDF export |
| **BB-07** | **Low** | UI-UX | `frontend/web-dashboard/src/components/SystemSimulationPanel.jsx:274-295` | Inspect modal lacks `Escape` key dismissal and keyboard focus trap (WCAG) |
| **BB-08** | **Low** | UI-UX | `frontend/web-dashboard/src/index.css:838-850` | Mobile sidebar drawer uses hardcoded `left: 0` instead of logical CSS for RTL Arabic mode |
| **BB-09** | **Info** | Security / Deps | `backend/package.json:30-33` | Transitive vulnerabilities in `devDependencies` (`newman` v6.2.3); `0` in production/frontend |

---

## Detailed Findings (Ordered Most Severe → Least)

### BB-01 — Unbounded Sales Returns Exceeding Originally Sold Quantity
- **ID & Severity & Category:** `BB-01` | **High** | **Code / Logic**
- **Exact Location:** `backend/src/features/sales/sale.service.js` (`recordReturn`, lines 209–262) and `backend/src/features/sales/sale.validator.js` (`validateSaleReturn`, lines 104–140).
- **Description:** `recordReturn` allows any `pharmacist`, `manager`, or `admin` to submit `POST /api/sales/return` for any existing `batch_id` and any positive integer `quantity` without verifying that the batch was actually sold at that branch or that cumulative returned units do not exceed cumulative sold units.
- **Root Cause:** `recordReturn` does not reference a `sale_id` (`reference_id: null` on line 238) and performs no aggregation check against `sale_items` / `stock_movements` (`movement_type = 'sale'` minus `movement_type = 'return'`) before calling `inventoryRepository.upsertInventoryDelta(..., +quantity)`.
- **Steps to Reproduce:**
  1. Log in as a `pharmacist` in Branch 1.
  2. Call `POST /api/sales/return` with `{ "branch_id": 1, "batch_id": 1, "quantity": 500 }` even if 0 units of batch 1 were ever sold.
  3. Observe `201 Created`, inventory quantity increased by `+500`, and `refund_amount` calculated for 500 units.
- **Proposed Fix:** Require `sale_id` (or validate cumulative `SUM(sold) - SUM(returned) >= quantity` for `(branch_id, batch_id)` inside the `withTransaction` lock) before crediting inventory:
  ```js
  const [[totals]] = await conn.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN movement_type = 'sale' THEN quantity ELSE 0 END), 0) AS sold_qty,
       COALESCE(SUM(CASE WHEN movement_type = 'return' THEN quantity ELSE 0 END), 0) AS returned_qty
     FROM stock_movements
     WHERE branch_id = ? AND batch_id = ? FOR UPDATE`,
    [targetBranchId, batch_id],
  );
  if (Number(totals.sold_qty) - Number(totals.returned_qty) < quantity) {
    throw new AppError("Return quantity exceeds previously sold units for this batch.", 400);
  }
  ```
- **Impact Analysis:**
  - **(a) Could fixing it affect other working features?** Only affects `POST /api/sales/return`; normal returns of previously sold items continue working.
  - **(b) Could it break or alter the current flow?** Automated or manual tests that call `/sales/return` on a batch with zero prior sales would now receive `400 Bad Request` (as intended).
  - **(c) Which test should be run after the fix?** `npm run test:unit` (`saleService` suite) + an E2E sale-then-return test and an over-return rejection test.

---

### BB-02 — Audit Recommendation Approval Creates `approved` Transfer Without Reserving Stock or Splitting FEFO Batches
- **ID & Severity & Category:** `BB-02` | **High** | **Flow / DB**
- **Exact Location:** `backend/src/features/audits/audit.service.js` (`approveRecommendation`, lines 440–467).
- **Description:** When an admin or manager approves a `TRANSFER` recommendation from an AI Audit (`POST /api/audits/recommendations/:id/approve`), `audit.service.js` inserts an `approved` transfer and a single `transfer_items` row using `LIMIT 1` batch without incrementing `inventory.reserved_quantity` and without splitting across multiple FEFO batches if the first batch has fewer units than `proposed_transfer_qty`.
- **Root Cause:** Unlike `recommendation.service.js` (lines 135–185, which calls `saleRepository.lockFefoBatchesForMedicine` and `transferRepository.reserveInventoryTx`), `audit.service.js` uses a custom `INSERT INTO transfers` without calling `reserveInventoryTx` or looping over FEFO batches.
- **Steps to Reproduce:**
  1. Run a Full AI Audit and approve a `TRANSFER` recommendation via `POST /api/audits/recommendations/:id/approve`.
  2. Inspect `inventory.reserved_quantity` on the source branch for that medicine — it remains `0`.
  3. Sell the same stock at the source branch before dispatching the transfer, or try dispatching when `batchRows[0]` had fewer units than `proposed_transfer_qty`.
- **Proposed Fix:** Reuse `saleRepository.lockFefoBatchesForMedicine` and `transferRepository.reserveInventoryTx` inside `approveRecommendation`'s transaction loop (matching `recommendation.service.js:135-185`).
- **Impact Analysis:**
  - **(a) Could fixing it affect other working features?** Keeps `reserved_quantity` consistent with `transfer.service.js` dispatch/cancel/reject flows.
  - **(b) Could it break or alter the current flow?** No; it prevents `dispatchTransfer` failures and overselling reserved transfer stock.
  - **(c) Which test should be run after the fix?** `npm run test:unit` + approve an audit transfer recommendation, verify `reserved_quantity` increases, then dispatch and complete it.

---

### BB-03 — Inverted Date Range (`from > to`) Accepted Silently in Sales Query
- **ID & Severity & Category:** `BB-03` | **Medium** | **Code / Reports**
- **Exact Location:** `backend/src/features/sales/sale.validator.js` (`validateGetSalesQuery`, lines 23–31).
- **Description:** `validateGetSalesQuery` validates `from` and `to` individually as `YYYY-MM-DD`, but never checks whether `from > to`. Submitting `?from=2026-12-31&to=2026-01-01` silently returns `200 OK` with `0` rows instead of `400 Bad Request`.
- **Root Cause:** Missing cross-field comparison `if (filters.from && filters.to && filters.from > filters.to)` in `validateGetSalesQuery`.
- **Steps to Reproduce:** Send `GET /api/sales?from=2026-12-31&to=2026-01-01` with a valid JWT.
- **Proposed Fix:**
  ```js
  if (filters.from && filters.to && filters.from > filters.to) {
    return next(new AppError("'from' date cannot be after 'to' date.", 400));
  }
  ```
- **Impact Analysis:**
  - **(a) Could fixing it affect other working features?** No.
  - **(b) Could it break or alter the current flow?** Only rejects invalid inverted date filters with a clear `400` message.
  - **(c) Which test should be run after the fix?** `npm run test:unit` + `GET /api/sales?from=2026-12-31&to=2026-01-01`.

---

### BB-04 — POS Estimated Unit Price Falls Back to `0 EGP` When Medicine Has No Recent Sale
- **ID & Severity & Category:** `BB-04` | **Medium** | **Frontend / Reports**
- **Exact Location:** `frontend/web-dashboard/src/pages/Sales.jsx` (lines 84–87).
- **Description:** In the POS sale form, `estimatedUnitPrice` is looked up from `salesHistory` (last 100 sales) instead of `selectedBatch.sellingPrice` / `inventory`. If a medicine has no recent sale in `salesHistory`, the POS summary displays `0 EGP` even though the backend charges the batch's actual `selling_price`.
- **Root Cause:** `Sales.jsx:85-86` queries `salesHistory.find(...)` rather than reading `selling_price` from the already-loaded `inventory` / `selectedBatch` object.
- **Steps to Reproduce:**
  1. Open `/sales` and select a medicine that has inventory in stock but no row in the latest 100 `salesHistory` items.
  2. Observe `Estimated Total: 0 EGP` in the UI before submitting, then submit and see a non-zero total recorded in `History & Returns`.
- **Proposed Fix:** Prefer `Number(selectedBatch?.sellingPrice ?? matchedSaleRow?.unitPrice ?? 0)` (exposing `selling_price` in the normalized inventory item in `pharmacyApi.js`).
- **Impact Analysis:**
  - **(a) Could fixing it affect other working features?** Improves POS accuracy; backend billing is already accurate.
  - **(b) Could it break or alter the current flow?** No.
  - **(c) Which test should be run after the fix?** `npm run build` in `frontend/web-dashboard` + verify `/sales` displays accurate unit price for every medicine.

---

### BB-05 — JWT Access Token Stored in `sessionStorage` (Accepted Trade-Off)
- **ID & Severity & Category:** `BB-05` | **Medium** | **Security**
- **Exact Location:** `frontend/web-dashboard/src/services/authStore.js` (lines 1–24).
- **Description:** The JWT token is stored in `sessionStorage` (`pharmacy_session`) rather than an `httpOnly` cookie, meaning any future XSS vulnerability could read the token via JavaScript.
- **Root Cause:** Cross-origin deployment (`vercel.app` ↔ `railway.app`) where third-party `httpOnly` cookies are blocked by default in Safari/Incognito/Brave.
- **Steps to Reproduce:** Log in and inspect `sessionStorage.getItem('pharmacy_session')` in Browser DevTools.
- **Proposed Fix:** For commercial production on a unified custom domain, migrate to `httpOnly; Secure; SameSite=Lax` cookies; keep `sessionStorage` with strict XSS hygiene (`0` `dangerouslySetInnerHTML`) for the current cross-domain demo setup.
- **Impact Analysis:**
  - **(a) Could fixing it affect other working features?** Yes — migrating to cross-site cookies requires `CORS credentials: true` and breaks login in browsers blocking third-party cookies.
  - **(b) Could it break or alter the current flow?** Yes, across Safari/Incognito unless unified under one domain.
  - **(c) Which test should be run after the fix?** Cross-browser login/refresh E2E across Chrome, Safari, and Incognito.

---

### BB-06 — Reports Page Lacks Date-Range Filters, Pagination, and CSV/PDF Export
- **ID & Severity & Category:** `BB-06` | **Medium** | **Reports**
- **Exact Location:** `frontend/web-dashboard/src/pages/Reports.jsx` (lines 1–172).
- **Description:** While `/reports` displays live branch stock, daily/medicine sales charts, and `Audit Logs` (`?tab=audit`), it lacks date-range (`from`/`to`) filtering, pagination on large `Activity & Audit Log` tables, and CSV/PDF export buttons.
- **Root Cause:** `getReportsOverview()` fetches a fixed snapshot without query parameters for date filtering/pagination or client-side CSV/print export.
- **Steps to Reproduce:** Navigate to `/reports` or `/reports?tab=audit`; observe no date picker, pagination controls, or CSV/PDF export button.
- **Proposed Fix:** Add `from`/`to` date inputs, client-side or server-side pagination, and a safe CSV export helper (escaping formula-injection prefixes `=`, `+`, `-`, `@`).
- **Impact Analysis:**
  - **(a) Could fixing it affect other working features?** No.
  - **(b) Could it break or alter the current flow?** No; purely additive UX enhancement.
  - **(c) Which test should be run after the fix?** `npm run build` + verify CSV export opens cleanly without `NaN`/`undefined` cells.

---

### BB-07 — Simulation Inspect Modal Lacks `Escape` Key Dismissal & Focus Trap (WCAG)
- **ID & Severity & Category:** `BB-07` | **Low** | **UI-UX**
- **Exact Location:** `frontend/web-dashboard/src/components/SystemSimulationPanel.jsx` (lines 274–295).
- **Description:** The `Simulation Run Details` modal renders with `role="dialog" aria-modal="true"` and closes on backdrop click or `Close` button, but does not listen for `Escape` key press or trap keyboard focus inside the dialog.
- **Root Cause:** Missing `keydown` (`Escape`) listener in `SystemSimulationPanel.jsx`.
- **Steps to Reproduce:** Open `/ai-monitoring` → `Simulation Center` → click `Inspect` → press `Esc` on the keyboard.
- **Proposed Fix:** Add a `useEffect` `keydown` listener closing `inspectedRun` when `e.key === 'Escape'`.
- **Impact Analysis:** **(a)** No | **(b)** No | **(c)** `npm run build` + press `Esc` on Inspect modal.

---

### BB-08 — Mobile Sidebar Drawer Uses Hardcoded `left: 0` in RTL Mode
- **ID & Severity & Category:** `BB-08` | **Low** | **UI-UX**
- **Exact Location:** `frontend/web-dashboard/src/index.css` (lines 838–850).
- **Description:** At `@media (max-width: 900px)`, `.app-sidebar` uses `left: 0` and `transform: translateX(-100%)` rather than logical properties or `[dir="rtl"]` overrides, so when Arabic RTL is active on mobile screens, the drawer still slides from the left instead of the right.
- **Root Cause:** Physical CSS `left` property used instead of `inset-inline-start: 0` + `[dir="rtl"]` transform.
- **Steps to Reproduce:** Switch language to Arabic (`العربية`), resize viewport to `< 900px`, and open the mobile menu.
- **Proposed Fix:** Add `[dir="rtl"] .app-sidebar { left: auto; right: 0; transform: translateX(100%); }` inside `@media (max-width: 900px)`.
- **Impact Analysis:** **(a)** No | **(b)** No (only improves mobile RTL) | **(c)** `npm run build` + mobile viewport RTL check.

---

### BB-09 — Transitive Vulnerabilities in Backend `devDependencies` (`newman`)
- **ID & Severity & Category:** `BB-09` | **Info** | **Security / Code**
- **Exact Location:** `backend/package.json` (lines 30–33).
- **Description:** `npm audit` in `backend/` reports 21 advisories (`1 critical` in `handlebars`, `12 high`) originating exclusively from `newman` v6.2.3 in `devDependencies`. Production `dependencies` and `frontend/web-dashboard` have `0` vulnerabilities.
- **Root Cause:** `newman` pulls legacy `postman-runtime`, `lodash`, and `node-forge` sub-dependencies for local Postman CLI runs.
- **Steps to Reproduce:** Run `cd backend && npm audit`.
- **Proposed Fix:** Keep `--omit=dev` in production deploys (already active on Railway) or replace `newman` with native `node --test` suites when Postman CLI is no longer needed.
- **Impact Analysis:** **(a)** No | **(b)** No | **(c)** `npm ci --omit=dev && npm audit --omit=dev`.

---

## Cleanup Confirmation
- Strictly read-only inspection was performed (`git status` clean across `backend/`, `frontend/`, `AI/`, and `database/`).
- No live mutations or temporary database records were created during this audit.
