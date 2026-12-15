const AppError = require("../../shared/errors/app-error");
const notificationRepository = require("./notification.repository");

const formatNotification = (n) => ({
  ...n,
  is_read: Boolean(n.is_read),
});

const getMyNotifications = async ({ unreadOnly = false, limit = 50 }, user) => {
  const rows = await notificationRepository.findForUser({
    userId: user.userId,
    branchId: user.branchId,
    roleName: user.roleName,
    unreadOnly,
    limit,
  });
  return rows.map(formatNotification);
};

const markNotificationRead = async (notificationId, user) => {
  const notif = await notificationRepository.findById(notificationId);
  if (!notif) {
    throw new AppError("Notification not found", 404);
  }

  if (user.roleName !== "admin") {
    const ownsUser = notif.user_id && notif.user_id === user.userId;
    const ownsBranch =
      notif.branch_id &&
      notif.branch_id === user.branchId &&
      (!notif.role_name || notif.role_name === user.roleName);
    if (!ownsUser && !ownsBranch) {
      throw new AppError("Access denied.", 403);
    }
  }

  await notificationRepository.markRead(notificationId);
  return formatNotification(await notificationRepository.findById(notificationId));
};

const markAllNotificationsRead = async (user) => {
  const updatedCount = await notificationRepository.markAllRead({
    userId: user.userId,
    branchId: user.branchId,
    roleName: user.roleName,
  });
  return { updated_count: updatedCount };
};

const deleteNotification = async (notificationId, user) => {
  const notif = await notificationRepository.findById(notificationId);
  if (!notif) {
    throw new AppError("Notification not found", 404);
  }

  if (user.roleName !== "admin") {
    const ownsUser = notif.user_id && notif.user_id === user.userId;
    const ownsBranch =
      notif.branch_id &&
      notif.branch_id === user.branchId &&
      (!notif.role_name || notif.role_name === user.roleName);
    if (!ownsUser && !ownsBranch) {
      throw new AppError("Access denied.", 403);
    }
  }

  const deletedCount = await notificationRepository.deleteById(notificationId);
  return { deleted_count: deletedCount };
};

const clearNotifications = async (user, { periodicOnly = false } = {}) => {
  const deletedCount = await notificationRepository.deleteAllForUser({
    userId: user.userId,
    branchId: user.branchId,
    roleName: user.roleName,
    periodicOnly,
  });
  return { deleted_count: deletedCount };
};

module.exports = {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  clearNotifications,
};
