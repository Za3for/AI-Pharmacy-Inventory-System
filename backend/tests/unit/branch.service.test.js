const { describe, it, afterEach, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");

const branchService = require("../../src/features/branches/branch.service");
const branchRepository = require("../../src/features/branches/branch.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const AppError = require("../../src/shared/errors/app-error");

describe("Branch Service", () => {
  beforeEach(() => {
    mock.method(auditLogger, "logAudit", async () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("getBranchById throws 404 when missing and formats booleans when found", async () => {
    mock.method(branchRepository, "findById", async () => null);
    await assert.rejects(
      () => branchService.getBranchById(99),
      (err) => err instanceof AppError && err.statusCode === 404,
    );

    mock.restoreAll();
    mock.method(branchRepository, "findById", async () => ({
      branch_id: 1,
      branch_name: "Main",
      branch_code: "MAIN-001",
      is_active: 1,
      user_count: "4",
    }));
    const branch = await branchService.getBranchById(1);
    assert.equal(branch.is_active, true);
    assert.equal(branch.user_count, 4);
  });

  it("createBranch rejects duplicate code with 409 and creates active branch", async () => {
    mock.method(branchRepository, "findByCode", async () => ({ branch_id: 1 }));
    await assert.rejects(
      () =>
        branchService.createBranch(
          { branch_name: "Alex", branch_code: "MAIN-001" },
          1,
        ),
      (err) => err instanceof AppError && err.statusCode === 409,
    );

    mock.restoreAll();
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(branchRepository, "findByCode", async () => null);
    mock.method(branchRepository, "createBranch", async () => 2);
    mock.method(branchRepository, "findById", async () => ({
      branch_id: 2,
      branch_name: "Alexandria",
      branch_code: "ALEX-01",
      is_active: 1,
      user_count: 0,
    }));

    const created = await branchService.createBranch(
      { branch_name: "Alexandria", branch_code: "ALEX-01" },
      1,
    );
    assert.equal(created.branch_id, 2);
    assert.equal(created.is_active, true);
  });

  it("checkBranchAvailability returns 503 when DB is down and available=false when branch inactive", async () => {
    mock.method(branchRepository, "pingDatabase", async () => {
      throw new Error("ECONNREFUSED");
    });
    await assert.rejects(
      () => branchService.checkBranchAvailability(1),
      (err) => err instanceof AppError && err.statusCode === 503,
    );

    mock.restoreAll();
    mock.method(branchRepository, "pingDatabase", async () => true);
    mock.method(branchRepository, "findById", async () => ({
      branch_id: 2,
      branch_name: "Branch 2",
      branch_code: "BR-2",
      is_active: 0,
    }));

    const res = await branchService.checkBranchAvailability(2);
    assert.equal(res.available, false);
    assert.equal(res.database, "connected");
    assert.equal(res.reason, "Branch is currently inactive");
  });
});
