"""Turn validated pipeline results into rows for the backend's `POST /api/recommendations`.

The backend accepts ONE source branch and ONE whole quantity per row, so a decision is split into:
* one `transfer` row per source branch (batch quantities of that branch summed; the backend's approve step
  re-checks live stock and picks batches FEFO itself), and
* one `purchase` row for the part that transfers cannot cover.
Only decisions that Agent 3 did not BLOCK are published, and everything stays `pending` until a manager approves.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from collections import defaultdict
from dataclasses import dataclass, field
from math import ceil
from typing import Any, Callable, Iterable

from pharmacy_ai.contracts.pipeline import InventoryPipelineResult

AGENT_NAME = "Agent 3 - Validation"
PUBLISHABLE = {"VALIDATED", "MANUAL_REVIEW_REQUIRED"}


def _text(value: str, limit: int) -> str:
    value = " ".join(value.split())
    return value if len(value) <= limit else value[: limit - 3] + "..."


def build_recommendation_payloads(pipeline: InventoryPipelineResult) -> list[dict[str, Any]]:
    """Payloads for one pipeline result (empty when nothing should be sent)."""
    decision, validation, target = pipeline.decision, pipeline.validation, pipeline.target
    if validation.status.value not in PUBLISHABLE or decision.recommendation is None:
        return []
    base = {
        "target_branch_id": int(decision.branch_id),
        "medicine_id": int(decision.medicine_id),
        "estimated_daily_demand": round(float(target.average_daily_demand or 0.0), 2),
        "current_stock_snapshot": max(0, int(target.base_available_stock or 0)),
        "agent_name": AGENT_NAME,
    }
    notes = f"Agent 3: {validation.status.value}. {validation.reason}"
    if validation.violations:
        notes += f" Violations: {', '.join(validation.violations)}."
    notes = _text(notes, 1000)

    payloads: list[dict[str, Any]] = []
    per_source: dict[str, float] = defaultdict(float)
    transfer = decision.transfer_recommendation or (decision.recommendation if decision.recommendation.proposed_sources else None)
    if transfer is not None:
        for source in transfer.proposed_sources:
            per_source[source.branch_id] += source.quantity
    for source_branch in sorted(per_source, key=int):
        quantity = int(per_source[source_branch])
        if quantity > 0:
            payloads.append({**base, "recommendation_type": "transfer", "source_branch_id": int(source_branch),
                             "recommended_quantity": quantity, "validation_notes": notes,
                             "reason": _text(f"Transfer {quantity} unit(s) from branch {source_branch}. {decision.reason}", 1000)})
    purchase = decision.purchase_recommendation
    if purchase is not None and purchase.requested_quantity > 0:
        quantity = int(ceil(purchase.requested_quantity - 1e-9))
        payloads.append({**base, "recommendation_type": "purchase", "recommended_quantity": quantity, "validation_notes": notes,
                         "reason": _text(f"Purchase {quantity} unit(s) for the uncovered need. {decision.reason}", 1000)})
    return payloads


class BackendClient:
    """Tiny stdlib HTTP client for the backend, authenticated with the read-only AI agent key."""

    def __init__(self, base_url: str, api_key: str, timeout: float = 15.0) -> None:
        self.base_url, self.api_key, self.timeout = base_url.rstrip("/"), api_key, timeout

    def request(self, method: str, path: str, body: dict[str, Any] | None = None, *, retries: int = 2) -> dict[str, Any]:
        data = None if body is None else json.dumps(body).encode("utf-8")
        last_error: Exception | None = None
        for attempt in range(retries + 1):
            req = urllib.request.Request(
                self.base_url + path,
                data=data,
                method=method,
                headers={"Content-Type": "application/json", "X-Agent-Api-Key": self.api_key},
            )
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as response:  # noqa: S310 (configured backend URL)
                    return json.loads(response.read().decode("utf-8"))
            except urllib.error.HTTPError as error:
                detail = error.read().decode("utf-8", "replace")[:300]
                last_error = RuntimeError(f"{method} {path} failed with HTTP {error.code}: {detail}")
                if error.code < 500 or attempt >= retries:
                    raise last_error from error
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as error:
                last_error = RuntimeError(f"{method} {path} failed: {error}")
                if attempt >= retries:
                    raise last_error from error
            time.sleep(0.5 * (2**attempt))
        raise last_error or RuntimeError(f"{method} {path} failed")


@dataclass
class PublishReport:
    created: int = 0
    skipped_duplicates: int = 0
    failed: list[str] = field(default_factory=list)
    dry_run: bool = False
    payloads: list[dict[str, Any]] = field(default_factory=list)


def _key(row: dict[str, Any]) -> tuple[str, int, int, int | None]:
    return (str(row.get("recommendation_type")), int(row["target_branch_id"]), int(row["medicine_id"]),
            None if row.get("source_branch_id") is None else int(row["source_branch_id"]))


def publish_recommendations(pipelines: Iterable[InventoryPipelineResult], client: BackendClient | None, *, dry_run: bool = False) -> PublishReport:
    """Send payloads, skipping any (type, target, medicine, source) that already has a PENDING recommendation."""
    report = PublishReport(dry_run=dry_run)
    for pipeline in pipelines:
        report.payloads.extend(build_recommendation_payloads(pipeline))
    if dry_run or client is None:
        report.dry_run = True
        return report
    try:
        existing = {_key(row) for row in client.request("GET", "/api/recommendations?status=pending").get("data", [])
                    if row.get("target_branch_id") is not None}
    except RuntimeError as error:
        report.failed.append(str(error))
        return report
    for payload in report.payloads:
        if _key(payload) in existing:
            report.skipped_duplicates += 1
            continue
        try:
            client.request("POST", "/api/recommendations", payload)
            existing.add(_key(payload))
            report.created += 1
        except RuntimeError as error:  # keep going; report what failed
            report.failed.append(str(error))
    return report
