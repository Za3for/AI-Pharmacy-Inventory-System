const express = require("express");
const recommendationController = require("./recommendation.controller");
const {
  validateGetRecommendationsQuery,
  validateCreateRecommendation,
  validateApproveRecommendation,
} = require("./recommendation.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const {
  authenticateReadOnlyOrAgent,
} = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");

const router = express.Router();

router.get(
  "/",
  authenticateReadOnlyOrAgent,
  validateGetRecommendationsQuery,
  recommendationController.getRecommendations,
);

router.post(
  "/report-shortage",
  authenticateToken,
  authorizeRoles("admin", "manager", "pharmacist", "inventory_staff"),
  recommendationController.reportBranchShortage,
);

router.post(
  "/:id/send-to-admin",
  authenticateToken,
  authorizeRoles("admin", "manager", "pharmacist", "inventory_staff"),
  validateIdParam("id"),
  recommendationController.sendToAdmin,
);

router.get(
  "/:id",
  authenticateReadOnlyOrAgent,
  validateIdParam("id"),
  recommendationController.getRecommendationById,
);

router.post(
  "/",
  authenticateReadOnlyOrAgent,
  validateCreateRecommendation,
  recommendationController.createRecommendation,
);

router.patch(
  "/:id/approve",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  validateApproveRecommendation,
  recommendationController.approveRecommendation,
);

router.patch(
  "/:id/reject",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  recommendationController.rejectRecommendation,
);

module.exports = router;
