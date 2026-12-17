const express = require("express");
const multer = require("multer");
const inventoryController = require("./inventory.controller");

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});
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
  validateGetLocationsQuery,
  validateCreateLocation,
  validateMoveLocationStock,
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

// M8: Internal Branch Sub-Locations
router.get(
  "/locations",
  authenticateReadOnlyOrAgent,
  validateGetLocationsQuery,
  inventoryController.getBranchLocations,
);

router.post(
  "/locations",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateCreateLocation,
  inventoryController.createBranchLocation,
);

router.get(
  "/locations/stock",
  authenticateReadOnlyOrAgent,
  validateGetLocationsQuery,
  inventoryController.getLocationStock,
);

router.get(
  "/locations/moves",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff", "pharmacist"),
  validateGetLocationsQuery,
  inventoryController.getLocationMoves,
);

router.post(
  "/locations/move",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateMoveLocationStock,
  inventoryController.moveLocationStock,
);

// M7.1: Return Window (90-180d), Dead Stock (>90d), and Blind Class-A Cycle Count Tasks
router.get(
  "/return-window",
  authenticateReadOnlyOrAgent,
  inventoryController.getReturnWindowBatches,
);

router.get(
  "/dead-stock",
  authenticateReadOnlyOrAgent,
  inventoryController.getDeadStockItems,
);

router.get(
  "/cycle-counts/blind-tasks",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  inventoryController.getBlindCycleCountTasks,
);

// Task 4: Excel / CSV Opening-Stock Onboarding Import (Dry-Run Preview + Atomic Commit)
router.get(
  "/import-template",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  inventoryController.getImportTemplate,
);

router.get(
  "/import-history",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  inventoryController.getImportHistory,
);

router.post(
  "/import-excel",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  importUpload.single("file"),
  inventoryController.importExcel,
);

module.exports = router;
