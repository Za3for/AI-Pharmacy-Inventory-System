"""Milestone 5 TDD tests: live operational config, backtester cutoff stock fix, audit_runner fallback cleanup."""
from __future__ import annotations

import sqlite3
from datetime import date, datetime, timedelta
from pathlib import Path

from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access.models import (
    Branch,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    SaleRecord,
)
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository
from pharmacy_ai.evaluation.backtester import run_historical_backtest
from pharmacy_ai.integration.audit_runner import run_audit_pipeline


def _build_sqlite_m5_db() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.executescript(
        """
        CREATE TABLE branches (branch_id INTEGER PRIMARY KEY, branch_name TEXT, is_active INTEGER);
        CREATE TABLE medicines (
            medicine_id INTEGER PRIMARY KEY,
            medicine_name TEXT,
            barcode TEXT,
            unit TEXT,
            minimum_stock INTEGER,
            criticality INTEGER DEFAULT 1,
            removal_days_before_expiry INTEGER DEFAULT 0,
            is_active INTEGER DEFAULT 1
        );
        CREATE TABLE batches (
            batch_id INTEGER PRIMARY KEY,
            medicine_id INTEGER,
            batch_number TEXT,
            expiry_date TEXT,
            removal_date TEXT,
            purchase_price REAL,
            selling_price REAL,
            created_at TEXT
        );
        CREATE TABLE inventory (
            inventory_id INTEGER PRIMARY KEY,
            branch_id INTEGER,
            batch_id INTEGER,
            quantity INTEGER,
            reserved_quantity INTEGER DEFAULT 0
        );
        CREATE TABLE branch_locations (
            location_id INTEGER PRIMARY KEY,
            branch_id INTEGER,
            location_name TEXT,
            location_type TEXT,
            is_sellable INTEGER DEFAULT 1,
            is_active INTEGER DEFAULT 1
        );
        CREATE TABLE inventory_location_stock (
            location_stock_id INTEGER PRIMARY KEY,
            branch_id INTEGER,
            location_id INTEGER,
            batch_id INTEGER,
            quantity INTEGER
        );
        CREATE TABLE branch_orderpoints (
            orderpoint_id INTEGER PRIMARY KEY,
            branch_id INTEGER,
            medicine_id INTEGER,
            min_quantity INTEGER,
            max_quantity INTEGER,
            order_multiple INTEGER DEFAULT 1,
            lead_time_days INTEGER DEFAULT 2,
            is_active INTEGER DEFAULT 1
        );
        CREATE TABLE sales (
            sale_id INTEGER PRIMARY KEY,
            branch_id INTEGER,
            created_at TEXT
        );
        CREATE TABLE sale_items (
            sale_item_id INTEGER PRIMARY KEY,
            sale_id INTEGER,
            batch_id INTEGER,
            quantity INTEGER
        );
        CREATE TABLE stock_movements (
            movement_id INTEGER PRIMARY KEY,
            branch_id INTEGER,
            batch_id INTEGER,
            movement_type TEXT,
            quantity INTEGER,
            reference_type TEXT,
            reference_id INTEGER,
            notes TEXT,
            created_at TEXT
        );
        CREATE TABLE transfers (
            transfer_id INTEGER PRIMARY KEY,
            source_branch_id INTEGER,
            destination_branch_id INTEGER,
            status TEXT,
            requested_at TEXT
        );
        CREATE TABLE transfer_items (
            transfer_item_id INTEGER PRIMARY KEY,
            transfer_id INTEGER,
            batch_id INTEGER,
            quantity INTEGER
        );
        CREATE TABLE purchases (
            purchase_id INTEGER PRIMARY KEY,
            branch_id INTEGER,
            status TEXT
        );
        CREATE TABLE purchase_items (
            purchase_item_id INTEGER PRIMARY KEY,
            purchase_id INTEGER,
            medicine_id INTEGER,
            quantity INTEGER,
            received_quantity INTEGER
        );
        CREATE TABLE monitoring_schedules (
            schedule_id INTEGER PRIMARY KEY,
            near_expiry_days INTEGER,
            surplus_multiplier REAL
        );
        CREATE TABLE operational_settings (
            setting_key TEXT PRIMARY KEY,
            setting_value TEXT NOT NULL
        );

        INSERT INTO branches VALUES (1, 'Main Branch', 1), (2, 'Nasr City', 1);
        INSERT INTO medicines VALUES (10, 'Panadol Extra', '622001', 'box', 10, 1, 0, 1);
        -- Batch 101: valid batch, 40 units in Main Branch, 38 of which are QUARANTINED (only 2 sellable)
        INSERT INTO batches VALUES (101, 10, 'B-QUAR', '2028-12-31', NULL, 20.0, 35.0, '2026-01-01 08:00:00');
        INSERT INTO inventory VALUES (1, 1, 101, 40, 0);
        INSERT INTO branch_locations VALUES (1, 1, 'Quarantine Bin', 'quarantine', 0, 1);
        INSERT INTO inventory_location_stock VALUES (1, 1, 1, 101, 38);

        -- Batch 102: valid sellable surplus at Nasr City (60 units)
        INSERT INTO batches VALUES (102, 10, 'B-SURP', '2028-12-31', NULL, 20.0, 35.0, '2026-01-01 08:00:00');
        INSERT INTO inventory VALUES (2, 2, 102, 60, 0);

        -- Branch 1 has a higher branch_orderpoints min_quantity = 25 (vs medicines.minimum_stock = 10)
        INSERT INTO branch_orderpoints VALUES (1, 1, 10, 25, 60, 1, 2, 1);

        -- Live operational settings override
        INSERT INTO monitoring_schedules VALUES (1, 45, 2.5);
        INSERT INTO operational_settings VALUES
            ('safety_stock_days', '11'),
            ('cycle_cover_days', '20'),
            ('retention_stock_days', '9'),
            ('default_lead_time_days', '4'),
            ('min_remaining_shelf_life_on_arrival_days', '60');
        """
    )
    return conn


class _BacktestMemoryRepo:
    """Minimal repo for testing backtester stock_at_cutoff reconstruction."""

    def __init__(self, as_of: date, cutoff: date) -> None:
        self._as_of = as_of
        self._cutoff = cutoff

    def get_branches(self) -> list[Branch]:
        return [Branch(branch_id="1", name="Main", is_active=True)]

    def get_medicines(self) -> list[Medicine]:
        return [Medicine(medicine_id="10", name="Augmentin", code="A1", base_unit="box", pack_size=1, is_active=True)]

    def get_batches(self, branch_id=None, medicine_id=None) -> list[InventoryBatch]:
        # Current available stock at as_of is 10 because a purchase of 20 arrived during holdout!
        return [
            InventoryBatch(
                batch_id="B1",
                branch_id="1",
                medicine_id="10",
                batch_number="LOT-1",
                expiry_date=self._as_of + timedelta(days=365),
                quantity=10.0,
                reserved_quantity=0.0,
                status="ACTIVE",
            )
        ]

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None) -> list[SaleRecord]:
        records: list[SaleRecord] = []
        # Pre-cutoff sales: 1 unit/day for 20 days before cutoff
        for offset in range(1, 21):
            d = self._cutoff - timedelta(days=offset)
            if (start_date is None or d >= start_date) and (end_date is None or d <= end_date):
                records.append(
                    SaleRecord(
                        sale_id=f"pre-{offset}",
                        branch_id="1",
                        medicine_id="10",
                        sale_date=d,
                        quantity_sold=1.0,
                    )
                )
        # Holdout sales: 12 units sold between cutoff+1 and as_of
        for offset in range(1, 13):
            d = self._cutoff + timedelta(days=offset)
            if (start_date is None or d >= start_date) and (end_date is None or d <= end_date):
                records.append(
                    SaleRecord(
                        sale_id=f"hold-{offset}",
                        branch_id="1",
                        medicine_id="10",
                        sale_date=d,
                        quantity_sold=1.0,
                    )
                )
        return records

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None) -> list[InventoryTransaction]:
        # At cutoff, actual ledger balance_after was 5.0 units (less than the 12 holdout sales!).
        # During holdout, a +17 replenishment arrived and -12 sales occurred -> current stock 10.
        txs = [
            InventoryTransaction(
                transaction_id="1",
                branch_id="1",
                medicine_id="10",
                batch_id="B1",
                transaction_at=datetime.combine(self._cutoff, datetime.min.time()).replace(hour=18),
                transaction_type="SALE",
                quantity_delta=-1.0,
                balance_after=5.0,
                balance_scope="BRANCH_MEDICINE",
            ),
            InventoryTransaction(
                transaction_id="2",
                branch_id="1",
                medicine_id="10",
                batch_id="B1",
                transaction_at=datetime.combine(self._cutoff + timedelta(days=2), datetime.min.time()).replace(hour=9),
                transaction_type="PURCHASE",
                quantity_delta=17.0,
                balance_after=22.0,
                balance_scope="BRANCH_MEDICINE",
            ),
            InventoryTransaction(
                transaction_id="3",
                branch_id="1",
                medicine_id="10",
                batch_id="B1",
                transaction_at=datetime.combine(self._cutoff + timedelta(days=12), datetime.min.time()).replace(hour=18),
                transaction_type="SALE",
                quantity_delta=-12.0,
                balance_after=10.0,
                balance_scope="BRANCH_MEDICINE",
            ),
        ]
        s_naive = start_at.replace(tzinfo=None) if start_at is not None else None
        e_naive = end_at.replace(tzinfo=None) if end_at is not None else None
        out = []
        for t in txs:
            if s_naive is not None and t.transaction_at < s_naive:
                continue
            if e_naive is not None and t.transaction_at > e_naive:
                continue
            out.append(t)
        return out

    def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None):
        return []

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return []


def test_backtester_reconstructs_cutoff_stock_from_ledger_and_detects_real_stockouts():
    as_of = date(2026, 6, 30)
    holdout_days = 15
    cutoff = as_of - timedelta(days=holdout_days)
    repo = _BacktestMemoryRepo(as_of=as_of, cutoff=cutoff)
    config = load_policy_config()

    report = run_historical_backtest(repo, config, as_of=as_of, holdout_days=holdout_days)
    assert report.evaluated_pairs == 1
    item = report.items[0]
    assert item.stock_at_cutoff == 5.0
    assert item.actual_holdout_sales == 12.0
    assert item.would_stockout_without_ai is True
    assert report.stockout_rate_without_ai_pct == 100.0


def test_audit_runner_fallback_excludes_quarantine_and_respects_orderpoints():
    conn = _build_sqlite_m5_db()
    repo = SqlInventoryRepository(conn, paramstyle="?")
    result = run_audit_pipeline(
        repo,
        audit_id="AUD-M5TEST",
        trace_id="TRC-M5TEST",
        scope="FULL_INVENTORY",
        branch_ids="1,2",
    )

    # Branch 1 has 40 total inventory but 38 quarantined -> only 2 sellable vs orderpoint min_quantity=25!
    shortage_findings = [
        f for f in result["findings"]
        if f["branch_id"] == 1 and f["medicine_id"] == 10 and f["problem_category"] == "STOCK_SHORTAGE"
    ]
    assert len(shortage_findings) == 1
    assert shortage_findings[0]["current_stock"] == 2.0
    assert shortage_findings[0]["required_stock"] == 25.0


def test_load_effective_policy_config_applies_db_overrides_without_redeploy():
    from pharmacy_ai.config import load_effective_policy_config

    conn = _build_sqlite_m5_db()
    repo = SqlInventoryRepository(conn, paramstyle="?")
    base = load_policy_config()

    effective = load_effective_policy_config(repo, base, ttl_seconds=0.0)
    assert effective.inventory_policy.safety_stock_days.value == 11
    assert effective.inventory_policy.cycle_cover_days.value == 20
    assert effective.inventory_policy.retention_stock_days.value == 9
    assert effective.inventory_policy.default_lead_time_days.value == 4
    assert effective.expiry_and_transfer.near_expiry_alert_days.value == 45
    assert effective.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.value == 60

    # Also verify graceful fallback when operational_settings table doesn't exist
    conn_empty = sqlite3.connect(":memory:")
    conn_empty.row_factory = sqlite3.Row
    repo_empty = SqlInventoryRepository(conn_empty, paramstyle="?")
    fallback = load_effective_policy_config(repo_empty, base, ttl_seconds=0.0)
    assert fallback.inventory_policy.safety_stock_days.value == base.inventory_policy.safety_stock_days.value
