const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const pool = require("../../src/config/db");
const env = require("../../src/config/env");
const authService = require("../../src/features/auth/auth.service");
const userRepository = require("../../src/features/users/user.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const bruteForce = require("../../src/shared/middleware/brute-force.middleware");
const AppError = require("../../src/shared/errors/app-error");

describe("Auth Service", () => {
  afterEach(() => {
    mock.restoreAll();
    bruteForce.resetAll();
  });

  it("throws 401 when user does not exist", async () => {
    mock.method(userRepository, "findByEmail", async () => null);

    await assert.rejects(
      () => authService.login("nobody@example.com", "Password123!"),
      (err) =>
        err instanceof AppError &&
        err.statusCode === 401 &&
        err.message === "Invalid email or password",
    );
  });

  it("throws 401 for wrong password even when account is pending (prevents status enumeration)", async () => {
    const hash = await bcrypt.hash("CorrectPass123!", 4);
    mock.method(userRepository, "findByEmail", async () => ({
      user_id: 10,
      email: "pending@example.com",
      password_hash: hash,
      account_status: "pending",
    }));

    await assert.rejects(
      () => authService.login("pending@example.com", "WrongPass!"),
      (err) =>
        err instanceof AppError &&
        err.statusCode === 401 &&
        err.message === "Invalid email or password",
    );
  });

  it("throws 403 when password matches but account is pending or inactive", async () => {
    const hash = await bcrypt.hash("CorrectPass123!", 4);

    mock.method(userRepository, "findByEmail", async () => ({
      user_id: 10,
      email: "pending@example.com",
      password_hash: hash,
      account_status: "pending",
    }));

    await assert.rejects(
      () => authService.login("pending@example.com", "CorrectPass123!"),
      (err) =>
        err instanceof AppError &&
        err.statusCode === 403 &&
        err.message === "Account is pending approval",
    );

    mock.restoreAll();
    mock.method(userRepository, "findByEmail", async () => ({
      user_id: 11,
      email: "inactive@example.com",
      password_hash: hash,
      account_status: "inactive",
    }));

    await assert.rejects(
      () => authService.login("inactive@example.com", "CorrectPass123!"),
      (err) =>
        err instanceof AppError &&
        err.statusCode === 403 &&
        err.message === "Account is inactive",
    );
  });

  it("returns signed JWT and safe user payload for active user", async () => {
    const hash = await bcrypt.hash("CorrectPass123!", 4);
    mock.method(userRepository, "findByEmail", async () => ({
      user_id: 7,
      branch_id: 1,
      role_id: 1,
      role_name: "admin",
      full_name: "System Admin",
      email: "admin@example.com",
      password_hash: hash,
      account_status: "active",
    }));

    const result = await authService.login("admin@example.com", "CorrectPass123!");
    assert.ok(result.token);
    const decoded = jwt.verify(result.token, env.jwt.secret);
    assert.equal(decoded.userId, 7);
    assert.equal(decoded.roleId, 1);
    assert.equal(decoded.branchId, 1);

    assert.equal(result.user.password_hash, undefined);
    assert.equal(result.user.role_name, "admin");
    assert.equal(result.user.account_status, "active");
  });

  it("blocks login with 403 when non-admin user's assigned branch is inactive", async () => {
    const hash = await bcrypt.hash("CorrectPass123!", 4);
    mock.method(userRepository, "findByEmail", async () => ({
      user_id: 8,
      branch_id: 2,
      branch_is_active: 0,
      role_id: 3,
      role_name: "pharmacist",
      full_name: "Branch Staff",
      email: "staff@example.com",
      password_hash: hash,
      account_status: "active",
    }));

    await assert.rejects(
      () => authService.login("staff@example.com", "CorrectPass123!"),
      (err) => err instanceof AppError && err.statusCode === 403,
    );
  });

  it("changePassword verifies current password and updates hash", async () => {
    const oldHash = await bcrypt.hash("OldPassword1!", 4);
    let updatedHash = null;
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(userRepository, "findByIdWithPassword", async () => ({
      user_id: 2,
      email: "u@example.com",
      password_hash: oldHash,
    }));
    mock.method(userRepository, "updatePassword", async (id, h) => {
      updatedHash = h;
      return 1;
    });

    await assert.rejects(
      () => authService.changePassword(2, "WrongOld1!", "NewStrong1!"),
      (err) => err instanceof AppError && err.statusCode === 401,
    );

    await authService.changePassword(2, "OldPassword1!", "NewStrong1!");
    assert.ok(await bcrypt.compare("NewStrong1!", updatedHash));
  });

  it("forgotPassword & resetPassword issue single-use cryptographic reset token", async () => {
    let currentHash = await bcrypt.hash("InitialPass1!", 4);
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(userRepository, "findByEmail", async (email) =>
      email === "active@example.com"
        ? {
            user_id: 5,
            email: "active@example.com",
            password_hash: currentHash,
            account_status: "active",
          }
        : null,
    );
    mock.method(userRepository, "findByIdWithPassword", async (id) =>
      id === 5
        ? {
            user_id: 5,
            email: "active@example.com",
            password_hash: currentHash,
            account_status: "active",
          }
        : null,
    );
    mock.method(userRepository, "updatePassword", async (id, h) => {
      currentHash = h;
      return 1;
    });

    const unknownRes = await authService.forgotPassword("missing@example.com");
    assert.equal(unknownRes.reset_token, undefined);

    const activeRes = await authService.forgotPassword("active@example.com");
    assert.ok(activeRes.reset_token);

    await authService.resetPassword(activeRes.reset_token, "BrandNew1!");
    assert.ok(await bcrypt.compare("BrandNew1!", currentHash));

    // Reusing the same token must fail because password_hash changed
    await assert.rejects(
      () => authService.resetPassword(activeRes.reset_token, "Another1!"),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("getSetupStatus and setupInitialAdmin enforce secret, fail closed when unconfigured, and lock permanently after first admin", async () => {
    const prevSecret = process.env.ADMIN_SETUP_SECRET;
    try {
      mock.method(userRepository, "countAdmins", async () => 0);
      assert.deepEqual(await authService.getSetupStatus(), {
        initialized: false,
        setup_required: true,
      });

      delete process.env.ADMIN_SETUP_SECRET;
      await assert.rejects(
        () =>
          authService.setupInitialAdmin({
            setup_secret: "anything",
            full_name: "First Admin",
            email: "admin@pharmacy.local",
            password: "StrongPassword1!",
          }),
        (err) => err instanceof AppError && err.statusCode === 403,
      );

      process.env.ADMIN_SETUP_SECRET = "SuperSecretSetupKey123!";
      await assert.rejects(
        () =>
          authService.setupInitialAdmin({
            setup_secret: "wrong-secret",
            full_name: "First Admin",
            email: "admin@pharmacy.local",
            password: "StrongPassword1!",
          }),
        (err) => err instanceof AppError && err.statusCode === 401,
      );

      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
      };
      let adminCount = 0;
      mock.method(pool, "getConnection", async () => mockConn);
      mock.method(auditLogger, "logAudit", async () => {});
      mock.method(userRepository, "findBranchById", async () => ({
        branch_id: 1,
        is_active: 1,
      }));
      mock.method(userRepository, "lockAdminRoleForSetup", async () => ({
        role_id: 1,
        role_name: "admin",
      }));
      mock.method(userRepository, "countAdminsTx", async () => adminCount);
      mock.method(userRepository, "findByEmail", async () => null);
      mock.method(userRepository, "createActiveAdminTx", async () => {
        adminCount = 1;
        return 1;
      });

      const res = await authService.setupInitialAdmin({
        setup_secret: "SuperSecretSetupKey123!",
        full_name: "First Admin",
        email: "admin@pharmacy.local",
        password: "StrongPassword1!",
      });
      assert.ok(res.token);
      assert.equal(res.user.role_name, "admin");
      assert.equal(res.user.account_status, "active");

      // Second attempt must fail permanently with 403
      await assert.rejects(
        () =>
          authService.setupInitialAdmin({
            setup_secret: "SuperSecretSetupKey123!",
            full_name: "Second Admin",
            email: "admin2@pharmacy.local",
            password: "StrongPassword1!",
          }),
        (err) => err instanceof AppError && err.statusCode === 403,
      );
    } finally {
      if (prevSecret === undefined) delete process.env.ADMIN_SETUP_SECRET;
      else process.env.ADMIN_SETUP_SECRET = prevSecret;
    }
  });
});
