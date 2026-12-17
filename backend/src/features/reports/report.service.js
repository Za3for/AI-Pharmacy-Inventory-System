const { resolveScopedBranchId } = require("../../shared/utils/branch-scope");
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
  const targetBranchId = resolveScopedBranchId(user, branch_id ?? null, { requireBranch: true });
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw new AppError("amount must be a positive number.", 400);
  }
  const cleanCategory = String(category || "other").trim().toLowerCase().slice(0, 64);
  const opexId = await reportRepository.insertBranchOpex({
    branch_id: targetBranchId,
    category: cleanCategory,
    amount: Number(numericAmount.toFixed(2)),
    period_month: period_month ? String(period_month).trim().slice(0, 7) : null,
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
