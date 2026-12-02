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
const productRepository = require("../../src/features/products/product.repository");
const supplierRepository = require("../../src/features/suppliers/supplier.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const saleRepository = require("../../src/features/sales/sale.repository");
const reportRepository = require("../../src/features/reports/report.repository");
const transferRepository = require("../../src/features/transfers/transfer.repository");
const recommendationRepository = require("../../src/features/recommendations/recommendation.repository");
const notificationRepository = require("../../src/features/notifications/notification.repository");
const {
  loginLimiter,
  registerLimiter,
  passwordLimiter,
  setupLimiter,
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
  const prevSetupSecret = process.env.ADMIN_SETUP_SECRET;
  const testSetupSecret = "PostmanSetupSecret123!";
  process.env.ADMIN_SETUP_SECRET = testSetupSecret;

  let nextUserId = 1;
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

  const usersStore = [];

  const categoriesStore = [];
  const medicinesStore = [];
  const batchesStore = [];
  const suppliersStore = [];
  const inventoryStore = [];
  const movementsStore = [];
  const purchasesStore = [];
  const purchaseItemsStore = [];
  const transfersStore = [];
  const transferItemsStore = [];
  const recommendationsStore = [];
  const notificationsStore = [];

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

  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async () => [[]],
  };

  mock.method(auditLogger, "logAudit", async () => {});
  mock.method(pool, "query", async () => [[{ ok: 1 }]]);
  mock.method(pool, "getConnection", async () => mockConn);
  mock.method(branchRepository, "pingDatabase", async () => true);

  // Users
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
  mock.method(userRepository, "countAdmins", async () =>
    usersStore.filter((u) => u.role_id === 1).length,
  );
  mock.method(userRepository, "lockAdminRoleForSetup", async () =>
    rolesStore.find((r) => r.role_name === "admin") || null,
  );
  mock.method(userRepository, "countAdminsTx", async (conn, roleId) =>
    usersStore.filter((u) => u.role_id === roleId).length,
  );
  mock.method(userRepository, "createActiveAdminTx", async (conn, data) => {
    const id = nextUserId++;
    usersStore.push({
      user_id: id,
      branch_id: data.branch_id ?? null,
      role_id: data.role_id,
      full_name: data.full_name,
      email: data.email,
      password_hash: data.password_hash,
      account_status: "active",
      created_at: new Date().toISOString(),
    });
    return id;
  });

  // Branches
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

  // Roles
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

  // Products
  mock.method(productRepository, "findCategoryByName", async (name) =>
    categoriesStore.find((c) => c.category_name === name) || null,
  );
  mock.method(productRepository, "createCategory", async (data) => {
    const id = categoriesStore.length + 1;
    categoriesStore.push({ category_id: id, ...data });
    return id;
  });
  mock.method(productRepository, "findCategoryById", async (id) =>
    categoriesStore.find((c) => c.category_id === id) || null,
  );
  mock.method(productRepository, "findAllCategories", async () => categoriesStore);
  mock.method(productRepository, "findMedicineByBarcode", async (barcode) =>
    medicinesStore.find((m) => m.barcode === barcode) || null,
  );
  mock.method(productRepository, "createMedicine", async (data) => {
    const id = medicinesStore.length + 1;
    medicinesStore.push({ medicine_id: id, is_active: 1, minimum_stock: 0, ...data });
    return id;
  });
  mock.method(productRepository, "findMedicineById", async (id) =>
    medicinesStore.find((m) => m.medicine_id === id) || null,
  );
  mock.method(productRepository, "findAllMedicines", async () => medicinesStore);
  mock.method(productRepository, "findAllBatches", async () => batchesStore);
  mock.method(productRepository, "findBatchById", async (id) =>
    batchesStore.find((b) => b.batch_id === id) || null,
  );

  // Suppliers
  mock.method(supplierRepository, "createSupplier", async (data) => {
    const id = suppliersStore.length + 1;
    suppliersStore.push({ supplier_id: id, is_active: 1, ...data });
    return id;
  });
  mock.method(supplierRepository, "findById", async (id) =>
    suppliersStore.find((s) => s.supplier_id === id) || null,
  );
  mock.method(supplierRepository, "findAll", async () => suppliersStore);
  mock.method(supplierRepository, "updateSupplier", async (id, fields) => {
    const s = suppliersStore.find((x) => x.supplier_id === id);
    if (s) Object.assign(s, fields);
    return s ? 1 : 0;
  });

  // Inventory
  mock.method(inventoryRepository, "findInventory", async ({ branchId = null } = {}) =>
    inventoryStore
      .filter((i) => !branchId || i.branch_id === branchId)
      .map((i) => {
        const b = batchesStore.find((x) => x.batch_id === i.batch_id);
        const m = medicinesStore.find((x) => x.medicine_id === b.medicine_id);
        const br = branchesStore.find((x) => x.branch_id === i.branch_id);
        return {
          ...i,
          branch_name: br?.branch_name || null,
          batch_number: b.batch_number,
          expiry_date: b.expiry_date,
          purchase_price: b.purchase_price,
          selling_price: b.selling_price,
          medicine_id: m.medicine_id,
          medicine_name: m.medicine_name,
          unit: m.unit || "box",
          minimum_stock: m.minimum_stock,
          available_quantity: i.quantity - i.reserved_quantity,
          is_expired: 0,
        };
      }),
  );
  mock.method(inventoryRepository, "lockInventoryRow", async (conn, branchId, batchId) =>
    inventoryStore.find((i) => i.branch_id === branchId && i.batch_id === batchId) || null,
  );
  mock.method(inventoryRepository, "upsertInventoryDelta", async (conn, branchId, batchId, delta) => {
    let row = inventoryStore.find((i) => i.branch_id === branchId && i.batch_id === batchId);
    if (!row) {
      row = {
        inventory_id: inventoryStore.length + 1,
        branch_id: branchId,
        batch_id: batchId,
        quantity: 0,
        reserved_quantity: 0,
      };
      inventoryStore.push(row);
    }
    row.quantity += delta;
  });
  mock.method(inventoryRepository, "insertStockMovement", async (conn, data) => {
    const id = movementsStore.length + 1;
    movementsStore.push({ movement_id: id, ...data, created_at: new Date().toISOString() });
    return id;
  });
  mock.method(inventoryRepository, "findMovements", async ({ branchId = null } = {}) =>
    movementsStore.filter((m) => !branchId || m.branch_id === branchId),
  );

  // Purchases
  mock.method(purchaseRepository, "createPurchase", async (conn, data) => {
    const id = purchasesStore.length + 1;
    purchasesStore.push({ purchase_id: id, status: "pending", ...data });
    return id;
  });
  mock.method(purchaseRepository, "createPurchaseItem", async (conn, data) => {
    const id = purchaseItemsStore.length + 1;
    purchaseItemsStore.push({ purchase_item_id: id, received_quantity: 0, ...data });
    return id;
  });
  mock.method(purchaseRepository, "findById", async (id) =>
    purchasesStore.find((p) => p.purchase_id === id) || null,
  );
  mock.method(purchaseRepository, "findItemsByPurchaseId", async (id) =>
    purchaseItemsStore.filter((i) => i.purchase_id === id),
  );
  mock.method(purchaseRepository, "lockPurchaseForUpdate", async (conn, id) =>
    purchasesStore.find((p) => p.purchase_id === id) || null,
  );
  mock.method(purchaseRepository, "lockPurchaseItemsForUpdate", async (conn, id) =>
    purchaseItemsStore.filter((i) => i.purchase_id === id),
  );
  mock.method(purchaseRepository, "updatePurchaseApproval", async (conn, id, status, by) => {
    const p = purchasesStore.find((x) => x.purchase_id === id);
    if (p) {
      p.status = status;
      p.approved_by = by;
    }
  });
  mock.method(purchaseRepository, "updatePurchaseStatus", async (conn, id, status) => {
    const p = purchasesStore.find((x) => x.purchase_id === id);
    if (p) p.status = status;
  });
  mock.method(purchaseRepository, "incrementPurchaseItemReceived", async (conn, itemId, delta) => {
    const item = purchaseItemsStore.find((i) => i.purchase_item_id === itemId);
    if (item) item.received_quantity += delta;
  });
  mock.method(purchaseRepository, "findOrCreateBatchTx", async (conn, data) => {
    let b = batchesStore.find(
      (x) => x.medicine_id === data.medicine_id && x.batch_number === data.batch_number,
    );
    if (!b) {
      b = { batch_id: batchesStore.length + 1, is_expired: 0, ...data };
      batchesStore.push(b);
    }
    return b.batch_id;
  });

  // Sales
  mock.method(saleRepository, "lockFefoBatchesForMedicine", async (conn, branchId, medId) =>
    inventoryStore
      .filter((i) => i.branch_id === branchId && i.quantity - i.reserved_quantity > 0)
      .map((i) => {
        const b = batchesStore.find((x) => x.batch_id === i.batch_id);
        return {
          ...i,
          medicine_id: b.medicine_id,
          batch_number: b.batch_number,
          expiry_date: b.expiry_date,
          selling_price: b.selling_price,
          available_quantity: i.quantity - i.reserved_quantity,
        };
      })
      .filter((x) => x.medicine_id === medId),
  );
  mock.method(saleRepository, "deductInventoryQuantity", async (conn, invId, qty) => {
    const row = inventoryStore.find((i) => i.inventory_id === invId);
    if (row) row.quantity -= qty;
  });
  mock.method(saleRepository, "findSales", async () =>
    movementsStore
      .filter((m) => m.movement_type === "sale" || m.movement_type === "return")
      .map((m) => {
        const b = batchesStore.find((x) => x.batch_id === m.batch_id);
        const sp = Number(b?.selling_price || 0);
        return {
          ...m,
          selling_price: sp,
          line_total: Number((m.quantity * sp).toFixed(2)),
        };
      }),
  );
  mock.method(saleRepository, "createSaleInvoice", async () => 1);
  mock.method(saleRepository, "createSaleItem", async () => 1);
  mock.method(saleRepository, "updateSaleInvoiceTotal", async () => {});

  // Transfers
  mock.method(transferRepository, "lockSourceInventoryForTransfer", async (conn, branchId, batchId) => {
    const row = inventoryStore.find((i) => i.branch_id === branchId && i.batch_id === batchId);
    const batch = batchesStore.find((b) => b.batch_id === batchId);
    if (!row || !batch) return null;
    return {
      ...row,
      available_quantity: row.quantity - row.reserved_quantity,
      batch_number: batch.batch_number,
      is_expired: 0,
    };
  });
  mock.method(transferRepository, "createTransfer", async (conn, data) => {
    const id = transfersStore.length + 1;
    transfersStore.push({ transfer_id: id, status: "pending", ...data });
    return id;
  });
  mock.method(transferRepository, "createTransferItem", async (conn, data) => {
    const id = transferItemsStore.length + 1;
    transferItemsStore.push({ transfer_item_id: id, ...data });
    return id;
  });
  mock.method(transferRepository, "reserveInventoryTx", async (conn, branchId, batchId, qty) => {
    const row = inventoryStore.find((i) => i.branch_id === branchId && i.batch_id === batchId);
    if (row) row.reserved_quantity += qty;
  });
  mock.method(transferRepository, "releaseReservedInventoryTx", async (conn, branchId, batchId, qty) => {
    const row = inventoryStore.find((i) => i.branch_id === branchId && i.batch_id === batchId);
    if (row) row.reserved_quantity = Math.max(0, row.reserved_quantity - qty);
  });
  mock.method(transferRepository, "dispatchInventoryTx", async (conn, branchId, batchId, qty) => {
    const row = inventoryStore.find((i) => i.branch_id === branchId && i.batch_id === batchId);
    if (row) {
      row.quantity -= qty;
      row.reserved_quantity -= qty;
    }
  });
  mock.method(transferRepository, "lockTransferForUpdate", async (conn, id) =>
    transfersStore.find((t) => t.transfer_id === id) || null,
  );
  mock.method(transferRepository, "lockTransferItemsForUpdate", async (conn, id) =>
    transferItemsStore.filter((i) => i.transfer_id === id),
  );
  mock.method(transferRepository, "updateTransferApproval", async (conn, id, status, by) => {
    const t = transfersStore.find((x) => x.transfer_id === id);
    if (t) {
      t.status = status;
      t.approved_by = by;
    }
  });
  mock.method(transferRepository, "updateTransferStatus", async (conn, id, status) => {
    const t = transfersStore.find((x) => x.transfer_id === id);
    if (t) t.status = status;
  });
  mock.method(transferRepository, "findById", async (id) =>
    transfersStore.find((t) => t.transfer_id === id) || null,
  );
  mock.method(transferRepository, "findItemsByTransferId", async (id) =>
    transferItemsStore.filter((i) => i.transfer_id === id),
  );
  mock.method(transferRepository, "findAll", async () => transfersStore);

  // Recommendations & Notifications
  mock.method(recommendationRepository, "createRecommendation", async (data) => {
    const id = recommendationsStore.length + 1;
    recommendationsStore.push({ recommendation_id: id, status: "pending", ...data });
    return id;
  });
  mock.method(recommendationRepository, "findById", async (id) =>
    recommendationsStore.find((r) => r.recommendation_id === id) || null,
  );
  mock.method(recommendationRepository, "findAll", async () => recommendationsStore);
  mock.method(recommendationRepository, "lockForUpdate", async (conn, id) =>
    recommendationsStore.find((r) => r.recommendation_id === id) || null,
  );
  mock.method(recommendationRepository, "markExecuted", async (conn, id, info) => {
    const r = recommendationsStore.find((x) => x.recommendation_id === id);
    if (r) {
      r.status = "executed";
      r.reviewed_by = info.reviewedBy;
      r.executed_entity_type = info.entityType;
      r.executed_entity_id = info.entityId;
    }
  });
  mock.method(notificationRepository, "createNotification", async (data) => {
    const id = notificationsStore.length + 1;
    notificationsStore.push({ notification_id: id, is_read: 0, ...data });
    return id;
  });
  mock.method(notificationRepository, "findForUser", async () => notificationsStore);
  mock.method(notificationRepository, "findById", async (id) =>
    notificationsStore.find((n) => n.notification_id === id) || null,
  );
  mock.method(notificationRepository, "markRead", async (id) => {
    const n = notificationsStore.find((x) => x.notification_id === id);
    if (n) n.is_read = 1;
    return n ? 1 : 0;
  });
  mock.method(notificationRepository, "markAllRead", async () => {
    notificationsStore.forEach((n) => {
      n.is_read = 1;
    });
    return notificationsStore.length;
  });

  // Reports
  mock.method(reportRepository, "getDashboardStats", async () => ({
    tracked_medicines: medicinesStore.length,
    total_units: inventoryStore.reduce((s, i) => s + i.quantity, 0),
  }));
  mock.method(reportRepository, "getLowStockReport", async () => []);
  mock.method(reportRepository, "getSurplusStockReport", async () => []);
  mock.method(reportRepository, "getExpiringBatchesReport", async () => []);
  mock.method(reportRepository, "getSalesSummaryReport", async () => []);
  mock.method(reportRepository, "getAuditLogs", async () => []);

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
          envVar: [
            { key: "baseUrl", value: baseUrl },
            { key: "setupSecret", value: testSetupSecret },
          ],
          reporters: ["cli"],
        })
        .on("beforeItem", (err, args) => {
          if (err) return;
          const itemName = args?.item?.name || "";
          if (itemName === "Failed Attempt 1 (401)") {
            insideRateLimitFolder = true;
            apiLimiter.resetAll();
            loginLimiter.resetAll();
            bruteForce.resetAll();
          } else if (!insideRateLimitFolder) {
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
    if (prevSetupSecret === undefined) delete process.env.ADMIN_SETUP_SECRET;
    else process.env.ADMIN_SETUP_SECRET = prevSetupSecret;
    mock.restoreAll();
    loginLimiter.shutdown();
    registerLimiter.shutdown();
    passwordLimiter.shutdown();
    setupLimiter.shutdown();
    apiLimiter.shutdown();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
