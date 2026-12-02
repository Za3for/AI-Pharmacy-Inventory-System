const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");

const app = require("../../src/app");
const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const userRepository = require("../../src/features/users/user.repository");
const branchRepository = require("../../src/features/branches/branch.repository");
const roleRepository = require("../../src/features/roles/role.repository");
const {
  loginLimiter,
  registerLimiter,
  passwordLimiter,
  setupLimiter,
  apiLimiter,
} = require("../../src/shared/middleware/rate-limit.middleware");
const bruteForce = require("../../src/shared/middleware/brute-force.middleware");

describe("Backend API Integration Tests (HTTP Pipeline)", () => {
  let server;
  let baseUrl;
  let adminToken;
  let pharmacistToken;

  const testPassword = "TestPassword123!";
  let passwordHash;
  let usersStore = [];
  let branchesStore = [];
  let rolesStore = [];
  let nextUserId = 100;
  let nextBranchId = 10;
  let nextRoleId = 10;

  const request = async (path, options = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    const body = await res.json();
    return { status: res.status, body };
  };

  before(async () => {
    passwordHash = await bcrypt.hash(testPassword, 4);

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    mock.restoreAll();
    loginLimiter.resetAll();
    registerLimiter.resetAll();
    passwordLimiter.resetAll();
    setupLimiter.resetAll();
    apiLimiter.resetAll();
    bruteForce.resetAll();

    nextUserId = 100;
    nextBranchId = 10;
    nextRoleId = 10;

    rolesStore = [
      { role_id: 1, role_name: "admin", description: "System Administrator" },
      { role_id: 2, role_name: "manager", description: "Branch Manager" },
      { role_id: 3, role_name: "pharmacist", description: "Pharmacist" },
      { role_id: 4, role_name: "inventory_staff", description: "Inventory Staff" },
    ];

    branchesStore = [
      {
        branch_id: 1,
        branch_name: "Main Branch",
        branch_code: "MAIN-001",
        address: "Cairo",
        phone: "01000000000",
        is_active: 1,
        created_at: new Date().toISOString(),
      },
      {
        branch_id: 2,
        branch_name: "Closed Branch",
        branch_code: "CLOSED-002",
        address: "Giza",
        phone: "01111111111",
        is_active: 0,
        created_at: new Date().toISOString(),
      },
    ];

    usersStore = [
      {
        user_id: 1,
        branch_id: 1,
        role_id: 1,
        full_name: "System Admin",
        email: "admin@pharmacy.local",
        password_hash: passwordHash,
        account_status: "active",
        created_at: new Date().toISOString(),
      },
      {
        user_id: 2,
        branch_id: 1,
        role_id: 3,
        full_name: "Active Pharmacist",
        email: "pharm@pharmacy.local",
        password_hash: passwordHash,
        account_status: "active",
        created_at: new Date().toISOString(),
      },
      {
        user_id: 3,
        branch_id: 1,
        role_id: 3,
        full_name: "Pending Pharmacist",
        email: "pending@pharmacy.local",
        password_hash: passwordHash,
        account_status: "pending",
        created_at: new Date().toISOString(),
      },
      {
        user_id: 4,
        branch_id: 1,
        role_id: 3,
        full_name: "Inactive Pharmacist",
        email: "inactive@pharmacy.local",
        password_hash: passwordHash,
        account_status: "inactive",
        created_at: new Date().toISOString(),
      },
    ];

    const enrichUser = (u, includeHash = false) => {
      const role = rolesStore.find((r) => r.role_id === u.role_id);
      const branch = branchesStore.find((b) => b.branch_id === u.branch_id);
      const result = {
        ...u,
        role_name: role?.role_name || null,
        branch_name: branch?.branch_name || null,
        branch_is_active: branch ? branch.is_active : null,
      };
      if (!includeHash) {
        delete result.password_hash;
      }
      return result;
    };

    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(pool, "query", async () => [[{ ok: 1 }]]);
    mock.method(branchRepository, "pingDatabase", async () => true);

    mock.method(userRepository, "findByEmail", async (email) => {
      const user = usersStore.find((u) => u.email === email);
      return user ? enrichUser(user, true) : null;
    });
    mock.method(userRepository, "findById", async (userId) => {
      const user = usersStore.find((u) => u.user_id === userId);
      return user ? enrichUser(user, false) : null;
    });
    mock.method(userRepository, "findByIdWithPassword", async (userId) => {
      const user = usersStore.find((u) => u.user_id === userId);
      return user ? enrichUser(user, true) : null;
    });
    mock.method(userRepository, "findBranchById", async (branchId) => {
      return branchesStore.find((b) => b.branch_id === branchId) || null;
    });
    mock.method(userRepository, "findRoleById", async (roleId) => {
      return rolesStore.find((r) => r.role_id === roleId) || null;
    });
    mock.method(userRepository, "createUser", async (data) => {
      const id = nextUserId++;
      usersStore.push({
        user_id: id,
        branch_id: data.branch_id,
        role_id: data.role_id,
        full_name: data.full_name,
        email: data.email,
        password_hash: data.password_hash,
        account_status: "pending",
        created_at: new Date().toISOString(),
      });
      return id;
    });
    mock.method(userRepository, "getAllUsers", async (status = null) => {
      const filtered = status
        ? usersStore.filter((u) => u.account_status === status)
        : usersStore;
      return filtered.map((u) => enrichUser(u, false));
    });
    mock.method(userRepository, "updateAccountStatus", async (id, status) => {
      const u = usersStore.find((x) => x.user_id === id);
      if (u) u.account_status = status;
      return u ? 1 : 0;
    });
    mock.method(userRepository, "updateUserRole", async (id, roleId) => {
      const u = usersStore.find((x) => x.user_id === id);
      if (u) u.role_id = roleId;
      return u ? 1 : 0;
    });
    mock.method(userRepository, "updateUserBranch", async (id, branchId) => {
      const u = usersStore.find((x) => x.user_id === id);
      if (u) u.branch_id = branchId;
      return u ? 1 : 0;
    });
    mock.method(userRepository, "updateProfile", async (id, fields) => {
      const u = usersStore.find((x) => x.user_id === id);
      if (u) Object.assign(u, fields);
      return u ? 1 : 0;
    });
    mock.method(userRepository, "updatePassword", async (id, hash) => {
      const u = usersStore.find((x) => x.user_id === id);
      if (u) u.password_hash = hash;
      return u ? 1 : 0;
    });

    mock.method(branchRepository, "findAll", async (isActive = null) => {
      const list =
        typeof isActive === "boolean"
          ? branchesStore.filter((b) => Boolean(b.is_active) === isActive)
          : branchesStore;
      return list.map((b) => ({
        ...b,
        user_count: usersStore.filter((u) => u.branch_id === b.branch_id).length,
      }));
    });
    mock.method(branchRepository, "findById", async (id) => {
      const b = branchesStore.find((x) => x.branch_id === id);
      if (!b) return null;
      return {
        ...b,
        user_count: usersStore.filter((u) => u.branch_id === b.branch_id).length,
      };
    });
    mock.method(branchRepository, "findByCode", async (code) => {
      return branchesStore.find((b) => b.branch_code === code) || null;
    });
    mock.method(branchRepository, "createBranch", async (data) => {
      const id = nextBranchId++;
      branchesStore.push({
        branch_id: id,
        branch_name: data.branch_name,
        branch_code: data.branch_code,
        address: data.address ?? null,
        phone: data.phone ?? null,
        is_active: 1,
        created_at: new Date().toISOString(),
      });
      return id;
    });
    mock.method(branchRepository, "updateBranch", async (id, fields) => {
      const b = branchesStore.find((x) => x.branch_id === id);
      if (b) Object.assign(b, fields);
      return b ? 1 : 0;
    });
    mock.method(branchRepository, "updateBranchStatus", async (id, isActive) => {
      const b = branchesStore.find((x) => x.branch_id === id);
      if (b) b.is_active = isActive ? 1 : 0;
      return b ? 1 : 0;
    });

    mock.method(roleRepository, "findAll", async () =>
      rolesStore.map((r) => ({
        ...r,
        user_count: usersStore.filter((u) => u.role_id === r.role_id).length,
      })),
    );
    mock.method(roleRepository, "findById", async (id) => {
      const r = rolesStore.find((x) => x.role_id === id);
      if (!r) return null;
      return {
        ...r,
        user_count: usersStore.filter((u) => u.role_id === r.role_id).length,
      };
    });
    mock.method(roleRepository, "findByName", async (name) => {
      return rolesStore.find((r) => r.role_name === name) || null;
    });
    mock.method(roleRepository, "createRole", async (data) => {
      const id = nextRoleId++;
      rolesStore.push({
        role_id: id,
        role_name: data.role_name,
        description: data.description ?? null,
      });
      return id;
    });
    mock.method(roleRepository, "updateRole", async (id, fields) => {
      const r = rolesStore.find((x) => x.role_id === id);
      if (r) Object.assign(r, fields);
      return r ? 1 : 0;
    });

    const adminLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "admin@pharmacy.local",
        password: testPassword,
      }),
    });
    adminToken = adminLogin.body.data.token;

    const pharmLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "pharm@pharmacy.local",
        password: testPassword,
      }),
    });
    pharmacistToken = pharmLogin.body.data.token;
  });

  after(async () => {
    mock.restoreAll();
    loginLimiter.shutdown();
    registerLimiter.shutdown();
    passwordLimiter.shutdown();
    setupLimiter.shutdown();
    apiLimiter.shutdown();
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("GET /api/health & /api/health/db return 200 (and 503 when DB fails) with helmet headers", async () => {
    const raw = await fetch(`${baseUrl}/api/health`);
    const body = await raw.json();
    assert.equal(raw.status, 200);
    assert.equal(body.success, true);
    assert.equal(raw.headers.get("x-content-type-options"), "nosniff");
    assert.equal(raw.headers.get("x-frame-options"), "SAMEORIGIN");

    const dbOk = await request("/api/health/db");
    assert.equal(dbOk.status, 200);
    assert.equal(dbOk.body.database, "connected");

    mock.method(pool, "query", async () => {
      throw new Error("ECONNREFUSED");
    });
    const dbDown = await request("/api/health/db");
    assert.equal(dbDown.status, 503);
    assert.equal(dbDown.body.database, "unavailable");
  });

  it("returns 404 JSON for unknown routes and 400 JSON for malformed JSON", async () => {
    const notFound = await request("/api/does-not-exist");
    assert.equal(notFound.status, 404);

    const rawRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    });
    const rawBody = await rawRes.json();
    assert.equal(rawRes.status, 400);
    assert.equal(rawBody.message, "Invalid JSON payload");
  });

  it("POST /api/auth/login handles validation, wrong password, pending, inactive, and active users", async () => {
    const badFormat = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "bad", password: "123" }),
    });
    assert.equal(badFormat.status, 400);

    const wrongPassPending = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "pending@pharmacy.local",
        password: "WrongPassword!",
      }),
    });
    assert.equal(wrongPassPending.status, 401);

    const pendingLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "pending@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(pendingLogin.status, 403);

    loginLimiter.resetAll();
    const inactiveLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "inactive@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(inactiveLogin.status, 403);

    const normalizedLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "  ADMIN@PHARMACY.LOCAL ",
        password: testPassword,
      }),
    });
    assert.equal(normalizedLogin.status, 200);
    assert.equal(normalizedLogin.body.data.user.role_name, "admin");
  });

  it("GET /api/protected enforces authentication", async () => {
    const noToken = await request("/api/protected");
    assert.equal(noToken.status, 401);

    const ok = await request("/api/protected", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.roleName, "pharmacist");
  });

  it("User Approval & Account Management endpoints work end-to-end", async () => {
    const getOne = await request("/api/users/3", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(getOne.status, 200);
    assert.equal(getOne.body.data.account_status, "pending");

    const approved = await request("/api/users/3/approve", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.data.account_status, "active");

    // Re-approving active user fails with 400
    const reApprove = await request("/api/users/3/approve", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(reApprove.status, 400);

    // Deactivate user via Account Management
    const deactivate = await request("/api/users/3/status", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ account_status: "inactive" }),
    });
    assert.equal(deactivate.status, 200);
    assert.equal(deactivate.body.data.account_status, "inactive");

    // Cannot deactivate admin or self
    const selfDeactivate = await request("/api/users/1/status", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ account_status: "inactive" }),
    });
    assert.equal(selfDeactivate.status, 400);

    // Role & Branch assignment
    const changeRole = await request("/api/users/2/role", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role_id: 2 }),
    });
    assert.equal(changeRole.status, 200);
    assert.equal(changeRole.body.data.role_name, "manager");
  });

  it("Branch Management & Branch Availability endpoints enforce outage lockouts", async () => {
    const list = await request("/api/branches", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(list.status, 200);
    assert.equal(list.body.count, 2);

    const created = await request("/api/branches", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        branch_name: "Nasr City Branch",
        branch_code: "nasr-03",
        address: "Abbas El Akkad",
        phone: "01222222222",
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.branch_code, "NASR-03");

    const updated = await request(`/api/branches/${created.body.data.branch_id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ branch_name: "Nasr City Flagship" }),
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.branch_name, "Nasr City Flagship");

    // Deactivate Main Branch (branch 1) -> pharmacist access immediately blocked, admin still works!
    const deactivateBranch = await request("/api/branches/1/status", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ is_active: false }),
    });
    assert.equal(deactivateBranch.status, 200);
    assert.equal(deactivateBranch.body.data.is_active, false);

    const avail = await request("/api/branches/1/availability", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(avail.status, 200);
    assert.equal(avail.body.data.available, false);

    const pharmBlocked = await request("/api/protected", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(pharmBlocked.status, 403);

    const pharmLoginBlocked = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "pharm@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(pharmLoginBlocked.status, 403);
  });

  it("Role Management endpoints support listing, creating, and protecting core roles", async () => {
    const forbidden = await request("/api/roles", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(forbidden.status, 403);

    const list = await request("/api/roles", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(list.status, 200);
    assert.equal(list.body.count, 4);

    const created = await request("/api/roles", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        role_name: "auditor",
        description: "Inventory Auditor",
      }),
    });
    assert.equal(created.status, 201);

    const renameCore = await request("/api/roles/1", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role_name: "root_admin" }),
    });
    assert.equal(renameCore.status, 400);
  });

  it("Profile API & Password Management endpoints work end-to-end", async () => {
    const profile = await request("/api/profile", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(profile.status, 200);
    assert.equal(profile.body.data.email, "pharm@pharmacy.local");

    const restricted = await request("/api/profile", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${pharmacistToken}` },
      body: JSON.stringify({ role_id: 1 }),
    });
    assert.equal(restricted.status, 400);

    const updatedProfile = await request("/api/profile", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${pharmacistToken}` },
      body: JSON.stringify({ full_name: "Dr. Active Pharmacist" }),
    });
    assert.equal(updatedProfile.status, 200);
    assert.equal(updatedProfile.body.data.full_name, "Dr. Active Pharmacist");

    // Self change password
    const newPass1 = "UpdatedPass123!";
    const changePass = await request("/api/auth/change-password", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${pharmacistToken}` },
      body: JSON.stringify({
        current_password: testPassword,
        new_password: newPass1,
      }),
    });
    assert.equal(changePass.status, 200);

    // Forgot + Reset password (single-use)
    const forgot = await request("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email: "pharm@pharmacy.local" }),
    });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.body.data.reset_token);

    const newPass2 = "ResetFinal123!";
    const reset = await request("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({
        token: forgot.body.data.reset_token,
        new_password: newPass2,
      }),
    });
    assert.equal(reset.status, 200);

    // Reusing token fails
    const reuseReset = await request("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({
        token: forgot.body.data.reset_token,
        new_password: "AnotherPass123!",
      }),
    });
    assert.equal(reuseReset.status, 400);

    // Login with new password succeeds
    loginLimiter.resetAll();
    const newLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "pharm@pharmacy.local",
        password: newPass2,
      }),
    });
    assert.equal(newLogin.status, 200);

    // Admin password reset on user 2
    const adminReset = await request("/api/users/2/reset-password", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ new_password: "AdminSetPass1!" }),
    });
    assert.equal(adminReset.status, 200);
  });

  it("POST /api/auth/login enforces IP rate limiting after 5 attempts", async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: `nobody${i}@pharmacy.local`,
          password: "WrongPassword1!",
        }),
      });
      assert.equal(res.status, 401);
    }

    const throttled = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "nobody3@pharmacy.local",
        password: "WrongPassword1!",
      }),
    });
    assert.equal(throttled.status, 429);
  });

  it("POST /api/auth/login enforces brute-force lockout after 5 failed attempts on an account", async () => {
    for (let i = 0; i < 5; i++) {
      loginLimiter.resetAll();
      const res = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: "pharm@pharmacy.local",
          password: "WrongPassword1!",
        }),
      });
      assert.equal(res.status, 401);
    }

    loginLimiter.resetAll();
    const locked = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "pharm@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(locked.status, 429);
  });

  it("GET /api/auth/setup-status & POST /api/auth/setup-admin work once when 0 admins exist and lock forever after", async () => {
    const prevSecret = process.env.ADMIN_SETUP_SECRET;
    process.env.ADMIN_SETUP_SECRET = "IntTestSetupSecret123!";
    try {
      usersStore = [];
      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
      };
      mock.method(pool, "getConnection", async () => mockConn);
      mock.method(userRepository, "countAdmins", async () =>
        usersStore.filter((u) => u.role_id === 1).length,
      );
      mock.method(userRepository, "lockAdminRoleForSetup", async () => ({
        role_id: 1,
        role_name: "admin",
      }));
      mock.method(userRepository, "countAdminsTx", async (conn, roleId) =>
        usersStore.filter((u) => u.role_id === roleId).length,
      );
      mock.method(userRepository, "createActiveAdminTx", async (conn, data) => {
        const id = nextUserId++;
        usersStore.push({
          user_id: id,
          branch_id: data.branch_id,
          role_id: data.role_id,
          full_name: data.full_name,
          email: data.email,
          password_hash: data.password_hash,
          account_status: "active",
          created_at: new Date().toISOString(),
        });
        return id;
      });

      const statusBefore = await request("/api/auth/setup-status");
      assert.equal(statusBefore.status, 200);
      assert.equal(statusBefore.body.data.setup_required, true);

      const badSecret = await request("/api/auth/setup-admin", {
        method: "POST",
        body: JSON.stringify({
          setup_secret: "wrong",
          full_name: "Initial Admin",
          email: "first.admin@pharmacy.local",
          password: testPassword,
        }),
      });
      assert.equal(badSecret.status, 401);

      const created = await request("/api/auth/setup-admin", {
        method: "POST",
        body: JSON.stringify({
          setup_secret: "IntTestSetupSecret123!",
          full_name: "Initial Admin",
          email: "first.admin@pharmacy.local",
          password: testPassword,
        }),
      });
      assert.equal(created.status, 201);
      assert.ok(created.body.data.token);
      assert.equal(created.body.data.user.role_name, "admin");

      const statusAfter = await request("/api/auth/setup-status");
      assert.equal(statusAfter.status, 200);
      assert.equal(statusAfter.body.data.initialized, true);
      assert.equal(statusAfter.body.data.setup_required, false);

      const secondAttempt = await request("/api/auth/setup-admin", {
        method: "POST",
        body: JSON.stringify({
          setup_secret: "IntTestSetupSecret123!",
          full_name: "Rogue Admin",
          email: "rogue.admin@pharmacy.local",
          password: testPassword,
        }),
      });
      assert.equal(secondAttempt.status, 403);
    } finally {
      if (prevSecret === undefined) delete process.env.ADMIN_SETUP_SECRET;
      else process.env.ADMIN_SETUP_SECRET = prevSecret;
    }
  });
});
