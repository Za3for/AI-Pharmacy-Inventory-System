"""M6 (Sprint 1) unit tests: lost_sales_log priority in Decision Agent + Chatbot alternatives/lost-sales tools."""
from __future__ import annotations

import sqlite3
from datetime import date, timedelta

from pharmacy_ai.agents.decision import DecisionStatus, decide_inventory_action
from pharmacy_ai.algorithms.demand_average import calculate_all_demand_metrics
from pharmacy_ai.algorithms.surplus_deficit import calculate_all_surplus_deficit
from pharmacy_ai.chatbot.llm_copilot import try_gemini_copilot
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access.models import Branch, InventoryBatch, Medicine
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository
from pharmacy_ai.pipeline import run_inventory_pipeline_batch

from test_agent2_decision import AS_OF, Repo, b, demand as make_demand, n3 as make_n3


def test_decision_agent_boosts_priority_for_lost_sales_log():
    repo = Repo([b("S", 30)])
    config = load_policy_config()
    demand = make_demand("T")
    target = make_n3("T", deficit=10.0, stock=10.0, surplus=0.0)
    sources = [make_n3("S", deficit=0.0, stock=30.0, surplus=20.0)]

    baseline = decide_inventory_action(demand, target, sources, repo, config, AS_OF)
    boosted = decide_inventory_action(
        demand, target, sources, repo, config, AS_OF, lost_sales_units=8.0, med_criticality=2
    )

    assert baseline.status == DecisionStatus.TRANSFER
    assert boosted.status == DecisionStatus.TRANSFER
    assert boosted.lost_sales_units == 8.0
    assert boosted.priority_score > baseline.priority_score
    assert "[LOST_SALES_PRIORITY: 8 units]" in boosted.reason
    assert any("Lost sales priority boost" in step for step in boosted.calculation_trace.steps)


def test_sql_repository_lost_sales_and_active_ingredient_alternatives():
    conn = sqlite3.connect(":memory:")
    conn.executescript(
        """
        CREATE TABLE branches (branch_id INT PRIMARY KEY, branch_name TEXT, is_active INT);
        CREATE TABLE medicines (
            medicine_id INT PRIMARY KEY, medicine_name TEXT, barcode TEXT, unit TEXT,
            active_ingredient TEXT, category_id INT, criticality INT, is_active INT
        );
        CREATE TABLE batches (
            batch_id INT PRIMARY KEY, medicine_id INT, batch_number TEXT,
            expiry_date TEXT, selling_price REAL, created_at TEXT
        );
        CREATE TABLE inventory (
            inventory_id INT PRIMARY KEY, branch_id INT, batch_id INT,
            quantity INT, reserved_quantity INT
        );
        CREATE TABLE lost_sales_log (
            log_id INT PRIMARY KEY, branch_id INT, medicine_id INT,
            quantity INT, estimated_value REAL, created_at TEXT
        );

        INSERT INTO branches VALUES (1, 'Maadi', 1), (2, 'Nasr City', 1);
        INSERT INTO medicines VALUES
            (10, 'Augmentin 1g', 'B10', 'box', 'Amoxicillin/Clavulanate', 1, 2, 1),
            (11, 'Hibiotic 1g', 'B11', 'box', 'Amoxicillin/Clavulanate', 1, 2, 1),
            (12, 'Panadol Extra', 'B12', 'box', 'Paracetamol', 2, 1, 1);
        INSERT INTO batches VALUES
            (101, 11, 'BATCH-H1', '2027-06-01', 120.0, '2026-01-01 00:00:00'),
            (102, 12, 'BATCH-P1', '2027-06-01', 45.0, '2026-01-01 00:00:00');
        INSERT INTO inventory VALUES
            (1001, 1, 101, 15, 2),
            (1002, 1, 102, 40, 0);
        INSERT INTO lost_sales_log VALUES
            (1, 1, 10, 5, 650.0, '2026-12-15 10:00:00'),
            (2, 1, 10, 3, 390.0, '2026-12-16 11:00:00');
        """
    )
    repo = SqlInventoryRepository(conn, paramstyle="qmark", status_date=date(2026, 12, 16))

    lost_map = repo.get_lost_sales_map(days=7, branch_id="1")
    assert lost_map[("1", "10")] == 8.0

    summary = repo.get_lost_sales_summary(branch_id="1", days=7, limit=10)
    assert len(summary) == 1
    assert summary[0]["medicine_name"] == "Augmentin 1g"
    assert summary[0]["lost_units"] == 8.0
    assert summary[0]["estimated_lost_value"] == 1040.0

    alts = repo.get_medicine_alternatives("10", branch_id="1")
    assert alts["active_ingredient"] == "Amoxicillin/Clavulanate"
    assert len(alts["alternatives"]) == 1
    assert alts["alternatives"][0]["medicine_name"] == "Hibiotic 1g"
    assert alts["alternatives"][0]["available_units"] == 13.0
