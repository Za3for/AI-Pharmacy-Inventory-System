from __future__ import annotations

from datetime import timedelta

from pharmacy_ai.agents import ValidationStatus, decide_inventory_action, explain_validation, validate_decision
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import RecommendationType

from test_agent2_decision import AS_OF, Repo, b, demand, n3


def test_valid_transfer_recommendation_passes_agent3():
    repo = Repo([b("S", 10)])
    target = n3("T", 10, 10, 0)
    source = n3("S", 0, 20, 10)
    decision = decide_inventory_action(demand(), target, [source], repo, load_policy_config(), AS_OF)
    result = validate_decision(decision, target, [source], repo, load_policy_config(), AS_OF)
    assert result.status == ValidationStatus.VALIDATED
    assert result.recommendation is not None
    assert "passed" in explain_validation(result)


def test_changed_batch_expiry_blocks_previous_recommendation():
    original_repo = Repo([b("S", 10)])
    target = n3("T", 10, 10, 0)
    source = n3("S", 0, 20, 10)
    decision = decide_inventory_action(demand(), target, [source], original_repo, load_policy_config(), AS_OF)
    expired = b("S", 10)
    expired = expired.model_copy(update={"expiry_date": AS_OF - timedelta(days=1)})
    changed_repo = Repo([expired])
    result = validate_decision(decision, target, [source], changed_repo, load_policy_config(), AS_OF)
    assert result.status == ValidationStatus.BLOCKED
    assert "BATCH_EXPIRED" in result.violations


def test_manual_review_decision_is_not_executable():
    target = n3("T", 10, 10, 0)
    source = n3("S", 0, 20, 10)
    decision = decide_inventory_action(demand(), target.model_copy(update={"snapshot_at": target.snapshot_at.replace(day=2)}), [source], Repo([b("S", 10)]), load_policy_config(), AS_OF)
    result = validate_decision(decision, target, [source], Repo([b("S", 10)]), load_policy_config(), AS_OF)
    assert result.status == ValidationStatus.BLOCKED
    assert result.recommendation is None


def test_no_action_is_valid_without_recommendation():
    target = n3("T", 0, 20, 0)
    decision = decide_inventory_action(demand(), target, [], Repo([]), load_policy_config(), AS_OF)
    result = validate_decision(decision, target, [], Repo([]), load_policy_config(), AS_OF)
    assert result.status == ValidationStatus.VALIDATED
    assert result.recommendation is None
