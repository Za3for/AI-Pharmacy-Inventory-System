"""Unit tests for Global MILP Transfer Optimizer and Uncensored/EWMA Demand Forecasting."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from pharmacy_ai.algorithms.demand_average import calculate_demand_metrics
from pharmacy_ai.algorithms.surplus_deficit import SurplusDeficitResult
from pharmacy_ai.algorithms.transfer_optimizer import optimize_transfers_for_medicine
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts.schemas import CalculationTrace, RecommendationType
from pharmacy_ai.data_access.models import (
    Branch,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    SaleRecord,
)

AS_OF = date(2026, 12, 1)


def _n3(
    branch: str,
    *,
    surplus: float = 0.0,
    deficit: float = 0.0,
    stock: float = 0.0,
    target: float = 20.0,
    add: float = 2.0,
    med: str = "M",
) -> SurplusDeficitResult:
    return SurplusDeficitResult(
        branch_id=branch,
        medicine_id=med,
        snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc),
        algorithm_version="1.0-test",
        average_daily_demand=add,
        target_stock=target,
        retention_stock=10.0,
        base_available_stock=stock,
        incoming_transfer_quantity=0.0,
        open_purchase_order_quantity=0.0,
        outgoing_transfer_quantity=0.0,
        effective_available_stock=stock,
        deficit=deficit,
        surplus=surplus,
        is_valid_for_recommendation=True,
        is_valid_source=surplus > 0,
        calculation_trace=CalculationTrace(),
        reason="fixture",
    )


class _OptRepo:
    def __init__(self, batches, medicines=None, sales=None, txs=None, lost_sales=None):
        self.batches = batches
        self.medicines = medicines or [Medicine(medicine_id="M", name="Medicine", pack_size=1)]
        self.sales = sales or []
        self.txs = txs or []
        self.lost_sales = lost_sales or {}

    def get_branches(self):
        return [Branch(branch_id=b, name=b, is_active=True) for b in {"T1", "T2", "S1", "S2"}]

    def get_medicines(self):
        return list(self.medicines)

    def get_batches(self, branch_id=None, medicine_id=None):
        return [
            b
            for b in self.batches
            if (branch_id is None or b.branch_id == branch_id)
            and (medicine_id is None or b.medicine_id == medicine_id)
        ]

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None):
        return [
            s
            for s in self.sales
            if (branch_id is None or s.branch_id == branch_id)
            and (medicine_id is None or s.medicine_id == medicine_id)
            and (start_date is None or s.sale_date >= start_date)
            and (end_date is None or s.sale_date <= end_date)
        ]

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None):
        return [
            tx
            for tx in self.txs
            if (branch_id is None or tx.branch_id == branch_id)
            and (medicine_id is None or tx.medicine_id == medicine_id)
        ]

    def get_lost_sales_map(self, days=30, branch_id=None):
        if branch_id is None:
            return dict(self.lost_sales)
        return {k: v for k, v in self.lost_sales.items() if k[0] == branch_id}


def _batch(batch_id: str, branch: str, expiry_days: int, qty: float) -> InventoryBatch:
    return InventoryBatch(
        batch_id=batch_id,
        branch_id=branch,
        medicine_id="M",
        batch_number=batch_id,
        quantity=qty,
        expiry_date=AS_OF + timedelta(days=expiry_days),
        status="AVAILABLE",
        received_at=datetime.combine(AS_OF - timedelta(days=10), datetime.min.time(), tzinfo=timezone.utc),
    )


def test_milp_beats_greedy_on_global_lead_time_cost():
    """T1 (urgent) has S1=1d, S2=2d; T2 has S1=1d, S2=8d.

    Greedy assigns S1->T1 (1d) and S2->T2 (8d) => total unit-days = 90.
    MILP jointly assigns S2->T1 (2d) and S1->T2 (1d) => total unit-days = 30.
    """
    base_cfg = load_policy_config()
    pair_overrides = {
        "S1->T1": 1,
        "S2->T1": 2,
        "S1->T2": 1,
        "S2->T2": 8,
    }
    milp_cfg = base_cfg.model_copy(
        deep=True,
        update={
            "inventory_policy": base_cfg.inventory_policy.model_copy(
                deep=True,
                update={
                    "branch_pair_lead_time_overrides_days": base_cfg.inventory_policy.branch_pair_lead_time_overrides_days.model_copy(
                        update={"value": pair_overrides}
                    )
                },
            ),
            "expiry_and_transfer": base_cfg.expiry_and_transfer.model_copy(
                deep=True,
                update={
                    "allocation_solver_mode": base_cfg.expiry_and_transfer.allocation_solver_mode.model_copy(
                        update={"value": "milp"}
                    )
                },
            ),
        },
    )
    greedy_cfg = milp_cfg.model_copy(
        deep=True,
        update={
            "expiry_and_transfer": milp_cfg.expiry_and_transfer.model_copy(
                deep=True,
                update={
                    "allocation_solver_mode": milp_cfg.expiry_and_transfer.allocation_solver_mode.model_copy(
                        update={"value": "greedy"}
                    )
                },
            )
        },
    )

    repo = _OptRepo([_batch("B-S1", "S1", 180, 10), _batch("B-S2", "S2", 180, 10)])
    # T1 has 0 stock (more urgent), T2 has 2 stock
    t1 = _n3("T1", deficit=10.0, stock=0.0, target=10.0)
    t2 = _n3("T2", deficit=10.0, stock=2.0, target=12.0)
    s1 = _n3("S1", surplus=10.0, stock=20.0)
    s2 = _n3("S2", surplus=10.0, stock=20.0)

    milp_recs = optimize_transfers_for_medicine([t1, t2], [s1, s2], repo, milp_cfg, AS_OF)
    greedy_recs = optimize_transfers_for_medicine([t1, t2], [s1, s2], repo, greedy_cfg, AS_OF)

    def total_unit_days(recs):
        cost = 0.0
        for t_id, rec in recs.items():
            for src in rec.proposed_sources:
                cost += src.quantity * pair_overrides[f"{src.branch_id}->{t_id}"]
        return cost

    milp_cost = total_unit_days(milp_recs)
    greedy_cost = total_unit_days(greedy_recs)

    assert milp_recs["T1"].type == RecommendationType.TRANSFER
    assert milp_recs["T2"].type == RecommendationType.TRANSFER
    assert milp_recs["T1"].calculation_trace.inputs["solver"] == "milp_highs"
    assert milp_cost == pytest.approx(30.0)
    assert greedy_cost == pytest.approx(90.0)
    assert milp_cost < greedy_cost


def test_milp_respects_fefo_and_max_sources():
    cfg = load_policy_config()
    repo = _OptRepo(
        [
            _batch("B-LATE", "S1", 200, 15),
            _batch("B-EARLY", "S1", 45, 10),
        ]
    )
    t1 = _n3("T1", deficit=15.0, stock=0.0, target=15.0)
    s1 = _n3("S1", surplus=25.0, stock=35.0)

    recs = optimize_transfers_for_medicine([t1], [s1], repo, cfg, AS_OF)
    rec = recs["T1"]
    assert rec.type == RecommendationType.TRANSFER
    assert rec.uncovered_quantity == 0.0
    assert [(p.batch_id, p.quantity) for p in rec.proposed_sources] == [
        ("B-EARLY", 10.0),
        ("B-LATE", 5.0),
    ]


def test_demand_includes_lost_sales_and_ewma_trend():
    cfg = load_policy_config()
    # 10 days of sales: first 5 days = 2/day, last 5 days = 10/day (upward seasonal spike)
    sales = []
    for i in range(10):
        day = AS_OF - timedelta(days=9 - i)
        qty = 2.0 if i < 5 else 10.0
        sales.append(
            SaleRecord(
                sale_id=f"SALE-{i}",
                sale_date=day,
                branch_id="T1",
                medicine_id="M",
                quantity_sold=qty,
            )
        )

    base_repo = _OptRepo([_batch("B1", "T1", 120, 20)], sales=sales, lost_sales={})
    lost_repo = _OptRepo([_batch("B1", "T1", 120, 20)], sales=sales, lost_sales={("T1", "M"): 30.0})

    base_res = calculate_demand_metrics("T1", "M", base_repo, cfg, AS_OF)
    lost_res = calculate_demand_metrics("T1", "M", lost_repo, cfg, AS_OF)

    # 30 lost sales over 30-day window adds +1.0/day to ADD
    assert lost_res.lost_sales_units == pytest.approx(30.0)
    assert lost_res.average_daily_demand == pytest.approx(base_res.average_daily_demand + 1.0)
    assert lost_res.target_stock > base_res.target_stock
    # EWMA must reflect the recent upward trend above the 30-day SMA
    assert base_res.ewma_daily_demand is not None
    assert base_res.ewma_daily_demand > base_res.average_daily_demand

    # When ewma_blend_weight > 0, blended ADD rises toward the recent upward trend
    ewma_cfg = cfg.model_copy(
        deep=True,
        update={
            "demand": cfg.demand.model_copy(
                deep=True,
                update={
                    "ewma_blend_weight": cfg.demand.ewma_blend_weight.model_copy(update={"value": 0.5})
                },
            )
        },
    )
    ewma_res = calculate_demand_metrics("T1", "M", base_repo, ewma_cfg, AS_OF)
    assert ewma_res.average_daily_demand > base_res.average_daily_demand
