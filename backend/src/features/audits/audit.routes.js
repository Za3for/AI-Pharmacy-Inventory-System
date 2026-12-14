const express = require("express");
const auditController = require("./audit.controller");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const { aiLimiter } = require("../../shared/middleware/rate-limit.middleware");

const AppError = require("../../shared/errors/app-error");
const { parsePositiveInt } = require("../../shared/utils/validators");

const ALLOWED_AUDIT_SCOPES = new Set([
  "FULL_INVENTORY",
  "STOCK_SHORTAGE",
  "SURPLUS_INVENTORY",
  "EXPIRATION_RISK",
  "STOCK_DISTRIBUTION",
]);

const validateStartAudit = (req, _res, next) => {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const scope = body.scope === undefined ? "FULL_INVENTORY" : String(body.scope).trim().toUpperCase();
  if (!ALLOWED_AUDIT_SCOPES.has(scope)) {
    return next(new AppError("Invalid audit scope.", 400));
  }
  if (body.branchIds !== undefined && body.branchIds !== null) {
    if (!Array.isArray(body.branchIds) || body.branchIds.some((id) => !parsePositiveInt(id))) {
      return next(new AppError("branchIds must be an array of positive integers.", 400));
    }
    body.branchIds = body.branchIds.map((id) => parsePositiveInt(id));
  }
  req.body = { ...body, scope };
  return next();
};

const router = express.Router();

router.use(authenticateToken);

router.post("/", authorizeRoles("admin"), aiLimiter, validateStartAudit, auditController.startAudit);
router.get("/", authorizeRoles("admin", "manager"), auditController.getAudits);
router.get("/:auditId", authorizeRoles("admin", "manager"), auditController.getAuditById);
router.get("/:auditId/progress", authorizeRoles("admin", "manager"), auditController.getAuditProgress);
router.get("/:auditId/events", authorizeRoles("admin", "manager"), auditController.getAuditEvents);
router.get("/:auditId/findings", authorizeRoles("admin", "manager"), auditController.getAuditFindings);
router.get("/:auditId/recommendations", authorizeRoles("admin", "manager"), auditController.getAuditRecommendations);
router.get("/:auditId/validation", authorizeRoles("admin", "manager"), auditController.getAuditValidation);

router.post(
  "/recommendations/:recommendationId/approve",
  authorizeRoles("admin", "manager"),
  auditController.approveRecommendation,
);
router.post(
  "/recommendations/:recommendationId/reject",
  authorizeRoles("admin", "manager"),
  auditController.rejectRecommendation,
);

module.exports = router;
