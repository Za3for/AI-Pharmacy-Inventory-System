"""CLI runner for the Backend-triggered AI Inventory Audit & Analysis.

Reuses the shared read-only 3-Agent pipeline in `pharmacy_ai.integration.audit_runner`.
Connects strictly via `ai_agents_ro` (READ-ONLY SELECT privileges).
Outputs structured JSON to stdout for the Backend to persist and track.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import pymysql

# Ensure `AI/src` is importable
sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository  # noqa: E402
from pharmacy_ai.integration.audit_runner import run_audit_pipeline  # noqa: E402


def _load_env_file(env_path: Path) -> dict[str, str]:
    vals: dict[str, str] = {}
    if not env_path.exists():
        return vals
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


def main() -> int:
    parser = argparse.ArgumentParser(description="Run read-only 3-Agent AI Inventory Audit")
    parser.add_argument("--audit-id", required=True)
    parser.add_argument("--trace-id", required=True)
    parser.add_argument("--scope", default="FULL_INVENTORY")
    parser.add_argument("--branch-ids", default="")
    args = parser.parse_args()

    env_vals = _load_env_file(Path(__file__).resolve().parent / ".env")
    db_host = env_vals.get("DB_HOST") or os.getenv("DB_HOST", "127.0.0.1")
    db_port = int(env_vals.get("DB_PORT") or os.getenv("DB_PORT", "3306"))
    db_user = env_vals.get("DB_USER") or os.getenv("DB_USER", "ai_agents_ro")
    db_pass = env_vals.get("DB_PASSWORD") if "DB_PASSWORD" in env_vals else os.getenv("DB_PASSWORD", "")
    db_name = env_vals.get("DB_NAME") or os.getenv("DB_NAME", "pharmacy_inventory")

    conn = pymysql.connect(
        host=db_host,
        port=db_port,
        user=db_user,
        password=db_pass,
        database=db_name,
        charset="utf8mb4",
        connect_timeout=5,
        read_timeout=15,
        write_timeout=15,
    )
    try:
        repo = SqlInventoryRepository(conn)
        output = run_audit_pipeline(
            repo,
            audit_id=args.audit_id,
            trace_id=args.trace_id,
            scope=args.scope,
            branch_ids=args.branch_ids,
            db_user=db_user,
        )
        print(json.dumps(output, default=str))
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
