const express = require("express");
const transferController = require("./transfer.controller");
const {
  validateGetTransfersQuery,
  validateCreateTransfer,
} = require("./transfer.validator");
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
  validateGetTransfersQuery,
  transferController.getTransfers,
);

router.get(
  "/:id",
  authenticateReadOnlyOrAgent,
  validateIdParam("id"),
  transferController.getTransferById,
);

router.post(
  "/",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreateTransfer,
  transferController.createTransfer,
);

router.patch(
  "/:id/approve",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  transferController.approveTransfer,
);

router.patch(
  "/:id/reject",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  transferController.rejectTransfer,
);

router.patch(
  "/:id/cancel",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  transferController.cancelTransfer,
);

router.patch(
  "/:id/dispatch",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  transferController.dispatchTransfer,
);

router.patch(
  "/:id/complete",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  transferController.completeTransfer,
);

module.exports = router;
