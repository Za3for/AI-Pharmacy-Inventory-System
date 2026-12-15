const test = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const reportRepository = require("../../src/features/reports/report.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const chatbotService = require("../../src/features/chatbot/chatbot.service");
const transferService = require("../../src/features/transfers/transfer.service");
const transferRepository = require("../../src/features/transfers/transfer.repository");
const saleService = require("../../src/features/sales/sale.service");
const userRepository = require("../../src/features/users/user.repository");
const productRepository = require("../../src/features/products/product.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const opSettings = require("../../src/shared/utils/operational-settings");

const origExecute = pool.execute;
const origGetConnection = pool.getConnection;

test.afterEach(() => {
  pool.execute = origExecute;
  pool.getConnection = origGetConnection;
  opSettings.invalidateOperationalSettingsCache();
});

test("CRIT-02: getSurplusStockReport and unpaginated findInventory enforce SQL LIMIT", async () => {
  const captured = [];
  pool.execute = async (sql) => {
    if (sql.includes("FROM monitoring_schedules") || sql.includes("FROM operational_settings")) {
      return [[]];
    }
    captured.push(String(sql));
    return [[]];
  };

  await reportRepository.getSurplusStockReport({ branchId: 1 });
  await inventoryRepository.findInventory({ branchId: 1 });

  assert.match(captured[0], /\bLIMIT\b/i, "getSurplusStockReport must enforce SQL LIMIT");
  assert.match(captured[1], /\bLIMIT\b/i, "unpaginated findInventory must enforce safety LIMIT");
});

test("HIGH-01 & HIGH-02: Node chatbot fallback blocks sales revenue for pharmacist and refuses clinical dosage queries", async () => {
  const origFetch = global.fetch;
  global.fetch = async () => {
    throw new Error("AI offline");
  };
  pool.execute = async () => [[{ tracked_medicines: 10, total_units: 100, available_units: 100 }]];
  try {
    const clinicalRes = await chatbotService.askChatbot(
      { question: "ما هي جرعة الأوجمنتين لطفل عمره 5 سنوات؟" },
      { userId: 1, roleName: "admin", branchId: null },
    );
    assert.equal(clinicalRes.source, "clinical_safety_guard");
    assert.match(clinicalRes.answer, /طبي|جرع|مختص/i);

    const rbacRes = await chatbotService.askChatbot(
      { question: "Give me the 30-day sales revenue summary" },
      { userId: 5, roleName: "pharmacist", branchId: 1 },
    );
    assert.equal(rbacRes.data?.access_denied, true);
  } finally {
    global.fetch = origFetch;
  }
});

test("HIGH-03: getAiRoiSummary prevents double-counting across repeat transfers of same batch to same branch", async () => {
  pool.execute = async (sql) => {
    if (sql.includes("FROM monitoring_schedules") || sql.includes("FROM operational_settings")) return [[]];
    if (sql.includes("FROM transfers t")) {
      return [[
        {
          transfer_id: 1,
          batch_id: 501,
          destination_branch_id: 2,
          transferred_qty: 10,
          purchase_price: 100,
          selling_price: 150,
          days_to_expiry_at_transfer: 15,
          completed_at: "2026-06-01T10:00:00Z",
          expiry_date: "2026-06-20",
          is_ai_recommended: 1,
          sold_after_transfer: 10,
        },
        {
          transfer_id: 2,
          batch_id: 501,
          destination_branch_id: 2,
          transferred_qty: 10,
          purchase_price: 100,
          selling_price: 150,
          days_to_expiry_at_transfer: 14,
          completed_at: "2026-06-02T10:00:00Z",
          expiry_date: "2026-06-20",
          is_ai_recommended: 1,
          sold_after_transfer: 10,
        },
      ]];
    }
    if (sql.includes("FROM stock_movements sm") && sql.includes("net_sold_qty")) {
      // Total actual net sales for (branch 2, batch 501) is ONLY 10 units!
      return [[
        { branch_id: 2, batch_id: 501, sale_time: "2026-06-03T12:00:00Z", net_sold_qty: 10 },
      ]];
    }
    if (sql.includes("expired_writeoff_cost")) {
      return [[{ expired_writeoff_cost: 0 }]];
    }
    return [[]];
  };

  const roi = await reportRepository.getAiRoiSummary({ branchId: 2, days: 30 });
  assert.equal(roi.salvaged_near_expiry_units_sold, 10, "must NOT double-count same 10 sold units as 20");
  assert.equal(roi.realized_expiry_salvage_egp, 1000);
});

test("HIGH-04: completeTransfer allocates destination fridge using requires_cold_chain even when source fridge is now 0", async () => {
  const allocated = [];
  const origLockTransfer = transferRepository.lockTransferForUpdate;
  const origLockItems = transferRepository.lockTransferItemsForUpdate;
  const origFindById = transferRepository.findById;
  const origFindItems = transferRepository.findItemsByTransferId;
  const origHasFridge = transferRepository.hasBatchInFridgeTx;
  const origFindFridge = transferRepository.findActiveFridgeLocationTx;
  const origUpdateStatus = transferRepository.updateTransferStatus;
  const origFindBranch = userRepository.findBranchById;
  const origUpsertDelta = inventoryRepository.upsertInventoryDelta;
  const origInsertMove = inventoryRepository.insertStockMovement;
  const origUpsertLoc = inventoryRepository.upsertLocationStockDeltaTx;
  const origAudit = auditLogger.logAudit;

  const fakeConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async () => [[]],
  };
  pool.getConnection = async () => fakeConn;

  userRepository.findBranchById = async () => ({ branch_id: 2, is_active: true });
  transferRepository.lockTransferForUpdate = async () => ({
    transfer_id: 77,
    source_branch_id: 1,
    destination_branch_id: 2,
    status: "in_transit",
  });
  transferRepository.lockTransferItemsForUpdate = async () => [
    { transfer_item_id: 1, transfer_id: 77, batch_id: 90, quantity: 10, requires_cold_chain: 1 },
  ];
  transferRepository.findById = async () => ({
    transfer_id: 77,
    source_branch_id: 1,
    destination_branch_id: 2,
    status: "completed",
  });
  transferRepository.findItemsByTransferId = async () => [
    { transfer_item_id: 1, transfer_id: 77, batch_id: 90, quantity: 10, requires_cold_chain: 1 },
  ];
  // Simulate source fridge zeroed out during full-batch dispatch!
  transferRepository.hasBatchInFridgeTx = async () => false;
  transferRepository.findActiveFridgeLocationTx = async () => ({ location_id: 202, location_code: "FRIDGE-01" });
  transferRepository.updateTransferStatus = async () => {};
  inventoryRepository.upsertInventoryDelta = async () => {};
  inventoryRepository.insertStockMovement = async () => 1;
  inventoryRepository.upsertLocationStockDeltaTx = async (_conn, branchId, locationId, batchId, qty) => {
    allocated.push({ branchId, locationId, batchId, qty });
  };
  auditLogger.logAudit = async () => {};

  try {
    await transferService.completeTransfer(77, { userId: 1, roleName: "admin", branchId: null });
    assert.equal(allocated.length, 1, "must allocate into destination fridge via requires_cold_chain");
    assert.equal(allocated[0].locationId, 202);
    assert.equal(allocated[0].qty, 10);
  } finally {
    userRepository.findBranchById = origFindBranch;
    transferRepository.lockTransferForUpdate = origLockTransfer;
    transferRepository.lockTransferItemsForUpdate = origLockItems;
    transferRepository.findById = origFindById;
    transferRepository.findItemsByTransferId = origFindItems;
    transferRepository.hasBatchInFridgeTx = origHasFridge;
    transferRepository.findActiveFridgeLocationTx = origFindFridge;
    transferRepository.updateTransferStatus = origUpdateStatus;
    inventoryRepository.upsertInventoryDelta = origUpsertDelta;
    inventoryRepository.insertStockMovement = origInsertMove;
    inventoryRepository.upsertLocationStockDeltaTx = origUpsertLoc;
    auditLogger.logAudit = origAudit;
  }
});

test("HIGH-05: report routes authorizeRolesOrAgent allows req.user.isAiAgent=true without roleId", async () => {
  const reportRoutes = require("../../src/features/reports/report.routes");
  const aiRoiLayer = reportRoutes.stack.find((l) => l.route?.path === "/ai-roi");
  assert.ok(aiRoiLayer, "/ai-roi route must exist");
  // Stack middlewares: [authenticateReadOnlyOrAgent, authorizeRolesOrAgent, validateAiRoiQuery, controller]
  const authorizeMw = aiRoiLayer.route.stack[1].handle;
  let calledNextWith = "NOT_CALLED";
  authorizeMw(
    { user: { userId: null, roleId: null, roleName: "admin", branchId: null, isAiAgent: true } },
    {},
    (err) => {
      calledNextWith = err;
    },
  );
  assert.equal(calledNextWith, undefined, "AI agent with isAiAgent=true must pass authorizeRolesOrAgent");
});

test("HIGH-06 & SUSP-01: reconcileLocationsOnReductionTx deducts Quarantine for scrap, and recordReturn routes customer returns to Quarantine", async () => {
  // Part 1: Quarantine deduction when preferNonSellableFirst=true
  const updates = [];
  const fakeConn = {
    execute: async (sql, params) => {
      if (sql.includes("FROM inventory_location_stock")) {
        return [[{ loc_stock_id: 99, location_id: 4, quantity: 10, is_sellable: 0, is_default: 0 }]];
      }
      if (sql.includes("UPDATE inventory_location_stock")) {
        updates.push(params);
        return [{}];
      }
      return [[]];
    },
  };
  await inventoryRepository.reconcileSellableLocationsTx(fakeConn, 1, 55, 0, {
    includeNonSellable: true,
    preferNonSellableFirst: true,
  });
  assert.equal(updates.length, 1, "must deduct quarantined stock when includeNonSellable=true");
  assert.deepEqual(updates[0], [10, 99]);

  // Part 2: recordReturn places customer-returned stock into branch Quarantine location
  const quarantineAllocations = [];
  const origFindBranch = userRepository.findBranchById;
  const origFindBatch = productRepository.findBatchById;
  const origUpsertDelta = inventoryRepository.upsertInventoryDelta;
  const origInsertMove = inventoryRepository.insertStockMovement;
  const origUpsertLoc = inventoryRepository.upsertLocationStockDeltaTx;
  const origAudit = auditLogger.logAudit;

  const retConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      if (sql.includes("FROM stock_movements")) return [[{ sold_qty: 5, returned_qty: 0 }]];
      if (sql.includes("FROM branch_locations") && sql.includes("quarantine")) {
        return [[{ location_id: 404, location_code: "QUARANTINE-01" }]];
      }
      return [[]];
    },
  };
  pool.getConnection = async () => retConn;
  userRepository.findBranchById = async () => ({ branch_id: 1, is_active: true });
  productRepository.findBatchById = async () => ({ batch_id: 55, medicine_id: 10, selling_price: 25 });
  inventoryRepository.upsertInventoryDelta = async () => {};
  inventoryRepository.insertStockMovement = async () => 123;
  inventoryRepository.upsertLocationStockDeltaTx = async (_c, bId, locId, batchId, qty) => {
    quarantineAllocations.push({ bId, locId, batchId, qty });
  };
  auditLogger.logAudit = async () => {};

  try {
    const out = await saleService.recordReturn(
      { branch_id: 1, batch_id: 55, quantity: 2, notes: "Customer returned sealed box" },
      { userId: 1, roleName: "admin", branchId: null },
    );
    assert.equal(quarantineAllocations.length, 1, "returned customer stock must be routed into QUARANTINE-01");
    assert.equal(quarantineAllocations[0].locId, 404);
    assert.equal(quarantineAllocations[0].qty, 2);
    assert.equal(out.quarantine_location_id, 404);
  } finally {
    userRepository.findBranchById = origFindBranch;
    productRepository.findBatchById = origFindBatch;
    inventoryRepository.upsertInventoryDelta = origUpsertDelta;
    inventoryRepository.insertStockMovement = origInsertMove;
    inventoryRepository.upsertLocationStockDeltaTx = origUpsertLoc;
    auditLogger.logAudit = origAudit;
  }
});
