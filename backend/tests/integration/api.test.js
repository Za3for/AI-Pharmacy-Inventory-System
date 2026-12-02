const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");

const app = require("../../src/app");
const userRepository = require("../../src/features/users/user.repository");
const {
  loginLimiter,
  registerLimiter,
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
  let nextUserId = 100;

  const roles = new Map([
    [1, { role_id: 1, role_name: "admin" }],
    [2, { role_id: 2, role_name: "manager" }],
    [3, { role_id: 3, role_name: "pharmacist" }],
    [4, { role_id: 4, role_name: "inventory_staff" }],
  ]);

  const branches = new Map([
    [1, { branch_id: 1, branch_name: "Main Branch", is_active: 1 }],
    [2, { branch_id: 2, branch_name: "Closed Branch", is_active: 0 }],
  ]);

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
    apiLimiter.resetAll();
    bruteForce.resetAll();
    nextUserId = 100;
    usersStore = [
      {
        user_id: 1,
        branch_id: 1,
        role_id: 1,
        role_name: "admin",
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
        role_name: "pharmacist",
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
        role_name: "pharmacist",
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
        role_name: "pharmacist",
        full_name: "Inactive Pharmacist",
        email: "inactive@pharmacy.local",
        password_hash: passwordHash,
        account_status: "inactive",
        created_at: new Date().toISOString(),
      },
    ];

    mock.method(userRepository, "findByEmail", async (email) => {
      return usersStore.find((u) => u.email === email) || null;
    });

    mock.method(userRepository, "findById", async (userId) => {
      const user = usersStore.find((u) => u.user_id === userId);
      if (!user) return null;
      const { password_hash: _ignored, ...safeUser } = user;
      return safeUser;
    });

    mock.method(userRepository, "findBranchById", async (branchId) => {
      return branches.get(branchId) || null;
    });

    mock.method(userRepository, "findRoleById", async (roleId) => {
      return roles.get(roleId) || null;
    });

    mock.method(userRepository, "createUser", async (data) => {
      const id = nextUserId++;
      const role = roles.get(data.role_id);
      usersStore.push({
        user_id: id,
        branch_id: data.branch_id,
        role_id: data.role_id,
        role_name: role?.role_name || null,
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
      return filtered.map(({ password_hash: _ignored, ...u }) => ({
        ...u,
        branch_name: branches.get(u.branch_id)?.branch_name || null,
      }));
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
    apiLimiter.shutdown();
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("GET /api/health returns 200 with security headers", async () => {
    const raw = await fetch(`${baseUrl}/api/health`);
    const body = await raw.json();
    assert.equal(raw.status, 200);
    assert.equal(body.success, true);
    assert.equal(raw.headers.get("x-content-type-options"), "nosniff");
    assert.equal(raw.headers.get("x-frame-options"), "SAMEORIGIN");
  });

  it("returns 404 JSON for unknown routes and 400 JSON for malformed JSON", async () => {
    const notFound = await request("/api/does-not-exist");
    assert.equal(notFound.status, 404);
    assert.equal(notFound.body.success, false);

    const rawRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    });
    const rawBody = await rawRes.json();
    assert.equal(rawRes.status, 400);
    assert.equal(rawBody.success, false);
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
    assert.equal(pendingLogin.body.message, "Account is pending approval");

    loginLimiter.resetAll();
    const inactiveLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "inactive@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(inactiveLogin.status, 403);
    assert.equal(inactiveLogin.body.message, "Account is inactive");

    const normalizedLogin = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "  ADMIN@PHARMACY.LOCAL ",
        password: testPassword,
      }),
    });
    assert.equal(normalizedLogin.status, 200);
    assert.equal(normalizedLogin.body.data.user.role_name, "admin");
    assert.equal(normalizedLogin.body.data.user.password_hash, undefined);
  });

  it("GET /api/protected enforces authentication", async () => {
    const noToken = await request("/api/protected");
    assert.equal(noToken.status, 401);

    const badToken = await request("/api/protected", {
      headers: { Authorization: "Bearer invalid.jwt.token" },
    });
    assert.equal(badToken.status, 401);

    const ok = await request("/api/protected", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.roleName, "pharmacist");
  });

  it("GET /api/users enforces admin RBAC and status filtering", async () => {
    const unauth = await request("/api/users");
    assert.equal(unauth.status, 401);

    const forbidden = await request("/api/users", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(forbidden.status, 403);

    const invalidStatus = await request("/api/users?status=bogus", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(invalidStatus.status, 400);

    const allUsers = await request("/api/users", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(allUsers.status, 200);
    assert.equal(allUsers.body.count, 4);

    const pendingUsers = await request("/api/users?status=pending", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(pendingUsers.status, 200);
    assert.equal(pendingUsers.body.count, 1);
    assert.ok(pendingUsers.body.data.every((u) => u.account_status === "pending"));
  });

  it("POST /api/users validates input, prevents admin assignment, creates pending user, and blocks duplicates", async () => {
    const forbidden = await request("/api/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${pharmacistToken}` },
      body: JSON.stringify({
        branch_id: 1,
        role_id: 3,
        full_name: "Blocked",
        email: "new@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(forbidden.status, 403);

    const assignAdmin = await request("/api/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        branch_id: 1,
        role_id: 1,
        full_name: "Attempt Admin",
        email: "new@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(assignAdmin.status, 400);
    assert.equal(assignAdmin.body.message, "Admin role cannot be assigned");

    const inactiveBranch = await request("/api/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        branch_id: 2,
        role_id: 3,
        full_name: "Closed Branch User",
        email: "new@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(inactiveBranch.status, 400);

    const created = await request("/api/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        branch_id: 1,
        role_id: 3,
        full_name: "  API Created User  ",
        email: "  New.User@Pharmacy.Local ",
        password: testPassword,
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.account_status, "pending");
    assert.equal(created.body.data.email, "new.user@pharmacy.local");
    assert.equal(created.body.data.full_name, "API Created User");

    const duplicate = await request("/api/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        branch_id: 1,
        role_id: 3,
        full_name: "Duplicate User",
        email: "new.user@pharmacy.local",
        password: testPassword,
      }),
    });
    assert.equal(duplicate.status, 409);

    const weakPass = await request("/api/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        branch_id: 1,
        role_id: 3,
        full_name: "Weak Pass User",
        email: "weak@pharmacy.local",
        password: "password123",
      }),
    });
    assert.equal(weakPass.status, 400);
    assert.equal(weakPass.body.message, "Validation failed");
  });

  it("POST /api/auth/login enforces IP rate limiting after 5 attempts", async () => {
    // beforeEach already consumed 2 login attempts (admin + pharm)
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
    assert.equal(
      throttled.body.message,
      "Too many login attempts from this IP. Please try again after 1 minute.",
    );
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
    assert.equal(
      locked.body.message,
      "Too many failed login attempts. Account is temporarily locked. Please try again later.",
    );
  });
});
