const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");

const userService = require("../../src/features/users/user.service");
const userRepository = require("../../src/features/users/user.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const AppError = require("../../src/shared/errors/app-error");

describe("User Service", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  const validPayload = {
    branch_id: 1,
    role_id: 3,
    full_name: "Test Pharmacist",
    email: "pharmacist@example.com",
    password: "Password123!",
  };

  it("rejects missing or inactive branch", async () => {
    mock.method(userRepository, "findBranchById", async () => ({
      branch_id: 1,
      is_active: 0,
    }));

    await assert.rejects(
      () => userService.createUser(validPayload),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("rejects missing role or assigning admin role", async () => {
    mock.method(userRepository, "findBranchById", async () => ({
      branch_id: 1,
      is_active: 1,
    }));
    mock.method(userRepository, "findRoleById", async () => ({
      role_id: 1,
      role_name: "admin",
    }));

    await assert.rejects(
      () => userService.createUser({ ...validPayload, role_id: 1 }),
      (err) =>
        err instanceof AppError &&
        err.statusCode === 400 &&
        err.message === "Admin role cannot be assigned",
    );
  });

  it("rejects duplicate email with 409", async () => {
    mock.method(userRepository, "findBranchById", async () => ({
      branch_id: 1,
      is_active: 1,
    }));
    mock.method(userRepository, "findRoleById", async () => ({
      role_id: 3,
      role_name: "pharmacist",
    }));
    mock.method(userRepository, "findByEmail", async () => ({ user_id: 99 }));

    await assert.rejects(
      () => userService.createUser(validPayload),
      (err) => err instanceof AppError && err.statusCode === 409,
    );
  });

  it("hashes password and creates pending user on success", async () => {
    let savedUser = null;
    mock.method(userRepository, "findBranchById", async () => ({
      branch_id: 1,
      is_active: 1,
    }));
    mock.method(userRepository, "findRoleById", async () => ({
      role_id: 3,
      role_name: "pharmacist",
    }));
    mock.method(userRepository, "findByEmail", async () => null);
    mock.method(userRepository, "createUser", async (data) => {
      savedUser = data;
      return 55;
    });

    const created = await userService.createUser(validPayload);
    assert.equal(created.user_id, 55);
    assert.equal(created.account_status, "pending");
    assert.equal(created.role_name, "pharmacist");
    assert.equal(created.password_hash, undefined);
    assert.ok(await bcrypt.compare(validPayload.password, savedUser.password_hash));
  });

  it("approveUser & rejectUser enforce pending status and active branch", async () => {
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(userRepository, "findById", async () => ({
      user_id: 10,
      branch_id: 1,
      branch_is_active: 1,
      role_id: 3,
      role_name: "pharmacist",
      account_status: "pending",
    }));
    mock.method(userRepository, "updateAccountStatus", async () => 1);

    const approved = await userService.approveUser(10, 1);
    assert.equal(approved.user_id, 10);

    mock.restoreAll();
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(userRepository, "findById", async () => ({
      user_id: 11,
      account_status: "active",
    }));
    await assert.rejects(
      () => userService.rejectUser(11, 1),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("updateAccountStatus & updateUserRole protect self and admin accounts", async () => {
    await assert.rejects(
      () => userService.updateAccountStatus(1, "inactive", 1),
      (err) => err instanceof AppError && err.statusCode === 400,
    );

    mock.method(userRepository, "findById", async () => ({
      user_id: 2,
      role_name: "admin",
      account_status: "active",
    }));
    await assert.rejects(
      () => userService.updateAccountStatus(2, "inactive", 1),
      (err) => err instanceof AppError && err.statusCode === 403,
    );

    mock.restoreAll();
    mock.method(userRepository, "findById", async () => ({
      user_id: 3,
      role_id: 3,
      role_name: "pharmacist",
    }));
    mock.method(userRepository, "findRoleById", async () => ({
      role_id: 1,
      role_name: "admin",
    }));
    await assert.rejects(
      () => userService.updateUserRole(3, 1, 1),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });
});
