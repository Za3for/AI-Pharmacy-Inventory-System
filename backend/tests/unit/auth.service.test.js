const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const env = require("../../src/config/env");
const authService = require("../../src/features/auth/auth.service");
const userRepository = require("../../src/features/users/user.repository");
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
});
