import hashlib
import json
from datetime import datetime, timezone

class AuditLogger:
    def __init__(self):
        self.chain = []

    def _calculate_hash(self, ts: str, actor: str, action: str, payload_json: str, prev_hash: str) -> str:
        raw_data = f"{ts}|{actor}|{action}|{payload_json}|{prev_hash}".encode("utf-8")
        return hashlib.sha256(raw_data).hexdigest()

    def log_event(self, actor: str, action: str, payload: dict) -> dict:
        ts = datetime.now(timezone.utc).isoformat()
        payload_json = json.dumps(payload, sort_keys=True)
        prev_hash = self.chain[-1]["hash"] if self.chain else "0" * 64
        current_hash = self._calculate_hash(ts, actor, action, payload_json, prev_hash)

        entry = {
            "ts": ts,
            "actor": actor,
            "action": action,
            "payload_json": payload_json,
            "prev_hash": prev_hash,
            "hash": current_hash
        }
        self.chain.append(entry)
        return entry

    def verify_chain(self) -> bool:
        for i, entry in enumerate(self.chain):
            expected_prev = self.chain[i - 1]["hash"] if i > 0 else "0" * 64
            if entry["prev_hash"] != expected_prev:
                return False
            recalculated = self._calculate_hash(
                entry["ts"], entry["actor"], entry["action"], entry["payload_json"], entry["prev_hash"]
            )
            if entry["hash"] != recalculated:
                return False
        return True