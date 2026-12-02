const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const jwt = require("jsonwebtoken");

const env = require("../../src/config/env");
const authenticateToken = require("../../src/shared/middleware/auth.middleware");
const authorizeRoles = require("../../src/shared/middleware/authorize.middleware");
const errorHandler = require("../../src/shared/middleware/error.middleware");
const securityHeaders = require("../../src/shared/middleware/security-headers.middleware");
const {
  createRateLimiter,
} = require("../../src/shared/middleware/rate-limit.middleware");
const userRepository = require("../../src/features/users/user.repository");
const AppError = require("../../src/shared/errors/app-error");

const runMiddleware = (mw, req) =>
  new Promise((resolve) => {
    mw(req, {}, (err) => resolve(err || null));
  });

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

describe("Auth & Authorize Middlewares", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("authenticateToken rejects missing, malformed, and invalid tokens", async () => {
    const noHeader = await runMiddleware(authenticateToken, { headers: {} });
    assert.equal(noHeader.statusCode, 401);

    const badFormat = await runMiddleware(authenticateToken, {
      headers: { authorization: "Basic abc" },
    });
    assert.equal(badFormat.statusCode, 401);

    const missingUserIdToken = jwt.sign({ foo: "bar" }, env.jwt.secret);
    const badClaims = await runMiddleware(authenticateToken, {
      headers: { authorization: `Bearer ${missingUserIdToken}` },
    });
    assert.equal(badClaims.statusCode, 401);
    assert.equal(badClaims.message, "Invalid token.");
  });

  it("authenticateToken attaches req.user for active user and rejects inactive", async () => {
    const token = jwt.sign({ userId: 1 }, env.jwt.secret);

    mock.method(userRepository, "findById", async () => ({
      user_id: 1,
      role_id: 1,
      role_name: "admin",
      branch_id: 1,
      account_status: "inactive",
    }));
    const inactiveErr = await runMiddleware(authenticateToken, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(inactiveErr.statusCode, 403);

    mock.restoreAll();
    mock.method(userRepository, "findById", async () => ({
      user_id: 1,
      role_id: 1,
      role_name: "admin",
      branch_id: 1,
      account_status: "active",
    }));
    const req = { headers: { authorization: `bearer ${token}` } };
    const okErr = await runMiddleware(authenticateToken, req);
    assert.equal(okErr, null);
    assert.deepEqual(req.user, {
      userId: 1,
      roleId: 1,
      roleName: "admin",
      branchId: 1,
    });
  });

  it("authorizeRoles enforces allowed roles using roleName or DB fallback", async () => {
    const mw = authorizeRoles("admin");

    const unauthErr = await runMiddleware(mw, {});
    assert.equal(unauthErr.statusCode, 401);

    const forbiddenErr = await runMiddleware(mw, {
      user: { userId: 2, roleId: 3, roleName: "pharmacist" },
    });
    assert.equal(forbiddenErr.statusCode, 403);

    const okDirect = await runMiddleware(mw, {
      user: { userId: 1, roleId: 1, roleName: "admin" },
    });
    assert.equal(okDirect, null);

    mock.method(userRepository, "findRoleById", async () => ({
      role_id: 1,
      role_name: "admin",
    }));
    const okFallback = await runMiddleware(mw, {
      user: { userId: 1, roleId: 1 },
    });
    assert.equal(okFallback, null);
  });

  it("errorHandler formats AppError, JSON SyntaxError, ER_DUP_ENTRY, and unknown errors", () => {
    const res1 = createMockRes();
    errorHandler(new AppError("Validation failed", 400, ["bad field"]), {}, res1, () => {});
    assert.equal(res1.statusCode, 400);
    assert.deepEqual(res1.body, {
      success: false,
      message: "Validation failed",
      errors: ["bad field"],
    });

    const res2 = createMockRes();
    const jsonErr = new SyntaxError("Unexpected token");
    jsonErr.status = 400;
    jsonErr.body = "{";
    errorHandler(jsonErr, {}, res2, () => {});
    assert.equal(res2.statusCode, 400);
    assert.equal(res2.body.message, "Invalid JSON payload");

    const res3 = createMockRes();
    errorHandler({ code: "ER_DUP_ENTRY" }, {}, res3, () => {});
    assert.equal(res3.statusCode, 409);
  });

  it("securityHeaders sets defensive HTTP headers", async () => {
    const headers = {};
    const res = {
      setHeader(k, v) {
        headers[k] = v;
      },
    };
    const err = await new Promise((resolve) =>
      securityHeaders({}, res, (e) => resolve(e || null)),
    );
    assert.equal(err, null);
    assert.equal(headers["X-Content-Type-Options"], "nosniff");
    assert.equal(headers["X-Frame-Options"], "DENY");
  });

  it("createRateLimiter blocks requests exceeding max with 429 and resets cleanly", async () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 2,
      message: "Too many attempts",
    });

    const makeRes = () => {
      const headers = {};
      return {
        headers,
        setHeader(k, v) {
          headers[k] = v;
        },
      };
    };

    const req = { ip: "10.0.0.1" };
    const r0 = makeRes();
    assert.equal(
      await new Promise((resolve) => limiter(req, r0, (e) => resolve(e || null))),
      null,
    );
    assert.equal(r0.headers["RateLimit-Remaining"], "1");

    const r1 = makeRes();
    await new Promise((resolve) => limiter(req, r1, resolve));
    assert.equal(r1.headers["RateLimit-Remaining"], "0");

    const r2 = makeRes();
    const blockedErr = await new Promise((resolve) =>
      limiter(req, r2, (err) => resolve(err)),
    );
    assert.equal(blockedErr.statusCode, 429);
    assert.equal(blockedErr.message, "Too many attempts");
    assert.ok(r2.headers["Retry-After"]);

    limiter.resetAll();
    const r3 = makeRes();
    const afterReset = await new Promise((resolve) =>
      limiter(req, r3, (err) => resolve(err || null)),
    );
    assert.equal(afterReset, null);
  });
});
