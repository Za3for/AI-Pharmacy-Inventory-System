const { describe, it, afterEach, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");

const profileService = require("../../src/features/profile/profile.service");
const userRepository = require("../../src/features/users/user.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const AppError = require("../../src/shared/errors/app-error");

describe("Profile Service", () => {
  beforeEach(() => {
    mock.method(auditLogger, "logAudit", async () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("getProfile throws 404 when missing and formats branch_is_active", async () => {
    mock.method(userRepository, "findById", async () => null);
    await assert.rejects(
      () => profileService.getProfile(999),
      (err) => err instanceof AppError && err.statusCode === 404,
    );

    mock.restoreAll();
    mock.method(userRepository, "findById", async () => ({
      user_id: 2,
      full_name: "Alice",
      email: "alice@pharmacy.local",
      branch_id: 1,
      branch_is_active: 1,
    }));
    const profile = await profileService.getProfile(2);
    assert.equal(profile.branch_is_active, true);
  });

  it("updateProfile rejects email owned by another user with 409", async () => {
    mock.method(userRepository, "findById", async () => ({
      user_id: 2,
      email: "alice@pharmacy.local",
      branch_is_active: 1,
    }));
    mock.method(userRepository, "findByEmail", async () => ({
      user_id: 3,
      email: "taken@pharmacy.local",
    }));

    await assert.rejects(
      () => profileService.updateProfile(2, { email: "taken@pharmacy.local" }),
      (err) => err instanceof AppError && err.statusCode === 409,
    );
  });
});
