"""One scheduled run: read DB -> N2/N3 -> Agents 2+3 (shared allocation) -> Agent 1 alerts -> publish recommendations."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

from pharmacy_ai.agents import generate_monitoring_alerts
from pharmacy_ai.algorithms import calculate_all_demand_metrics, calculate_all_surplus_deficit
from pharmacy_ai.config import PolicyConfig, load_policy_config
from pharmacy_ai.data_access.repository import InventoryReadRepository
from pharmacy_ai.pipeline import run_inventory_pipeline_batch

from .recommendation_publisher import BackendClient, PublishReport, publish_recommendations


@dataclass
class JobResult:
    as_of: date
    pipelines: list[Any]
    alerts: list[Any]
    report: PublishReport


def run_agents_job(repo: InventoryReadRepository, as_of: date, *, client: BackendClient | None = None,
                   config: PolicyConfig | None = None, dry_run: bool = False) -> JobResult:
    """Deterministic and read-only on the database; the only write is POST /api/recommendations (pending rows)."""
    config = config or load_policy_config()
    n2 = calculate_all_demand_metrics(repo, config, as_of)
    n3 = calculate_all_surplus_deficit(n2, repo, config, as_of)
    pipelines = run_inventory_pipeline_batch(n2, n3, repo, config, as_of)
    alerts = generate_monitoring_alerts(n2, n3, repo.get_batches(), config, as_of)
    report = publish_recommendations(pipelines, client, dry_run=dry_run)
    return JobResult(as_of=as_of, pipelines=pipelines, alerts=alerts, report=report)
