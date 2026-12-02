const bcrypt = require("bcryptjs");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const { clearFailedLogins } = require("../../shared/middleware/brute-force.middleware");
const userRepository = require("./user.repository");

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Creates a new user account in 'pending' status after verifying branch, role, and unique email.
 */
const createUser = async (userData, actorUserId = null) => {
  const { branch_id, role_id, full_name, email, password } = userData;

  const branch = await userRepository.findBranchById(branch_id);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive", 400);
  }

  const role = await userRepository.findRoleById(role_id);
  if (!role) {
    throw new AppError("Role not found", 400);
  }

  if (role.role_name.toLowerCase() === "admin") {
    throw new AppError("Admin role cannot be assigned", 400);
  }

  const existingUser = await userRepository.findByEmail(email);
  if (existingUser) {
    throw new AppError("Email already exists", 409);
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  const userId = await userRepository.createUser({
    branch_id,
    role_id,
    full_name,
    email,
    password_hash: passwordHash,
  });

  if (actorUserId) {
    await auditLogger.logAudit({
      userId: actorUserId,
      action: "USER_CREATED",
      entityType: "user",
      entityId: userId,
      details: { email, branch_id, role_id },
    });
  }

  return {
    user_id: userId,
    full_name,
    email,
    branch_id,
    role_id,
    role_name: role.role_name,
    account_status: "pending",
  };
};

/**
 * Retrieves users optionally filtered by account status.
 */
const getUsers = async (accountStatus = null) => {
  return userRepository.getAllUsers(accountStatus);
};

/**
 * Retrieves a single user by ID.
 */
const getUserById = async (userId) => {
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

/**
 * Approves a pending user account and sets account_status to 'active'.
 */
const approveUser = async (userId, actorUserId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.account_status !== "pending") {
    throw new AppError("Only pending users can be approved.", 400);
  }

  if (user.branch_id && user.role_name !== "admin" && !user.branch_is_active) {
    throw new AppError("Cannot approve user assigned to an inactive branch.", 400);
  }

  await userRepository.updateAccountStatus(userId, "active");
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "USER_APPROVED",
    entityType: "user",
    entityId: userId,
    details: { previous_status: "pending", new_status: "active" },
  });

  return getUserById(userId);
};

/**
 * Rejects a pending user account and sets account_status to 'inactive'.
 */
const rejectUser = async (userId, actorUserId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.account_status !== "pending") {
    throw new AppError("Only pending users can be rejected.", 400);
  }

  await userRepository.updateAccountStatus(userId, "inactive");
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "USER_REJECTED",
    entityType: "user",
    entityId: userId,
    details: { previous_status: "pending", new_status: "inactive" },
  });

  return getUserById(userId);
};

/**
 * Activates or deactivates an existing user account.
 */
const updateAccountStatus = async (userId, accountStatus, actorUserId) => {
  if (userId === actorUserId) {
    throw new AppError("You cannot change your own account status.", 400);
  }

  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.role_name === "admin") {
    throw new AppError("Admin account status cannot be modified.", 403);
  }

  if (accountStatus === "active" && user.branch_id && !user.branch_is_active) {
    throw new AppError("Cannot activate user assigned to an inactive branch.", 400);
  }

  await userRepository.updateAccountStatus(userId, accountStatus);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "USER_STATUS_UPDATED",
    entityType: "user",
    entityId: userId,
    details: {
      previous_status: user.account_status,
      new_status: accountStatus,
    },
  });

  return getUserById(userId);
};

/**
 * Reassigns a non-admin user's role.
 */
const updateUserRole = async (userId, roleId, actorUserId) => {
  if (userId === actorUserId) {
    throw new AppError("You cannot change your own role.", 400);
  }

  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.role_name === "admin") {
    throw new AppError("Admin user role cannot be modified.", 403);
  }

  const role = await userRepository.findRoleById(roleId);
  if (!role) {
    throw new AppError("Role not found", 400);
  }

  if (role.role_name.toLowerCase() === "admin") {
    throw new AppError("Admin role cannot be assigned", 400);
  }

  await userRepository.updateUserRole(userId, roleId);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "USER_ROLE_UPDATED",
    entityType: "user",
    entityId: userId,
    details: {
      previous_role_id: user.role_id,
      new_role_id: roleId,
      new_role_name: role.role_name,
    },
  });

  return getUserById(userId);
};

/**
 * Reassigns a user to an active branch.
 */
const updateUserBranch = async (userId, branchId, actorUserId) => {
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  const branch = await userRepository.findBranchById(branchId);
  if (!branch || !branch.is_active) {
    throw new AppError("Branch not found or inactive", 400);
  }

  await userRepository.updateUserBranch(userId, branchId);
  await auditLogger.logAudit({
    userId: actorUserId,
    action: "USER_BRANCH_UPDATED",
    entityType: "user",
    entityId: userId,
    details: {
      previous_branch_id: user.branch_id,
      new_branch_id: branchId,
    },
  });

  return getUserById(userId);
};

/**
 * Allows an admin to reset a non-admin user's password directly.
 */
const adminResetPassword = async (userId, newPassword, actorUserId) => {
  if (userId === actorUserId) {
    throw new AppError(
      "Use the change-password endpoint to update your own password.",
      400,
    );
  }

  const user = await userRepository.findById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.role_name === "admin") {
    throw new AppError("Admin password cannot be reset via this endpoint.", 403);
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
  await userRepository.updatePassword(userId, passwordHash);
  clearFailedLogins(user.email);

  await auditLogger.logAudit({
    userId: actorUserId,
    action: "ADMIN_PASSWORD_RESET",
    entityType: "user",
    entityId: userId,
    details: { target_email: user.email },
  });

  return {
    user_id: user.user_id,
    email: user.email,
  };
};

module.exports = {
  createUser,
  getUsers,
  getUserById,
  approveUser,
  rejectUser,
  updateAccountStatus,
  updateUserRole,
  updateUserBranch,
  adminResetPassword,
};
