const AppError = require("../../shared/errors/app-error");
const { parsePositiveInt } = require("../../shared/utils/validators");
const auditService = require("./audit.service");

const startAudit = async (req, res) => {
  const audit = await auditService.startAudit(req.body || {}, req.user);
  return res.status(202).json({
    success: true,
    message: "Full AI Inventory Audit started.",
    data: audit,
  });
};

const getAudits = async (req, res) => {
  let page = 1;
  let limit = 20;
  if (req.query?.page !== undefined && req.query.page !== "") {
    const p = parsePositiveInt(req.query.page);
    if (!p || p > 10000) throw new AppError("Invalid page query parameter.", 400);
    page = p;
  }
  if (req.query?.limit !== undefined && req.query.limit !== "") {
    const l = parsePositiveInt(req.query.limit);
    if (!l || l > 100) throw new AppError("limit must be between 1 and 100.", 400);
    limit = l;
  }
  const allItems = await auditService.getAudits();
  const total = allItems.length;
  const start = (page - 1) * limit;
  const items = allItems.slice(start, start + limit);
  return res.status(200).json({
    success: true,
    count: items.length,
    total,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    data: items,
  });
};

const getAuditById = async (req, res) => {
  const data = await auditService.getAuditById(req.params.auditId);
  return res.status(200).json({ success: true, data });
};

const getAuditProgress = async (req, res) => {
  const data = await auditService.getAuditProgress(req.params.auditId);
  return res.status(200).json({ success: true, data });
};

const getAuditEvents = async (req, res) => {
  const { events } = await auditService.getAuditProgress(req.params.auditId);
  return res.status(200).json({ success: true, count: events.length, data: events });
};

const getAuditFindings = async (req, res) => {
  const data = await auditService.getAuditFindings(req.params.auditId, req.user);
  return res.status(200).json({ success: true, count: data.length, data });
};

const getAuditRecommendations = async (req, res) => {
  const data = await auditService.getAuditRecommendations(req.params.auditId, req.user);
  return res.status(200).json({ success: true, count: data.length, data });
};

const getAuditValidation = async (req, res) => {
  const data = await auditService.getAuditValidation(req.params.auditId, req.user);
  return res.status(200).json({ success: true, count: data.length, data });
};

const approveRecommendation = async (req, res) => {
  const data = await auditService.approveRecommendation(
    req.params.recommendationId,
    req.body || {},
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "Recommendation revalidated and executed by Backend.",
    data,
  });
};

const rejectRecommendation = async (req, res) => {
  const data = await auditService.rejectRecommendation(
    req.params.recommendationId,
    req.body || {},
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "Recommendation rejected.",
    data,
  });
};

module.exports = {
  startAudit,
  getAudits,
  getAuditById,
  getAuditProgress,
  getAuditEvents,
  getAuditFindings,
  getAuditRecommendations,
  getAuditValidation,
  approveRecommendation,
  rejectRecommendation,
};
