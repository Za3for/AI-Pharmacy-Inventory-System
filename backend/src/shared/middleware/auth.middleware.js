const jwt = require("jsonwebtoken");
const env = require("../../config/env");
const AppError = require("../errors/app-error");
const userRepository = require("../../features/users/user.repository");

/**
 * Verifies the Bearer JWT and ensures the user still exists and is active.
 */
const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || typeof authHeader !== "string") {
    return next(new AppError("Access denied. No token provided.", 401));
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match) {
    return next(new AppError("Invalid authorization format.", 401));
  }

  const token = match[1];

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwt.secret, { algorithms: ["HS256"] });
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return next(new AppError("Token has expired.", 401));
    }
    return next(new AppError("Invalid token.", 401));
  }

  if (
    !decoded ||
    typeof decoded !== "object" ||
    !Number.isInteger(decoded.userId) ||
    decoded.userId <= 0
  ) {
    return next(new AppError("Invalid token.", 401));
  }

  const user = await userRepository.findById(decoded.userId);

  if (!user) {
    return next(new AppError("User no longer exists.", 401));
  }

  if (user.account_status !== "active") {
    return next(new AppError("Account is not active.", 403));
  }

  if (
    user.branch_id &&
    user.role_name !== "admin" &&
    user.branch_is_active !== undefined &&
    !user.branch_is_active
  ) {
    return next(new AppError("Assigned branch is currently unavailable.", 403));
  }

  req.user = {
    userId: user.user_id,
    roleId: user.role_id,
    roleName: user.role_name,
    branchId: user.branch_id,
  };

  return next();
};

module.exports = authenticateToken;
