const express = require("express");
const purchaseController = require("./purchase.controller");
const {
  validateGetPurchasesQuery,
  validateCreatePurchase,
  validateReceivePurchase,
  validateGetSupplierReturnsQuery,
  validateCreateSupplierReturn,
} = require("./purchase.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");

const router = express.Router();

router.use(authenticateToken);

router.get(
  "/returns",
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateGetSupplierReturnsQuery,
  purchaseController.getSupplierReturns,
);

router.post(
  "/returns",
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreateSupplierReturn,
  purchaseController.createSupplierReturn,
);

router.get(
  "/",
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateGetPurchasesQuery,
  purchaseController.getPurchases,
);

router.get(
  "/:id",
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  purchaseController.getPurchaseById,
);

router.post(
  "/",
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateCreatePurchase,
  purchaseController.createPurchase,
);

router.patch(
  "/:id/approve",
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  purchaseController.approvePurchase,
);

router.patch(
  "/:id/reject",
  authorizeRoles("admin", "manager"),
  validateIdParam("id"),
  purchaseController.rejectPurchase,
);

router.patch(
  "/:id/cancel",
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  purchaseController.cancelPurchase,
);

router.patch(
  "/:id/receive",
  authorizeRoles("admin", "manager", "inventory_staff"),
  validateIdParam("id"),
  validateReceivePurchase,
  purchaseController.receivePurchase,
);

module.exports = router;
