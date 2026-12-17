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
    if (req.user?.isAiAgent) return next();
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
  "/branch-pnl",
  authenticateReadOnlyOrAgent,
  authorizeRolesOrAgent("admin", "manager"),
  reportController.getBranchPnl,
);

router.get(
  "/branch-opex",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  reportController.getBranchOpex,
);

router.post(
  "/branch-opex",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  reportController.recordBranchOpex,
);

// Task 5: Pilot Baseline & AI KPIs (WAPE/MAE, Stockout Rate, Expiry Exposure, Acceptance/False Alert)
router.get(
  "/pilot-kpis",
  authenticateReadOnlyOrAgent,
  authorizeRolesOrAgent("admin", "manager"),
  reportController.getPilotKpis,
);

router.get(
  "/pilot-baselines",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  reportController.getPilotBaselines,
);

router.post(
  "/pilot-baselines",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  reportController.savePilotBaseline,
);

router.get(
  "/audit-logs",
  authenticateToken,
  authorizeRoles("admin"),
  validateAuditLogsQuery,
  reportController.getAuditLogs,
);

module.exports = router;
