const test = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const userRepository = require("../../src/features/users/user.repository");
const productRepository = require("../../src/features/products/product.repository");
const supplierRepository = require("../../src/features/suppliers/supplier.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const inventoryService = require("../../src/features/inventory/inventory.service");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const purchaseService = require("../../src/features/purchases/purchase.service");
const {
  validateGetMovementsQuery,
  validateCreateScrap,
  validateCreateCycleCount,
} = require("../../src/features/inventory/inventory.validator");
const {
  validateCreateSupplierReturn,
} = require("../../src/features/purchases/purchase.validator");

const runMiddleware = (mw, req) =>
  new Promise((resolve) => {
    mw(req, {}, (err) => resolve(err || null));
  });

const withMockTx = async (fn) => {
  const origGetConnection = pool.getConnection;
  const fakeConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };
  pool.getConnection = async () => fakeConn;
  try {
    return await fn(fakeConn);
  } finally {
    pool.getConnection = origGetConnection;
  }
};

test("M5 validators accept new movement types and validate scrap/cycle-count/supplier-return payloads", async () => {
  for (const mt of ["scrap", "supplier_return", "adjustment_in", "adjustment_out"]) {
    const req = { query: { movement_type: mt } };
    const err = await runMiddleware(validateGetMovementsQuery, req);
    assert.equal(err, null);
    assert.equal(req.validatedQuery.movementType, mt);
  }

  const badScrap = { body: { batch_id: 1, quantity: 0, reason: "expired" } };
  assert.ok(await runMiddleware(validateCreateScrap, badScrap));

  const dupCount = {
    body: {
      items: [
        { batch_id: 5, counted_quantity: 10 },
        { batch_id: 5, counted_quantity: 8 },
      ],
    },
  };
  assert.ok(await runMiddleware(validateCreateCycleCount, dupCount));

  const negCount = {
    body: { items: [{ batch_id: 5, counted_quantity: -1 }] },
  };
  assert.ok(await runMiddleware(validateCreateCycleCount, negCount));

  const badReturn = {
    body: { supplier_id: 1, reason: "invalid_reason", items: [{ batch_id: 2, quantity: 3 }] },
  };
  assert.ok(await runMiddleware(validateCreateSupplierReturn, badReturn));
});

test("M5 createScrap enforces unreserved stock and creates two-way linked movement", async () => {
  const originals = {
    findBranchById: userRepository.findBranchById,
    findBatchById: productRepository.findBatchById,
    lockInventoryRow: inventoryRepository.lockInventoryRow,
    upsertInventoryDelta: inventoryRepository.upsertInventoryDelta,
    insertScrap: inventoryRepository.insertScrap,
    insertStockMovement: inventoryRepository.insertStockMovement,
    updateScrapMovementId: inventoryRepository.updateScrapMovementId,
    logAudit: auditLogger.logAudit,
  };

  try {
    userRepository.findBranchById = async () => ({ branch_id: 1, is_active: 1 });
    productRepository.findBatchById = async () => ({ batch_id: 10, purchase_price: 25.5 });
    inventoryRepository.lockInventoryRow = async () => ({
      inventory_id: 1,
      quantity: 10,
      reserved_quantity: 6,
    });

    await withMockTx(async () => {
      await assert.rejects(
        () =>
          inventoryService.createScrap(
            { branch_id: 1, batch_id: 10, quantity: 5, reason: "expired", notes: null },
            { userId: 1, roleName: "admin", branchId: null },
          ),
        /Insufficient unreserved stock/,
      );
    });

    const calls = [];
    inventoryRepository.upsertInventoryDelta = async (_c, bId, batchId, delta) => {
      calls.push(["delta", bId, batchId, delta]);
    };
    inventoryRepository.insertScrap = async (_c, payload) => {
      calls.push(["insertScrap", payload.total_loss]);
      return 77;
    };
    inventoryRepository.insertStockMovement = async (_c, payload) => {
      calls.push(["movement", payload.movement_type, payload.quantity, payload.reference_id]);
      return 901;
    };
    inventoryRepository.updateScrapMovementId = async (_c, scrapId, movementId) => {
      calls.push(["link", scrapId, movementId]);
    };
    auditLogger.logAudit = async () => {};

    const result = await withMockTx(() =>
      inventoryService.createScrap(
        { branch_id: 1, batch_id: 10, quantity: 4, reason: "expired", notes: "Past expiry" },
        { userId: 1, roleName: "admin", branchId: null },
      ),
    );

    assert.equal(result.scrap_id, 77);
    assert.equal(result.movement_id, 901);
    assert.equal(result.total_loss, 102);
    assert.deepEqual(calls, [
      ["delta", 1, 10, -4],
      ["insertScrap", 102],
      ["movement", "scrap", 4, 77],
      ["link", 77, 901],
    ]);
  } finally {
    Object.assign(userRepository, { findBranchById: originals.findBranchById });
    Object.assign(productRepository, { findBatchById: originals.findBatchById });
    Object.assign(inventoryRepository, {
      lockInventoryRow: originals.lockInventoryRow,
      upsertInventoryDelta: originals.upsertInventoryDelta,
      insertScrap: originals.insertScrap,
      insertStockMovement: originals.insertStockMovement,
      updateScrapMovementId: originals.updateScrapMovementId,
    });
    auditLogger.logAudit = originals.logAudit;
  }
});

test("M5 createCycleCount skips movement on zero variance and uses adjustment_in/adjustment_out with ABS(variance)", async () => {
  const originals = {
    findBranchById: userRepository.findBranchById,
    findBatchById: productRepository.findBatchById,
    lockInventoryRow: inventoryRepository.lockInventoryRow,
    upsertInventoryDelta: inventoryRepository.upsertInventoryDelta,
    insertCycleCount: inventoryRepository.insertCycleCount,
    insertStockMovement: inventoryRepository.insertStockMovement,
    insertCycleCountItem: inventoryRepository.insertCycleCountItem,
    logAudit: auditLogger.logAudit,
  };

  try {
    userRepository.findBranchById = async () => ({ branch_id: 2, is_active: 1 });
    productRepository.findBatchById = async (id) => ({ batch_id: id, purchase_price: 10 });
    const stock = { 1: 20, 2: 15, 3: 30 };
    inventoryRepository.lockInventoryRow = async (_c, _b, batchId) => ({
      quantity: stock[batchId],
      reserved_quantity: 0,
    });

    const movements = [];
    const savedItems = [];
    inventoryRepository.upsertInventoryDelta = async () => {};
    inventoryRepository.insertCycleCount = async () => 55;
    inventoryRepository.insertStockMovement = async (_c, payload) => {
      movements.push(payload);
      return 500 + movements.length;
    };
    inventoryRepository.insertCycleCountItem = async (_c, payload) => {
      savedItems.push(payload);
      return 100 + savedItems.length;
    };
    auditLogger.logAudit = async () => {};

    const res = await withMockTx(() =>
      inventoryService.createCycleCount(
        {
          branch_id: 2,
          notes: "Monthly count",
          items: [
            { batch_id: 1, counted_quantity: 20, notes: null }, // zero variance
            { batch_id: 2, counted_quantity: 19, notes: "Found 4 extra" }, // +4
            { batch_id: 3, counted_quantity: 25, notes: "Missing 5" }, // -5
          ],
        },
        { userId: 3, roleName: "manager", branchId: 2 },
      ),
    );

    assert.equal(res.count_id, 55);
    assert.equal(res.total_variance_units, -1);
    assert.equal(res.total_variance_value, -10);
    assert.equal(movements.length, 2, "Zero-variance item must not insert into stock_movements");
    assert.equal(movements[0].movement_type, "adjustment_in");
    assert.equal(movements[0].quantity, 4);
    assert.equal(movements[1].movement_type, "adjustment_out");
    assert.equal(movements[1].quantity, 5);
    assert.equal(savedItems[0].movement_id, null);
    assert.equal(savedItems[1].movement_id, 501);
    assert.equal(savedItems[2].movement_id, 502);
  } finally {
    Object.assign(userRepository, { findBranchById: originals.findBranchById });
    Object.assign(productRepository, { findBatchById: originals.findBatchById });
    Object.assign(inventoryRepository, {
      lockInventoryRow: originals.lockInventoryRow,
      upsertInventoryDelta: originals.upsertInventoryDelta,
      insertCycleCount: originals.insertCycleCount,
      insertStockMovement: originals.insertStockMovement,
      insertCycleCountItem: originals.insertCycleCountItem,
    });
    auditLogger.logAudit = originals.logAudit;
  }
});

test("M5 createSupplierReturn blocks cross-branch PO and creates supplier_return movement", async () => {
  const originals = {
    findBranchById: userRepository.findBranchById,
    findSupplierById: supplierRepository.findById,
    findPurchaseById: purchaseRepository.findById,
    findBatchById: productRepository.findBatchById,
    lockInventoryRow: inventoryRepository.lockInventoryRow,
    upsertInventoryDelta: inventoryRepository.upsertInventoryDelta,
    insertSupplierReturn: purchaseRepository.insertSupplierReturn,
    insertStockMovement: inventoryRepository.insertStockMovement,
    insertSupplierReturnItem: purchaseRepository.insertSupplierReturnItem,
    logAudit: auditLogger.logAudit,
  };

  try {
    userRepository.findBranchById = async () => ({ branch_id: 1, is_active: 1 });
    supplierRepository.findById = async () => ({
      supplier_id: 4,
      supplier_name: "PharmaDist",
      is_active: 1,
    });
    purchaseRepository.findById = async () => ({ purchase_id: 99, branch_id: 2 });

    await assert.rejects(
      () =>
        purchaseService.createSupplierReturn(
          {
            branch_id: 1,
            supplier_id: 4,
            purchase_id: 99,
            reason: "near_expiry",
            notes: null,
            items: [{ batch_id: 7, quantity: 2 }],
          },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      /does not belong to the target branch/,
    );

    purchaseRepository.findById = async () => ({ purchase_id: 99, branch_id: 1 });
    productRepository.findBatchById = async () => ({ batch_id: 7, purchase_price: 50 });
    inventoryRepository.lockInventoryRow = async () => ({ quantity: 10, reserved_quantity: 0 });
    inventoryRepository.upsertInventoryDelta = async () => {};
    purchaseRepository.insertSupplierReturn = async () => 88;
    const movements = [];
    inventoryRepository.insertStockMovement = async (_c, payload) => {
      movements.push(payload);
      return 701;
    };
    purchaseRepository.insertSupplierReturnItem = async () => 301;
    auditLogger.logAudit = async () => {};

    const res = await withMockTx(() =>
      purchaseService.createSupplierReturn(
        {
          branch_id: 1,
          supplier_id: 4,
          purchase_id: 99,
          reason: "near_expiry",
          notes: "Expiring in 20 days",
          items: [{ batch_id: 7, quantity: 3 }],
        },
        { userId: 1, roleName: "admin", branchId: null },
      ),
    );

    assert.equal(res.return_id, 88);
    assert.equal(res.total_amount, 150);
    assert.equal(movements.length, 1);
    assert.equal(movements[0].movement_type, "supplier_return");
    assert.equal(movements[0].quantity, 3);
    assert.equal(movements[0].reference_id, 88);
  } finally {
    Object.assign(userRepository, { findBranchById: originals.findBranchById });
    supplierRepository.findById = originals.findSupplierById;
    purchaseRepository.findById = originals.findPurchaseById;
    productRepository.findBatchById = originals.findBatchById;
    Object.assign(inventoryRepository, {
      lockInventoryRow: originals.lockInventoryRow,
      upsertInventoryDelta: originals.upsertInventoryDelta,
      insertStockMovement: originals.insertStockMovement,
    });
    Object.assign(purchaseRepository, {
      insertSupplierReturn: originals.insertSupplierReturn,
      insertSupplierReturnItem: originals.insertSupplierReturnItem,
    });
    auditLogger.logAudit = originals.logAudit;
  }
});
