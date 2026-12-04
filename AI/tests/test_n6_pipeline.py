from __future__ import annotations

from pharmacy_ai import __version__, run_inventory_pipeline
from pharmacy_ai.agents import ValidationStatus, decide_inventory_action
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import InventoryPipelineResult

from test_agent2_decision import AS_OF, Repo, b, demand, n3


def test_n6_pipeline_returns_stable_json_envelope():
    repo = Repo([b("S", 10)])
    target = n3("T", 10, 10, 0)
    source = n3("S", 0, 20, 10)
    result = run_inventory_pipeline(
        demand(), target, [source], repo, load_policy_config(), AS_OF
    )

    assert __version__ == "0.4.0"
    assert isinstance(result, InventoryPipelineResult)
    assert result.validation.status == ValidationStatus.VALIDATED
    payload = result.model_dump(mode="json")
    assert payload["contract_version"] == "1.0"
    assert payload["decision"]["recommendation"]["calculation_trace"]
    assert '"validation"' in result.to_json()


def test_n6_pipeline_preserves_no_action_contract():
    target = n3("T", 0, 20, 0)
    result = run_inventory_pipeline(
        demand(), target, [], Repo([]), load_policy_config(), AS_OF
    )

    assert result.decision.recommendation is None
    assert result.validation.status == ValidationStatus.VALIDATED
    assert result.validation.recommendation is None
