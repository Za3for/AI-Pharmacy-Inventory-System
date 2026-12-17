const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const env = require("../../config/env");
const AppError = require("../errors/app-error");
const userRepository = require("../../features/users/user.repository");

const verifyTimingSafeKey = (provided, expected) => {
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
 * Allows read-only access via either a standard Bearer JWT OR a configured X-Agent-Api-Key
 * (intended for the 3 read-only AI Agents). Fails closed if AI_AGENT_API_KEY is unset.
 */
const authenticateReadOnlyOrAgent = async (req, res, next) => {
  const agentKey = req.headers["x-agent-api-key"];
  if (agentKey !== undefined) {
    if (
      env.aiAgentApiKey &&
      verifyTimingSafeKey(String(agentKey).trim(), env.aiAgentApiKey)
    ) {
      req.user = {
        userId: null,
        roleId: null,
        roleName: "admin",
        branchId: null,
        isAiAgent: true,
      };
      return next();
    }
    return next(new AppError("Invalid AI Agent API key.", 401));
  }

  return authenticateToken(req, res, next);
};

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

  if (user.token_version !== undefined && user.token_version !== null) {
    const currentTv = Number(user.token_version);
    const tokenTv = Number(decoded.tv);
    if (!Number.isInteger(tokenTv) || tokenTv !== currentTv) {
      return next(new AppError("Token has been revoked. Please log in again.", 401));
    }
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
    ...(user.full_name !== undefined ? { fullName: user.full_name } : {}),
    ...(user.email !== undefined ? { email: user.email } : {}),
  };

  return next();
};

module.exports = authenticateToken;
module.exports.authenticateReadOnlyOrAgent = authenticateReadOnlyOrAgent;
