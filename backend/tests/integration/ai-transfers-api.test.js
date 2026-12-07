const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const bcrypt = require("bcryptjs");

const app = require("../../src/app");
const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const userRepository = require("../../src/features/users/user.repository");
const productRepository = require("../../src/features/products/product.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const saleRepository = require("../../src/features/sales/sale.repository");
const transferRepository = require("../../src/features/transfers/transfer.repository");
const recommendationRepository = require("../../src/features/recommendations/recommendation.repository");
const notificationRepository = require("../../src/features/notifications/notification.repository");
const reportRepository = require("../../src/features/reports/report.repository");
const {
  loginLimiter,
  apiLimiter,
} = require("../../src/shared/middleware/rate-limit.middleware");
const bruteForce = require("../../src/shared/middleware/brute-force.middleware");

describe("Transfers, AI Recommendations, Notifications & Chatbot Integration Tests", () => {
  let server;
  let baseUrl;
  let adminToken;
  let branch2ManagerToken;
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
        branch_id: 2,
        branch_is_active: 1,
        role_id: 2,
        role_name: "manager",
        full_name: "Branch 2 Manager",
        email: "mgr2@pharmacy.local",
        password_hash: passwordHash,
        account_status: "active",
      },
    ];

    const branches = [
      { branch_id: 1, branch_name: "Main Branch", is_active: 1 },
      { branch_id: 2, branch_name: "Alex Branch", is_active: 1 },
    ];

    const batches = [
      {
        batch_id: 10,
        medicine_id: 1,
        batch_number: "AMX-01",
        expiry_date: "2028-12-31",
        selling_price: 50,
      },
    ];

    const inventory = [
      {
        inventory_id: 1,
        branch_id: 1,
        batch_id: 10,
        quantity: 40,
        reserved_quantity: 0,
      },
    ];

    const transfers = [];
    const transferItems = [];
    const movements = [];
    const recommendations = [];
    const notifications = [];

    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      execute: async () => [[]],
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
      branches.find((b) => b.branch_id === id) || null,
    );

    mock.method(productRepository, "findMedicineById", async (id) =>
      id === 1
        ? { medicine_id: 1, medicine_name: "Amoxicillin", unit: "box", is_active: 1 }
        : null,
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
      movements.push({ movement_id: id, ...data });
      return id;
    });

    // Transfers mocks
    mock.method(transferRepository, "lockSourceInventoryForTransfer", async (conn, branchId, batchId) => {
      const row = inventory.find((i) => i.branch_id === branchId && i.batch_id === batchId);
      const batch = batches.find((b) => b.batch_id === batchId);
      if (!row || !batch) return null;
      return {
        ...row,
        available_quantity: row.quantity - row.reserved_quantity,
        batch_number: batch.batch_number,
        is_expired: 0,
      };
    });
    mock.method(transferRepository, "createTransfer", async (conn, data) => {
      const id = transfers.length + 1;
      transfers.push({ transfer_id: id, status: "pending", ...data });
      return id;
    });
    mock.method(transferRepository, "createTransferItem", async (conn, data) => {
      const id = transferItems.length + 1;
      transferItems.push({ transfer_item_id: id, ...data });
      return id;
    });
    mock.method(transferRepository, "reserveInventoryTx", async (conn, branchId, batchId, qty) => {
      const row = inventory.find((i) => i.branch_id === branchId && i.batch_id === batchId);
      if (row) row.reserved_quantity += qty;
    });
    mock.method(transferRepository, "releaseReservedInventoryTx", async (conn, branchId, batchId, qty) => {
      const row = inventory.find((i) => i.branch_id === branchId && i.batch_id === batchId);
      if (row) row.reserved_quantity = Math.max(0, row.reserved_quantity - qty);
    });
    mock.method(transferRepository, "dispatchInventoryTx", async (conn, branchId, batchId, qty) => {
      const row = inventory.find((i) => i.branch_id === branchId && i.batch_id === batchId);
      if (row) {
        row.quantity -= qty;
        row.reserved_quantity -= qty;
      }
    });
    mock.method(transferRepository, "lockTransferForUpdate", async (conn, id) =>
      transfers.find((t) => t.transfer_id === id) || null,
    );
    mock.method(transferRepository, "lockTransferItemsForUpdate", async (conn, id) =>
      transferItems.filter((i) => i.transfer_id === id),
    );
    mock.method(transferRepository, "updateTransferApproval", async (conn, id, status, by) => {
      const t = transfers.find((x) => x.transfer_id === id);
      if (t) {
        t.status = status;
        t.approved_by = by;
      }
    });
    mock.method(transferRepository, "updateTransferStatus", async (conn, id, status) => {
      const t = transfers.find((x) => x.transfer_id === id);
      if (t) t.status = status;
    });
    mock.method(transferRepository, "findById", async (id) =>
      transfers.find((t) => t.transfer_id === id) || null,
    );
    mock.method(transferRepository, "findItemsByTransferId", async (id) =>
      transferItems.filter((i) => i.transfer_id === id),
    );
    mock.method(transferRepository, "findAll", async () => transfers);

    // Recommendations & Notifications mocks
    mock.method(saleRepository, "lockFefoBatchesForMedicine", async (conn, branchId, medId) =>
      inventory
        .filter((i) => i.branch_id === branchId && i.quantity - i.reserved_quantity > 0)
        .map((i) => {
          const b = batches.find((x) => x.batch_id === i.batch_id);
          return {
            ...i,
            medicine_id: b.medicine_id,
            batch_number: b.batch_number,
            available_quantity: i.quantity - i.reserved_quantity,
          };
        })
        .filter((x) => x.medicine_id === medId),
    );
    mock.method(recommendationRepository, "createRecommendation", async (data) => {
      const id = recommendations.length + 1;
      recommendations.push({ recommendation_id: id, status: "pending", ...data });
      return id;
    });
    mock.method(recommendationRepository, "findById", async (id) =>
      recommendations.find((r) => r.recommendation_id === id) || null,
    );
    mock.method(recommendationRepository, "findAll", async () => recommendations);
    mock.method(recommendationRepository, "lockForUpdate", async (conn, id) =>
      recommendations.find((r) => r.recommendation_id === id) || null,
    );
    mock.method(recommendationRepository, "markExecuted", async (conn, id, info) => {
      const r = recommendations.find((x) => x.recommendation_id === id);
      if (r) {
        r.status = "executed";
        r.reviewed_by = info.reviewedBy;
        r.executed_entity_type = info.entityType;
        r.executed_entity_id = info.entityId;
      }
    });
    mock.method(notificationRepository, "createNotification", async (data) => {
      const id = notifications.length + 1;
      notifications.push({ notification_id: id, is_read: 0, ...data });
      return id;
    });
    mock.method(notificationRepository, "findForUser", async () => notifications);
    mock.method(notificationRepository, "findById", async (id) =>
      notifications.find((n) => n.notification_id === id) || null,
    );
    mock.method(notificationRepository, "markRead", async (id) => {
      const n = notifications.find((x) => x.notification_id === id);
      if (n) n.is_read = 1;
      return n ? 1 : 0;
    });
    mock.method(notificationRepository, "markAllRead", async () => {
      notifications.forEach((n) => {
        n.is_read = 1;
      });
      return notifications.length;
    });

    mock.method(reportRepository, "getLowStockReport", async (branchId) => [
      { branch_id: branchId, medicine_id: 1, medicine_name: "Amoxicillin", shortage_amount: 5 },
    ]);

    const login = async (email) => {
      const r = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password: "TestPassword123!" }),
      });
      return r.body.data.token;
    };

    adminToken = await login("admin@pharmacy.local");
    branch2ManagerToken = await login("mgr2@pharmacy.local");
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

  it("executes full AI Recommendation -> Notification -> Approval -> Transfer Dispatch & Completion flow + Chatbot", async () => {
    // 1. Submit AI Transfer Recommendation (Agent/Admin)
    const recRes = await request("/api/recommendations", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        recommendation_type: "transfer",
        target_branch_id: 2,
        source_branch_id: 1,
        medicine_id: 1,
        recommended_quantity: 10,
        estimated_daily_demand: 2.5,
        current_stock_snapshot: 1,
        confidence_score: 94.5,
        reason: "Branch 2 running low; Branch 1 has surplus stock.",
      }),
    });
    assert.equal(recRes.status, 201);
    const recId = recRes.body.data.recommendation_id;

    // 2. Branch 2 Manager checks unread notification
    const notifRes = await request("/api/notifications", {
      headers: { Authorization: `Bearer ${branch2ManagerToken}` },
    });
    assert.equal(notifRes.status, 200);
    assert.equal(notifRes.body.count, 1);

    const markRead = await request(
      `/api/notifications/${notifRes.body.data[0].notification_id}/read`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${branch2ManagerToken}` },
      },
    );
    assert.equal(markRead.status, 200);
    assert.equal(markRead.body.data.is_read, true);

    // 3. Destination branch (Branch 2 Manager) cannot approve outgoing transfer from Branch 1 (403),
    //    whereas Admin / Source branch manager approves -> auto-creates & approves Transfer + reserves stock!
    const deniedApproveRec = await request(`/api/recommendations/${recId}/approve`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${branch2ManagerToken}` },
    });
    assert.equal(deniedApproveRec.status, 403);

    const approveRec = await request(`/api/recommendations/${recId}/approve`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(approveRec.status, 200);
    assert.equal(approveRec.body.data.recommendation.status, "executed");
    assert.equal(approveRec.body.data.executed_workflow.entityType, "transfer");
    const transferId = approveRec.body.data.executed_workflow.entityId;

    // 4. Source branch (admin) dispatches transfer -> in_transit (deducts quantity + reserved on Branch 1)
    const dispatchRes = await request(`/api/transfers/${transferId}/dispatch`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dispatchRes.status, 200);
    assert.equal(dispatchRes.body.data.status, "in_transit");

    // 5. Destination branch (Branch 2 Manager) completes transfer -> completed (adds 10 units to Branch 2)
    const completeRes = await request(`/api/transfers/${transferId}/complete`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${branch2ManagerToken}` },
    });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.body.data.status, "completed");

    // 6. Employee Read-Only Chatbot answers Branch 2 question & blocks cross-branch snooping
    const chatOk = await request("/api/chatbot/ask", {
      method: "POST",
      headers: { Authorization: `Bearer ${branch2ManagerToken}` },
      body: JSON.stringify({ question: "What medicines have low stock?" }),
    });
    assert.equal(chatOk.status, 200);
    assert.equal(chatOk.body.data.read_only, true);
    assert.equal(chatOk.body.data.branch_id, 2);

    const chatForbidden = await request("/api/chatbot/ask", {
      method: "POST",
      headers: { Authorization: `Bearer ${branch2ManagerToken}` },
      body: JSON.stringify({ question: "Show low stock", branch_id: 1 }),
    });
    assert.equal(chatForbidden.status, 403);
  });
});
