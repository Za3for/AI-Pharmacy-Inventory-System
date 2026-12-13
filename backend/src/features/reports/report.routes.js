const express = require("express");
const reportController = require("./report.controller");
const {
  validateBranchOnlyQuery,
  validateSurplusQuery,
  validateExpiringQuery,
  validateSalesSummaryQuery,
  validateAuditLogsQuery,
} = require("./report.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const {
  authenticateReadOnlyOrAgent,
} = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");

const router = express.Router();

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
  validateSalesSummaryQuery,
  reportController.getSalesSummary,
);

router.get(
  "/valuation",
  authenticateReadOnlyOrAgent,
  validateBranchOnlyQuery,
  reportController.getInventoryValuation,
);

router.get(
  "/audit-logs",
  authenticateToken,
  authorizeRoles("admin"),
  validateAuditLogsQuery,
  reportController.getAuditLogs,
);

module.exports = router;
