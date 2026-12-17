const { resolveScopedBranchId } = require("../../shared/utils/branch-scope");
const { parsePositiveInt } = require("../../shared/utils/validators");
const reportRepository = require("./report.repository");

const getDashboard = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return reportRepository.getDashboardStats(scopedBranchId);
};

const getLowStock = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return reportRepository.getLowStockReport(scopedBranchId);
};

const getSurplusStock = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return reportRepository.getSurplusStockReport({
    ...filters,
    branchId: scopedBranchId,
  });
};

const getExpiringBatches = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return reportRepository.getExpiringBatchesReport({
    ...filters,
    branchId: scopedBranchId,
  });
};

const getSalesSummary = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return reportRepository.getSalesSummaryReport({
    ...filters,
    branchId: scopedBranchId,
  });
};

const getAuditLogs = async (filters) => {
  return reportRepository.getAuditLogs(filters);
};

const getInventoryValuation = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return reportRepository.getInventoryValuationReport(scopedBranchId);
};

const getAiRoi = async (filters, user) => {
  const scopedBranchId = resolveScopedBranchId(user, filters.branchId ?? null);
  return reportRepository.getAiRoiSummary({
    ...filters,
    branchId: scopedBranchId,
  });
};

const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");

const getBranchPnl = async ({ branchId = null, fromDate = null, toDate = null } = {}, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  return reportRepository.getBranchPnlReport({
    branchId: scopedBranchId,
    fromDate,
    toDate,
  });
};

const getBranchOpex = async ({ branchId = null, limit = 100 } = {}, user) => {
  const scopedBranchId = resolveScopedBranchId(user, branchId ?? null);
  return reportRepository.findBranchOpex({ branchId: scopedBranchId, limit });
};

const recordBranchOpex = async ({ branch_id, category = "other", amount, period_month = null, notes = null }, user) => {
  let parsedBranchId = null;
  if (branch_id !== undefined && branch_id !== null && String(branch_id).trim() !== "") {
    parsedBranchId = parsePositiveInt(branch_id);
    if (!parsedBranchId) {
      throw new AppError("branch_id must be a positive integer.", 400);
    }
  }
  const targetBranchId = resolveScopedBranchId(user, parsedBranchId, { requireBranch: true });
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 9999999999.99) {
    throw new AppError("amount must be a positive number up to 9999999999.99.", 400);
  }
  let cleanPeriodMonth = null;
  if (period_month !== undefined && period_month !== null && String(period_month).trim() !== "") {
    const trimmed = String(period_month).trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) {
      throw new AppError("period_month must match YYYY-MM format.", 400);
    }
    cleanPeriodMonth = trimmed;
  }
  const cleanCategory = String(category || "other").trim().toLowerCase().slice(0, 64);
  const opexId = await reportRepository.insertBranchOpex({
    branch_id: targetBranchId,
    category: cleanCategory,
    amount: Number(numericAmount.toFixed(2)),
    period_month: cleanPeriodMonth,
    notes: notes ? String(notes).trim().slice(0, 500) : null,
    recorded_by: user.userId,
  });
  await auditLogger.logAudit({
    userId: user.userId,
    action: "BRANCH_OPEX_RECORDED",
    entityType: "branch_opex",
    entityId: opexId,
    details: { branch_id: targetBranchId, category: cleanCategory, amount: Number(numericAmount.toFixed(2)) },
  });
  return {
    opex_id: opexId,
    branch_id: targetBranchId,
    category: cleanCategory,
    amount: Number(numericAmount.toFixed(2)),
    period_month,
    notes,
  };
};

module.exports = {
  getDashboard,
  getLowStock,
  getSurplusStock,
  getExpiringBatches,
  getSalesSummary,
  getAuditLogs,
  getInventoryValuation,
  getAiRoi,
  getBranchPnl,
  getBranchOpex,
  recordBranchOpex,
};
