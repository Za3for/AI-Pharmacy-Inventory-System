"""P1 tests: enforce is_controlled=1 inter-branch transfer restriction across Repo, Agent 2, Pipeline, and Agent 3."""
from __future__ import annotations

import sqlite3
from datetime import date, datetime, timezone

from pharmacy_ai.agents.decision import DecisionResult, DecisionStatus
from pharmacy_ai.agents.validation import ValidationStatus, validate_decision
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts.schemas import (
    CalculationSummary,
    CalculationTrace,
    ProposedSource,
    RecommendationContract,
    RecommendationType,
)
from pharmacy_ai.data_access.models import Branch, InventoryBatch, Medicine
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository
from pharmacy_ai.pipeline import run_inventory_pipeline_batch

from test_agent2_decision import AS_OF, demand as make_demand, n3 as make_n3


class _InMemoryControlledRepo:
    def __init__(self, controlled: bool = True) -> None:
        self._branches = [
            Branch(branch_id="B1", name="Main", is_active=True),
            Branch(branch_id="B2", name="Maadi", is_active=True),
        ]
        self._medicines = [
            Medicine(
                medicine_id="M",
                name="Tramadol 50mg",
                code="CTRL-M1",
                base_unit="box",
                pack_size=1,
                criticality=3,
                is_controlled=controlled,
                is_active=True,
            )
        ]
        self._batches = [
            InventoryBatch(
                batch_id="BAT1",
                branch_id="B1",
                medicine_id="M",
                batch_number="LOT-1",
                quantity=100.0,
                reserved_quantity=0.0,
                expiry_date=date(2027, 12, 31),
                status="ACTIVE",
            ),
            InventoryBatch(
                batch_id="BAT2",
                branch_id="B2",
                medicine_id="M",
                batch_number="LOT-2",
                quantity=2.0,
                reserved_quantity=0.0,
                expiry_date=date(2027, 12, 31),
                status="ACTIVE",
            ),
        ]

    def get_branches(self):
        return list(self._branches)

    def get_medicines(self):
        return list(self._medicines)

    def get_batches(self, branch_id=None, medicine_id=None):
        return [
            b
            for b in self._batches
            if (branch_id is None or b.branch_id == branch_id)
            and (medicine_id is None or b.medicine_id == medicine_id)
        ]

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return []

    def get_supplier_rules(self, medicine_id=None):
        return []

    def get_branch_orderpoints(self, branch_id=None, medicine_id=None):
        return []


def test_sql_repository_reads_is_controlled_column():
    conn = sqlite3.connect(":memory:")
    conn.execute(
        """
        CREATE TABLE medicines (
            medicine_id INTEGER PRIMARY KEY,
            medicine_name TEXT NOT NULL,
            barcode TEXT,
            unit TEXT,
            criticality INTEGER DEFAULT 1,
            is_controlled INTEGER DEFAULT 0,
            is_active INTEGER DEFAULT 1
        )
        """
    )
    conn.execute(
        "INSERT INTO medicines (medicine_id, medicine_name, barcode, unit, criticality, is_controlled, is_active) "
        "VALUES (1, 'Panadol', 'P1', 'box', 1, 0, 1), (2, 'Morphine', 'M2', 'ampoule', 3, 1, 1)"
    )
    repo = SqlInventoryRepository(conn, paramstyle="qmark")
    meds = {m.medicine_id: m for m in repo.get_medicines()}
    assert meds["1"].is_controlled is False
    assert meds["2"].is_controlled is True


def test_controlled_medicine_never_proposed_for_transfer_in_pipeline():
    config = load_policy_config()
    repo = _InMemoryControlledRepo(controlled=True)
    demands = [make_demand("B1"), make_demand("B2")]
    n3_list = [
        make_n3("B1", deficit=0.0, stock=100.0, surplus=80.0),
        make_n3("B2", deficit=38.0, stock=2.0, surplus=0.0),
    ]

    results = run_inventory_pipeline_batch(demands, n3_list, repo, config, AS_OF)
    by_branch = {r.decision.branch_id: r for r in results}

    # B2 has deficit=38 while B1 has surplus=80, but is_controlled=True MUST block transfer
    b2 = by_branch["B2"]
    assert b2.decision.status == DecisionStatus.PURCHASE
    assert b2.decision.transfer_recommendation is None
    assert b2.decision.recommendation is not None
    assert b2.decision.recommendation.type == RecommendationType.PURCHASE
    assert b2.decision.recommendation.proposed_sources == []
    assert "CONTROLLED_TRANSFER_FORBIDDEN" in b2.decision.data_quality_flags
    assert b2.validation.status in (ValidationStatus.VALIDATED, ValidationStatus.MANUAL_REVIEW_REQUIRED)


def test_validation_agent_blocks_any_transfer_for_controlled_medicine():
    config = load_policy_config()
    repo = _InMemoryControlledRepo(controlled=True)
    n1 = make_n3("B1", deficit=0.0, stock=100.0, surplus=80.0)
    n2 = make_n3("B2", deficit=38.0, stock=2.0, surplus=0.0)
    snap = n2.snapshot_at

    trace = CalculationTrace(inputs={}, steps=["forged transfer"], assumptions=[])
    forged_rec = RecommendationContract(
        recommendation_id="REC-CTRL-1",
        type=RecommendationType.TRANSFER,
        branch_id="B2",
        medicine_id="M",
        requested_quantity=10.0,
        uncovered_quantity=0.0,
        proposed_sources=[
            ProposedSource(
                branch_id="B1",
                batch_id="BAT1",
                quantity=10.0,
                expiry_date=date(2027, 12, 31),
                status="ACTIVE",
            )
        ],
        snapshot_at=snap,
        algorithm_version=n2.algorithm_version,
        requires_manual_review=True,
        calculation=CalculationSummary(
            average_daily_demand=2.0,
            available_stock=2.0,
            target_stock=40.0,
            retention_stock=30.0,
            deficit=38.0,
        ),
        calculation_trace=trace,
        reason="Forged transfer",
    )
    forged_decision = DecisionResult(
        decision_id="DEC-B2-M-TEST",
        branch_id="B2",
        medicine_id="M",
        status=DecisionStatus.TRANSFER,
        recommendation=forged_rec,
        transfer_recommendation=forged_rec,
        snapshot_at=snap,
        algorithm_version=n2.algorithm_version,
        requires_manual_review=True,
        calculation_trace=trace,
        reason="Forged transfer",
    )

    val = validate_decision(forged_decision, n2, [n1], repo, config, AS_OF)
    assert val.status == ValidationStatus.BLOCKED
    assert "CONTROLLED_MEDICINE_TRANSFER_FORBIDDEN" in val.violations
