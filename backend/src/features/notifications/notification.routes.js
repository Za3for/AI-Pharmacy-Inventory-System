const express = require("express");
const notificationController = require("./notification.controller");
const authenticateToken = require("../../shared/middleware/auth.middleware");
const validateIdParam = require("../../shared/middleware/validate-id.middleware");

const router = express.Router();

router.use(authenticateToken);

router.get("/", notificationController.getNotifications);
router.get("/stream", notificationController.streamNotifications);
router.patch("/read-all", notificationController.markAllRead);
router.patch("/:id/read", validateIdParam("id"), notificationController.markRead);
router.delete("/", notificationController.clearNotifications);
router.delete("/:id", validateIdParam("id"), notificationController.deleteNotification);

module.exports = router;
