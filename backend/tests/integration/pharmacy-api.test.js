const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");

const app = require("../../src/app");
const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const userRepository = require("../../src/features/users/user.repository");
const productRepository = require("../../src/features/products/product.repository");
const supplierRepository = require("../../src/features/suppliers/supplier.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const saleRepository = require("../../src/features/sales/sale.repository");
const reportRepository = require("../../src/features/reports/report.repository");
const {
  loginLimiter,
  apiLimiter,
} = require("../../src/shared/middleware/rate-limit.middleware");
const bruteForce = require("../../src/shared/middleware/brute-force.middleware");

describe("Pharmacy Operations Integration Tests (Products, Suppliers, Inventory, Purchases, Sales, Reports)", () => {
  let server;
  let baseUrl;
  let adminToken;
  let pharmacistToken;
  let inventoryStaffToken;
  let passwordHash;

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
    passwordHash = await bcrypt.hash("TestPassword123!", 4);
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    mock.restoreAll();
    loginLimiter.resetAll();
    apiLimiter.resetAll();
    bruteForce.resetAll();

    const users = [
      {
        user_id: 1,
        branch_id: 1,
        branch_is_active: 1,
        role_id: 1,
        role_name: "admin",
        full_name: "Admin",
        email: "admin@pharmacy.local",
        password_hash: passwordHash,
        account_status: "active",
      },
      {
        user_id: 2,
        branch_id: 1,
        branch_is_active: 1,
        role_id: 3,
        role_name: "pharmacist",
        full_name: "Pharmacist",
        email: "pharm@pharmacy.local",
        password_hash: passwordHash,
        account_status: "active",
      },
      {
        user_id: 3,
        branch_id: 1,
        branch_is_active: 1,
        role_id: 4,
        role_name: "inventory_staff",
        full_name: "Inventory Staff",
        email: "inv@pharmacy.local",
        password_hash: passwordHash,
        account_status: "active",
      },
    ];

    const categories = [];
    const medicines = [];
    const batches = [];
    const suppliers = [];
    const inventory = [];
    const movements = [];
    const purchases = [];
    const purchaseItems = [];

    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      execute: async (sql, params = []) => {
        if (typeof sql === "string" && sql.includes("FROM stock_movements")) {
          const [branchId, batchId] = params;
          const soldQty = movements
            .filter((m) => m.branch_id === branchId && m.batch_id === batchId && m.movement_type === "sale")
            .reduce((s, m) => s + m.quantity, 0);
          const returnedQty = movements
            .filter((m) => m.branch_id === branchId && m.batch_id === batchId && m.movement_type === "return")
            .reduce((s, m) => s + m.quantity, 0);
          return [[{ sold_qty: soldQty, returned_qty: returnedQty }]];
        }
        return [[]];
      },
    };

    mock.method(pool, "getConnection", async () => mockConn);
    mock.method(auditLogger, "logAudit", async () => {});

    mock.method(userRepository, "findByEmail", async (email) =>
      users.find((u) => u.email === email) || null,
    );
    mock.method(userRepository, "findById", async (id) => {
      const u = users.find((x) => x.user_id === id);
      if (!u) return null;
      const { password_hash: _ignored, ...safe } = u;
      return safe;
    });
    mock.method(userRepository, "findBranchById", async (id) =>
      id === 1 ? { branch_id: 1, branch_name: "Main", is_active: 1 } : null,
    );

    // Products mocks
    mock.method(productRepository, "findCategoryByName", async (name) =>
      categories.find((c) => c.category_name === name) || null,
    );
    mock.method(productRepository, "createCategory", async (data) => {
      const id = categories.length + 1;
      categories.push({ category_id: id, ...data });
      return id;
    });
    mock.method(productRepository, "findCategoryById", async (id) =>
      categories.find((c) => c.category_id === id) || null,
    );
    mock.method(productRepository, "findAllCategories", async () => categories);

    mock.method(productRepository, "findMedicineByBarcode", async (barcode) =>
      medicines.find((m) => m.barcode === barcode) || null,
    );
    mock.method(productRepository, "findUomByBarcode", async () => null);
    mock.method(productRepository, "createMedicine", async (data) => {
      const id = medicines.length + 1;
      medicines.push({ medicine_id: id, is_active: 1, minimum_stock: 5, ...data });
      return id;
    });
    mock.method(productRepository, "findMedicineById", async (id) =>
      medicines.find((m) => m.medicine_id === id) || null,
    );
    mock.method(productRepository, "findAllMedicines", async () => medicines);
    mock.method(productRepository, "countMedicines", async () => medicines.length);
    mock.method(productRepository, "findAllBatches", async () => batches);
    mock.method(productRepository, "findBatchById", async (id) =>
      batches.find((b) => b.batch_id === id) || null,
    );

    // Suppliers mocks
    mock.method(supplierRepository, "createSupplier", async (data) => {
      const id = suppliers.length + 1;
      suppliers.push({ supplier_id: id, is_active: 1, ...data });
      return id;
    });
    mock.method(supplierRepository, "findById", async (id) =>
      suppliers.find((s) => s.supplier_id === id) || null,
    );
    mock.method(supplierRepository, "findAll", async () => suppliers);

    // Inventory mocks
    mock.method(inventoryRepository, "findInventory", async () =>
      inventory.map((i) => {
        const b = batches.find((x) => x.batch_id === i.batch_id);
        const m = medicines.find((x) => x.medicine_id === b.medicine_id);
        return {
          ...i,
          branch_name: "Main",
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
      inventory.find((i) => i.branch_id === branchId && i.batch_id === batchId) || null,
    );
    mock.method(inventoryRepository, "upsertInventoryDelta", async (conn, branchId, batchId, delta) => {
      let row = inventory.find((i) => i.branch_id === branchId && i.batch_id === batchId);
      if (!row) {
        row = { inventory_id: inventory.length + 1, branch_id: branchId, batch_id: batchId, quantity: 0, reserved_quantity: 0 };
        inventory.push(row);
      }
      row.quantity += delta;
    });
    mock.method(inventoryRepository, "insertStockMovement", async (conn, data) => {
      const id = movements.length + 1;
      movements.push({ movement_id: id, ...data, created_at: new Date().toISOString() });
      return id;
    });
    mock.method(inventoryRepository, "findMovements", async () => movements);

    // Purchases mocks
    mock.method(purchaseRepository, "createPurchase", async (conn, data) => {
      const id = purchases.length + 1;
      purchases.push({ purchase_id: id, status: "pending", ...data });
      return id;
    });
    mock.method(purchaseRepository, "createPurchaseItem", async (conn, data) => {
      const id = purchaseItems.length + 1;
      purchaseItems.push({ purchase_item_id: id, received_quantity: 0, ...data });
      return id;
    });
    mock.method(purchaseRepository, "findById", async (id) =>
      purchases.find((p) => p.purchase_id === id) || null,
    );
    mock.method(purchaseRepository, "findItemsByPurchaseId", async (id) =>
      purchaseItems.filter((i) => i.purchase_id === id),
    );
    mock.method(purchaseRepository, "lockPurchaseForUpdate", async (conn, id) =>
      purchases.find((p) => p.purchase_id === id) || null,
    );
    mock.method(purchaseRepository, "lockPurchaseItemsForUpdate", async (conn, id) =>
      purchaseItems.filter((i) => i.purchase_id === id),
    );
    mock.method(purchaseRepository, "updatePurchaseApproval", async (conn, id, status, by) => {
      const p = purchases.find((x) => x.purchase_id === id);
      if (p) {
        p.status = status;
        p.approved_by = by;
      }
    });
    mock.method(purchaseRepository, "updatePurchaseStatus", async (conn, id, status) => {
      const p = purchases.find((x) => x.purchase_id === id);
      if (p) p.status = status;
    });
    mock.method(purchaseRepository, "incrementPurchaseItemReceived", async (conn, itemId, delta) => {
      const item = purchaseItems.find((i) => i.purchase_item_id === itemId);
      if (item) item.received_quantity += delta;
    });
    mock.method(purchaseRepository, "findOrCreateBatchTx", async (conn, data) => {
      let b = batches.find(
        (x) => x.medicine_id === data.medicine_id && x.batch_number === data.batch_number,
      );
      if (!b) {
        b = { batch_id: batches.length + 1, is_expired: 0, ...data };
        batches.push(b);
      }
      return b.batch_id;
    });

    // Sales mocks
    mock.method(saleRepository, "lockFefoBatchesForMedicine", async (conn, branchId, medId) =>
      inventory
        .filter((i) => i.branch_id === branchId && i.quantity - i.reserved_quantity > 0)
        .map((i) => {
          const b = batches.find((x) => x.batch_id === i.batch_id);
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
      const row = inventory.find((i) => i.inventory_id === invId);
      if (row) row.quantity -= qty;
    });
    mock.method(saleRepository, "findSales", async () =>
      movements.filter((m) => m.movement_type === "sale" || m.movement_type === "return"),
    );
    mock.method(saleRepository, "createSaleInvoice", async () => 1);
    mock.method(saleRepository, "createSaleItem", async () => 1);
    mock.method(saleRepository, "updateSaleInvoiceTotal", async () => {});

    // Reports mocks
    mock.method(reportRepository, "getDashboardStats", async () => ({
      tracked_medicines: medicines.length,
      total_units: inventory.reduce((s, i) => s + i.quantity, 0),
    }));
    mock.method(reportRepository, "getLowStockReport", async () => []);
    mock.method(reportRepository, "getSurplusStockReport", async () => []);
    mock.method(reportRepository, "getExpiringBatchesReport", async () => []);
    mock.method(reportRepository, "getSalesSummaryReport", async () => []);
    mock.method(reportRepository, "getAuditLogs", async () => []);

    const loginAs = async (email) => {
      const r = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password: "TestPassword123!" }),
      });
      return r.body.data.token;
    };

    adminToken = await loginAs("admin@pharmacy.local");
    pharmacistToken = await loginAs("pharm@pharmacy.local");
    inventoryStaffToken = await loginAs("inv@pharmacy.local");
  });

  after(async () => {
    mock.restoreAll();
    loginLimiter.shutdown();
    apiLimiter.shutdown();
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("executes connected end-to-end workflow: Product -> Supplier -> Purchase -> Receive -> Inventory -> Sale -> Return -> Reports", async () => {
    const catRes = await request("/api/products/categories", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ category_name: "Antibiotics" }),
    });
    assert.equal(catRes.status, 201);

    const medRes = await request("/api/products/medicines", {
      method: "POST",
      headers: { Authorization: `Bearer ${inventoryStaffToken}` },
      body: JSON.stringify({
        category_id: catRes.body.data.category_id,
        medicine_name: "Amoxicillin 500mg",
        barcode: "BAR-1001",
        unit: "box",
        minimum_stock: 5,
      }),
    });
    assert.equal(medRes.status, 201);

    const supRes = await request("/api/suppliers", {
      method: "POST",
      headers: { Authorization: `Bearer ${inventoryStaffToken}` },
      body: JSON.stringify({ supplier_name: "Nile Pharma", email: "orders@nile.local" }),
    });
    assert.equal(supRes.status, 201);

    // Create Purchase Order
    const poRes = await request("/api/purchases", {
      method: "POST",
      headers: { Authorization: `Bearer ${inventoryStaffToken}` },
      body: JSON.stringify({
        branch_id: 1,
        supplier_id: supRes.body.data.supplier_id,
        items: [{ medicine_id: medRes.body.data.medicine_id, quantity: 20, unit_cost: 50 }],
      }),
    });
    assert.equal(poRes.status, 201);
    assert.equal(poRes.body.data.total_amount, 1000);
    assert.equal(poRes.body.data.status, "pending");

    // Pharmacist cannot approve purchase (RBAC)
    const pharmApprove = await request(`/api/purchases/${poRes.body.data.purchase_id}/approve`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(pharmApprove.status, 403);

    // Admin approves purchase
    const adminApprove = await request(`/api/purchases/${poRes.body.data.purchase_id}/approve`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminApprove.status, 200);
    assert.equal(adminApprove.body.data.status, "approved");

    // Receive stock into batch + inventory
    const receiveRes = await request(`/api/purchases/${poRes.body.data.purchase_id}/receive`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${inventoryStaffToken}` },
      body: JSON.stringify({
        items: [
          {
            purchase_item_id: poRes.body.data.items[0].purchase_item_id,
            received_quantity: 20,
            batch_number: "AMX-2028",
            expiry_date: "2028-12-31",
            selling_price: 75,
          },
        ],
      }),
    });
    assert.equal(receiveRes.status, 200);
    assert.equal(receiveRes.body.data.status, "received");

    // Verify Inventory updated
    const invRes = await request("/api/inventory", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(invRes.status, 200);
    assert.equal(invRes.body.data[0].quantity, 20);
    const createdBatchId = invRes.body.data[0].batch_id;

    // Branch isolation: non-admin cannot query branch 2
    const crossBranch = await request("/api/inventory?branch_id=2", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(crossBranch.status, 403);

    // Adjust inventory (-2)
    const adjRes = await request("/api/inventory/adjust", {
      method: "POST",
      headers: { Authorization: `Bearer ${inventoryStaffToken}` },
      body: JSON.stringify({ branch_id: 1, batch_id: createdBatchId, delta: -2, reason: "Damaged box" }),
    });
    assert.equal(adjRes.status, 200);
    assert.equal(adjRes.body.data.new_quantity, 18);

    // Record FEFO Sale (5 units @ 75 = 375)
    const saleRes = await request("/api/sales", {
      method: "POST",
      headers: { Authorization: `Bearer ${pharmacistToken}` },
      body: JSON.stringify({
        items: [{ medicine_id: medRes.body.data.medicine_id, quantity: 5 }],
      }),
    });
    assert.equal(saleRes.status, 201);
    assert.equal(saleRes.body.data.total_amount, 375);

    // Record Return (+1 unit)
    const retRes = await request("/api/sales/return", {
      method: "POST",
      headers: { Authorization: `Bearer ${pharmacistToken}` },
      body: JSON.stringify({ batch_id: createdBatchId, quantity: 1 }),
    });
    assert.equal(retRes.status, 201);

    // Dashboard Report reflects remaining 14 units (20 - 2 - 5 + 1)
    const dashRes = await request("/api/reports/dashboard", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.total_units, 14);

    // Audit logs endpoint restricted to admin
    const auditForbidden = await request("/api/reports/audit-logs", {
      headers: { Authorization: `Bearer ${pharmacistToken}` },
    });
    assert.equal(auditForbidden.status, 403);

    // Invalid X-Agent-Api-Key rejected with 401
    const badAgent = await request("/api/reports/low-stock", {
      headers: { "X-Agent-Api-Key": "invalid-key" },
    });
    assert.equal(badAgent.status, 401);

    // Valid X-Agent-Api-Key allows read-only report access but is rejected on write routes
    const prevAgentKey = process.env.AI_AGENT_API_KEY;
    process.env.AI_AGENT_API_KEY = "TestAgentSecretKey123!";
    try {
      const okAgentRead = await request("/api/reports/low-stock", {
        headers: { "X-Agent-Api-Key": "TestAgentSecretKey123!" },
      });
      assert.equal(okAgentRead.status, 200);

      const blockedAgentWrite = await request("/api/sales", {
        method: "POST",
        headers: { "X-Agent-Api-Key": "TestAgentSecretKey123!" },
        body: JSON.stringify({
          items: [{ medicine_id: medRes.body.data.medicine_id, quantity: 1 }],
        }),
      });
      assert.equal(blockedAgentWrite.status, 401);
    } finally {
      if (prevAgentKey === undefined) delete process.env.AI_AGENT_API_KEY;
      else process.env.AI_AGENT_API_KEY = prevAgentKey;
    }
  });
});
