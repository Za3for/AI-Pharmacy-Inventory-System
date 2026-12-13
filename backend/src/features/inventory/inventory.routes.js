const express = require("express");
const inventoryController = require("./inventory.controller");
const {
  validateGetInventoryQuery,
  validateGetMovementsQuery,
  validateAdjustInventory,
  validateGetScrapsQuery,
  validateCreateScrap,
  validateGetCycleCountsQuery,
  validateCreateCycleCount,
  validateGetOrderpointsQuery,
  validateUpsertOrderpoint,
} = require("./inventory.validator");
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

router.get(
  "/scraps",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff", "pharmacist"),
  validateGetScrapsQuery,
  inventoryController.getScraps,
);

router.post(
  "/scraps",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreateScrap,
  inventoryController.createScrap,
);

router.get(
  "/cycle-counts",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff", "pharmacist"),
  validateGetCycleCountsQuery,
  inventoryController.getCycleCounts,
);

router.post(
  "/cycle-counts",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreateCycleCount,
  inventoryController.createCycleCount,
);

router.get(
  "/orderpoints",
  authenticateReadOnlyOrAgent,
  validateGetOrderpointsQuery,
  inventoryController.getOrderpoints,
);

router.put(
  "/orderpoints",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateUpsertOrderpoint,
  inventoryController.upsertOrderpoint,
);

router.delete(
  "/orderpoints/:id",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  inventoryController.deleteOrderpoint,
);

module.exports = router;
