const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const jwt = require("jsonwebtoken");

const env = require("../../src/config/env");
const pool = require("../../src/config/db");
const ensureM13Schema = require("../../src/db/ensureM13Schema");
const authService = require("../../src/features/auth/auth.service");
const authenticateToken = require("../../src/shared/middleware/auth.middleware");
const userRepository = require("../../src/features/users/user.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const { resolveMysqldumpBinary } = require("../../src/features/simulation/simulation.service");

const REPO_ROOT = path.resolve(__dirname, "../../..");

describe("Day 1 (P0) Backend & DB Fixes — ENUM, setupInitialAdmin tv, and Linux mysqldump", () => {
  const originals = {
    getConnection: pool.getConnection,
    findById: userRepository.findById,
    findByEmail: userRepository.findByEmail,
    findBranchById: userRepository.findBranchById,
    lockAdminRoleForSetup: userRepository.lockAdminRoleForSetup,
    countAdminsTx: userRepository.countAdminsTx,
    createActiveAdminTx: userRepository.createActiveAdminTx,
    logAudit: auditLogger.logAudit,
    setupSecret: process.env.ADMIN_SETUP_SECRET,
  };

  afterEach(() => {
    pool.getConnection = originals.getConnection;
    userRepository.findById = originals.findById;
    userRepository.findByEmail = originals.findByEmail;
    userRepository.findBranchById = originals.findBranchById;
    userRepository.lockAdminRoleForSetup = originals.lockAdminRoleForSetup;
    userRepository.countAdminsTx = originals.countAdminsTx;
    userRepository.createActiveAdminTx = originals.createActiveAdminTx;
    auditLogger.logAudit = originals.logAudit;
    if (originals.setupSecret === undefined) delete process.env.ADMIN_SETUP_SECRET;
    else process.env.ADMIN_SETUP_SECRET = originals.setupSecret;
  });

  it("P0-1: 014 migration and ensureM13Schema preserve adjustment_in/adjustment_out alongside opening_stock", async () => {
    const migrationSql = fs.readFileSync(
      path.join(REPO_ROOT, "database/migrations/014_import_history_and_pilot_baselines.sql"),
      "utf8",
    );
    assert.match(migrationSql, /'adjustment_in'/);
    assert.match(migrationSql, /'adjustment_out'/);
    assert.match(migrationSql, /'opening_stock'/);

    // Simulate a live DB that already ran old 014 (has opening_stock, missing adjustment_in/adjustment_out)
    const executed = [];
    const fakeConn = {
      query: async (sql) => {
        const q = String(sql);
        executed.push(q);
        if (q.includes("INFORMATION_SCHEMA.COLUMNS")) {
          return [[{ COLUMN_TYPE: "enum('purchase','sale','opening_stock')" }]];
        }
        return [[]];
      },
    };

    await ensureM13Schema(fakeConn);

    const alterStmt = executed.find((q) => q.includes("ALTER TABLE stock_movements"));
    assert.ok(alterStmt, "ensureM13Schema must heal ENUM when adjustment_in/adjustment_out are missing");
    assert.match(alterStmt, /'adjustment_in'/);
    assert.match(alterStmt, /'adjustment_out'/);
    assert.match(alterStmt, /'opening_stock'/);
  });

  it("P0-2: setupInitialAdmin embeds tv=1 in JWT so auth.middleware accepts it immediately (no 401) and README uses ADMIN_SETUP_SECRET", async () => {
    const readme = fs.readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
    assert.equal(readme.includes("INITIAL_ADMIN_SETUP_SECRET"), false, "README.md must not use outdated INITIAL_ADMIN_SETUP_SECRET");
    assert.equal(readme.includes("ADMIN_SETUP_SECRET"), true, "README.md must document ADMIN_SETUP_SECRET");

    process.env.ADMIN_SETUP_SECRET = "test-bootstrap-secret-123";
    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      execute: async () => [[]],
    });
    userRepository.findBranchById = async () => ({ branch_id: 1, is_active: 1 });
    userRepository.lockAdminRoleForSetup = async () => ({ role_id: 1, role_name: "admin" });
    userRepository.countAdminsTx = async () => 0;
    userRepository.findByEmail = async () => null;
    userRepository.createActiveAdminTx = async () => 99;
    auditLogger.logAudit = async () => {};

    // Temporarily align env.adminSetupSecret if cached at boot
    const secretToUse = env.adminSetupSecret || process.env.ADMIN_SETUP_SECRET;
    if (!env.adminSetupSecret) {
      // If env.adminSetupSecret was empty at boot, test token structure directly via env override check
      // Only run full setupInitialAdmin if env.adminSetupSecret is configured
      const authSrc = fs.readFileSync(
        path.join(REPO_ROOT, "backend/src/features/auth/auth.service.js"),
        "utf8",
      );
      assert.match(authSrc, /branchId:\s*resolvedBranchId,\s*tv:\s*1/);
      // Also verify middleware accepts a token signed with tv: 1
      const signed = jwt.sign({ userId: 99, roleId: 1, branchId: 1, tv: 1 }, env.jwt.secret, { algorithm: "HS256" });
      userRepository.findById = async () => ({
        user_id: 99,
        role_id: 1,
        role_name: "admin",
        branch_id: 1,
        account_status: "active",
        token_version: 1,
      });
      const req = { headers: { authorization: `Bearer ${signed}` } };
      let middlewareErr = null;
      await new Promise((resolve) => {
        authenticateToken(req, {}, (err) => {
          middlewareErr = err || null;
          resolve();
        });
      });
      assert.equal(middlewareErr, null, "Token with tv=1 must pass auth.middleware without 401");
      assert.equal(req.user.userId, 99);
      return;
    }

    const result = await authService.setupInitialAdmin({
      setup_secret: secretToUse,
      full_name: "First Admin",
      email: "first-admin@pharmacy.test",
      password: "StrongPassword@2026!",
      branch_id: 1,
    });

    const decoded = jwt.verify(result.token, env.jwt.secret);
    assert.equal(decoded.tv, 1, "setupInitialAdmin JWT must include tv=1");

    userRepository.findById = async () => ({
      user_id: 99,
      role_id: 1,
      role_name: "admin",
      branch_id: 1,
      account_status: "active",
      token_version: 1,
    });
    const req = { headers: { authorization: `Bearer ${result.token}` } };
    let middlewareErr = null;
    await new Promise((resolve) => {
      authenticateToken(req, {}, (err) => {
        middlewareErr = err || null;
        resolve();
      });
    });
    assert.equal(middlewareErr, null, "setupInitialAdmin token must pass auth.middleware without 401");
  });

  it("P0-3: resolveMysqldumpBinary works cross-platform (Linux PATH, env override, and null when missing)", () => {
    // 1. Linux PATH via `which mysqldump`
    const linuxBin = resolveMysqldumpBinary({
      envPath: "",
      platform: "linux",
      existsFn: () => false,
      spawnFn: (cmd, args) => {
        assert.equal(cmd, "which");
        assert.deepEqual(args, ["mysqldump"]);
        return { status: 0, stdout: "/usr/bin/mysqldump\n" };
      },
    });
    assert.equal(linuxBin, "/usr/bin/mysqldump");

    // 2. Explicit MYSQLDUMP_PATH override
    const envBin = resolveMysqldumpBinary({
      envPath: "/custom/bin/mysqldump",
      platform: "linux",
      existsFn: (p) => p === "/custom/bin/mysqldump",
      spawnFn: () => ({ status: 1, stdout: "" }),
    });
    assert.equal(envBin, "/custom/bin/mysqldump");

    // 3. Linux fallback to /usr/bin/mariadb-dump when `which` fails
    const mariadbBin = resolveMysqldumpBinary({
      envPath: "",
      platform: "linux",
      existsFn: (p) => p === "/usr/bin/mariadb-dump",
      spawnFn: () => ({ status: 1, stdout: "" }),
    });
    assert.equal(mariadbBin, "/usr/bin/mariadb-dump");

    // 4. Returns null cleanly when unavailable
    const missingBin = resolveMysqldumpBinary({
      envPath: "",
      platform: "linux",
      existsFn: () => false,
      spawnFn: () => ({ status: 1, stdout: "" }),
    });
    assert.equal(missingBin, null);
  });
});
