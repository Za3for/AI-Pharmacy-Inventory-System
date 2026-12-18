const AppError = require("../../shared/errors/app-error");
const { parsePositiveInt } = require("../../shared/utils/validators");
const realtimeHub = require("../../shared/utils/realtime-hub");
const notificationService = require("./notification.service");

const getNotifications = async (req, res) => {
  let unreadOnly = false;
  let limit = 50;

  if (req.query.unread_only !== undefined && req.query.unread_only !== "") {
    const norm = String(req.query.unread_only).trim().toLowerCase();
    if (norm === "true" || norm === "1") unreadOnly = true;
    else if (norm === "false" || norm === "0") unreadOnly = false;
    else throw new AppError("Invalid unread_only query parameter.", 400);
  }

  if (req.query.limit !== undefined && req.query.limit !== "") {
    const parsed = parsePositiveInt(req.query.limit);
    if (!parsed || parsed > 200) {
      throw new AppError("limit must be between 1 and 200.", 400);
    }
    limit = parsed;
  }

  const items = await notificationService.getMyNotifications(
    { unreadOnly, limit },
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "Notifications retrieved successfully.",
    count: items.length,
    data: items,
  });
};

const markRead = async (req, res) => {
  const item = await notificationService.markNotificationRead(
    req.params.id,
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "Notification marked as read.",
    data: item,
  });
};

const markAllRead = async (req, res) => {
  const result = await notificationService.markAllNotificationsRead(req.user);
  return res.status(200).json({
    success: true,
    message: "All notifications marked as read.",
    data: result,
  });
};

const deleteNotification = async (req, res) => {
  const result = await notificationService.deleteNotification(req.params.id, req.user);
  return res.status(200).json({
    success: true,
    message: "Notification deleted.",
    data: result,
  });
};

const clearNotifications = async (req, res) => {
  const norm = String(req.query.periodic_only || "").trim().toLowerCase();
  const periodicOnly = norm === "true" || norm === "1";
  const result = await notificationService.clearNotifications(req.user, { periodicOnly });
  return res.status(200).json({
    success: true,
    message: periodicOnly ? "Periodic monitoring notifications cleared." : "Notifications cleared.",
    data: result,
  });
};

const streamNotifications = (req, res) => realtimeHub.subscribe(req, res);

module.exports = {
  getNotifications,
  streamNotifications,
  markRead,
  markAllRead,
  deleteNotification,
  clearNotifications,
};
