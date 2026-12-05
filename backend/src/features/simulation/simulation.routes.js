const express = require("express");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const simulationController = require("./simulation.controller");

const router = express.Router();

router.use(authenticateToken, authorizeRoles("admin"));

router.get("/infra", simulationController.getInfraHealth);
router.get("/runs", simulationController.listRuns);
router.get("/runs/:runId", simulationController.getRun);
router.post("/run", simulationController.startRun);

module.exports = router;
