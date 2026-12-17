const complianceService = require("./compliance.service");
const AppError = require("../../shared/errors/app-error");
const { parsePositiveInt } = require("../../shared/utils/validators");

const parseOptionalBranchId = (raw) => {
  if (raw === undefined || raw === "") return null;
  const parsed = parsePositiveInt(raw);
  if (!parsed) throw new AppError("Invalid branch_id query parameter.", 400);
  return parsed;
};

const getEtaReceiptsQueue = async (req, res) => {
  const items = await complianceService.getEtaReceiptsQueue(parseOptionalBranchId(req.query.branch_id), req.user);
  return res.status(200).json({ success: true, count: items.length, data: items });
};

const retryEtaReceipt = async (req, res) => {
  const result = await complianceService.retryEtaReceipt(req.params.id, req.user);
  return res.status(200).json({ success: true, message: "ETA receipt re-queued.", data: result });
};

const getDeliverySettlements = async (req, res) => {
  const items = await complianceService.getDeliverySettlements(parseOptionalBranchId(req.query.branch_id), req.user);
  return res.status(200).json({ success: true, count: items.length, data: items });
};

const settleDeliveryOrder = async (req, res) => {
  const result = await complianceService.settleDeliveryOrder(req.params.id, req.body || {}, req.user);
  return res.status(200).json({ success: true, message: "Delivery custody settled.", data: result });
};

const getInsuranceClaimsAging = async (req, res) => {
  const items = await complianceService.getInsuranceClaimsAging(parseOptionalBranchId(req.query.branch_id), req.user);
  return res.status(200).json({ success: true, count: items.length, data: items });
};

const collectInsuranceClaim = async (req, res) => {
  const result = await complianceService.collectInsuranceClaim(req.params.id, req.body || {}, req.user);
  return res.status(200).json({ success: true, message: "Insurance claim marked collected.", data: result });
};

module.exports = {
  getEtaReceiptsQueue,
  retryEtaReceipt,
  getDeliverySettlements,
  settleDeliveryOrder,
  getInsuranceClaimsAging,
  collectInsuranceClaim,
};
