const express = require("express");
const complianceController = require("./compliance.controller");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");

const etaRouter = express.Router();
etaRouter.use(authenticateToken);
etaRouter.get("/receipts-queue", authorizeRoles("admin", "manager", "pharmacist"), complianceController.getEtaReceiptsQueue);
etaRouter.post("/receipts-queue/:id/retry", authorizeRoles("admin", "manager"), validateIdParam("id"), complianceController.retryEtaReceipt);

const deliveryRouter = express.Router();
deliveryRouter.use(authenticateToken);
deliveryRouter.get("/settlements", authorizeRoles("admin", "manager", "pharmacist"), complianceController.getDeliverySettlements);
deliveryRouter.post("/settlements/:id/settle", authorizeRoles("admin", "manager"), validateIdParam("id"), complianceController.settleDeliveryOrder);

const insuranceRouter = express.Router();
insuranceRouter.use(authenticateToken);
insuranceRouter.get("/claims-aging", authorizeRoles("admin", "manager"), complianceController.getInsuranceClaimsAging);
insuranceRouter.post("/claims/:id/collect", authorizeRoles("admin", "manager"), validateIdParam("id"), complianceController.collectInsuranceClaim);

module.exports = {
  etaRouter,
  deliveryRouter,
  insuranceRouter,
};
