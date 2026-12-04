# Integration with the backend (Node + MySQL)

```
MySQL (Moamen) ──SELECT only──> SqlInventoryRepository ──> N2 → N3 → Agents 2+3 (shared allocation) → Agent 1 alerts
                                                                         │
                                          run_agents_job.py  ── POST /api/recommendations (X-Agent-Api-Key, status=pending)
Backend /api/chatbot/ask ── AI_CHATBOT_URL ──> run_chatbot_service.py (read-only tools; backend falls back to its own assistant if down)
```

## Run
```bash
pip install -e ".[mysql]"
export DB_HOST=... DB_PORT=3306 DB_USER=<select-only user> DB_PASSWORD=... DB_NAME=...   # same names as backend/.env
export BACKEND_URL=http://localhost:5000 AI_AGENT_API_KEY=...                           # same key as the backend
python run_agents_job.py --dry-run     # compute + print the payloads, send nothing
python run_agents_job.py               # publish pending recommendations (duplicates of pending rows are skipped)
python run_chatbot_service.py          # then set AI_CHATBOT_URL=http://localhost:8001/ in backend/.env
```
Never commit real keys; use environment variables only. Schedule `run_agents_job.py` (e.g. nightly).

## What is mapped
| AI model | Database | Note |
|---|---|---|
| Branch / Medicine | `branches` / `medicines` | `pack_size` = 1 (not in schema) |
| InventoryBatch | `inventory` JOIN `batches` | `batch_id` = `inventory_id` (a DB batch is shared by branches) |
| SaleRecord | `sale_items` JOIN `sales` | one record per sale item |
| InventoryTransaction | `stock_movements` | balance rebuilt by replaying backwards from current stock |
| ConfirmedTransfer | `transfers` + `transfer_items` | statuses `approved`, `in_transit`; pending ones are already inside `reserved_quantity` |
| OpenPurchaseOrder | `purchases` + `purchase_items` | statuses `approved`, `ordered`, `partially_received` |

Recommendation rows: one `transfer` row per source branch + one `purchase` row for the uncovered part; whole units only;
BLOCKED / NO_ACTION decisions are never sent; Agent 3's status goes into `validation_notes`.

## To agree with the team (interim choices in the code)
1. **Batch status**: `batches` has no status column. Derived: `AVAILABLE` if not expired else `EXPIRED`. Is that enough (quarantine/recall)?
2. **Expected arrival date** is missing on `transfers` and `purchases`, and **supplier MOQ** on `suppliers`. Without them incoming
   transfers/open POs are NOT counted in effective stock (safe but may over-order). Proposal: add `expected_arrival_date` and `moq`.
3. **`stock_movements`**: quantity is always positive, adjustments carry their sign only in `notes` ("-3: reason"). Proposal: add `balance_after` and a signed delta.
4. **Returns** are not linked to sales items, so `returned_quantity` is 0 (they do appear as `return` movements).
5. **Purchase approval**: does `PATCH /recommendations/:id/approve` need a supplier for purchase rows? The API row has none.
6. **Time zone** of `created_at` columns (used for day boundaries) and the day-boundary setting in `policy_config.json`.
7. **Duplicates**: the API has no uniqueness rule; the job skips an identical PENDING row (type, target, source, medicine). Consider expiring old pending rows server-side.
8. Business decisions still open: retention vs target (G2 / B-G2-SOON), stockout definition, evaluation thresholds.
