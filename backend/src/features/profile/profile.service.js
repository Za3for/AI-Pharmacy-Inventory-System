const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const userRepository = require("../users/user.repository");

const getProfile = async (userId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  return {
    ...user,
    branch_is_active:
      user.branch_is_active === null || user.branch_is_active === undefined
        ? null
        : Boolean(user.branch_is_active),
  };
};

const updateProfile = async (userId, updates) => {
  const existing = await userRepository.findById(userId);
  if (!existing) {
    throw new AppError("User not found", 404);
  }

  if (updates.email && updates.email !== existing.email) {
    const owner = await userRepository.findByEmail(updates.email);
    if (owner && owner.user_id !== userId) {
      throw new AppError("Email already exists", 409);
    }
  }

  await userRepository.updateProfile(userId, updates);
  await auditLogger.logAudit({
    userId,
    action: "PROFILE_UPDATED",
    entityType: "user",
    entityId: userId,
    details: updates,
  });

  return getProfile(userId);
};

module.exports = {
  getProfile,
  updateProfile,
};
