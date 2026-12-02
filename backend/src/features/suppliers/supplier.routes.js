const express = require("express");
const supplierController = require("./supplier.controller");
const {
  validateGetSuppliersQuery,
  validateCreateSupplier,
  validateUpdateSupplier,
  validateUpdateSupplierStatus,
} = require("./supplier.validator");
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
  validateGetSuppliersQuery,
  supplierController.getSuppliers,
);
router.get(
  "/:id",
  authenticateReadOnlyOrAgent,
  validateIdParam("id"),
  supplierController.getSupplierById,
);

router.post(
  "/",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreateSupplier,
  supplierController.createSupplier,
);
router.patch(
  "/:id",
  authenticateToken,
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  validateUpdateSupplier,
  supplierController.updateSupplier,
);
router.patch(
  "/:id/status",
  authenticateToken,
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  validateUpdateSupplierStatus,
  supplierController.updateSupplierStatus,
);

module.exports = router;
