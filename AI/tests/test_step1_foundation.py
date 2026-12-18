"""Unit tests for Step 1: configuration, read-only data access, and contracts."""

from __future__ import annotations

import json
from datetime import date, datetime, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError

from pharmacy_ai.config import DEFAULT_CONFIG_PATH, load_policy_config
from pharmacy_ai.contracts import (
    AlertContract,
    AlertSeverity,
    AlertType,
    CalculationSummary,
    CalculationTrace,
    ProposedSource,
    RecommendationContract,
    RecommendationType,
)
from pharmacy_ai.data_access import (
    CsvDataRepository,
    InventoryBatch,
    InventoryReadRepository,
    SaleRecord,
)


def test_load_default_policy_config() -> None:
    cfg = load_policy_config(DEFAULT_CONFIG_PATH)
    assert cfg.algorithm_version == "1.0.0"
    assert cfg.demand.demand_window_days.value == 30
    assert cfg.demand.demand_window_days.status == "confirmed_pilot"
    assert cfg.demand.day_boundary_timezone.value == "Africa/Cairo"
    assert cfg.expiry_and_transfer.max_sources_per_transfer.value == 3
    assert cfg.inventory_policy.count_confirmed_incoming_transfers_as_effective_stock.value is True
    assert cfg.inventory_policy.count_open_purchase_orders_as_effective_stock.value is True
    assert cfg.rounding_and_pack_policy.pack_size_rounding_mode.value == "round_up_to_pack"


def test_lead_time_override_precedence(tmp_path: Path) -> None:
    raw = json.loads(DEFAULT_CONFIG_PATH.read_text(encoding="utf-8"))
    raw["inventory_policy"]["default_lead_time_days"]["value"] = 3
    raw["inventory_policy"]["branch_lead_time_overrides_days"]["value"] = {"BR-2": 5}
    raw["inventory_policy"]["branch_pair_lead_time_overrides_days"]["value"] = {"BR-1->BR-2": 2}
    cfg_path = tmp_path / "policy.json"
    cfg_path.write_text(json.dumps(raw), encoding="utf-8")

    cfg = load_policy_config(cfg_path)
    assert cfg.get_lead_time_days("BR-3") == 3
    assert cfg.get_lead_time_days("BR-2") == 5
    assert cfg.get_lead_time_days("BR-2", source_branch_id="BR-3") == 5
    assert cfg.get_lead_time_days("BR-2", source_branch_id="BR-1") == 2
    assert cfg.get_target_cover_days("BR-3") == 14
    assert cfg.get_target_cover_days("BR-2") == 16


def test_invalid_policy_config_rejected(tmp_path: Path) -> None:
    raw = json.loads(DEFAULT_CONFIG_PATH.read_text(encoding="utf-8"))
    raw["batch_status_rules"]["non_transferable_statuses"]["value"].append("AVAILABLE")
    bad_path = tmp_path / "bad_policy.json"
    bad_path.write_text(json.dumps(raw), encoding="utf-8")

    with pytest.raises(ValidationError):
        load_policy_config(bad_path)

    raw_weights = json.loads(DEFAULT_CONFIG_PATH.read_text(encoding="utf-8"))
    raw_weights["allocation_ranking_weights"]["weight_lead_time"]["value"] = 0.99
    bad_weights_path = tmp_path / "bad_weights.json"
    bad_weights_path.write_text(json.dumps(raw_weights), encoding="utf-8")

    with pytest.raises(ValidationError):
        load_policy_config(bad_weights_path)


def test_batch_model_separates_quantity_and_reserved() -> None:
    batch = InventoryBatch(
        batch_id="B-1",
        branch_id="BR-1",
        medicine_id="MED-1",
        batch_number="LOT-001",
        quantity=50.0,
        reserved_quantity=12.0,
        expiry_date=date(2027, 6, 1),
        status="AVAILABLE",
    )
    assert batch.unreserved_quantity == 38.0

    with pytest.raises(ValidationError):
        InventoryBatch(
            batch_id="B-2",
            branch_id="BR-1",
            medicine_id="MED-1",
            batch_number="LOT-002",
            quantity=10.0,
            reserved_quantity=15.0,
            expiry_date=date(2027, 6, 1),
            status="AVAILABLE",
        )


def test_sale_record_handles_returns_and_cancellations() -> None:
    partial_return = SaleRecord(
        sale_id="S-1",
        branch_id="BR-1",
        medicine_id="MED-1",
        sale_date=date(2026, 11, 20),
        quantity_sold=10.0,
        returned_quantity=2.0,
        cancelled_quantity=1.0,
        is_cancelled=False,
        sale_status="PARTIALLY_RETURNED",
    )
    assert partial_return.net_quantity_sold == 7.0

    cancelled_sale = SaleRecord(
        sale_id="S-2",
        branch_id="BR-1",
        medicine_id="MED-1",
        sale_date=date(2026, 11, 20),
        quantity_sold=10.0,
        is_cancelled=True,
        sale_status="CANCELLED",
    )
    assert cancelled_sale.net_quantity_sold == 0.0

    status_only_not_cancelled = SaleRecord(
        sale_id="S-2B",
        branch_id="BR-1",
        medicine_id="MED-1",
        sale_date=date(2026, 11, 20),
        quantity_sold=10.0,
        is_cancelled=False,
        sale_status="CANCELLED",
    )
    assert status_only_not_cancelled.net_quantity_sold == 10.0

    with pytest.raises(ValidationError):
        SaleRecord(
            sale_id="S-3",
            branch_id="BR-1",
            medicine_id="MED-1",
            sale_date=date(2026, 11, 20),
            quantity_sold=5.0,
            returned_quantity=4.0,
            cancelled_quantity=2.0,
        )


def test_csv_repository_reads_and_filters_all_tables(tmp_path: Path) -> None:
    (tmp_path / "branches.csv").write_text(
        "branch_id,name,is_active\nBR-1,Main,true\nBR-2,North,true\n",
        encoding="utf-8",
    )
    (tmp_path / "medicines.csv").write_text(
        "medicine_id,name,code,base_unit,pack_size,is_active\n"
        "MED-1,Paracetamol,P001,tablet,10,true\n",
        encoding="utf-8",
    )
    (tmp_path / "inventory_batches.csv").write_text(
        "batch_id,branch_id,medicine_id,batch_number,quantity,reserved_quantity,expiry_date,status,received_at\n"
        "B-1,BR-1,MED-1,LOT1,100,20,2027-05-01,AVAILABLE,2026-10-01T09:00:00Z\n"
        "B-2,BR-2,MED-1,LOT2,5,0,2026-11-01,EXPIRED,\n",
        encoding="utf-8",
    )
    (tmp_path / "sales_history.csv").write_text(
        "sale_id,branch_id,medicine_id,sale_date,quantity_sold,returned_quantity,cancelled_quantity,is_cancelled,sale_status\n"
        "S-1,BR-1,MED-1,2026-11-10,12,2,0,false,PARTIALLY_RETURNED\n"
        "S-2,BR-1,MED-1,2026-11-25,8,0,0,true,CANCELLED\n",
        encoding="utf-8",
    )
    (tmp_path / "inventory_transactions.csv").write_text(
        "transaction_id,branch_id,medicine_id,batch_id,transaction_at,transaction_type,quantity_delta,balance_after,balance_scope,reference_id\n"
        "TX-1,BR-1,MED-1,B-1,2026-11-10T12:00:00Z,SALE,-10,0,BRANCH_MEDICINE,S-1\n"
        "TX-2,BR-1,MED-1,B-1,2026-11-12T08:00:00Z,PURCHASE_RECEIPT,50,50,BRANCH_MEDICINE,PO-1\n",
        encoding="utf-8",
    )
    (tmp_path / "transfers.csv").write_text(
        "transfer_id,source_branch_id,destination_branch_id,medicine_id,batch_id,quantity,status,expected_arrival_date,created_at\n"
        "TR-1,BR-1,BR-2,MED-1,B-1,15,APPROVED,2026-12-03,2026-12-01T10:00:00Z\n",
        encoding="utf-8",
    )
    (tmp_path / "purchase_orders.csv").write_text(
        "purchase_order_id,branch_id,medicine_id,ordered_quantity,received_quantity,status,expected_arrival_date,supplier_moq,supplier_pack_size\n"
        "PO-1,BR-2,MED-1,40,10,PARTIALLY_RECEIVED,2026-12-05,20,10\n",
        encoding="utf-8",
    )

    repo = CsvDataRepository(tmp_path)
    assert isinstance(repo, InventoryReadRepository)
    assert len(repo.get_branches()) == 2
    assert repo.get_medicines()[0].pack_size == 10

    br1_batches = repo.get_batches(branch_id="BR-1")
    assert len(br1_batches) == 1
    assert br1_batches[0].unreserved_quantity == 80.0

    sales = repo.get_sales_history(
        start_date=date(2026, 11, 1),
        end_date=date(2026, 11, 20),
        branch_id="BR-1",
    )
    assert len(sales) == 1
    assert sales[0].net_quantity_sold == 10.0

    txs = repo.get_inventory_transactions(branch_id="BR-1", medicine_id="MED-1")
    assert len(txs) == 2
    assert txs[0].balance_after == 0.0

    transfers = repo.get_confirmed_transfers(branch_id="BR-2", statuses=["APPROVED"])
    assert len(transfers) == 1
    assert transfers[0].quantity == 15.0

    pos = repo.get_open_purchase_orders(branch_id="BR-2")
    assert len(pos) == 1
    assert pos[0].remaining_quantity == 30.0


def test_contracts_serialization_and_fields() -> None:
    now = datetime(2026, 12, 1, 20, 0, tzinfo=timezone.utc)
    trace = CalculationTrace(
        inputs={"available_stock": 8},
        steps=["target_stock = 30", "deficit = 22"],
        assumptions=["demand_window_days=30 (placeholder)"],
    )

    alert = AlertContract(
        alert_id="ALT-1",
        branch_id="BR-2",
        medicine_id="MED-1",
        alert_type=AlertType.SHORTAGE,
        severity=AlertSeverity.WARNING,
        current_quantity=8.0,
        threshold_value=12.5,
        metrics={"days_of_cover": 3.2},
        snapshot_at=now,
        algorithm_version="1.0.0",
        calculation_trace=trace,
        reason="Available stock is below safety threshold.",
    )
    assert alert.model_dump(mode="json")["alert_type"] == "SHORTAGE"

    rec = RecommendationContract(
        recommendation_id="REC-1",
        branch_id="BR-2",
        medicine_id="MED-1",
        type=RecommendationType.TRANSFER,
        requested_quantity=20,
        proposed_sources=[ProposedSource(branch_id="BR-1", batch_id="B-1", quantity=7)],
        uncovered_quantity=13,
        calculation=CalculationSummary(
            average_daily_demand=2.5,
            days_of_cover=3.2,
            target_stock=30,
        ),
        snapshot_at=now,
        algorithm_version="1.0.0",
        calculation_trace=trace,
        reason="Transfer 7 units from BR-1 batch B-1; 13 units uncovered.",
    )
    dumped = rec.model_dump(mode="json")
    expected_keys = {
        "recommendation_id",
        "branch_id",
        "medicine_id",
        "type",
        "requested_quantity",
        "proposed_sources",
        "uncovered_quantity",
        "calculation",
        "snapshot_at",
        "algorithm_version",
        "calculation_trace",
        "reason",
    }
    assert expected_keys.issubset(dumped.keys())
