const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const purchaseService = require("../../src/features/purchases/purchase.service");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const { validateReceivePurchase } = require("../../src/features/purchases/purchase.validator");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const productService = require("../../src/features/products/product.service");
const productRepository = require("../../src/features/products/product.repository");
const saleService = require("../../src/features/sales/sale.service");
const saleRepository = require("../../src/features/sales/sale.repository");
const { validateCreateLostSale } = require("../../src/features/sales/sale.validator");
const shiftService = require("../../src/features/shifts/shift.service");
const shiftRepository = require("../../src/features/shifts/shift.repository");

const originals = {
  getConnection: pool.getConnection,
  lockPurchaseForUpdate: purchaseRepository.lockPurchaseForUpdate,
  lockPurchaseItemsForUpdate: purchaseRepository.lockPurchaseItemsForUpdate,
  findOrCreateBatchTx: purchaseRepository.findOrCreateBatchTx,
  incrementPurchaseItemReceived: purchaseRepository.incrementPurchaseItemReceived,
  updatePurchaseStatus: purchaseRepository.updatePurchaseStatus,
  findById: purchaseRepository.findById,
  findItemsByPurchaseId: purchaseRepository.findItemsByPurchaseId,
  upsertInventoryDelta: inventoryRepository.upsertInventoryDelta,
  insertStockMovement: inventoryRepository.insertStockMovement,
  logAudit: auditLogger.logAudit,
  findMedicineAlternatives: productRepository.findMedicineAlternatives,
  insertLostSale: saleRepository.insertLostSale,
  lockShiftForUpdate: shiftRepository.lockShiftForUpdate,
  lockLatestOpenShiftByUserForUpdate: shiftRepository.lockLatestOpenShiftByUserForUpdate,
  createShiftTx: shiftRepository.createShiftTx,
  insertCashLedgerEntryTx: shiftRepository.insertCashLedgerEntryTx,
  computeShiftNetCashMovementsTx: shiftRepository.computeShiftNetCashMovementsTx,
  closeShiftTx: shiftRepository.closeShiftTx,
};

const restoreAll = () => {
  pool.getConnection = originals.getConnection;
  purchaseRepository.lockPurchaseForUpdate = originals.lockPurchaseForUpdate;
  purchaseRepository.lockPurchaseItemsForUpdate = originals.lockPurchaseItemsForUpdate;
  purchaseRepository.findOrCreateBatchTx = originals.findOrCreateBatchTx;
  purchaseRepository.incrementPurchaseItemReceived = originals.incrementPurchaseItemReceived;
  purchaseRepository.updatePurchaseStatus = originals.updatePurchaseStatus;
  purchaseRepository.findById = originals.findById;
  purchaseRepository.findItemsByPurchaseId = originals.findItemsByPurchaseId;
  inventoryRepository.upsertInventoryDelta = originals.upsertInventoryDelta;
  inventoryRepository.insertStockMovement = originals.insertStockMovement;
  auditLogger.logAudit = originals.logAudit;
  productRepository.findMedicineAlternatives = originals.findMedicineAlternatives;
  saleRepository.insertLostSale = originals.insertLostSale;
  shiftRepository.lockShiftForUpdate = originals.lockShiftForUpdate;
  shiftRepository.lockLatestOpenShiftByUserForUpdate = originals.lockLatestOpenShiftByUserForUpdate;
  shiftRepository.createShiftTx = originals.createShiftTx;
  shiftRepository.insertCashLedgerEntryTx = originals.insertCashLedgerEntryTx;
  shiftRepository.computeShiftNetCashMovementsTx = originals.computeShiftNetCashMovementsTx;
  shiftRepository.closeShiftTx = originals.closeShiftTx;
};

const makeFakeConn = () => ({
  beginTransaction: async () => {},
  commit: async () => {},
  rollback: async () => {},
  release: () => {},
  execute: async () => [[], []],
});

describe("Milestone M6 — Bonus Net Cost, 3-Way Matching, Alternatives, Lost Sales & Blind Z-Report", () => {
  afterEach(restoreAll);

  it("M6.1: computeNetUnitCost calculates 10+1 bonus with 22% discount = 70.91 EGP", () => {
    const net = purchaseService.computeNetUnitCost({
      quantity: 10,
      publicPrice: 100,
      discountPercent: 22,
      bonusQuantity: 1,
    });
    assert.equal(Number(net.toFixed(2)), 70.91);
  });

  it("M6.1: validateReceivePurchase rejects negative bonus_quantity and discount_percent >= 100", () => {
    let capturedErr = null;
    const req = {
      body: {
        items: [
          {
            purchase_item_id: 1,
            received_quantity: 10,
            batch_number: "B-1",
            expiry_date: "2029-12-31",
            bonus_quantity: -1,
            discount_percent: 100,
          },
        ],
      },
    };
    validateReceivePurchase(req, {}, (err) => {
      capturedErr = err;
    });
    assert.ok(capturedErr && capturedErr.statusCode === 400);
  });

  it("M6.1: receivePurchase blocks 3-Way Matching invoice overbilling for non-managers and applies bonus stock + Net Unit Cost", async () => {
    pool.getConnection = async () => makeFakeConn();
    purchaseRepository.lockPurchaseForUpdate = async () => ({
      purchase_id: 50,
      branch_id: 1,
      status: "approved",
    });
    purchaseRepository.lockPurchaseItemsForUpdate = async () => [
      {
        purchase_item_id: 501,
        purchase_id: 50,
        medicine_id: 10,
        quantity: 10,
        received_quantity: 0,
        unit_cost: 78,
        public_price: 100,
        discount_percent: 22,
        bonus_quantity: 1,
      },
    ];

    // 1. Staff attempting overbilled invoice without manager role -> blocked 400
    await assert.rejects(
      () =>
        purchaseService.receivePurchase(
          50,
          [
            {
              purchase_item_id: 501,
              received_quantity: 10,
              batch_number: "B-501",
              expiry_date: "2029-12-31",
              invoiced_unit_cost: 90,
              manager_override: true,
            },
          ],
          { userId: 4, roleName: "inventory_staff", branchId: 1 },
        ),
      (err) => err.statusCode === 400 && /3-Way Matching/i.test(err.message),
    );

    // 2. Valid receive with 10 paid + 1 bonus -> 11 units into stock at 70.91 purchase_price
    let savedBatch = null;
    let deltaQty = 0;
    let paidIncrement = 0;
    purchaseRepository.findOrCreateBatchTx = async (_c, b) => {
      savedBatch = b;
      return 900;
    };
    inventoryRepository.upsertInventoryDelta = async (_c, _br, _bid, qty) => {
      deltaQty = qty;
    };
    inventoryRepository.insertStockMovement = async () => 1;
    purchaseRepository.incrementPurchaseItemReceived = async (_c, _id, qty) => {
      paidIncrement = qty;
    };
    purchaseRepository.updatePurchaseStatus = async () => 1;
    auditLogger.logAudit = async () => {};
    purchaseRepository.findById = async () => ({
      purchase_id: 50,
      branch_id: 1,
      status: "received",
      total_amount: 780,
    });
    purchaseRepository.findItemsByPurchaseId = async () => [];

    await purchaseService.receivePurchase(
      50,
      [
        {
          purchase_item_id: 501,
          received_quantity: 10,
          bonus_quantity: 1,
          public_price: 100,
          discount_percent: 22,
          batch_number: "B-501",
          expiry_date: "2029-12-31",
        },
      ],
      { userId: 2, roleName: "manager", branchId: 1 },
    );

    assert.equal(savedBatch.purchase_price, 70.91);
    assert.equal(savedBatch.selling_price, 100);
    assert.equal(deltaQty, 11, "inventory receives paid (10) + bonus (1) = 11 units");
    assert.equal(paidIncrement, 10, "PO paid received_quantity increments by 10 only");
  });

  it("M6.2: alternatives lookup scopes to user branch and lost sale blocks cross-branch IDOR", async () => {
    let queriedBranch = null;
    productRepository.findMedicineAlternatives = async (medId, branchId) => {
      queriedBranch = branchId;
      return {
        medicine_id: medId,
        medicine_name: "Panadol",
        active_ingredient: "Paracetamol",
        branchAlternatives: [{ medicine_id: 12, medicine_name: "Abimol", available_quantity: 20 }],
        alternatives: [{ medicine_id: 12, medicine_name: "Abimol", available_quantity: 20 }],
        nearbyBranches: [],
      };
    };

    const alt = await productService.getMedicineAlternatives(5, {
      userId: 3,
      roleName: "pharmacist",
      branchId: 2,
    });
    assert.equal(queriedBranch, 2);
    assert.equal(alt.branchAlternatives.length, 1);

    // Lost sale validation rejects empty body
    let valErr = null;
    validateCreateLostSale({ body: {} }, {}, (e) => {
      valErr = e;
    });
    assert.ok(valErr && valErr.statusCode === 400);

    // Lost sale blocks cross-branch IDOR for pharmacist
    await assert.rejects(
      () =>
        saleService.recordLostSale(
          { branch_id: 99, medicine_id: 5, requested_quantity: 2 },
          { userId: 3, roleName: "pharmacist", branchId: 2 },
        ),
      (err) => err.statusCode === 403,
    );

    saleRepository.insertLostSale = async () => 77;
    auditLogger.logAudit = async () => {};
    const logged = await saleService.recordLostSale(
      { medicine_id: 5, medicine_name: "Panadol", requested_quantity: 2 },
      { userId: 3, roleName: "pharmacist", branchId: 2 },
    );
    assert.equal(logged.lost_sale_id, 77);
    assert.equal(logged.branch_id, 2);
  });

  it("M6.3: Blind Z-Report hides expected_cash/variance from pharmacist, exposes to manager, and blocks cross-user IDOR", async () => {
    pool.getConnection = async () => makeFakeConn();
    shiftRepository.lockShiftForUpdate = async () => ({
      shift_id: 15,
      branch_id: 2,
      opened_by: 3,
      opening_cash: 500,
      status: "open",
      opened_at: "2026-12-17 08:00:00",
    });
    shiftRepository.computeShiftNetCashMovementsTx = async () => ({
      cash_sales: 1200,
      cash_returns: 100,
    });
    shiftRepository.closeShiftTx = async () => {};
    shiftRepository.insertCashLedgerEntryTx = async () => 1;
    auditLogger.logAudit = async () => {};

    // Another pharmacist cannot close shift #15 (IDOR 403)
    await assert.rejects(
      () =>
        shiftService.closeShift(
          { shift_id: 15, actual_cash: 1580 },
          { userId: 99, roleName: "pharmacist", branchId: 2 },
        ),
      (err) => err.statusCode === 403,
    );

    // Pharmacist closing own shift gets Blind Z-Report (NO expected_cash, NO variance)
    const blindRes = await shiftService.closeShift(
      { shift_id: 15, actual_cash: 1580 },
      { userId: 3, roleName: "pharmacist", branchId: 2 },
    );
    assert.equal(blindRes.blind_close, true);
    assert.equal(blindRes.expected_cash, undefined);
    assert.equal(blindRes.variance, undefined);
    assert.equal(blindRes.actual_cash, 1580);

    // Manager closing shift gets full expected_cash (500 + 1200 - 100 = 1600) and variance (-20)
    const mgrRes = await shiftService.closeShift(
      { shift_id: 15, actual_cash: 1580 },
      { userId: 2, roleName: "manager", branchId: 2 },
    );
    assert.equal(mgrRes.blind_close, false);
    assert.equal(mgrRes.expected_cash, 1600);
    assert.equal(mgrRes.variance, -20);
  });
});
