const path = require("path");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");
const newman = require("newman");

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
  apiLimiter,
} = require("../../src/shared/middleware/rate-limit.middleware");
const bruteForce = require("../../src/shared/middleware/brute-force.middleware");

const COLLECTION_PATH = path.resolve(
  __dirname,
  "../../../docs/postman/AI-Pharmacy-Inventory.postman_collection.json",
);
const ENVIRONMENT_PATH = path.resolve(
  __dirname,
  "../../../docs/postman/AI-Pharmacy-Inventory.postman_environment.json",
);

const run = async () => {
  const adminPasswordHash = await bcrypt.hash("AdminPass123!", 4);
  let nextUserId = 100;
  let nextBranchId = 10;
  let nextRoleId = 10;

  const rolesStore = [
    { role_id: 1, role_name: "admin", description: "System Administrator" },
    { role_id: 2, role_name: "manager", description: "Branch Manager" },
    { role_id: 3, role_name: "pharmacist", description: "Pharmacist" },
    { role_id: 4, role_name: "inventory_staff", description: "Inventory Staff" },
  ];

  const branchesStore = [
    {
      branch_id: 1,
      branch_name: "Main Branch",
      branch_code: "MAIN-001",
      address: "Cairo",
      phone: "01000000000",
      is_active: 1,
      created_at: new Date().toISOString(),
    },
  ];

  const usersStore = [
    {
      user_id: 1,
      branch_id: 1,
      role_id: 1,
      full_name: "System Admin",
      email: "admin@pharmacy.local",
      password_hash: adminPasswordHash,
      account_status: "active",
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
    if (!includeHash) delete result.password_hash;
    return result;
  };

  mock.method(auditLogger, "logAudit", async () => {});
  mock.method(pool, "query", async () => [[{ ok: 1 }]]);
  mock.method(branchRepository, "pingDatabase", async () => true);

  mock.method(userRepository, "findByEmail", async (email) => {
    const user = usersStore.find((u) => u.email === email);
    return user ? enrichUser(user, true) : null;
  });
  mock.method(userRepository, "findById", async (id) => {
    const user = usersStore.find((u) => u.user_id === id);
    return user ? enrichUser(user, false) : null;
  });
  mock.method(userRepository, "findByIdWithPassword", async (id) => {
    const user = usersStore.find((u) => u.user_id === id);
    return user ? enrichUser(user, true) : null;
  });
  mock.method(userRepository, "findBranchById", async (id) =>
    branchesStore.find((b) => b.branch_id === id) || null,
  );
  mock.method(userRepository, "findRoleById", async (id) =>
    rolesStore.find((r) => r.role_id === id) || null,
  );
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
    const list = status
      ? usersStore.filter((u) => u.account_status === status)
      : usersStore;
    return list.map((u) => enrichUser(u, false));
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
    return b
      ? {
          ...b,
          user_count: usersStore.filter((u) => u.branch_id === b.branch_id).length,
        }
      : null;
  });
  mock.method(branchRepository, "findByCode", async (code) =>
    branchesStore.find((b) => b.branch_code === code) || null,
  );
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
    return r
      ? {
          ...r,
          user_count: usersStore.filter((u) => u.role_id === r.role_id).length,
        }
      : null;
  });
  mock.method(roleRepository, "findByName", async (name) =>
    rolesStore.find((r) => r.role_name === name) || null,
  );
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

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let insideRateLimitFolder = false;

  try {
    const summary = await new Promise((resolve, reject) => {
      newman
        .run({
          collection: COLLECTION_PATH,
          environment: ENVIRONMENT_PATH,
          envVar: [{ key: "baseUrl", value: baseUrl }],
          reporters: ["cli"],
        })
        .on("beforeItem", (err, args) => {
          if (err) return;
          const itemName = args?.item?.name || "";
          if (itemName === "Failed Attempt 1 (401)") {
            insideRateLimitFolder = true;
            loginLimiter.resetAll();
            bruteForce.resetAll();
          } else if (!insideRateLimitFolder) {
            // Reset loginLimiter outside Folder 09 so functional suites can exercise multiple logins
            loginLimiter.resetAll();
            bruteForce.resetAll();
          }
        })
        .on("done", (err, result) => {
          if (err) return reject(err);
          resolve(result);
        });
    });

    const failures = summary.run.failures || [];
    if (failures.length > 0) {
      console.error(`Postman suite failed with ${failures.length} failure(s).`);
      process.exitCode = 1;
    } else {
      console.log(
        `Postman suite passed: ${summary.run.stats.requests.total} requests, ${summary.run.stats.assertions.total} assertions, 0 failures.`,
      );
    }
  } finally {
    mock.restoreAll();
    loginLimiter.shutdown();
    registerLimiter.shutdown();
    passwordLimiter.shutdown();
    apiLimiter.shutdown();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
