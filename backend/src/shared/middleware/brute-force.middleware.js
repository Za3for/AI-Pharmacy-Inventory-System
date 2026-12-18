const AppError = require("../errors/app-error");
const redisClient = require("../utils/redis-client");

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const BASE_THROTTLE_DELAY_MS = 250;
const MAX_THROTTLE_DELAY_MS = 2000;
const MAX_STORE_ENTRIES = 10000;

const attemptsStore = new Map();

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attemptsStore.entries()) {
    if (entry.lockedUntil && entry.lockedUntil <= now) {
      attemptsStore.delete(key);
    } else if (!entry.lockedUntil && now - entry.lastAttemptAt > LOCKOUT_DURATION_MS) {
      attemptsStore.delete(key);
    }
  }
}, LOCKOUT_DURATION_MS);
cleanupTimer.unref();

// MED-05: Scope hard lockouts per (IP, email) so an external attacker cannot remotely lock out
// legitimate pharmacy staff/admins logging in from their branch IP.
const buildKeys = (email, ip) => {
  const normalizedIp = ip || "unknown";
  return [`ip_acct:${normalizedIp}:${email}`];
};

const getActiveLock = (email, ip) => {
  const now = Date.now();
  for (const key of buildKeys(email, ip)) {
    const entry = attemptsStore.get(key);
    if (entry && entry.lockedUntil && entry.lockedUntil > now) {
      return entry.lockedUntil - now;
    }
  }
  return 0;
};

/**
 * Middleware that blocks login attempts for temporarily locked accounts/IPs.
 */
const bruteForceGuard = async (req, res, next) => {
  const email = req.body?.email;
  if (!email) {
    return next();
  }

  let remainingMs = getActiveLock(email, req.ip);
  if (remainingMs === 0 && redisClient.isConfigured()) {
    try {
      const key = `autonomix:bf:${buildKeys(email, req.ip)[0]}`;
      const raw = await redisClient.get(key);
      if (Number(raw || 0) >= MAX_FAILED_ATTEMPTS) {
        remainingMs = LOCKOUT_DURATION_MS;
      }
    } catch {
      // fall back to local memory map
    }
  }

  if (remainingMs > 0) {
    const retryAfterSeconds = Math.ceil(remainingMs / 1000);
    res.setHeader("Retry-After", String(retryAfterSeconds));
    return next(
      new AppError(
        "Too many failed login attempts. Account is temporarily locked. Please try again later.",
        429,
      ),
    );
  }

  return next();
};

/**
 * Records a failed login attempt, applies progressive throttling delay,
 * and locks the account/IP pair after MAX_FAILED_ATTEMPTS consecutive failures.
 * @param {string} email
 * @param {string} [ip="unknown"]
 * @param {{ applyDelay?: boolean }} [options]
 */
const recordFailedLogin = async (email, ip = "unknown", options = {}) => {
  const { applyDelay = true } = options;
  const now = Date.now();
  let maxFailures = 0;

  for (const key of buildKeys(email, ip)) {
    const existing = attemptsStore.get(key);
    const expired = existing && existing.lockedUntil && existing.lockedUntil <= now;
    const count = expired || !existing ? 1 : existing.count + 1;
    const lockedUntil =
      count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_DURATION_MS : null;

    if (attemptsStore.size >= MAX_STORE_ENTRIES && !attemptsStore.has(key)) {
      const oldestKey = attemptsStore.keys().next().value;
      if (oldestKey !== undefined) attemptsStore.delete(oldestKey);
    }
    attemptsStore.set(key, {
      count,
      lastAttemptAt: now,
      lockedUntil,
    });

    if (count > maxFailures) {
      maxFailures = count;
    }

    if (redisClient.isConfigured()) {
      redisClient
        .incrWithExpiry(`autonomix:bf:${key}`, Math.ceil(LOCKOUT_DURATION_MS / 1000))
        .catch(() => {});
    }
  }

  if (applyDelay && maxFailures >= 2 && maxFailures < MAX_FAILED_ATTEMPTS) {
    const delayMs = Math.min(
      MAX_THROTTLE_DELAY_MS,
      (maxFailures - 1) * BASE_THROTTLE_DELAY_MS,
    );
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
};

/**
 * Clears failed login tracking after a successful authentication.
 * @param {string} email
 * @param {string} [ip="unknown"]
 */
const clearFailedLogins = (email, ip = "unknown") => {
  for (const key of buildKeys(email, ip)) {
    attemptsStore.delete(key);
    if (redisClient.isConfigured()) {
      redisClient.del(`autonomix:bf:${key}`).catch(() => {});
    }
  }
};

const resetAll = () => {
  attemptsStore.clear();
};

module.exports = {
  bruteForceGuard,
  recordFailedLogin,
  clearFailedLogins,
  resetAll,
  MAX_FAILED_ATTEMPTS,
  LOCKOUT_DURATION_MS,
};
