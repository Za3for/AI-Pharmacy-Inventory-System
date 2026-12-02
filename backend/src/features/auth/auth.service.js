const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const env = require("../../config/env");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const {
  recordFailedLogin,
  clearFailedLogins,
} = require("../../shared/middleware/brute-force.middleware");
const userRepository = require("../users/user.repository");

const BCRYPT_SALT_ROUNDS = 12;

const STATUS_ERRORS = {
  pending: "Account is pending approval",
  inactive: "Account is inactive",
};

// Precomputed dummy hash to equalize response timing when an email is not found
const DUMMY_BCRYPT_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKcEeO6V6bX6mG6qL0S6gJ8y8q5x5h5x5h5x.";

/**
 * Authenticates a user with email and password and issues a signed JWT.
 */
const login = async (email, password, clientIp = "unknown") => {
  const user = await userRepository.findByEmail(email);

  if (!user) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    await recordFailedLogin(email, clientIp);
    throw new AppError("Invalid email or password", 401);
  }

  const isPasswordValid = await bcrypt.compare(password, user.password_hash);

  if (!isPasswordValid) {
    await recordFailedLogin(email, clientIp);
    throw new AppError("Invalid email or password", 401);
  }

  clearFailedLogins(email, clientIp);

  if (user.account_status !== "active") {
    const message =
      STATUS_ERRORS[user.account_status] || "Invalid account status";
    throw new AppError(message, 403);
  }

  if (
    user.branch_id &&
    user.role_name !== "admin" &&
    user.branch_is_active !== undefined &&
    !user.branch_is_active
  ) {
    throw new AppError("Assigned branch is currently unavailable.", 403);
  }

  const token = jwt.sign(
    {
      userId: user.user_id,
      roleId: user.role_id,
      branchId: user.branch_id,
    },
    env.jwt.secret,
    {
      algorithm: "HS256",
      expiresIn: env.jwt.expiresIn,
    },
  );

  return {
    token,
    user: {
      user_id: user.user_id,
      full_name: user.full_name,
      email: user.email,
      role_id: user.role_id,
      role_name: user.role_name,
      branch_id: user.branch_id,
      account_status: user.account_status,
    },
  };
};

/**
 * Changes the authenticated user's own password after verifying current_password.
 */
const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await userRepository.findByIdWithPassword(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  const isCurrentValid = await bcrypt.compare(currentPassword, user.password_hash);
  if (!isCurrentValid) {
    throw new AppError("Current password is incorrect.", 401);
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
  await userRepository.updatePassword(userId, newHash);
  clearFailedLogins(user.email);

  await auditLogger.logAudit({
    userId,
    action: "PASSWORD_CHANGED",
    entityType: "user",
    entityId: userId,
    details: { method: "self_change" },
  });
};

/**
 * Generates a single-use, 15-minute cryptographic password reset token.
 * Response is non-enumerating regardless of whether the email exists.
 */
const forgotPassword = async (email) => {
  const genericMessage =
    "If an active account exists for this email, password reset instructions have been generated.";

  const user = await userRepository.findByEmail(email);
  if (!user || user.account_status !== "active") {
    return { message: genericMessage };
  }

  const signingKey = `${env.jwt.secret}:${user.password_hash}`;
  const resetToken = jwt.sign(
    {
      purpose: "password_reset",
      userId: user.user_id,
    },
    signingKey,
    {
      algorithm: "HS256",
      expiresIn: "15m",
    },
  );

  await auditLogger.logAudit({
    userId: user.user_id,
    action: "PASSWORD_RESET_REQUESTED",
    entityType: "user",
    entityId: user.user_id,
    details: { email: user.email },
  });

  if (env.nodeEnv !== "production") {
    return { message: genericMessage, reset_token: resetToken };
  }

  return { message: genericMessage };
};

/**
 * Verifies a single-use password reset token and updates the user's password.
 */
const resetPassword = async (token, newPassword) => {
  const decoded = jwt.decode(token);
  if (
    !decoded ||
    typeof decoded !== "object" ||
    decoded.purpose !== "password_reset" ||
    !Number.isInteger(decoded.userId) ||
    decoded.userId <= 0
  ) {
    throw new AppError("Invalid or expired reset token.", 400);
  }

  const user = await userRepository.findByIdWithPassword(decoded.userId);
  if (!user || user.account_status !== "active") {
    throw new AppError("Invalid or expired reset token.", 400);
  }

  const signingKey = `${env.jwt.secret}:${user.password_hash}`;
  try {
    const verified = jwt.verify(token, signingKey, { algorithms: ["HS256"] });
    if (verified.purpose !== "password_reset") {
      throw new AppError("Invalid or expired reset token.", 400);
    }
  } catch (error) {
    throw new AppError("Invalid or expired reset token.", 400);
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
  await userRepository.updatePassword(user.user_id, newHash);
  clearFailedLogins(user.email);

  await auditLogger.logAudit({
    userId: user.user_id,
    action: "PASSWORD_RESET_COMPLETED",
    entityType: "user",
    entityId: user.user_id,
    details: { email: user.email },
  });
};

module.exports = {
  login,
  changePassword,
  forgotPassword,
  resetPassword,
};
