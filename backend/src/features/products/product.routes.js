const express = require("express");
const productController = require("./product.controller");
const {
  validateCreateCategory,
  validateUpdateCategory,
  validateGetMedicinesQuery,
  validateCreateMedicine,
  validateUpdateMedicine,
  validateUpdateMedicineStatus,
  validateGetBatchesQuery,
  validateCreateBatch,
  validateUpdateBatch,
  validateCreateUom,
} = require("./product.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const {
  authenticateReadOnlyOrAgent,
} = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");

const router = express.Router();

// Categories
router.get(
  "/categories",
  authenticateReadOnlyOrAgent,
  productController.getCategories,
);
router.post(
  "/categories",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateCreateCategory,
  productController.createCategory,
);
router.patch(
  "/categories/:id",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  validateUpdateCategory,
  productController.updateCategory,
);

// Medicines
router.get(
  "/alternatives/:id",
  authenticateReadOnlyOrAgent,
  validateIdParam("id"),
  productController.getMedicineAlternatives,
);
router.get(
  "/barcode/:code",
  authenticateReadOnlyOrAgent,
  productController.lookupBarcode,
);
router.get(
  "/medicines",
  authenticateReadOnlyOrAgent,
  validateGetMedicinesQuery,
  productController.getMedicines,
);
router.get(
  "/medicines/:id",
  authenticateReadOnlyOrAgent,
  validateIdParam("id"),
  productController.getMedicineById,
);
router.post(
  "/medicines",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreateMedicine,
  productController.createMedicine,
);
router.patch(
  "/medicines/:id",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  validateUpdateMedicine,
  productController.updateMedicine,
);
router.patch(
  "/medicines/:id/status",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  validateUpdateMedicineStatus,
  productController.updateMedicineStatus,
);

// Batches
router.get(
  "/batches",
  authenticateReadOnlyOrAgent,
  validateGetBatchesQuery,
  productController.getBatches,
);
router.get(
  "/batches/:id",
  authenticateReadOnlyOrAgent,
  validateIdParam("id"),
  productController.getBatchById,
);
router.post(
  "/batches",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreateBatch,
  productController.createBatch,
);
router.patch(
  "/batches/:id",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  validateUpdateBatch,
  productController.updateBatch,
);

// Units of Measure (UoM)
router.get(
  "/uoms",
  authenticateReadOnlyOrAgent,
  productController.getUoms,
);
router.get(
  "/medicines/:id/uoms",
  authenticateReadOnlyOrAgent,
  validateIdParam("id"),
  productController.getUoms,
);
router.post(
  "/medicines/:id/uoms",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  validateCreateUom,
  productController.createMedicineUom,
);
router.delete(
  "/uoms/:id",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  productController.deleteMedicineUom,
);

module.exports = router;
