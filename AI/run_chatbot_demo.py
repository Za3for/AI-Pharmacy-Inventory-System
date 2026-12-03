from datetime import date
from pathlib import Path

from pharmacy_ai.chatbot import get_inventory_status
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access import CsvDataRepository
from pharmacy_ai.synthetic import generate_synthetic_dataset


as_of = date(2026, 12, 1)

data_dir, _ = generate_synthetic_dataset(
    Path("data/chatbot_demo"),
    Path("eval/chatbot_demo"),
    as_of=as_of,
    seed=42,
)

repo = CsvDataRepository(data_dir)
config = load_policy_config()

result = get_inventory_status(
    repo=repo,
    config=config,
    branch_id="BR-1",
    medicine_id="MED-G1",
    as_of=as_of,
)

print(result.model_dump_json(indent=2))
