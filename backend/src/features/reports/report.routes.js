const express = require("express");
const reportController = require("./report.controller");
const {
  validateBranchOnlyQuery,
  validateSurplusQuery,
  validateExpiringQuery,
  validateSalesSummaryQuery,
  validateAuditLogsQuery,
  validateAiRoiQuery,
} = require("./report.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const {
  authenticateReadOnlyOrAgent,
} = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");

const router = express.Router();

const authorizeRolesOrAgent = (...roles) => {
  const roleGuard = authorizeRoles(...roles);
  return (req, res, next) => {
    if (req.user?.roleName === "agent") return next();
    return roleGuard(req, res, next);
  };
};

router.get(
  "/dashboard",
  authenticateReadOnlyOrAgent,
  validateBranchOnlyQuery,
  reportController.getDashboard,
);

router.get(
  "/low-stock",
  authenticateReadOnlyOrAgent,
  validateBranchOnlyQuery,
  reportController.getLowStock,
);

router.get(
  "/surplus-stock",
  authenticateReadOnlyOrAgent,
  validateSurplusQuery,
  reportController.getSurplusStock,
);

router.get(
  "/expiring-batches",
  authenticateReadOnlyOrAgent,
  validateExpiringQuery,
  reportController.getExpiringBatches,
);

router.get(
  "/sales-summary",
  authenticateReadOnlyOrAgent,
  authorizeRolesOrAgent("admin", "manager"),
  validateSalesSummaryQuery,
  reportController.getSalesSummary,
);

router.get(
  "/valuation",
  authenticateReadOnlyOrAgent,
  authorizeRolesOrAgent("admin", "manager"),
  validateBranchOnlyQuery,
  reportController.getInventoryValuation,
);

router.get(
  "/ai-roi",
  authenticateReadOnlyOrAgent,
  authorizeRolesOrAgent("admin", "manager"),
  validateAiRoiQuery,
  reportController.getAiRoi,
);

router.get(
  "/audit-logs",
  authenticateToken,
  authorizeRoles("admin"),
  validateAuditLogsQuery,
  reportController.getAuditLogs,
);

module.exports = router;
