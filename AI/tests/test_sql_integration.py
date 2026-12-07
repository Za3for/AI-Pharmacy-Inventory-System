"""Repository, job, publisher and chatbot service against a sqlite copy of the team's table/column names."""
from __future__ import annotations

import sqlite3
from datetime import date, datetime, timedelta

import pytest

from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access import SqlInventoryRepository
from pharmacy_ai.integration import answer_question, build_recommendation_payloads, publish_recommendations, run_agents_job

AS_OF = date(2026, 12, 1)

SCHEMA = """
CREATE TABLE branches (branch_id INTEGER PRIMARY KEY, branch_name TEXT, branch_code TEXT, is_active INTEGER DEFAULT 1);
CREATE TABLE medicines (medicine_id INTEGER PRIMARY KEY, medicine_name TEXT, barcode TEXT, unit TEXT DEFAULT 'piece', is_active INTEGER DEFAULT 1);
CREATE TABLE batches (batch_id INTEGER PRIMARY KEY, medicine_id INTEGER, batch_number TEXT, expiry_date TEXT, created_at TEXT);
CREATE TABLE inventory (inventory_id INTEGER PRIMARY KEY, branch_id INTEGER, batch_id INTEGER, quantity INTEGER, reserved_quantity INTEGER DEFAULT 0);
CREATE TABLE stock_movements (movement_id INTEGER PRIMARY KEY, branch_id INTEGER, batch_id INTEGER, movement_type TEXT, quantity INTEGER, reference_type TEXT, reference_id INTEGER, notes TEXT, created_at TEXT);
CREATE TABLE sales (sale_id INTEGER PRIMARY KEY, branch_id INTEGER, created_at TEXT);
CREATE TABLE sale_items (sale_item_id INTEGER PRIMARY KEY, sale_id INTEGER, batch_id INTEGER, quantity INTEGER);
CREATE TABLE transfers (transfer_id INTEGER PRIMARY KEY, source_branch_id INTEGER, destination_branch_id INTEGER, status TEXT, requested_at TEXT);
CREATE TABLE transfer_items (transfer_item_id INTEGER PRIMARY KEY, transfer_id INTEGER, batch_id INTEGER, quantity INTEGER);
CREATE TABLE purchases (purchase_id INTEGER PRIMARY KEY, branch_id INTEGER, status TEXT);
CREATE TABLE purchase_items (purchase_item_id INTEGER PRIMARY KEY, purchase_id INTEGER, medicine_id INTEGER, quantity INTEGER, received_quantity INTEGER DEFAULT 0);
"""


@pytest.fixture()
def db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.executescript(SCHEMA)
    conn.executemany("INSERT INTO branches VALUES (?,?,?,1)", [(1, "Downtown", "BR-1"), (2, "Airport", "BR-2")])
    conn.execute("INSERT INTO medicines VALUES (1, 'Paracetamol', 'P-001', 'box', 1)")
    expiry = (AS_OF + timedelta(days=400)).isoformat()
    conn.execute("INSERT INTO batches VALUES (1, 1, 'LOT-A', ?, '2026-06-01 09:00:00')", (expiry,))
    conn.execute("INSERT INTO inventory VALUES (10, 1, 1, 12, 0)")    # branch 1 is short
    conn.execute("INSERT INTO inventory VALUES (20, 2, 1, 900, 0)")   # branch 2 holds a lot
    sale_id = 0
    for offset in range(1, 61):
        day = datetime.combine(AS_OF - timedelta(days=offset), datetime.min.time()).replace(hour=11)
        for branch, qty in ((1, 5), (2, 1)):
            sale_id += 1
            conn.execute("INSERT INTO sales VALUES (?,?,?)", (sale_id, branch, day.strftime("%Y-%m-%d %H:%M:%S")))
            conn.execute("INSERT INTO sale_items VALUES (?,?,1,?)", (sale_id, sale_id, qty))
            conn.execute("INSERT INTO stock_movements (branch_id,batch_id,movement_type,quantity,created_at) VALUES (?,1,'sale',?,?)",
                         (branch, qty, day.strftime("%Y-%m-%d %H:%M:%S")))
    conn.commit()
    return conn


def repo_for(conn):
    return SqlInventoryRepository(conn, paramstyle="qmark", status_date=AS_OF)


def test_repository_maps_team_schema(db) -> None:
    repo = repo_for(db)
    assert [b.branch_id for b in repo.get_branches()] == ["1", "2"]
    med = repo.get_medicines()[0]
    assert (med.medicine_id, med.name, med.pack_size) == ("1", "Paracetamol", 1)
    batches = repo.get_batches(branch_id="1")
    assert [(b.batch_id, b.batch_number, b.quantity, b.status) for b in batches] == [("10", "LOT-A", 12.0, "AVAILABLE")]
    assert len(repo.get_sales_history(start_date=AS_OF - timedelta(days=10), end_date=AS_OF, branch_id="1")) == 10
    assert repo.get_batches(branch_id="abc") == []  # a bad id matches nothing instead of raising


def test_ledger_balance_is_rebuilt_from_current_stock(db) -> None:
    txs = repo_for(db).get_inventory_transactions(branch_id="1", medicine_id="1")
    assert txs[-1].balance_after == 12.0                       # newest movement ends at the current stock
    assert txs[-1].quantity_delta == -5.0
    assert txs[-2].balance_after == pytest.approx(17.0)        # one sale earlier there were 5 more units


def test_confirmed_transfers_and_open_pos(db) -> None:
    db.execute("INSERT INTO transfers VALUES (1, 2, 1, 'in_transit', '2026-11-30 10:00:00')")
    db.execute("INSERT INTO transfers VALUES (2, 2, 1, 'rejected', '2026-11-30 10:00:00')")
    db.execute("INSERT INTO transfer_items VALUES (1, 1, 1, 7)")
    db.execute("INSERT INTO transfer_items VALUES (2, 2, 1, 9)")
    db.execute("INSERT INTO purchases VALUES (1, 1, 'ordered')")
    db.execute("INSERT INTO purchases VALUES (2, 1, 'pending')")
    db.execute("INSERT INTO purchase_items VALUES (1, 1, 1, 50, 20)")
    db.execute("INSERT INTO purchase_items VALUES (2, 2, 1, 99, 0)")
    repo = repo_for(db)
    transfers = repo.get_confirmed_transfers(branch_id="1")
    assert [(t.transfer_id, t.quantity, t.status, t.batch_id) for t in transfers] == [("1-1", 7.0, "IN_TRANSIT", "20")]
    pos = repo.get_open_purchase_orders(branch_id="1")
    assert [(p.purchase_order_id, p.remaining_quantity) for p in pos] == [("1-1", 30.0)]


def test_job_dry_run_builds_backend_payloads(db) -> None:
    result = run_agents_job(repo_for(db), AS_OF, dry_run=True)
    assert result.report.dry_run and result.report.created == 0
    payloads = result.report.payloads
    assert payloads, "branch 1 is short and branch 2 has surplus, so a transfer must be proposed"
    transfer = next(p for p in payloads if p["recommendation_type"] == "transfer")
    assert transfer["target_branch_id"] == 1 and transfer["source_branch_id"] == 2 and transfer["medicine_id"] == 1
    assert isinstance(transfer["recommended_quantity"], int) and transfer["recommended_quantity"] > 0
    assert len(transfer["reason"]) >= 5 and "Agent 3" in transfer["validation_notes"]
    assert all(p["agent_name"] == "Agent 3 - Validation" for p in payloads)
    assert all("source_branch_id" not in p for p in payloads if p["recommendation_type"] == "purchase")


class FakeClient:
    def __init__(self, pending=None):
        self.pending, self.posted = pending or [], []

    def request(self, method, path, body=None):
        if method == "GET":
            return {"data": self.pending}
        self.posted.append(body)
        return {"data": body}


def test_publisher_skips_pending_duplicates(db) -> None:
    pipelines = run_agents_job(repo_for(db), AS_OF, dry_run=True).pipelines
    first = FakeClient()
    report = publish_recommendations(pipelines, first)
    assert report.created == len(first.posted) > 0 and report.skipped_duplicates == 0
    second = FakeClient(pending=[{**p, "status": "pending"} for p in first.posted])
    again = publish_recommendations(pipelines, second)
    assert again.created == 0 and again.skipped_duplicates == len(first.posted)


def test_blocked_or_no_action_decisions_are_not_published(db) -> None:
    for pipeline in run_agents_job(repo_for(db), AS_OF, dry_run=True).pipelines:
        if pipeline.validation.status.value == "BLOCKED" or pipeline.decision.recommendation is None:
            assert build_recommendation_payloads(pipeline) == []


def test_chatbot_answers_are_read_only_and_branch_scoped(db) -> None:
    repo, cfg = repo_for(db), load_policy_config()
    scoped = answer_question("What is the stock of Paracetamol?", {"branchId": 1, "roleName": "manager"}, repo, cfg, AS_OF)
    assert "Paracetamol" in scoped["answer"] and ("Downtown" in scoped["answer"] or "branch 1" in scoped["answer"]) and scoped["data"]["branch_id"] == "1"
    # a branch-scoped user cannot read another branch by naming it in the question
    other = answer_question("stock of Paracetamol in branch 2", {"branchId": 1}, repo, cfg, AS_OF)
    assert other["data"]["branch_id"] == "1"
    admin = answer_question("stock of Paracetamol in branch 2", {"branchId": None, "roleName": "admin"}, repo, cfg, AS_OF)
    assert admin["data"]["branch_id"] == "2"
    unscoped_alerts = answer_question("show alerts", {"branchId": None}, repo, cfg, AS_OF)
    assert unscoped_alerts["answer"]
    alerts = answer_question("show alerts", {"branchId": 1}, repo, cfg, AS_OF)
    assert "Downtown" in alerts["answer"] or alerts["answer"].startswith("Branch 1")
    before = db.execute("SELECT SUM(quantity) FROM inventory").fetchone()[0]
    assert before == 912  # nothing was written by any of the calls above
