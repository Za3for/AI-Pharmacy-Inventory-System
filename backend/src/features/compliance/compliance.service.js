const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { resolveScopedBranchId, withTransaction } = require("../../shared/utils/branch-scope");
const shiftRepository = require("../shifts/shift.repository");
const complianceRepository = require("./compliance.repository");

const MAX_DECIMAL_12_2 = 9999999999.99;

const getEtaReceiptsQueue = async (branchId, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  return complianceRepository.findEtaQueue({ branchId: scopedBranchId });
};

const sanitizeNotes = (notes) => {
  if (notes === undefined || notes === null) return null;
  if (typeof notes !== "string" || notes.trim().length > 500) {
    throw new AppError("notes must be a string up to 500 characters.", 400);
  }
  return notes.trim() || null;
};

const retryEtaReceipt = async (queueId, user) => {
  const row = await complianceRepository.findEtaQueueById(queueId);
  if (!row) throw new AppError("ETA receipt queue entry not found.", 404);
  resolveScopedBranchId(user, row.branch_id);
  if (!["pending", "failed"].includes(String(row.status || "").toLowerCase())) {
    throw new AppError(`ETA receipt with status '${row.status}' cannot be retried.`, 400);
  }

  const affected = await complianceRepository.markEtaReceiptRetried(queueId);
  if (!affected) {
    throw new AppError("ETA receipt is no longer eligible for retry.", 400);
  }
  await auditLogger.logAudit({
    userId: user.userId,
    action: "ETA_RECEIPT_RETRIED",
    entityType: "eta_receipt",
    entityId: Number(queueId),
    details: { branch_id: row.branch_id, receipt_uuid: row.receipt_uuid },
  });
  return { queue_id: Number(queueId), receipt_uuid: row.receipt_uuid, status: "submitted" };
};

const getDeliverySettlements = async (branchId, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  return complianceRepository.findDeliverySettlements({ branchId: scopedBranchId });
};

const settleDeliveryOrder = async (custodyId, { settled_amount, notes = null } = {}, user) => {
  const row = await complianceRepository.findDeliveryById(custodyId);
  if (!row) throw new AppError("Delivery custody record not found.", 404);
  resolveScopedBranchId(user, row.branch_id);
  if (row.status === "settled") {
    throw new AppError("Delivery custody record is already settled.", 400);
  }

  const amount =
    settled_amount !== undefined && settled_amount !== null && String(settled_amount).trim() !== ""
      ? Number(settled_amount)
      : Number(row.cod_amount || 0);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_DECIMAL_12_2) {
    throw new AppError("settled_amount must be a valid non-negative number.", 400);
  }

  const cleanNotes = sanitizeNotes(notes);
  const roundedAmount = Number(amount.toFixed(2));
  await withTransaction(pool, async (conn) => {
    const affected = await complianceRepository.settleDelivery(
      custodyId,
      {
        settledAmount: roundedAmount,
        settledBy: user.userId,
        notes: cleanNotes,
      },
      conn,
    );
    if (!affected) {
      throw new AppError("Delivery custody record is already settled.", 400);
    }
    if (roundedAmount > 0 && typeof shiftRepository.recordShiftCashMovementIfOpenTx === "function") {
      await shiftRepository.recordShiftCashMovementIfOpenTx(conn, {
        branch_id: row.branch_id,
        user_id: user.userId,
        entry_type: "sale_cash",
        amount: roundedAmount,
        reference_type: "delivery_custody",
        reference_id: Number(custodyId),
        notes: `COD Settlement #${custodyId}`,
      });
    }
  });
  await auditLogger.logAudit({
    userId: user.userId,
    action: "DELIVERY_CUSTODY_SETTLED",
    entityType: "delivery_custody",
    entityId: Number(custodyId),
    details: { branch_id: row.branch_id, cod_amount: Number(row.cod_amount), settled_amount: roundedAmount },
  });
  return { custody_id: Number(custodyId), status: "settled", settled_amount: roundedAmount };
};

const getInsuranceClaimsAging = async (branchId, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  return complianceRepository.findInsuranceClaimsAging({ branchId: scopedBranchId });
};

const collectInsuranceClaim = async (claimId, { collected_amount, notes = null } = {}, user) => {
  const row = await complianceRepository.findInsuranceClaimById(claimId);
  if (!row) throw new AppError("Insurance claim not found.", 404);
  resolveScopedBranchId(user, row.branch_id);
  if (row.status === "collected") {
    throw new AppError("Insurance claim is already collected.", 400);
  }

  const amount =
    collected_amount !== undefined && collected_amount !== null && String(collected_amount).trim() !== ""
      ? Number(collected_amount)
      : Number(row.claim_amount || 0);
  if (!Number.isFinite(amount) || amount < 0 || amount > MAX_DECIMAL_12_2) {
    throw new AppError("collected_amount must be a valid non-negative number.", 400);
  }

  const cleanNotes = sanitizeNotes(notes);
  const affected = await complianceRepository.collectInsuranceClaim(claimId, {
    collectedAmount: Number(amount.toFixed(2)),
    collectedBy: user.userId,
    notes: cleanNotes,
  });
  if (!affected) {
    throw new AppError("Insurance claim is already collected.", 400);
  }
  await auditLogger.logAudit({
    userId: user.userId,
    action: "INSURANCE_CLAIM_COLLECTED",
    entityType: "insurance_claim",
    entityId: Number(claimId),
    details: { branch_id: row.branch_id, claim_amount: Number(row.claim_amount), collected_amount: amount },
  });
  return { claim_id: Number(claimId), status: "collected", collected_amount: Number(amount.toFixed(2)) };
};

module.exports = {
  getEtaReceiptsQueue,
  retryEtaReceipt,
  getDeliverySettlements,
  settleDeliveryOrder,
  getInsuranceClaimsAging,
  collectInsuranceClaim,
};
