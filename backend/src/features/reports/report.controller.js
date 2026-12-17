const reportService = require("./report.service");

const getDashboard = async (req, res) => {
  const data = await reportService.getDashboard(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Dashboard summary retrieved successfully.",
    data,
  });
};

const getLowStock = async (req, res) => {
  const data = await reportService.getLowStock(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Low stock report retrieved successfully.",
    count: data.length,
    data,
  });
};

const getSurplusStock = async (req, res) => {
  const data = await reportService.getSurplusStock(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Surplus stock report retrieved successfully.",
    count: data.length,
    data,
  });
};

const getExpiringBatches = async (req, res) => {
  const data = await reportService.getExpiringBatches(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Expiring batches report retrieved successfully.",
    count: data.length,
    data,
  });
};

const getSalesSummary = async (req, res) => {
  const data = await reportService.getSalesSummary(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Sales & demand summary retrieved successfully.",
    count: data.length,
    data,
  });
};

const getAuditLogs = async (req, res) => {
  const data = await reportService.getAuditLogs(req.validatedQuery);
  return res.status(200).json({
    success: true,
    message: "Audit logs retrieved successfully.",
    count: data.length,
    data,
  });
};

const getInventoryValuation = async (req, res) => {
  const data = await reportService.getInventoryValuation(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "Inventory valuation report retrieved successfully.",
    data,
  });
};

const getAiRoi = async (req, res) => {
  const data = await reportService.getAiRoi(req.validatedQuery, req.user);
  return res.status(200).json({
    success: true,
    message: "AI ROI summary retrieved successfully.",
    data,
  });
};

const getBranchPnl = async (req, res) => {
  const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
  const fromDate = req.query.from ? String(req.query.from).slice(0, 10) : null;
  const toDate = req.query.to ? String(req.query.to).slice(0, 10) : null;
  const data = await reportService.getBranchPnl({ branchId, fromDate, toDate }, req.user);
  return res.status(200).json({
    success: true,
    message: "Branch P&L report retrieved successfully.",
    count: data.items.length,
    data,
  });
};

const getBranchOpex = async (req, res) => {
  const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
  const items = await reportService.getBranchOpex({ branchId }, req.user);
  return res.status(200).json({
    success: true,
    message: "Branch OPEX records retrieved successfully.",
    count: items.length,
    data: items,
  });
};

const recordBranchOpex = async (req, res) => {
  const entry = await reportService.recordBranchOpex(req.body || {}, req.user);
  return res.status(201).json({
    success: true,
    message: "Branch OPEX recorded successfully.",
    data: entry,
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
  getBranchPnl,
  getBranchOpex,
  recordBranchOpex,
};
