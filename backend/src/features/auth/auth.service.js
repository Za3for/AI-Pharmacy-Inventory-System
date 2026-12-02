const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const env = require("../../config/env");
const AppError = require("../../shared/errors/app-error");
const userRepository = require("../users/user.repository");

const STATUS_ERRORS = {
  pending: "Account is pending approval",
  inactive: "Account is inactive",
};

/**
 * Authenticates a user with email and password and issues a signed JWT.
 * Password is verified before checking account_status to prevent account status enumeration.
 * @param {string} email
 * @param {string} password
 */
const login = async (email, password) => {
  const user = await userRepository.findByEmail(email);

  if (!user) {
    throw new AppError("Invalid email or password", 401);
  }

  const isPasswordValid = await bcrypt.compare(password, user.password_hash);

  if (!isPasswordValid) {
    throw new AppError("Invalid email or password", 401);
  }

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
