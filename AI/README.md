# AI Pharmacy Inventory — ML & Decision Logic (`pharmacy-ai`)

Read-only, deterministic Python library for demand estimation, surplus/deficit calculation, FEFO transfer allocation, purchase recommendations, Agent 1–3 logic, and read-only chatbot tools.

## Setup

Core algorithms, agents, and read-only data access use **pure Python + Pydantic** (no C-extension dependencies required):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e "[dev]"
pytest
```

On Windows, the runtime installs the `tzdata` package automatically so the
configured IANA timezone (including `UTC`) works with Python `zoneinfo`.

Optional data-analysis/evaluation extras (`pandas`, `numpy`) are isolated in `[project.optional-dependencies].analysis`:

```powershell
pip install -e ".[dev,analysis]"
```

> **Windows Application Control note:** On managed Windows machines, Application Control (WDAC/AppLocker) may block newly downloaded `.pyd` binaries (such as `pandas`/`numpy` inside a fresh `.venv`). Keeping core runtime dependencies strictly pure Python + `pydantic` avoids DLL loading issues for teammates; if `analysis` packages are needed on a restricted machine, run analysis notebooks using the system/approved Python interpreter or `python -m venv --system-site-packages .venv`.

## Non-Negotiable Constraints

- **Read-only:** No `INSERT`, `UPDATE`, or `DELETE` operations against operational database tables.
- **Deterministic & explicit time:** All inventory calculations and allocation rules are deterministic Python code (no LLM in decisions). Every time-dependent function takes an explicit `as_of` date/datetime parameter; `datetime.now()` is never called inside algorithms.
- **Traceable:** Every alert and recommendation includes `snapshot_at`, `algorithm_version`, `calculation_trace`, and `reason`.
- **Configurable policy:** Business policy values live in `config/policy_config.json` with explicit `placeholder, needs team confirmation` markers.
