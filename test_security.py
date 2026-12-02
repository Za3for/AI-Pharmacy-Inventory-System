from datetime import date, timedelta
from guards import TransferRequest, validate_transfer
from audit import AuditLogger

def test_reject_controlled_drug():
    req = TransferRequest(
        drug_id="D1", is_controlled=True, criticality=2,
        qty=10, available_qty=50, expiry_date=date.today() + timedelta(days=30)
    )
    assert validate_transfer(req)["status"] == "rejected"

def test_reject_expired_batch():
    req = TransferRequest(
        drug_id="D2", is_controlled=False, criticality=1,
        qty=10, available_qty=50, expiry_date=date.today() - timedelta(days=1)
    )
    assert validate_transfer(req)["status"] == "rejected"

def test_critical_drug_needs_approval():
    req = TransferRequest(
        drug_id="D3", is_controlled=False, criticality=3,
        qty=10, available_qty=50, expiry_date=date.today() + timedelta(days=30)
    )
    assert validate_transfer(req)["status"] == "needs_approval"

def test_audit_log_tamper_detection():
    logger = AuditLogger()
    logger.log_event("agent_1", "propose_transfer", {"qty": 20})
    logger.log_event("guard", "approve_transfer", {"qty": 20})
    assert logger.verify_chain() is True

    logger.chain[0]["payload_json"] = '{"qty": 9999}'
    assert logger.verify_chain() is False