const express = require("express");
const auditController = require("./audit.controller");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const { aiLimiter } = require("../../shared/middleware/rate-limit.middleware");

const router = express.Router();

router.use(authenticateToken);

router.post("/", authorizeRoles("admin"), aiLimiter, auditController.startAudit);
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
