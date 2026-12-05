const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveScopedBranchId } = require("../../src/shared/utils/branch-scope");

test("Regression: admin with requireBranch=false and null requestedBranchId gets null (all branches)", () => {
  const adminUser = { roleName: "admin", branchId: 1 };
  const resolved = resolveScopedBranchId(adminUser, null, { requireBranch: false });
  assert.equal(resolved, null);
});

test("Regression: admin with requireBranch=true and null requestedBranchId falls back to user.branchId", () => {
  const adminUser = { roleName: "admin", branchId: 1 };
  const resolved = resolveScopedBranchId(adminUser, null, { requireBranch: true });
  assert.equal(resolved, 1);
});

test("Regression: non-admin user remains strictly locked to assigned branch", () => {
  const staffUser = { roleName: "pharmacist", branchId: 2 };
  assert.equal(resolveScopedBranchId(staffUser, null), 2);
  assert.throws(
    () => resolveScopedBranchId(staffUser, 3),
    (err) => err.statusCode === 403
  );
});
