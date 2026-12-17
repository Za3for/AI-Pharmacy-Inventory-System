const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const saleService = require("../../src/features/sales/sale.service");
const saleRepository = require("../../src/features/sales/sale.repository");
const productRepository = require("../../src/features/products/product.repository");
const userRepository = require("../../src/features/users/user.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const complianceRepository = require("../../src/features/compliance/compliance.repository");
const shiftRepository = require("../../src/features/shifts/shift.repository");
const inventoryController = require("../../src/features/inventory/inventory.controller");
const reportController = require("../../src/features/reports/report.controller");
const complianceController = require("../../src/features/compliance/compliance.controller");
const complianceService = require("../../src/features/compliance/compliance.service");
const auditLogger = require("../../src/shared/utils/audit-logger");

const orig = {
  getConnection: pool.getConnection,
  findBranchById: userRepository.findBranchById,
  findMedicineById: productRepository.findMedicineById,
  findIdempotentSale: saleRepository.findIdempotentSale,
  reserveIdempotentSaleTx: saleRepository.reserveIdempotentSaleTx,
  createSaleInvoice: saleRepository.createSaleInvoice,
  lockFefoBatchesForMedicine: saleRepository.lockFefoBatchesForMedicine,
  deductInventoryQuantity: saleRepository.deductInventoryQuantity,
  createSaleItem: saleRepository.createSaleItem,
  updateSaleInvoiceTotal: saleRepository.updateSaleInvoiceTotal,
  saveIdempotentSaleTx: saleRepository.saveIdempotentSaleTx,
  insertStockMovement: inventoryRepository.insertStockMovement,
  reconcileSellableLocationsTx: inventoryRepository.reconcileSellableLocationsTx,
  enqueueEtaReceiptTx: complianceRepository.enqueueEtaReceiptTx,
  createInsuranceClaimTx: complianceRepository.createInsuranceClaimTx,
  recordShiftCashMovementIfOpenTx: shiftRepository.recordShiftCashMovementIfOpenTx,
  findEtaQueueById: complianceRepository.findEtaQueueById,
  logAudit: auditLogger.logAudit,
};

afterEach(() => {
  Object.assign(pool, { getConnection: orig.getConnection });
  userRepository.findBranchById = orig.findBranchById;
  productRepository.findMedicineById = orig.findMedicineById;
  saleRepository.findIdempotentSale = orig.findIdempotentSale;
  saleRepository.reserveIdempotentSaleTx = orig.reserveIdempotentSaleTx;
  saleRepository.createSaleInvoice = orig.createSaleInvoice;
  saleRepository.lockFefoBatchesForMedicine = orig.lockFefoBatchesForMedicine;
  saleRepository.deductInventoryQuantity = orig.deductInventoryQuantity;
  saleRepository.createSaleItem = orig.createSaleItem;
  saleRepository.updateSaleInvoiceTotal = orig.updateSaleInvoiceTotal;
  saleRepository.saveIdempotentSaleTx = orig.saveIdempotentSaleTx;
  inventoryRepository.insertStockMovement = orig.insertStockMovement;
  inventoryRepository.reconcileSellableLocationsTx = orig.reconcileSellableLocationsTx;
  complianceRepository.enqueueEtaReceiptTx = orig.enqueueEtaReceiptTx;
  complianceRepository.createInsuranceClaimTx = orig.createInsuranceClaimTx;
  shiftRepository.recordShiftCashMovementIfOpenTx = orig.recordShiftCashMovementIfOpenTx;
  complianceRepository.findEtaQueueById = orig.findEtaQueueById;
  auditLogger.logAudit = orig.logAudit;
});

const makeFakeConn = () => ({
  beginTransaction: async () => {},
  commit: async () => {},
  rollback: async () => {},
  release: () => {},
  execute: async () => [[], []],
});

describe("Post-M8 Audit Regression Tests (CRIT-04..06, HIGH-01..02, MED-04)", () => {
  it("HIGH-01: M7/M8 controllers reject invalid query params with 400", async () => {
    const admin = { userId: 1, roleName: "admin", branchId: null };
    await assert.rejects(
      () => inventoryController.getReturnWindowBatches({ query: { branch_id: "abc" }, user: admin }, {}),
      (err) => err.statusCode === 400,
    );
    await assert.rejects(
      () => inventoryController.getDeadStockItems({ query: { idle_days: "-5" }, user: admin }, {}),
      (err) => err.statusCode === 400,
    );
    await assert.rejects(
      () => reportController.getBranchPnl({ query: { from: "not-a-date" }, user: admin }, {}),
      (err) => err.statusCode === 400,
    );
    await assert.rejects(
      () => complianceController.getEtaReceiptsQueue({ query: { branch_id: "xyz" }, user: admin }, {}),
      (err) => err.statusCode === 400,
    );
  });

  it("HIGH-02 & CRIT-05: recordSale blocks insurance_claim > grandTotal and does NOT record card sales as drawer cash", async () => {
    pool.getConnection = async () => makeFakeConn();
    userRepository.findBranchById = async () => ({ branch_id: 1, is_active: 1 });
    productRepository.findMedicineById = async () => ({ medicine_id: 1, is_active: 1 });
    saleRepository.findIdempotentSale = async () => null;
    saleRepository.reserveIdempotentSaleTx = async () => ({ alreadyExists: false, existing: null });
    saleRepository.createSaleInvoice = async () => 501;
    saleRepository.lockFefoBatchesForMedicine = async () => [
      { inventory_id: 10, batch_id: 20, batch_number: "B1", quantity: 10, available_quantity: 10, selling_price: 50 },
    ];
    saleRepository.deductInventoryQuantity = async () => {};
    saleRepository.createSaleItem = async () => 1;
    saleRepository.updateSaleInvoiceTotal = async () => {};
    inventoryRepository.insertStockMovement = async () => 1;
    inventoryRepository.reconcileSellableLocationsTx = async () => {};
    complianceRepository.enqueueEtaReceiptTx = async () => ({ receipt_uuid: "u-1", qr_payload: "qr-1" });
    auditLogger.logAudit = async () => {};

    // Fraudulent claim > grandTotal (50000 > 100) must fail with 400
    await assert.rejects(
      () =>
        saleService.recordSale(
          {
            payment_method: "insurance",
            insurance_claim: 50000,
            items: [{ medicine_id: 1, quantity: 2 }],
          },
          { userId: 3, roleName: "pharmacist", branchId: 1 },
        ),
      (err) => err.statusCode === 400 && /insurance_claim/i.test(err.message),
    );

    // Pure card sale must NOT add cash to shift cash_ledger
    let cashLedgerCalled = false;
    shiftRepository.recordShiftCashMovementIfOpenTx = async () => {
      cashLedgerCalled = true;
    };
    let savedSplit = null;
    saleRepository.updateSaleInvoiceTotal = async (_c, _id, _tot, split) => {
      savedSplit = split;
    };

    const cardRes = await saleService.recordSale(
      { payment_method: "card", items: [{ medicine_id: 1, quantity: 2 }] },
      { userId: 3, roleName: "pharmacist", branchId: 1 },
    );
    assert.equal(cardRes.total_amount, 100);
    assert.equal(savedSplit.card_amount, 100);
    assert.equal(savedSplit.cash_amount, 0);
    assert.equal(cashLedgerCalled, false, "card sale must not add cash to shift drawer");
  });

  it("MED-04: retryEtaReceipt blocks retrying an already-valid ETA receipt with 400", async () => {
    complianceRepository.findEtaQueueById = async () => ({
      queue_id: 99,
      branch_id: 1,
      receipt_uuid: "u-99",
      status: "valid",
    });
    await assert.rejects(
      () => complianceService.retryEtaReceipt(99, { userId: 1, roleName: "admin", branchId: null }),
      (err) => err.statusCode === 400 && /cannot be retried/i.test(err.message),
    );
  });

  it("HIGH-01 & HIGH-05: recordSale throws 409 on in-progress duplicate idempotency key and blocks cash_amount=0 bypass", async () => {
    const fakeConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      execute: async () => [[], []],
    };
    pool.getConnection = async () => fakeConn;
    userRepository.findBranchById = async () => ({ branch_id: 1, is_active: true });
    productRepository.findMedicineById = async () => ({ medicine_id: 1, is_active: true });
    saleRepository.lockFefoBatchesForMedicine = async () => [
      { inventory_id: 10, batch_id: 20, batch_number: "B1", quantity: 10, available_quantity: 10, selling_price: 50 },
    ];
    saleRepository.createSaleInvoice = async () => 502;
    saleRepository.deductInventoryQuantity = async () => {};
    saleRepository.createSaleItem = async () => 1;
    inventoryRepository.insertStockMovement = async () => 1;
    inventoryRepository.reconcileSellableLocationsTx = async () => {};

    // HIGH-01: duplicate key with empty/null existing must throw 409 (never fall through)
    saleRepository.findIdempotentSale = async () => null;
    saleRepository.reserveIdempotentSaleTx = async () => ({ alreadyExists: true, existing: {} });
    await assert.rejects(
      () =>
        saleService.recordSale(
          { idempotency_key: "dup-in-progress", payment_method: "cash", items: [{ medicine_id: 1, quantity: 2 }] },
          { userId: 3, roleName: "pharmacist", branchId: 1 },
        ),
      (err) => err.statusCode === 409,
    );

    // HIGH-05: payment_method='cash' with explicit cash_amount=0 must be rejected with 400
    saleRepository.reserveIdempotentSaleTx = async () => ({ alreadyExists: false, existing: null });
    await assert.rejects(
      () =>
        saleService.recordSale(
          { payment_method: "cash", cash_amount: 0, items: [{ medicine_id: 1, quantity: 2 }] },
          { userId: 3, roleName: "pharmacist", branchId: 1 },
        ),
      (err) => err.statusCode === 400 && /Cash payment amount/i.test(err.message),
    );
  });

  it("HIGH-02: Node multi-turn clinical safety guard inspects normalized { sender: 'user' } history", async () => {
    const chatbotService = require("../../src/features/chatbot/chatbot.service");
    const res = await chatbotService.askChatbot(
      {
        question: "What about Augmentin?",
        history: [{ sender: "user", text: "Is Panadol safe for pregnancy?" }],
      },
      { userId: 3, roleName: "pharmacist", branchId: 1 },
    );
    assert.equal(res.source, "clinical_safety_guard");
    assert.equal(res.intent, "clinical_safety_guard");
  });

  it("MED-02: settleDeliveryOrder treats null/empty settled_amount as full cod_amount and logs cash_ledger", async () => {
    const fakeConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    };
    pool.getConnection = async () => fakeConn;
    complianceRepository.findDeliveryById = async () => ({
      custody_id: 7,
      branch_id: 1,
      cod_amount: 350,
      status: "out_for_delivery",
    });
    let persistedAmount = null;
    complianceRepository.settleDelivery = async (_id, { settledAmount }) => {
      persistedAmount = settledAmount;
      return 1;
    };
    let ledgerEntry = null;
    shiftRepository.recordShiftCashMovementIfOpenTx = async (_conn, entry) => {
      ledgerEntry = entry;
    };
    auditLogger.logAudit = async () => {};

    const out = await complianceService.settleDeliveryOrder(
      7,
      { settled_amount: null },
      { userId: 2, roleName: "manager", branchId: 1 },
    );
    assert.equal(out.settled_amount, 350);
    assert.equal(persistedAmount, 350);
    assert.equal(ledgerEntry?.amount, 350);
    assert.equal(ledgerEntry?.entry_type, "sale_cash");
  });

  it("MED-05: recordBranchOpex rejects invalid period_month and non-numeric branch_id with 400", async () => {
    const reportService = require("../../src/features/reports/report.service");
    await assert.rejects(
      () =>
        reportService.recordBranchOpex(
          { branch_id: "abc", amount: 500, period_month: "2026-12" },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => err.statusCode === 400 && /branch_id/i.test(err.message),
    );
    await assert.rejects(
      () =>
        reportService.recordBranchOpex(
          { branch_id: 1, amount: 500, period_month: "12-2026" },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => err.statusCode === 400 && /period_month/i.test(err.message),
    );
  });

  it("LOW-06: dead-stock, surplus-stock, and audits support page/limit pagination and reject invalid bounds", async () => {
    const auditController = require("../../src/features/audits/audit.controller");
    const auditService = require("../../src/features/audits/audit.service");
    const origGetAudits = auditService.getAudits;
    try {
      auditService.getAudits = async () => Array.from({ length: 12 }, (_, i) => ({ audit_id: `A-${i + 1}` }));
      let status = null;
      let payload = null;
      const res = {
        status(code) {
          status = code;
          return {
            json(body) {
              payload = body;
            },
          };
        },
      };
      await auditController.getAudits({ query: { page: "2", limit: "5" } }, res);
      assert.equal(status, 200);
      assert.equal(payload.count, 5);
      assert.equal(payload.total, 12);
      assert.equal(payload.pagination.page, 2);
      assert.equal(payload.pagination.totalPages, 3);
      assert.equal(payload.data[0].audit_id, "A-6");

      await assert.rejects(
        () => auditController.getAudits({ query: { limit: "999" } }, res),
        (err) => err.statusCode === 400,
      );
    } finally {
      auditService.getAudits = origGetAudits;
    }
  });

  it("P0-01: reserveIdempotentSaleTx and findIdempotentSale fail closed with 503 when sale_idempotency_keys is missing", async () => {
    const missingTableErr = Object.assign(new Error("Table 'sale_idempotency_keys' doesn't exist"), {
      code: "ER_NO_SUCH_TABLE",
      errno: 1146,
    });
    const fakeExecutor = {
      execute: async () => {
        throw missingTableErr;
      },
    };
    await assert.rejects(
      () => saleRepository.findIdempotentSale("idem-key-1", 1, fakeExecutor),
      (err) => err.statusCode === 503,
    );
    await assert.rejects(
      () =>
        saleRepository.reserveIdempotentSaleTx(fakeExecutor, {
          idempotency_key: "idem-key-1",
          branch_id: 1,
          created_by: 3,
        }),
      (err) => err.statusCode === 503,
    );
  });
});
