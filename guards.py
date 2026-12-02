from datetime import date
from pydantic import BaseModel, Field

class TransferRequest(BaseModel):
    drug_id: str
    is_controlled: bool
    criticality: int = Field(ge=1, le=3)
    qty: int
    available_qty: int
    expiry_date: date

def validate_transfer(req: TransferRequest, max_auto_qty: int = 100) -> dict:
    if req.is_controlled:
        return {"status": "rejected", "reason": "Controlled substances cannot be transferred."}
    
    if req.expiry_date <= date.today():
        return {"status": "rejected", "reason": "Batch is already expired."}
    
    if req.qty <= 0 or req.qty > req.available_qty:
        return {"status": "rejected", "reason": "Invalid or insufficient quantity."}
    
    if req.criticality == 3 or req.qty > max_auto_qty:
        return {"status": "needs_approval", "reason": "Critical drug or large quantity requires pharmacist approval."}
    
    return {"status": "approved", "reason": "Transfer passed all security guardrails."}