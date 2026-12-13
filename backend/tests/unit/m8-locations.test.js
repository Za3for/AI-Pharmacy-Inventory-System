const test = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const userRepository = require("../../src/features/users/user.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const inventoryService = require("../../src/features/inventory/inventory.service");
const {
  validateCreateLocation,
  validateMoveLocationStock,
} = require("../../src/features/inventory/inventory.validator");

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

test("M8 validators force quarantine non-sellable and block same-location moves", async () => {
  const qReq = {
    body: {
      location_code: "quar-02",
      location_name: "Secondary Quarantine",
      location_type: "quarantine",
      is_sellable: true, // must be forced false
    },
  };
  assert.equal(await runMiddleware(validateCreateLocation, qReq), null);
  assert.equal(qReq.body.location_code, "QUAR-02");
  assert.equal(qReq.body.is_sellable, false);

  const sameLoc = {
    body: { batch_id: 5, from_location_id: 3, to_location_id: 3, quantity: 2 },
  };
  assert.ok(await runMiddleware(validateMoveLocationStock, sameLoc));
});

test("M8 createBranchLocation clears old default inside transaction", async () => {
  const origs = {
    findBranchById: userRepository.findBranchById,
    clearDefaultLocationTx: inventoryRepository.clearDefaultLocationTx,
    createBranchLocationTx: inventoryRepository.createBranchLocationTx,
    findBranchLocationById: inventoryRepository.findBranchLocationById,
    logAudit: auditLogger.logAudit,
  };

  try {
    userRepository.findBranchById = async () => ({ branch_id: 1, is_active: 1 });
    const cleared = [];
    inventoryRepository.clearDefaultLocationTx = async (_c, bId) => cleared.push(bId);
    inventoryRepository.createBranchLocationTx = async () => 50;
    inventoryRepository.findBranchLocationById = async () => ({
      location_id: 50,
      branch_id: 1,
      location_code: "SHELF-B1",
      location_name: "Shelf B1",
      location_type: "shelf",
      is_sellable: 1,
      is_default: 1,
      is_active: 1,
    });
    auditLogger.logAudit = async () => {};

    const res = await withMockTx(() =>
      inventoryService.createBranchLocation(
        {
          branch_id: 1,
          location_code: "SHELF-B1",
          location_name: "Shelf B1",
          location_type: "shelf",
          temperature_range: "15-25C",
          is_sellable: true,
          is_default: true,
        },
        { userId: 1, roleName: "admin", branchId: null },
      ),
    );

    assert.equal(res.location_id, 50);
    assert.deepEqual(cleared, [1]);
  } finally {
    userRepository.findBranchById = origs.findBranchById;
    inventoryRepository.clearDefaultLocationTx = origs.clearDefaultLocationTx;
    inventoryRepository.createBranchLocationTx = origs.createBranchLocationTx;
    inventoryRepository.findBranchLocationById = origs.findBranchLocationById;
    auditLogger.logAudit = origs.logAudit;
  }
});

test("M8 moveLocationStock blocks cross-branch location and enforces inventory quantity sync", async () => {
  const origs = {
    findBranchLocationById: inventoryRepository.findBranchLocationById,
    lockInventoryRow: inventoryRepository.lockInventoryRow,
    getAllocatedSumForBatchTx: inventoryRepository.getAllocatedSumForBatchTx,
    upsertLocationStockDeltaTx: inventoryRepository.upsertLocationStockDeltaTx,
    insertLocationTransferTx: inventoryRepository.insertLocationTransferTx,
    logAudit: auditLogger.logAudit,
  };

  try {
    // 1. Cross-branch destination blocked (403)
    inventoryRepository.findBranchLocationById = async () => ({
      location_id: 9,
      branch_id: 2,
      location_name: "Maadi Fridge",
      is_active: 1,
    });

    await assert.rejects(
      () =>
        inventoryService.moveLocationStock(
          { branch_id: 1, batch_id: 4, from_location_id: null, to_location_id: 9, quantity: 3, notes: null },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      /does not belong to the target branch/i,
    );

    // 2. Over-allocation beyond branch inventory.quantity blocked (400)
    inventoryRepository.findBranchLocationById = async () => ({
      location_id: 2,
      branch_id: 1,
      location_name: "Main Fridge",
      is_active: 1,
    });
    inventoryRepository.lockInventoryRow = async () => ({ quantity: 10, reserved_quantity: 0 });
    inventoryRepository.getAllocatedSumForBatchTx = async () => 8;

    await withMockTx(async () => {
      await assert.rejects(
        () =>
          inventoryService.moveLocationStock(
            { branch_id: 1, batch_id: 4, from_location_id: null, to_location_id: 2, quantity: 3, notes: null },
            { userId: 1, roleName: "admin", branchId: null },
          ),
        /only 2 unallocated unit/i,
      );
    });

    // 3. Valid put-away within unallocated quantity succeeds
    const deltas = [];
    inventoryRepository.upsertLocationStockDeltaTx = async (_c, bId, locId, batchId, d) =>
      deltas.push([bId, locId, batchId, d]);
    inventoryRepository.insertLocationTransferTx = async () => 333;
    auditLogger.logAudit = async () => {};

    const moved = await withMockTx(() =>
      inventoryService.moveLocationStock(
        { branch_id: 1, batch_id: 4, from_location_id: null, to_location_id: 2, quantity: 2, notes: "Cold chain" },
        { userId: 1, roleName: "admin", branchId: null },
      ),
    );
    assert.equal(moved.move_id, 333);
    assert.deepEqual(deltas, [[1, 2, 4, 2]]);
  } finally {
    inventoryRepository.findBranchLocationById = origs.findBranchLocationById;
    inventoryRepository.lockInventoryRow = origs.lockInventoryRow;
    inventoryRepository.getAllocatedSumForBatchTx = origs.getAllocatedSumForBatchTx;
    inventoryRepository.upsertLocationStockDeltaTx = origs.upsertLocationStockDeltaTx;
    inventoryRepository.insertLocationTransferTx = origs.insertLocationTransferTx;
    auditLogger.logAudit = origs.logAudit;
  }
});
