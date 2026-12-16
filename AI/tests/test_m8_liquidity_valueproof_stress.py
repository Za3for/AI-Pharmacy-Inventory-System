"""M8 (Sprint 3) unit & stress tests: Liquidity Gap alerts, Monthly Value Proof, <10s multi-branch load, Gemini fallback."""
from __future__ import annotations

import os
import sqlite3
import time
from datetime import date, datetime, timedelta, timezone

from pharmacy_ai.agents.monitoring import generate_monitoring_alerts
from pharmacy_ai.algorithms.demand_average import calculate_all_demand_metrics
from pharmacy_ai.algorithms.surplus_deficit import calculate_all_surplus_deficit
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts.schemas import AlertSeverity, AlertType
from pharmacy_ai.data_access.models import (
    Branch,
    ConfirmedTransfer,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    OpenPurchaseOrder,
    SaleRecord,
)
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository
from pharmacy_ai.integration.chatbot_service import answer_question
from pharmacy_ai.pipeline import run_inventory_pipeline_batch

from test_agent2_decision import AS_OF, demand as make_demand, n3 as make_n3


def test_monitoring_agent_emits_liquidity_gap_alert():
    config = load_policy_config()
    dem = make_demand("B1")
    n3 = make_n3("B1", deficit=0.0, stock=20.0, surplus=0.0)
    liq = {
        "B1": {
            "avg_daily_cash_egp": 2000.0,
            "overdue_insurance_claims_egp": 15000.0,
            "dead_stock_value_egp": 8000.0,
        }
    }
    alerts = generate_monitoring_alerts([dem], [n3], [], config, AS_OF, liquidity_by_branch=liq)
    gap_alerts = [a for a in alerts if a.alert_type == AlertType.LIQUIDITY_GAP]
    assert len(gap_alerts) == 1
    assert gap_alerts[0].severity == AlertSeverity.CRITICAL
    assert gap_alerts[0].metrics["tied_up_liquidity_egp"] == 23000.0


def test_sql_repository_monthly_value_proof():
    conn = sqlite3.connect(":memory:")
    conn.executescript(
        """
        CREATE TABLE branches (branch_id INT PRIMARY KEY, branch_name TEXT, is_active INT);
        CREATE TABLE medicines (medicine_id INT PRIMARY KEY, medicine_name TEXT, barcode TEXT, unit TEXT, criticality INT, is_active INT);
        CREATE TABLE batches (batch_id INT PRIMARY KEY, medicine_id INT, expiry_date TEXT, purchase_price REAL, selling_price REAL);
        CREATE TABLE inventory (inventory_id INT PRIMARY KEY, branch_id INT, batch_id INT, quantity INT, reserved_quantity INT);
        CREATE TABLE sales (sale_id INT PRIMARY KEY, branch_id INT, total_amount REAL, created_at TEXT);
        CREATE TABLE sale_items (sale_item_id INT PRIMARY KEY, sale_id INT, batch_id INT, quantity INT, line_total REAL);
        CREATE TABLE ai_recommendations (
            recommendation_id INT PRIMARY KEY, target_branch_id INT, medicine_id INT,
            recommendation_type TEXT, recommended_quantity INT, status TEXT, created_at TEXT
        );

        INSERT INTO branches VALUES (1, 'Maadi', 1), (2, 'Nasr City', 1);
        INSERT INTO batches VALUES (10, 1, '2027-03-01', 40.0, 60.0);
        INSERT INTO inventory VALUES (100, 1, 10, 25, 0);
        INSERT INTO sales VALUES (1, 1, 3000.0, '2026-12-10 12:00:00');
        INSERT INTO ai_recommendations VALUES (1, 1, 1, 'transfer', 20, 'approved', '2026-12-12 10:00:00');
        """
    )
    repo = SqlInventoryRepository(conn, paramstyle="qmark", status_date=date(2026, 12, 16))
    vp = repo.get_monthly_value_proof(date(2026, 12, 16), days=30)

    assert vp["chain_transfers_saved_egp"] == 1200.0
    assert vp["chain_expiry_protected_egp"] == 1000.0
    assert vp["chain_total_value_proof_egp"] == 1450.0


def test_full_agents_stress_under_10s_and_gemini_fallback_stability():
    class StressRepo:
        def __init__(self) -> None:
            self._branches = [Branch(branch_id=str(i), name=f"Branch {i}") for i in range(1, 5)]
            self._meds = [Medicine(medicine_id=str(m), name=f"Med {m}", criticality=(m % 3) + 1) for m in range(1, 51)]
            self._batches = [
                InventoryBatch(
                    batch_id=f"B-{b}-{m}",
                    branch_id=str(b),
                    medicine_id=str(m),
                    batch_number=f"BN-{b}-{m}",
                    quantity=float(100 if b == 1 else 5),
                    expiry_date=AS_OF + timedelta(days=45 + (m % 150)),
                    status="AVAILABLE",
                )
                for b in range(1, 5)
                for m in range(1, 51)
            ]
            self._sales = [
                SaleRecord(
                    sale_id=f"S-{b}-{m}-{d_off}",
                    branch_id=str(b),
                    medicine_id=str(m),
                    sale_date=AS_OF - timedelta(days=d_off),
                    quantity_sold=3.0,
                )
                for b in range(1, 5)
                for m in range(1, 51)
                for d_off in range(1, 6)
            ]
            self._txs = [
                InventoryTransaction(
                    transaction_id=f"T-{b}-{m}",
                    branch_id=str(b),
                    medicine_id=str(m),
                    transaction_at=datetime.combine(AS_OF - timedelta(days=10), datetime.min.time(), tzinfo=timezone.utc),
                    transaction_type="PURCHASE",
                    quantity_delta=50.0,
                    balance_after=50.0,
                )
                for b in range(1, 5)
                for m in range(1, 51)
            ]

        def get_branches(self) -> list[Branch]: return self._branches
        def get_medicines(self) -> list[Medicine]: return self._meds
        def get_batches(self, branch_id=None, medicine_id=None) -> list[InventoryBatch]:
            return [x for x in self._batches if (branch_id is None or x.branch_id == branch_id) and (medicine_id is None or x.medicine_id == medicine_id)]
        def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None) -> list[SaleRecord]:
            return [x for x in self._sales if (branch_id is None or x.branch_id == branch_id) and (medicine_id is None or x.medicine_id == medicine_id) and (start_date is None or x.sale_date >= start_date) and (end_date is None or x.sale_date <= end_date)]
        def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None) -> list[InventoryTransaction]:
            return [x for x in self._txs if (branch_id is None or x.branch_id == branch_id) and (medicine_id is None or x.medicine_id == medicine_id)]
        def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None) -> list[ConfirmedTransfer]: return []
        def get_open_purchase_orders(self, branch_id=None, medicine_id=None) -> list[OpenPurchaseOrder]: return []

    repo = StressRepo()
    config = load_policy_config()

    t0 = time.perf_counter()
    demands = calculate_all_demand_metrics(repo, config, AS_OF)
    n3s = calculate_all_surplus_deficit(demands, repo, config, AS_OF)
    pipes = run_inventory_pipeline_batch(demands, n3s, repo, config, AS_OF)
    alerts = generate_monitoring_alerts(demands, n3s, repo.get_batches(), config, AS_OF)
    elapsed = time.perf_counter() - t0

    assert len(pipes) == 200  # 4 branches x 50 medicines
    assert len(alerts) > 0
    assert elapsed < 10.0, f"Pipeline took {elapsed:.2f}s (must be < 10s)"

    # Verify Gemini fallback stays stable and fast when GEMINI_API_KEY is absent
    prev_key = os.environ.pop("GEMINI_API_KEY", None)
    try:
        res = answer_question("ملخص المخزون", {"roleName": "admin", "branchId": None}, repo, config, AS_OF)
        assert res.get("answer")
    finally:
        if prev_key is not None:
            os.environ["GEMINI_API_KEY"] = prev_key
