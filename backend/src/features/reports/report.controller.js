const reportService = require("./report.service");
const pilotKpisService = require("./pilot-kpis.service");
const AppError = require("../../shared/errors/app-error");
const { parsePositiveInt } = require("../../shared/utils/validators");
const { isValidDateString } = require("../products/product.validator");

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
  const page = req.validatedQuery?.page ?? 1;
  const limit = req.validatedQuery?.limit ?? 50;
  return res.status(200).json({
    success: true,
    message: "Surplus stock report retrieved successfully.",
    count: data.length,
    pagination: { page, limit, hasMore: data.length === limit },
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
  let branchId = null;
  if (req.query.branch_id !== undefined && req.query.branch_id !== "") {
    branchId = parsePositiveInt(req.query.branch_id);
    if (!branchId) throw new AppError("Invalid branch_id query parameter.", 400);
  }
  let fromDate = null;
  if (req.query.from !== undefined && req.query.from !== "") {
    if (!isValidDateString(req.query.from)) {
      throw new AppError("from must be a valid YYYY-MM-DD date.", 400);
    }
    fromDate = String(req.query.from).trim();
  }
  let toDate = null;
  if (req.query.to !== undefined && req.query.to !== "") {
    if (!isValidDateString(req.query.to)) {
      throw new AppError("to must be a valid YYYY-MM-DD date.", 400);
    }
    toDate = String(req.query.to).trim();
  }
  if (fromDate && toDate && fromDate > toDate) {
    throw new AppError("from date cannot be after to date.", 400);
  }
  const data = await reportService.getBranchPnl({ branchId, fromDate, toDate }, req.user);
  return res.status(200).json({
    success: true,
    message: "Branch P&L report retrieved successfully.",
    count: data.items.length,
    data,
  });
};

const getBranchOpex = async (req, res) => {
  let branchId = null;
  if (req.query.branch_id !== undefined && req.query.branch_id !== "") {
    branchId = parsePositiveInt(req.query.branch_id);
    if (!branchId) throw new AppError("Invalid branch_id query parameter.", 400);
  }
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

const getPilotKpis = async (req, res) => {
  let branchId = null;
  if (req.query.branch_id !== undefined && req.query.branch_id !== "") {
    branchId = parsePositiveInt(req.query.branch_id);
    if (!branchId) throw new AppError("Invalid branch_id query parameter.", 400);
  }
  let days = 30;
  if (req.query.days !== undefined && req.query.days !== "") {
    const parsedDays = parsePositiveInt(req.query.days);
    if (!parsedDays || parsedDays > 365) throw new AppError("days must be between 1 and 365.", 400);
    days = parsedDays;
  }
  const data = await pilotKpisService.getPilotKpis({ branchId, days }, req.user);
  return res.status(200).json({
    success: true,
    message: "Pilot KPIs retrieved successfully.",
    data,
  });
};

const savePilotBaseline = async (req, res) => {
  const data = await pilotKpisService.savePilotBaseline(req.body || {}, req.user);
  return res.status(201).json({
    success: true,
    message: "Pilot baseline snapshot saved successfully.",
    data,
  });
};

const getPilotBaselines = async (req, res) => {
  let branchId = null;
  if (req.query.branch_id !== undefined && req.query.branch_id !== "") {
    branchId = parsePositiveInt(req.query.branch_id);
    if (!branchId) throw new AppError("Invalid branch_id query parameter.", 400);
  }
  const data = await pilotKpisService.getPilotBaselines({ branchId }, req.user);
  return res.status(200).json({
    success: true,
    message: "Pilot baselines retrieved successfully.",
    count: data.items.length,
    comparison: data.comparison,
    data: data.items,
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
  getPilotKpis,
  savePilotBaseline,
  getPilotBaselines,
};
