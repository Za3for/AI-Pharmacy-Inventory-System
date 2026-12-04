
# Data Quality Report

- **Source:** `data\synthetic`
- **Snapshot reference (`as_of`):** `2026-12-01`

## 1. Table Volume & Master Coverage
- **Branches:** 3 total (3 active)
- **Medicines:** 15 total (15 active)
- **Inventory Batches:** 98 rows
- **Sales History:** 2351 rows
- **Inventory Transactions:** 2459 rows
- **Confirmed Transfers:** 1 rows
- **Open Purchase Orders:** 2 rows (2 without supplier MOQ/pack metadata)

## 2. Batch Quality & Availability
- **Status counts:** `{'AVAILABLE': 96, 'EXPIRED': 1, 'UNAVAILABLE': 1}`
- **Empty (zero-quantity) batches (`quantity == 0`):** 47 of 98 (must be excluded from candidate/FEFO selection)
- **Expired batches (`expiry_date < as_of`):** 1
- **Near-expiry batches (`0 <= days <= 60`):** 3
- **Partially reserved batches (`reserved_quantity > 0`):** 1
- **Total physical quantity:** 1134.00 | **Total reserved quantity:** 10.00

## 3. Sales, Returns & Cancellations
- **Fully cancelled rows (`is_cancelled=True`):** 1
- **Rows with returns (`returned_quantity > 0`):** 1
- **Rows with partial cancellations (`cancelled_quantity > 0`):** 1
- **Branch-medicine days with multiple sale rows:** 198
- **Total gross quantity sold:** 5975.00 | **Total net quantity sold:** 5954.00

## 4. Ledger Integrity
- **Transaction types:** `{'OPENING_BALANCE': 47, 'PURCHASE_RECEIPT': 51, 'RETURN': 1, 'SALE': 2360}`
- **Minimum `balance_after`:** 0.0
- **Max absolute batch-vs-ledger diff (`|sum(delta) - batch.quantity|`):** 0.000000

## 5. Dataset Notes & Limitations
- 47 of 98 batches are empty (depleted zero-quantity batches retained for ledger audit; excluded from candidate/FEFO selection).
- Randomly generated series (MED-R1..MED-R9) barely cover partial reservations, near-expiry/expired batches, or in-transit transfers; scripted golden scenarios (MED-G1..MED-G6) cover all of those edge cases explicitly.

# Data Quality Report

- **Source:** `data\synthetic`
- **Snapshot reference (`as_of`):** `2026-12-01`

## 1. Table Volume & Master Coverage
- **Branches:** 3 total (3 active)
- **Medicines:** 15 total (15 active)
- **Inventory Batches:** 98 rows
- **Sales History:** 2351 rows
- **Inventory Transactions:** 2459 rows
- **Confirmed Transfers:** 1 rows
- **Open Purchase Orders:** 2 rows (2 without supplier MOQ/pack metadata)

## 2. Batch Quality & Availability
- **Status counts:** `{'AVAILABLE': 96, 'EXPIRED': 1, 'UNAVAILABLE': 1}`
- **Empty (zero-quantity) batches (`quantity == 0`):** 47 of 98 (must be excluded from candidate/FEFO selection)
- **Expired batches (`expiry_date < as_of`):** 1
- **Near-expiry batches (`0 <= days <= 60`):** 3
- **Partially reserved batches (`reserved_quantity > 0`):** 1
- **Total physical quantity:** 1134.00 | **Total reserved quantity:** 10.00

## 3. Sales, Returns & Cancellations
- **Fully cancelled rows (`is_cancelled=True`):** 1
- **Rows with returns (`returned_quantity > 0`):** 1
- **Rows with partial cancellations (`cancelled_quantity > 0`):** 1
- **Branch-medicine days with multiple sale rows:** 198
- **Total gross quantity sold:** 5975.00 | **Total net quantity sold:** 5954.00

## 4. Ledger Integrity
- **Transaction types:** `{'OPENING_BALANCE': 47, 'PURCHASE_RECEIPT': 51, 'RETURN': 1, 'SALE': 2360}`
- **Minimum `balance_after`:** 0.0
- **Max absolute batch-vs-ledger diff (`|sum(delta) - batch.quantity|`):** 0.000000

## 5. Dataset Notes & Limitations
- 47 of 98 batches are empty (depleted zero-quantity batches retained for ledger audit; excluded from candidate/FEFO selection).
- Randomly generated series (MED-R1..MED-R9) barely cover partial reservations, near-expiry/expired batches, or in-transit transfers; scripted golden scenarios (MED-G1..MED-G6) cover all of those edge cases explicitly.

