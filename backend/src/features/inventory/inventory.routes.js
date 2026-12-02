const express = require("express");
const inventoryController = require("./inventory.controller");
const {
  validateGetInventoryQuery,
  validateGetMovementsQuery,
  validateAdjustInventory,
} = require("./inventory.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const {
  authenticateReadOnlyOrAgent,
} = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");

const router = express.Router();

router.get(
  "/",
  authenticateReadOnlyOrAgent,
  validateGetInventoryQuery,
  inventoryController.getInventory,
);

router.get(
  "/movements",
  authenticateReadOnlyOrAgent,
  validateGetMovementsQuery,
  inventoryController.getMovements,
);

router.post(
  "/adjust",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateAdjustInventory,
  inventoryController.adjustInventory,
);

module.exports = router;
