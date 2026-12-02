const AppError = require("../errors/app-error");

/**
 * Creates an in-memory fixed-window rate limiter middleware.
 * @param {{ windowMs: number, max: number, message?: string, keyGenerator?: (req: object) => string }} options
 */
const createRateLimiter = ({
  windowMs,
  max,
  message = "Too many requests. Please try again later.",
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || "unknown",
}) => {
  const hits = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  }, windowMs);
  cleanupTimer.unref();

  const middleware = (req, res, next) => {
    const now = Date.now();
    const key = keyGenerator(req);
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(resetSeconds));
      return next(new AppError(message, 429));
    }

    return next();
  };

  middleware.resetAll = () => hits.clear();

  return middleware;
};

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

const loginLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 10,
  message: "Too many login attempts. Please try again later.",
});

const registerLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  max: 20,
  message: "Too many account creation requests. Please try again later.",
});

module.exports = {
  createRateLimiter,
  loginLimiter,
  registerLimiter,
};
