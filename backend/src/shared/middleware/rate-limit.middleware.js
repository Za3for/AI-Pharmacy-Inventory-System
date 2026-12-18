const { rateLimit } = require("express-rate-limit");
const AppError = require("../errors/app-error");
const redisClient = require("../utils/redis-client");

const createLimiter = ({ windowMs, limit, message, prefix = "api" }) => {
  const store = redisClient.createRateLimitStore({ prefix, windowMs });

  const middleware = rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    store,
    handler: (req, res, next) => {
      next(new AppError(message, 429));
    },
  });

  middleware.resetAll = () => store.resetAll();
  middleware.shutdown = () => store.shutdown();

  return middleware;
};

// Max 5 login requests per minute per IP
const loginLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 5,
  message: "Too many login attempts from this IP. Please try again after 1 minute.",
});

// Max 10 account creation requests per 15 minutes per IP
const registerLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: "Too many account creation requests from this IP. Please try again later.",
});

// Max 5 password reset/change attempts per 15 minutes per IP
const passwordLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: "Too many password management attempts. Please try again later.",
});

// Max 5 initial admin setup attempts per 15 minutes per IP
const setupLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: "Too many admin setup attempts. Please try again later.",
});

// General API DoS protection: max 1000 requests per 15 minutes per IP
const apiLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  message: "Too many requests from this IP. Please try again later.",
});

// AI endpoints protection: max 100 requests per minute per IP
const aiLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 100,
  message: "Too many AI requests. Please wait a minute before trying again.",
});

module.exports = {
  createLimiter,
  loginLimiter,
  registerLimiter,
  passwordLimiter,
  setupLimiter,
  apiLimiter,
  aiLimiter,
};
