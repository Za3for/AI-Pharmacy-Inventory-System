"""Batch 1 Audit Fixes TDD Tests: CRIT-01, HIGH-01, HIGH-02, HIGH-06 (backtester), MED-01."""
from __future__ import annotations

import sqlite3
from datetime import date, datetime, timedelta

from pharmacy_ai.algorithms import calculate_all_demand_metrics
from pharmacy_ai.config import load_effective_policy_config, load_policy_config
from pharmacy_ai.data_access.models import (
    Branch,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    SaleRecord,
)
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository
from pharmacy_ai.evaluation.backtester import run_historical_backtest
from pharmacy_ai.integration.chatbot_service import _is_clinical_medical_query, answer_question


class _LargeCatalogRepo:
    """Simulates a 600-medicine x 4-branch catalog (2,400 pairs) where only 3 medicines are actionable."""

    def __init__(self, as_of: date) -> None:
        self._as_of = as_of
        self._branches = [Branch(branch_id=str(i), name=f"Branch {i}", is_active=True) for i in range(1, 5)]
        self._meds = [
            Medicine(medicine_id=str(i), name=f"Med {i}", code=f"C{i}", base_unit="box", pack_size=1, is_active=True)
            for i in range(1, 601)
        ]

    def get_branches(self):
        return list(self._branches)

    def get_medicines(self):
        return list(self._meds)

    def get_tracked_medicine_ids(self):
        # Just like live DB where all 27,740 catalog medicines have 1 inventory row
        return {m.medicine_id for m in self._meds}

    def get_batches(self, branch_id=None, medicine_id=None):
        batches = []
        # 597 static catalog medicines with healthy stock (100 units, expiry +3 years) in Branch 1 only
        for i in range(1, 601):
            qty = 5.0 if i == 1 else 100.0
            exp = self._as_of + timedelta(days=10 if i == 2 else 900)
            batches.append(
                InventoryBatch(
                    batch_id=f"B{i}",
                    branch_id="1",
                    medicine_id=str(i),
                    batch_number=f"LOT-{i}",
                    expiry_date=exp,
                    quantity=qty,
                    reserved_quantity=0.0,
                    status="NEAR_EXPIRY" if i == 2 else "ACTIVE",
                )
            )
        return batches

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None):
        # Only Med 3 has sales
        return [
            SaleRecord(
                sale_id="S1",
                branch_id="1",
                medicine_id="3",
                sale_date=self._as_of - timedelta(days=2),
                quantity_sold=5.0,
            )
        ]

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None):
        return []

    def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None):
        return []

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return []


def test_crit01_large_catalog_demand_metrics_skips_inactive_healthy_pairs():
    as_of = date(2026, 6, 30)
    repo = _LargeCatalogRepo(as_of)
    config = load_policy_config()

    results = calculate_all_demand_metrics(repo, config, as_of)
    # Must NOT explode to 600*4 = 2,400 pairs; should include Med 1 (low stock), Med 2 (near expiry), Med 3 (sales)
    assert len(results) < 50
    evaluated_meds = {r.medicine_id for r in results}
    assert {"1", "2", "3"}.issubset(evaluated_meds)


def test_high01_chatbot_blocks_sales_revenue_and_valuation_for_pharmacist():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(
        """
        CREATE TABLE branches (branch_id INTEGER PRIMARY KEY, branch_name TEXT, is_active INTEGER);
        CREATE TABLE medicines (medicine_id INTEGER PRIMARY KEY, medicine_name TEXT, barcode TEXT, unit TEXT, minimum_stock INTEGER, criticality INTEGER DEFAULT 1, is_active INTEGER DEFAULT 1);
        CREATE TABLE batches (batch_id INTEGER PRIMARY KEY, medicine_id INTEGER, batch_number TEXT, expiry_date TEXT, purchase_price REAL, selling_price REAL, created_at TEXT);
        CREATE TABLE inventory (inventory_id INTEGER PRIMARY KEY, branch_id INTEGER, batch_id INTEGER, quantity INTEGER, reserved_quantity INTEGER DEFAULT 0);
        CREATE TABLE stock_movements (movement_id INTEGER PRIMARY KEY, branch_id INTEGER, batch_id INTEGER, movement_type TEXT, quantity INTEGER, reference_type TEXT, reference_id INTEGER, notes TEXT, created_at TEXT);
        CREATE TABLE sales (sale_id INTEGER PRIMARY KEY, branch_id INTEGER, created_at TEXT);
        CREATE TABLE sale_items (sale_item_id INTEGER PRIMARY KEY, sale_id INTEGER, batch_id INTEGER, quantity INTEGER, line_total REAL);
        INSERT INTO branches VALUES (1, 'Main Branch', 1);
        INSERT INTO medicines VALUES (10, 'Panadol', '123', 'box', 10, 1, 1);
        INSERT INTO batches VALUES (100, 10, 'B1', '2028-12-31', 20.0, 40.0, '2026-01-01 00:00:00');
        INSERT INTO inventory VALUES (1, 1, 100, 50, 0);
        INSERT INTO sales VALUES (1, 1, '2026-06-25 10:00:00');
        INSERT INTO sale_items VALUES (1, 1, 100, 5, 200.0);
        INSERT INTO stock_movements VALUES (1, 1, 100, 'sale', 5, 'sale', 1, '', '2026-06-25 10:00:00');
        """
    )
    repo = SqlInventoryRepository(conn, paramstyle="?")
    config = load_policy_config()

    # Pharmacist asking sales revenue in deterministic fallback must be denied
    res = answer_question(
        "Give me the 30-day sales revenue summary",
        {"userId": 5, "roleName": "pharmacist", "branchId": 1},
        repo,
        config,
        date(2026, 6, 30),
    )
    assert res["data"].get("access_denied") is True
    assert "200" not in res["answer"]


def test_high02_clinical_safety_regex_avoids_false_positives_and_catches_bypasses():
    # Valid inventory queries must NOT be falsely blocked
    assert _is_clinical_medical_query("How many bags of Lactated Ringer's are in stock?") is False
    assert _is_clinical_medical_query("Check stock of Calcium Lactate tablets") is False
    assert _is_clinical_medical_query("How many diagnostic test strips are left?") is False

    # Uncovered clinical queries MUST be caught
    assert _is_clinical_medical_query("How many pills of Panadol should I take for fever?") is True
    assert _is_clinical_medical_query("اخد كام حباية بنادول للصداع؟") is True
    assert _is_clinical_medical_query("هل في تعارض بين كونكور وبروفين؟") is True


class _LookAheadBacktestRepo:
    """At cutoff, branch had 100 units (plenty!). During holdout, 95 units sold -> live stock today is 5."""

    def __init__(self, as_of: date, cutoff: date) -> None:
        self._as_of = as_of
        self._cutoff = cutoff

    def get_branches(self):
        return [Branch(branch_id="1", name="Main", is_active=True)]

    def get_medicines(self):
        return [Medicine(medicine_id="10", name="Concor", code="C10", base_unit="box", pack_size=1, is_active=True)]

    def get_batches(self, branch_id=None, medicine_id=None):
        # Live stock TODAY (post-holdout) is only 5 units!
        return [
            InventoryBatch(
                batch_id="B1",
                branch_id="1",
                medicine_id="10",
                batch_number="LOT-1",
                expiry_date=self._as_of + timedelta(days=365),
                quantity=5.0,
                reserved_quantity=0.0,
                status="ACTIVE",
            )
        ]

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None):
        out = []
        # Pre-cutoff: 1 unit/day for 20 days
        for offset in range(1, 21):
            d = self._cutoff - timedelta(days=offset)
            if (start_date is None or d >= start_date) and (end_date is None or d <= end_date):
                out.append(SaleRecord(sale_id=f"pre-{offset}", branch_id="1", medicine_id="10", sale_date=d, quantity_sold=1.0))
        # Holdout: 95 units sold (sudden spike after cutoff)
        d_hold = self._cutoff + timedelta(days=5)
        if (start_date is None or d_hold >= start_date) and (end_date is None or d_hold <= end_date):
            out.append(SaleRecord(sale_id="hold-1", branch_id="1", medicine_id="10", sale_date=d_hold, quantity_sold=95.0))
        return out

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None):
        txs = [
            InventoryTransaction(
                transaction_id="1",
                branch_id="1",
                medicine_id="10",
                batch_id="B1",
                transaction_at=datetime.combine(self._cutoff, datetime.min.time()).replace(hour=18),
                transaction_type="SALE",
                quantity_delta=-1.0,
                balance_after=100.0,
                balance_scope="BRANCH_MEDICINE",
            ),
            InventoryTransaction(
                transaction_id="2",
                branch_id="1",
                medicine_id="10",
                batch_id="B1",
                transaction_at=datetime.combine(self._cutoff + timedelta(days=5), datetime.min.time()).replace(hour=12),
                transaction_type="SALE",
                quantity_delta=-95.0,
                balance_after=5.0,
                balance_scope="BRANCH_MEDICINE",
            ),
        ]
        s_naive = start_at.replace(tzinfo=None) if start_at is not None else None
        e_naive = end_at.replace(tzinfo=None) if end_at is not None else None
        return [
            t for t in txs
            if (s_naive is None or t.transaction_at >= s_naive)
            and (e_naive is None or t.transaction_at <= e_naive)
        ]

    def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None):
        return []

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return []


def test_high06_backtester_prevents_lookahead_leakage_from_post_holdout_stock():
    as_of = date(2026, 6, 30)
    cutoff = as_of - timedelta(days=15)
    repo = _LookAheadBacktestRepo(as_of, cutoff)
    config = load_policy_config()

    report = run_historical_backtest(repo, config, as_of=as_of, holdout_days=15)
    item = report.items[0]
    assert item.stock_at_cutoff == 100.0
    # At cutoff, branch had 100 units vs ~1 unit/day demand -> AI MUST NOT peek at post-holdout 5 units and recommend ordering!
    assert item.recommended_qty == 0.0


def test_med01_load_effective_policy_config_validates_keys_independently():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(
        """
        CREATE TABLE operational_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL);
        INSERT INTO operational_settings VALUES ('safety_stock_days', '-99'), ('cycle_cover_days', '22');
        """
    )
    repo = SqlInventoryRepository(conn, paramstyle="?")
    base = load_policy_config()

    effective = load_effective_policy_config(repo, base, ttl_seconds=0.0)
    # Corrupted safety_stock_days must be ignored without wiping valid cycle_cover_days=22
    assert effective.inventory_policy.safety_stock_days.value == base.inventory_policy.safety_stock_days.value
    assert effective.inventory_policy.cycle_cover_days.value == 22


def test_gemini_fallback_model_candidates_and_transient_detection():
    from pharmacy_ai.chatbot.llm_copilot import (
        DEFAULT_GEMINI_MODEL,
        _build_model_candidates,
        _is_transient_model_error,
    )

    assert DEFAULT_GEMINI_MODEL == "gemini-2.5-flash"
    candidates = _build_model_candidates("gemini-3.5-flash-lite")
    assert candidates[0] == "gemini-3.5-flash-lite"
    assert "gemini-2.5-flash" in candidates
    assert _is_transient_model_error(RuntimeError("ClientError: 404 NOT_FOUND")) is True
    assert _is_transient_model_error(RuntimeError("ServerError: 503 UNAVAILABLE")) is True
    assert _is_transient_model_error(RuntimeError("429 RESOURCE_EXHAUSTED")) is True
    assert _is_transient_model_error(ValueError("Invalid API key")) is False

