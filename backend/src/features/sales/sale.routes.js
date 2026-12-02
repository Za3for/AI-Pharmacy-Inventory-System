const express = require("express");
const saleController = require("./sale.controller");
const {
  validateGetSalesQuery,
  validateCreateSale,
  validateSaleReturn,
} = require("./sale.validator");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");

const router = express.Router();

router.use(authenticateToken);

router.get(
  "/",
  authorizeRoles("admin", "manager", "pharmacist"),
  validateGetSalesQuery,
  saleController.getSales,
);

router.post(
  "/",
  authorizeRoles("admin", "manager", "pharmacist"),
  validateCreateSale,
  saleController.recordSale,
);

router.post(
  "/return",
  authorizeRoles("admin", "manager", "pharmacist"),
  validateSaleReturn,
  saleController.recordReturn,
);

module.exports = router;
