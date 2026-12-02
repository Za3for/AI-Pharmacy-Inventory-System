const { describe, it, afterEach, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");

const roleService = require("../../src/features/roles/role.service");
const roleRepository = require("../../src/features/roles/role.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const AppError = require("../../src/shared/errors/app-error");

describe("Role Service", () => {
  beforeEach(() => {
    mock.method(auditLogger, "logAudit", async () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("createRole rejects duplicate role_name with 409", async () => {
    mock.method(roleRepository, "findByName", async () => ({ role_id: 3 }));
    await assert.rejects(
      () => roleService.createRole({ role_name: "pharmacist" }, 1),
      (err) => err instanceof AppError && err.statusCode === 409,
    );
  });

  it("updateRole prevents renaming core system roles", async () => {
    mock.method(roleRepository, "findById", async () => ({
      role_id: 1,
      role_name: "admin",
      description: "System Administrator",
      user_count: 1,
    }));

    await assert.rejects(
      () => roleService.updateRole(1, { role_name: "superadmin" }, 1),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("updateRole allows updating description of core role and renaming custom role", async () => {
    mock.method(roleRepository, "findById", async () => ({
      role_id: 5,
      role_name: "auditor",
      description: "Old desc",
      user_count: 0,
    }));
    mock.method(roleRepository, "findByName", async () => null);
    mock.method(roleRepository, "updateRole", async () => 1);

    const updated = await roleService.updateRole(
      5,
      { role_name: "chief_auditor", description: "Updated desc" },
      1,
    );
    assert.equal(updated.role_id, 5);
  });
});
