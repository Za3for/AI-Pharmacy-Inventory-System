const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../../config/db");
const env = require("../../config/env");
const AppError = require("../../shared/errors/app-error");
const auditLogger = require("../../shared/utils/audit-logger");
const mailer = require("../../shared/utils/mailer");
const { withTransaction } = require("../../shared/utils/branch-scope");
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
      tv: Number(user.token_version || 1),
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

  let mailResult = { sent: false, provider: "none" };
  try {
    mailResult = await mailer.sendPasswordResetEmail({
      to: user.email,
      fullName: user.full_name,
      resetToken,
    });
  } catch (mailErr) {
    console.error("[auth.forgotPassword] Failed to send password reset email:", mailErr?.message || mailErr);
    mailResult = { sent: false, provider: "error" };
  }

  await auditLogger.logAudit({
    userId: user.user_id,
    action: "PASSWORD_RESET_REQUESTED",
    entityType: "user",
    entityId: user.user_id,
    details: {
      email: user.email,
      email_delivered: Boolean(mailResult?.sent),
      mail_provider: mailResult?.provider || "none",
    },
  });

  // Fail-closed: only expose reset_token in automated tests or explicit local dev opt-in.
  if (
    env.nodeEnv === "test" ||
    process.env.NODE_TEST_CONTEXT !== undefined ||
    (env.nodeEnv === "development" && process.env.ALLOW_DEV_RESET_TOKEN === "true")
  ) {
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

const verifyTimingSafeSecret = (provided, expected) => {
  if (typeof provided !== "string" || typeof expected !== "string" || !expected) {
    return false;
  }
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
};

/**
 * Reports whether the system already has an initialized admin account.
 */
const getSetupStatus = async () => {
  const adminCount = await userRepository.countAdmins();
  return {
    initialized: adminCount > 0,
    setup_required: adminCount === 0,
  };
};

/**
 * One-time initial admin setup endpoint.
 * Requires ADMIN_SETUP_SECRET from .env and permanently locks once any admin exists.
 */
const setupInitialAdmin = async ({
  setup_secret,
  full_name,
  email,
  password,
  branch_id,
}) => {
  const expectedSecret = env.adminSetupSecret;
  if (!expectedSecret) {
    throw new AppError(
      "Initial admin setup is disabled because ADMIN_SETUP_SECRET is not configured.",
      403,
    );
  }

  if (!verifyTimingSafeSecret(setup_secret, expectedSecret)) {
    throw new AppError("Invalid setup secret.", 401);
  }

  let resolvedBranchId = null;
  if (branch_id !== undefined) {
    const branch = await userRepository.findBranchById(branch_id);
    if (!branch || !branch.is_active) {
      throw new AppError("Branch not found or inactive", 400);
    }
    resolvedBranchId = branch.branch_id;
  } else {
    const defaultBranch = await userRepository.findBranchById(1);
    if (defaultBranch && defaultBranch.is_active) {
      resolvedBranchId = defaultBranch.branch_id;
    }
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  const created = await withTransaction(pool, async (conn) => {
    const adminRole = await userRepository.lockAdminRoleForSetup(conn);
    if (!adminRole) {
      throw new AppError("Admin role is not seeded in the database.", 500);
    }

    const existingAdmins = await userRepository.countAdminsTx(
      conn,
      adminRole.role_id,
    );
    if (existingAdmins > 0) {
      throw new AppError("System admin is already initialized.", 403);
    }

    const existingUser = await userRepository.findByEmail(email);
    if (existingUser) {
      throw new AppError("Email already exists", 409);
    }

    const userId = await userRepository.createActiveAdminTx(conn, {
      branch_id: resolvedBranchId,
      role_id: adminRole.role_id,
      full_name,
      email,
      password_hash: passwordHash,
    });

    await auditLogger.logAudit(
      {
        userId,
        action: "INITIAL_ADMIN_CREATED",
        entityType: "user",
        entityId: userId,
        details: { email, branch_id: resolvedBranchId },
      },
      conn,
    );

    return {
      user_id: userId,
      role_id: adminRole.role_id,
      role_name: adminRole.role_name,
    };
  });

  const token = jwt.sign(
    {
      userId: created.user_id,
      roleId: created.role_id,
      branchId: resolvedBranchId,
      tv: 1,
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
      user_id: created.user_id,
      full_name,
      email,
      role_id: created.role_id,
      role_name: created.role_name,
      branch_id: resolvedBranchId,
      account_status: "active",
    },
  };
};

const logout = async (userId) => {
  await userRepository.incrementTokenVersion(userId);
  await auditLogger.logAudit({
    userId,
    action: "USER_LOGGED_OUT",
    entityType: "user",
    entityId: userId,
    details: { revoked_tokens: true },
  });
};

module.exports = {
  login,
  logout,
  changePassword,
  forgotPassword,
  resetPassword,
  getSetupStatus,
  setupInitialAdmin,
};
