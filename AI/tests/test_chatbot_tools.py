from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import pytest

from pharmacy_ai.chatbot import (
    BatchAvailability,
    get_batch_status,
    get_branch_alerts,
    get_data_quality_summary,
    get_inventory_status,
)
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access import CsvDataRepository
from pharmacy_ai.synthetic import generate_synthetic_dataset

from test_agent2_decision import AS_OF, Repo, b


def test_batch_status_excludes_expired_and_fully_reserved_batches():
    available = b("S", 10)
    expired = available.model_copy(update={"batch_id": "EXPIRED", "expiry_date": AS_OF - timedelta(days=1)})
    reserved = available.model_copy(update={"batch_id": "RESERVED", "quantity": 10, "reserved_quantity": 10})
    repo = Repo([available, expired, reserved])

    result = get_batch_status(repo, load_policy_config(), "S", "M", AS_OF)
    statuses = {item.batch_id: item.availability for item in result.batches}
    assert statuses["B-S"] == BatchAvailability.TRANSFERABLE
    assert statuses["EXPIRED"] == BatchAvailability.EXPIRED
    assert statuses["RESERVED"] == BatchAvailability.RESERVED
    assert result.model_dump(mode="json")["batches"][1]["reason"]


def test_inventory_status_and_alerts_work_on_synthetic_repository(tmp_path: Path):
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    config = load_policy_config()

    status = get_inventory_status(repo, config, "BR-1", "MED-G1", AS_OF)
    assert status.branch_id == "BR-1"
    assert status.stock.algorithm_version == config.algorithm_version
    assert status.reason

    alerts = get_branch_alerts(repo, config, "BR-1", AS_OF, "MED-G2")
    assert alerts.medicine_id == "MED-G2"
    assert alerts.alerts == sorted(alerts.alerts, key=lambda item: item.alert_id)
    assert all(alert.snapshot_at == alerts.snapshot_at for alert in alerts.alerts)


def test_data_quality_summary_is_json_compatible_and_read_only(tmp_path: Path):
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    result = get_data_quality_summary(repo, AS_OF)
    assert result.summary["branches_count"] == 3
    assert result.summary["batches_count"] == 98
    assert "operational data was changed" in result.reason


def test_inputs_require_explicit_non_empty_keys():
    with pytest.raises(ValueError, match="branch_id"):
        get_batch_status(Repo([]), load_policy_config(), " ", "M", AS_OF)
    with pytest.raises(ValueError, match="medicine_id"):
        get_inventory_status(Repo([]), load_policy_config(), "S", "", AS_OF)


def test_tools_do_not_require_write_methods():
    class ReadOnlySpy(Repo):
        def __getattr__(self, name):
            if name.lower().startswith(("insert", "update", "delete", "write", "reserve", "dispatch")):
                raise AssertionError(f"forbidden write method accessed: {name}")
            raise AttributeError(name)

    result = get_batch_status(ReadOnlySpy([b("S", 1)]), load_policy_config(), "S", "M", AS_OF)
    assert result.batches
