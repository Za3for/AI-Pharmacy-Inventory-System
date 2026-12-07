const express = require("express");
const controller = require("./monitoring.controller");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const authorizeRoles = require("../../shared/middleware/authorize.middleware");
const { aiLimiter } = require("../../shared/middleware/rate-limit.middleware");

const router = express.Router();

router.use(authenticateToken);

router.get("/status", authorizeRoles("admin", "manager"), controller.getStatus);
router.get("/agents", authorizeRoles("admin", "manager"), controller.getAgents);
router.get("/history", authorizeRoles("admin", "manager"), controller.getHistory);
router.get("/settings", authorizeRoles("admin"), controller.getSettings);
router.put("/settings", authorizeRoles("admin"), controller.updateSettings);
router.post("/pause", authorizeRoles("admin"), controller.pause);
router.post("/resume", authorizeRoles("admin"), controller.resume);
router.post("/run-now", authorizeRoles("admin"), aiLimiter, controller.runNow);

router.get("/alerts/statistics", authorizeRoles("admin", "manager", "pharmacist", "inventory_staff"), controller.getAlertStats);
router.get("/alerts", authorizeRoles("admin", "manager", "pharmacist", "inventory_staff"), controller.getAlerts);
router.get("/alerts/:alertId", authorizeRoles("admin", "manager", "pharmacist", "inventory_staff"), controller.getAlertById);
router.patch("/alerts/:alertId/status", authorizeRoles("admin", "manager"), controller.updateAlertStatus);

module.exports = router;
