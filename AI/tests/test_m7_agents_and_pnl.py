"""M7 (Sprint 2) unit tests: 3-tier expiry, anti-overstocking trap, and admin-only Branch P&L."""
from __future__ import annotations

import sqlite3
from datetime import date, timedelta

from pharmacy_ai.agents.decision import DecisionStatus, decide_inventory_action
from pharmacy_ai.agents.monitoring import generate_monitoring_alerts
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts.schemas import AlertSeverity, AlertType
from pharmacy_ai.data_access.models import InventoryBatch
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository

from test_agent2_decision import AS_OF, Repo, b, demand as make_demand, n3 as make_n3


def test_monitoring_agent_three_tier_expiry_classification():
    config = load_policy_config()
    dem = make_demand("B1")
    n3 = make_n3("B1", deficit=0.0, stock=30.0, surplus=0.0)
    batches = [
        InventoryBatch(batch_id="B-CRIT", branch_id="B1", medicine_id="M", batch_number="1", quantity=5, expiry_date=AS_OF + timedelta(days=15), status="AVAILABLE"),
        InventoryBatch(batch_id="B-XFER", branch_id="B1", medicine_id="M", batch_number="2", quantity=10, expiry_date=AS_OF + timedelta(days=60), status="AVAILABLE"),
        InventoryBatch(batch_id="B-RET", branch_id="B1", medicine_id="M", batch_number="3", quantity=15, expiry_date=AS_OF + timedelta(days=130), status="AVAILABLE"),
    ]
    alerts = generate_monitoring_alerts([dem], [n3], batches, config, AS_OF)
    by_batch = {a.batch_id: a for a in alerts if a.alert_type == AlertType.NEAR_EXPIRY}

    assert by_batch["B-CRIT"].severity == AlertSeverity.CRITICAL
    assert by_batch["B-CRIT"].metrics["expiry_tier"] == "CRITICAL_DISPOSAL_RISK"

    assert by_batch["B-XFER"].severity == AlertSeverity.HIGH
    assert by_batch["B-XFER"].metrics["expiry_tier"] == "URGENT_TRANSFER_WINDOW"

    assert by_batch["B-RET"].severity == AlertSeverity.INFO
    assert by_batch["B-RET"].metrics["expiry_tier"] == "SUPPLIER_RETURN_WINDOW"


def test_decision_agent_blocks_new_cash_purchase_when_unused_surplus_exists():
    # Source branch has surplus=20, but its batch is QUARANTINED so N4 allocates 0 ->
    # Decision Agent must block new cash purchase because surplus/dead stock exists in another branch.
    quarantined_source_batch = InventoryBatch(
        batch_id="B-S", branch_id="S", medicine_id="M", batch_number="1",
        quantity=20, expiry_date=AS_OF + timedelta(days=120), status="QUARANTINED",
    )
    repo = Repo([quarantined_source_batch])
    config = load_policy_config()
    dem = make_demand("T")
    target = make_n3("T", deficit=10.0, stock=0.0, surplus=0.0)
    sources = [make_n3("S", deficit=0.0, stock=20.0, surplus=10.0)]

    res = decide_inventory_action(dem, target, sources, repo, config, AS_OF)
    assert res.status == DecisionStatus.MANUAL_REVIEW_REQUIRED
    assert "OVERSTOCK_TRAP_BLOCKED_PURCHASE" in res.data_quality_flags


def test_sql_repository_branch_pnl_separates_scrap_from_opex():
    conn = sqlite3.connect(":memory:")
    conn.executescript(
        """
        CREATE TABLE branches (branch_id INT PRIMARY KEY, branch_name TEXT, is_active INT);
        CREATE TABLE medicines (medicine_id INT PRIMARY KEY, medicine_name TEXT, barcode TEXT, unit TEXT, criticality INT, is_active INT);
        CREATE TABLE batches (batch_id INT PRIMARY KEY, medicine_id INT, purchase_price REAL);
        CREATE TABLE sales (sale_id INT PRIMARY KEY, branch_id INT, created_at TEXT);
        CREATE TABLE sale_items (sale_item_id INT PRIMARY KEY, sale_id INT, batch_id INT, quantity INT, line_total REAL);
        CREATE TABLE stock_movements (movement_id INT PRIMARY KEY, branch_id INT, batch_id INT, movement_type TEXT, quantity INT, created_at TEXT);
        CREATE TABLE branch_opex (opex_id INT PRIMARY KEY, branch_id INT, amount REAL, created_at TEXT);

        INSERT INTO branches VALUES (1, 'Nasr City', 1), (2, 'Maadi', 1);
        INSERT INTO batches VALUES (10, 1, 50.0);
        INSERT INTO sales VALUES (1, 1, '2026-12-10 12:00:00'), (2, 2, '2026-12-10 12:00:00');
        INSERT INTO sale_items VALUES (1, 1, 10, 10, 800.0), (2, 2, 10, 2, 120.0);
        INSERT INTO stock_movements VALUES (1, 2, 10, 'expired', 4, '2026-12-11 10:00:00');
        INSERT INTO branch_opex VALUES (1, 1, 100.0, '2026-12-01 00:00:00'), (2, 2, 150.0, '2026-12-01 00:00:00');
        """
    )
    repo = SqlInventoryRepository(conn, paramstyle="qmark", status_date=date(2026, 12, 16))
    pnl = repo.get_branch_pnl_report(start_date=date(2026, 12, 1), end_date=date(2026, 12, 16))

    by_name = {r["branch_name"]: r for r in pnl}
    assert by_name["Maadi"]["revenue"] == 120.0
    assert by_name["Maadi"]["cogs"] == 100.0
    assert by_name["Maadi"]["scrap_expiry_loss"] == 200.0
    assert by_name["Maadi"]["opex"] == 150.0
    assert by_name["Maadi"]["net_profit"] == -330.0
    assert by_name["Maadi"]["is_losing"] is True

    assert by_name["Nasr City"]["net_profit"] == 200.0
    assert by_name["Nasr City"]["is_losing"] is False
