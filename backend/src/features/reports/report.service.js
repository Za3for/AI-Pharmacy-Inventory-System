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

module.exports = {
  getDashboard,
  getLowStock,
  getSurplusStock,
  getExpiringBatches,
  getSalesSummary,
  getAuditLogs,
  getInventoryValuation,
  getAiRoi,
};
