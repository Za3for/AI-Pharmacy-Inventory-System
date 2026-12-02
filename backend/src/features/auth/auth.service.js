const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const env = require("../../config/env");
const AppError = require("../../shared/errors/app-error");
const {
  recordFailedLogin,
  clearFailedLogins,
} = require("../../shared/middleware/brute-force.middleware");
const userRepository = require("../users/user.repository");

const STATUS_ERRORS = {
  pending: "Account is pending approval",
  inactive: "Account is inactive",
};

// Precomputed dummy hash to equalize response timing when an email is not found
const DUMMY_BCRYPT_HASH =
  "$2b$12$C6UzMDM.H6dfI/f/IKcEeO6V6bX6mG6qL0S6gJ8y8q5x5h5x5h5x.";

/**
 * Authenticates a user with email and password and issues a signed JWT.
 * Runs a constant-time password check even for unknown emails, and verifies password
 * before checking account_status to prevent email/status enumeration.
 * @param {string} email
 * @param {string} password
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

module.exports = {
  login,
};
