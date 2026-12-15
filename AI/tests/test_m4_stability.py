"""Milestone 4 (P1) tests: bounded stock_movements lookback and configurable concurrency."""
from __future__ import annotations

import sqlite3
from datetime import date, datetime

from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository


def test_m4_stock_movements_bounded_by_lookback_window():
    conn = sqlite3.connect(":memory:")
    conn.executescript(
        """
        CREATE TABLE batches (batch_id INT PRIMARY KEY, medicine_id INT);
        CREATE TABLE inventory (inventory_id INT PRIMARY KEY, branch_id INT, batch_id INT, quantity INT);
        CREATE TABLE stock_movements (
            movement_id INT PRIMARY KEY, branch_id INT, batch_id INT, movement_type TEXT,
            quantity INT, reference_id INT, notes TEXT, created_at TEXT
        );
        INSERT INTO batches VALUES (1, 10);
        INSERT INTO inventory VALUES (1, 1, 1, 50);
        -- Ancient movement from 2 years ago (must be excluded from bounded lookback)
        INSERT INTO stock_movements VALUES (1, 1, 1, 'purchase', 100, NULL, NULL, '2024-01-01 10:00:00');
        -- Recent movement within 120-day window (must be included)
        INSERT INTO stock_movements VALUES (2, 1, 1, 'sale', 5, NULL, NULL, '2026-12-10 10:00:00');
        """
    )
    repo = SqlInventoryRepository(conn, paramstyle="qmark", status_date=date(2026, 12, 15))
    txs = repo.get_inventory_transactions(end_at=datetime(2026, 12, 15, 23, 59, 59))
    tx_ids = {t.transaction_id for t in txs}
    assert "2" in tx_ids
    assert "1" not in tx_ids
