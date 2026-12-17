const { describe, it, afterEach, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");

const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const AppError = require("../../src/shared/errors/app-error");

const userRepository = require("../../src/features/users/user.repository");
const productRepository = require("../../src/features/products/product.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const saleRepository = require("../../src/features/sales/sale.repository");
const transferService = require("../../src/features/transfers/transfer.service");
const transferRepository = require("../../src/features/transfers/transfer.repository");
const recommendationService = require("../../src/features/recommendations/recommendation.service");
const recommendationRepository = require("../../src/features/recommendations/recommendation.repository");
const notificationService = require("../../src/features/notifications/notification.service");
const notificationRepository = require("../../src/features/notifications/notification.repository");
const chatbotService = require("../../src/features/chatbot/chatbot.service");
const reportRepository = require("../../src/features/reports/report.repository");
const auditRepository = require("../../src/features/audits/audit.repository");
const monitoringRepository = require("../../src/features/monitoring/monitoring.repository");

const mockConn = {
  beginTransaction: async () => {},
  commit: async () => {},
  rollback: async () => {},
  release: () => {},
  execute: async () => [[]],
};

describe("Transfers, AI Recommendations, Notifications & Chatbot Unit Tests", () => {
  beforeEach(() => {
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(pool, "getConnection", async () => mockConn);
    mock.method(pool, "execute", async () => [[]]);
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("transferService validates stock, reserves inventory on create, and releases on reject", async () => {
    let reservedDelta = 0;
    let releasedDelta = 0;

    mock.method(userRepository, "findBranchById", async (id) => ({
      branch_id: id,
      is_active: 1,
    }));
    mock.method(transferRepository, "lockSourceInventoryForTransfer", async () => ({
      inventory_id: 1,
      quantity: 20,
      reserved_quantity: 5,
      available_quantity: 15,
      batch_number: "B-100",
      is_expired: 0,
    }));
    mock.method(transferRepository, "createTransfer", async () => 50);
    mock.method(transferRepository, "createTransferItem", async () => 1);
    mock.method(transferRepository, "reserveInventoryTx", async (conn, b, ba, qty) => {
      reservedDelta += qty;
    });
    mock.method(transferRepository, "findById", async () => ({
      transfer_id: 50,
      source_branch_id: 1,
      destination_branch_id: 2,
      status: "pending",
    }));
    mock.method(transferRepository, "findItemsByTransferId", async () => [
      { transfer_item_id: 1, batch_id: 10, quantity: 6 },
    ]);

    const created = await transferService.createTransfer(
      {
        source_branch_id: 1,
        destination_branch_id: 2,
        items: [{ batch_id: 10, quantity: 6 }],
      },
      { userId: 2, roleName: "inventory_staff", branchId: 2 },
    );
    assert.equal(created.transfer_id, 50);
    assert.equal(reservedDelta, 6);

    // Reject releases reserved stock
    mock.method(transferRepository, "lockTransferForUpdate", async () => ({
      transfer_id: 50,
      source_branch_id: 1,
      destination_branch_id: 2,
      status: "pending",
    }));
    mock.method(transferRepository, "lockTransferItemsForUpdate", async () => [
      { batch_id: 10, quantity: 6 },
    ]);
    mock.method(
      transferRepository,
      "releaseReservedInventoryTx",
      async (conn, b, ba, qty) => {
        releasedDelta += qty;
      },
    );
    mock.method(transferRepository, "updateTransferApproval", async () => 1);

    await transferService.rejectTransfer(50, {
      userId: 1,
      roleName: "manager",
      branchId: 1,
    });
    assert.equal(releasedDelta, 6);
  });

  it("recommendationService blocks non-agent/non-admin submissions and re-validates live stock on approve", async () => {
    await assert.rejects(
      () =>
        recommendationService.createRecommendation(
          {
            recommendation_type: "transfer",
            target_branch_id: 2,
            source_branch_id: 1,
            medicine_id: 1,
            recommended_quantity: 10,
            reason: "Low stock detected",
          },
          { userId: 2, roleName: "pharmacist", branchId: 2 },
        ),
      (err) => err instanceof AppError && err.statusCode === 403,
    );

    // Approve checks live stock; if insufficient now, marks expired and throws 400
    let markedStatus = null;
    mock.method(recommendationRepository, "lockForUpdate", async () => ({
      recommendation_id: 9,
      recommendation_type: "transfer",
      target_branch_id: 2,
      source_branch_id: 1,
      medicine_id: 1,
      recommended_quantity: 15,
      status: "pending",
    }));
    mock.method(saleRepository, "lockFefoBatchesForMedicine", async () => [
      { batch_id: 3, available_quantity: 4 },
    ]);
    mock.method(recommendationRepository, "markReviewedStatus", async (conn, id, data) => {
      markedStatus = data.status;
    });

    await assert.rejects(
      () =>
        recommendationService.approveRecommendation(
          9,
          {},
          { userId: 1, roleName: "admin", branchId: 1 },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
    assert.equal(markedStatus, "expired");
  });

  it("notificationService prevents reading another branch's notification", async () => {
    mock.method(notificationRepository, "findById", async () => ({
      notification_id: 4,
      branch_id: 1,
      user_id: null,
      role_name: "manager",
      is_read: 0,
    }));

    await assert.rejects(
      () =>
        notificationService.markNotificationRead(4, {
          userId: 5,
          roleName: "manager",
          branchId: 2,
        }),
      (err) => err instanceof AppError && err.statusCode === 403,
    );
  });

  it("chatbotService enforces branch scope and answers read-only intents", async () => {
    mock.method(reportRepository, "getLowStockReport", async (branchId) => [
      { branch_id: branchId, medicine_name: "Panadol", usable_available_quantity: 2 },
    ]);

    const res = await chatbotService.askChatbot(
      { question: "Show low stock medicines" },
      { userId: 3, roleName: "pharmacist", branchId: 2 },
    );
    assert.equal(res.read_only, true);
    assert.equal(res.intent, "low_stock");
    assert.equal(res.branch_id, 2);

    await assert.rejects(
      () =>
        chatbotService.askChatbot(
          { question: "Show low stock", branch_id: 1 },
          { userId: 3, roleName: "pharmacist", branchId: 2 },
        ),
      (err) => err instanceof AppError && err.statusCode === 403,
    );
  });

  it("auditRepository.updateAudit & monitoringRepository.updateAlertStatus ignore non-whitelisted SQL columns", async () => {
    const executedSql = [];
    mock.method(pool, "execute", async (sql, params) => {
      executedSql.push({ sql, params });
      return [[{ alert_id: "alrt-1", status: "Resolved" }]];
    });

    await auditRepository.updateAudit("aud-1", {
      status: "COMPLETED",
      "injected_col = 1; --": "bad",
    });
    assert.equal(executedSql.length, 1);
    assert.match(executedSql[0].sql, /^UPDATE inventory_audits SET status = \? WHERE audit_id = \?$/);
    assert.deepEqual(executedSql[0].params, ["COMPLETED", "aud-1"]);

    await monitoringRepository.updateAlertStatus("alrt-1", {
      status: "Resolved",
      "bad_key = 'x'": "evil",
    });
    assert.ok(executedSql[1].sql.startsWith("UPDATE inventory_alerts SET status = ? WHERE alert_id = ?"));
    assert.deepEqual(executedSql[1].params, ["Resolved", "alrt-1"]);
  });
});
