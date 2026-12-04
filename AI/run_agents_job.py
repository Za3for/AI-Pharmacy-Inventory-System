"""Run the AI agents once against the team's MySQL database and publish recommendations to the backend.

Environment (same names as backend/.env): DB_HOST, DB_PORT, DB_USER (use a SELECT-only account), DB_PASSWORD, DB_NAME,
plus BACKEND_URL (default http://localhost:5000) and AI_AGENT_API_KEY.

    python run_agents_job.py --dry-run          # compute and print, send nothing
    python run_agents_job.py                    # compute and POST pending recommendations
Schedule it (cron / Task Scheduler / the backend's scheduler) e.g. once per night.
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import date

from pharmacy_ai.data_access import SqlInventoryRepository, connect_from_env
from pharmacy_ai.integration import BackendClient, run_agents_job

from pharmacy_ai.integration.env_loader import load_env_file


def main() -> None:
    load_env_file()



def main() -> None:

    parser = argparse.ArgumentParser()
    parser.add_argument("--as-of", type=date.fromisoformat, default=date.today())
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    connection = connect_from_env()
    try:
        client = None if args.dry_run else BackendClient(os.environ.get("BACKEND_URL", "http://localhost:5000"), os.environ["AI_AGENT_API_KEY"])
        result = run_agents_job(SqlInventoryRepository(connection, status_date=args.as_of), args.as_of, client=client, dry_run=args.dry_run)
    finally:
        connection.close()
    summary = {"as_of": args.as_of.isoformat(), "cases": len(result.pipelines), "alerts": len(result.alerts),
               "payloads": len(result.report.payloads), "created": result.report.created,
               "skipped_duplicates": result.report.skipped_duplicates, "failed": result.report.failed, "dry_run": result.report.dry_run}
    print(json.dumps(summary, indent=2))
    if args.dry_run:
        print(json.dumps(result.report.payloads, indent=2))


if __name__ == "__main__":
    main()
