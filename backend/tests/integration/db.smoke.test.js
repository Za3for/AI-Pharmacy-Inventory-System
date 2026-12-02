const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const userRepository = require("../../src/features/users/user.repository");
const branchRepository = require("../../src/features/branches/branch.repository");
const roleRepository = require("../../src/features/roles/role.repository");

describe("Database Connectivity & Repository Smoke Tests", () => {
  after(async () => {
    await pool.end();
  });

  it("connects to MySQL and verifies users, branches, roles, and audit_logs tables", async () => {
    const conn = await pool.getConnection();
    try {
      const [ping] = await conn.query("SELECT 1 AS ok");
      assert.equal(ping[0].ok, 1);

      const [cols] = await conn.query("SHOW COLUMNS FROM users LIKE 'account_status'");
      assert.equal(cols.length, 1);
      assert.equal(cols[0].Field, "account_status");

      const [auditTable] = await conn.query("SHOW TABLES LIKE 'audit_logs'");
      assert.equal(auditTable.length, 1);
    } finally {
      conn.release();
    }
  });

  it("user, branch, and role repository read methods execute cleanly against MySQL", async () => {
    const adminRole = await userRepository.findRoleById(1);
    assert.ok(adminRole);
    assert.equal(adminRole.role_name, "admin");

    const roles = await roleRepository.findAll();
    assert.ok(Array.isArray(roles) && roles.length >= 4);

    const branch = await userRepository.findBranchById(1);
    assert.ok(branch);

    const branches = await branchRepository.findAll();
    assert.ok(Array.isArray(branches) && branches.length >= 1);

    const allUsers = await userRepository.getAllUsers();
    assert.ok(Array.isArray(allUsers));

    const pendingUsers = await userRepository.getAllUsers("pending");
    assert.ok(Array.isArray(pendingUsers));
    assert.ok(pendingUsers.every((u) => u.account_status === "pending"));
  });
});
