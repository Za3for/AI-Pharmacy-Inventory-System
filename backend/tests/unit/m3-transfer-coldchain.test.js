const { describe, it, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const AppError = require("../../src/shared/errors/app-error");
const auditLogger = require("../../src/shared/utils/audit-logger");
const userRepository = require("../../src/features/users/user.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const notificationRepository = require("../../src/features/notifications/notification.repository");
const transferRepository = require("../../src/features/transfers/transfer.repository");
const transferService = require("../../src/features/transfers/transfer.service");
const reportRepository = require("../../src/features/reports/report.repository");

const createMockConn = (executeImpl = async () => [[]]) => ({
  beginTransaction: async () => {},
  commit: async () => {},
  rollback: async () => {},
  release: () => {},
  execute: executeImpl,
});

describe("Milestone 3 — Transfer Removal Date, Cold-Chain (fridge) & Surplus Report (P0/P2)", () => {
  beforeEach(() => {
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(notificationRepository, "createNotification", async () => 1);
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("transferRepository.lockSourceInventoryForTransfer SQL computes is_past_removal_date and fridge_quantity", async () => {
    let capturedSql = "";
    const conn = createMockConn(async (sql) => {
      capturedSql = String(sql);
      return [[{ inventory_id: 1, quantity: 10, reserved_quantity: 0, available_quantity: 10, batch_number: "B1", is_expired: 0, is_past_removal_date: 0, fridge_quantity: 0 }]];
    });
    await transferRepository.lockSourceInventoryForTransfer(conn, 1, 5);
    assert.match(capturedSql, /removal_date/i);
    assert.match(capturedSql, /is_past_removal_date/i);
    assert.match(capturedSql, /location_type\s*=\s*'fridge'/i);
  });

  it("transferService.createTransfer blocks batches past shelf removal_date", async () => {
    const conn = createMockConn();
    mock.method(pool, "getConnection", async () => conn);
    mock.method(userRepository, "findBranchById", async (id) => ({ branch_id: id, branch_name: `Branch ${id}`, is_active: 1 }));
    mock.method(transferRepository, "lockSourceInventoryForTransfer", async () => ({
      inventory_id: 1,
      quantity: 20,
      reserved_quantity: 0,
      available_quantity: 20,
      batch_number: "REM-01",
      is_expired: 0,
      is_past_removal_date: 1,
      effective_removal_date: "2026-12-01",
      fridge_quantity: 0,
    }));

    await assert.rejects(
      () =>
        transferService.createTransfer(
          { source_branch_id: 1, destination_branch_id: 2, items: [{ batch_id: 5, quantity: 3 }] },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => err instanceof AppError && err.statusCode === 400 && /removal date/i.test(err.message),
    );
  });

  it("transferService.createTransfer blocks cold-chain (fridge) batch if destination branch has no active fridge", async () => {
    const conn = createMockConn(async (sql) => {
      if (String(sql).includes("branch_locations") && String(sql).includes("'fridge'")) {
        return [[]]; // no fridge in destination branch
      }
      return [[]];
    });
    mock.method(pool, "getConnection", async () => conn);
    mock.method(userRepository, "findBranchById", async (id) => ({ branch_id: id, branch_name: `Branch ${id}`, is_active: 1 }));
    mock.method(transferRepository, "lockSourceInventoryForTransfer", async () => ({
      inventory_id: 1,
      quantity: 20,
      reserved_quantity: 0,
      available_quantity: 20,
      batch_number: "INSULIN-01",
      is_expired: 0,
      is_past_removal_date: 0,
      fridge_quantity: 10,
    }));

    await assert.rejects(
      () =>
        transferService.createTransfer(
          { source_branch_id: 1, destination_branch_id: 2, items: [{ batch_id: 9, quantity: 4 }] },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => err instanceof AppError && err.statusCode === 400 && /fridge|cold.?chain/i.test(err.message),
    );
  });

  it("transferService.completeTransfer allocates received cold-chain batch into destination fridge location", async () => {
    const conn = createMockConn(async (sql) => {
      const q = String(sql);
      if (q.includes("inventory_location_stock") && q.includes("'fridge'")) {
        return [[{ fridge_qty: 10 }]];
      }
      if (q.includes("FROM branch_locations") && q.includes("'fridge'")) {
        return [[{ location_id: 44 }]];
      }
      return [[]];
    });
    mock.method(pool, "getConnection", async () => conn);
    mock.method(userRepository, "findBranchById", async (id) => ({ branch_id: id, branch_name: `Branch ${id}`, is_active: 1 }));
    mock.method(transferRepository, "lockTransferForUpdate", async () => ({
      transfer_id: 70,
      source_branch_id: 1,
      destination_branch_id: 2,
      status: "in_transit",
    }));
    mock.method(transferRepository, "lockTransferItemsForUpdate", async () => [
      { transfer_item_id: 1, transfer_id: 70, batch_id: 9, quantity: 4 },
    ]);
    mock.method(transferRepository, "updateTransferStatus", async () => 1);
    mock.method(transferRepository, "findById", async () => ({ transfer_id: 70, source_branch_id: 1, destination_branch_id: 2, status: "completed" }));
    mock.method(transferRepository, "findItemsByTransferId", async () => []);
    mock.method(inventoryRepository, "upsertInventoryDelta", async () => {});
    mock.method(inventoryRepository, "insertStockMovement", async () => 999);
    const allocated = [];
    mock.method(inventoryRepository, "upsertLocationStockDeltaTx", async (_c, bId, locId, batchId, qty) => {
      allocated.push({ bId, locId, batchId, qty });
    });

    await transferService.completeTransfer(70, { userId: 1, roleName: "admin", branchId: null });
    assert.deepEqual(allocated, [{ bId: 2, locId: 44, batchId: 9, qty: 4 }]);
  });

  it("reportRepository.getSurplusStockReport excludes quarantine (is_sellable=0), removal_date, and respects branch_orderpoints", async () => {
    let capturedSql = "";
    mock.method(pool, "execute", async (sql) => {
      capturedSql = String(sql);
      return [[]];
    });
    await reportRepository.getSurplusStockReport({ branchId: 1 });
    assert.match(capturedSql, /is_sellable\s*=\s*0/i);
    assert.match(capturedSql, /removal_date/i);
    assert.match(capturedSql, /branch_orderpoints/i);
  });
});
