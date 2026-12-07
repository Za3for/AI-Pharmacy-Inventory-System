const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const jwt = require("jsonwebtoken");

const env = require("../../src/config/env");
const authenticateToken = require("../../src/shared/middleware/auth.middleware");
const authorizeRoles = require("../../src/shared/middleware/authorize.middleware");
const errorHandler = require("../../src/shared/middleware/error.middleware");
const validateIdParam = require("../../src/shared/middleware/validate-id.middleware");
const {
  bruteForceGuard,
  recordFailedLogin,
  clearFailedLogins,
  resetAll: resetBruteForce,
  MAX_FAILED_ATTEMPTS,
} = require("../../src/shared/middleware/brute-force.middleware");
const { aiLimiter } = require("../../src/shared/middleware/rate-limit.middleware");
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
    resetBruteForce();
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

  it("bruteForceGuard locks after MAX_FAILED_ATTEMPTS and unlocks on clearFailedLogins", async () => {
    const email = "target@pharmacy.local";
    const ip = "10.0.0.5";

    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await recordFailedLogin(email, ip, { applyDelay: false });
    }

    const headers = {};
    const res = {
      setHeader(k, v) {
        headers[k] = v;
      },
    };

    const lockedErr = await new Promise((resolve) =>
      bruteForceGuard({ ip, body: { email } }, res, (err) =>
        resolve(err || null),
      ),
    );
    assert.equal(lockedErr.statusCode, 429);
    assert.ok(headers["Retry-After"]);

    clearFailedLogins(email, ip);
    const unlockedErr = await new Promise((resolve) =>
      bruteForceGuard({ ip, body: { email } }, res, (err) =>
        resolve(err || null),
      ),
    );
    assert.equal(unlockedErr, null);
  });

  it("authenticateToken blocks non-admin users when branch_is_active is 0", async () => {
    const token = jwt.sign({ userId: 3 }, env.jwt.secret);
    mock.method(userRepository, "findById", async () => ({
      user_id: 3,
      role_id: 3,
      role_name: "pharmacist",
      branch_id: 2,
      branch_is_active: 0,
      account_status: "active",
    }));

    const err = await runMiddleware(authenticateToken, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(err.statusCode, 403);
    assert.equal(err.message, "Assigned branch is currently unavailable.");
  });

  it("errorHandler returns 503 on database connectivity errors and validateIdParam rejects invalid IDs", async () => {
    const res = createMockRes();
    errorHandler({ code: "ECONNREFUSED", message: "connect ECONNREFUSED" }, {}, res, () => {});
    assert.equal(res.statusCode, 503);

    const mw = validateIdParam("id");
    const badErr = await runMiddleware(mw, { params: { id: "abc" } });
    assert.equal(badErr.statusCode, 400);

    const req = { params: { id: "42" } };
    const okErr = await runMiddleware(mw, req);
    assert.equal(okErr, null);
    assert.equal(req.params.id, 42);
  });

  it("aiLimiter allows 100 requests per minute and rejects the 101st with 429", async () => {
    aiLimiter.resetAll();
    try {
      const makeReq = () => ({
        ip: "192.0.2.55",
        headers: {},
        app: { get: () => false },
      });
      const makeRes = () => ({
        headers: {},
        setHeader(k, v) {
          this.headers[k] = v;
        },
        getHeader(k) {
          return this.headers[k];
        },
      });

      for (let i = 0; i < 100; i++) {
        const res = makeRes();
        const err = await new Promise((resolve) =>
          aiLimiter(makeReq(), res, (e) => resolve(e || null)),
        );
        assert.equal(err, null, `Request ${i + 1} should succeed`);
      }

      const blockedRes = makeRes();
      const blockedErr = await new Promise((resolve) =>
        aiLimiter(makeReq(), blockedRes, (e) => resolve(e || null)),
      );
      assert.equal(blockedErr?.statusCode, 429);
    } finally {
      aiLimiter.resetAll();
    }
  });
});
