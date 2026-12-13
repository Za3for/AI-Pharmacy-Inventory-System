const test = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const userRepository = require("../../src/features/users/user.repository");
const productRepository = require("../../src/features/products/product.repository");
const productService = require("../../src/features/products/product.service");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const inventoryService = require("../../src/features/inventory/inventory.service");
const saleRepository = require("../../src/features/sales/sale.repository");
const saleService = require("../../src/features/sales/sale.service");
const { validateUpsertOrderpoint } = require("../../src/features/inventory/inventory.validator");
const { validateCreateUom } = require("../../src/features/products/product.validator");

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

test("M7 validators enforce orderpoint min<=max, multiple>=1, and UoM conversion_factor>0", async () => {
  const badMax = { body: { medicine_id: 1, min_quantity: 20, max_quantity: 10 } };
  assert.ok(await runMiddleware(validateUpsertOrderpoint, badMax));

  const badMult = { body: { medicine_id: 1, min_quantity: 10, max_quantity: 50, order_multiple: 0 } };
  assert.ok(await runMiddleware(validateUpsertOrderpoint, badMult));

  const goodOp = { body: { branch_id: 1, medicine_id: 2, min_quantity: 15, max_quantity: 60, order_multiple: 6, lead_time_days: 4 } };
  assert.equal(await runMiddleware(validateUpsertOrderpoint, goodOp), null);
  assert.equal(goodOp.body.order_multiple, 6);

  const badUom = { body: { uom_name: "carton", conversion_factor: 0 } };
  assert.ok(await runMiddleware(validateCreateUom, badUom));

  const goodUom = { body: { uom_name: "carton", conversion_factor: 12, barcode: "6224003299999", is_purchase_default: true } };
  assert.equal(await runMiddleware(validateCreateUom, goodUom), null);
  assert.equal(goodUom.body.conversion_factor, 12);
});

test("M7 deleteOrderpoint prevents cross-branch IDOR deletion", async () => {
  const origFind = inventoryRepository.findOrderpointById;
  const origDel = inventoryRepository.deleteOrderpoint;
  try {
    inventoryRepository.findOrderpointById = async () => ({
      orderpoint_id: 10,
      branch_id: 2,
      medicine_id: 5,
    });
    inventoryRepository.deleteOrderpoint = async () => 1;

    await assert.rejects(
      () => inventoryService.deleteOrderpoint(10, { userId: 4, roleName: "manager", branchId: 1 }),
      /branch/i,
    );
  } finally {
    inventoryRepository.findOrderpointById = origFind;
    inventoryRepository.deleteOrderpoint = origDel;
  }
});

test("M7 createMedicineUom enforces single default per medicine and cross-table barcode uniqueness", async () => {
  const origs = {
    findMedicineById: productRepository.findMedicineById,
    findMedicineByBarcode: productRepository.findMedicineByBarcode,
    findUomByBarcode: productRepository.findUomByBarcode,
    clearUomDefaultTx: productRepository.clearUomDefaultTx,
    createUomTx: productRepository.createUomTx,
    findUomById: productRepository.findUomById,
    logAudit: auditLogger.logAudit,
  };

  try {
    productRepository.findMedicineById = async () => ({ medicine_id: 5, medicine_name: "Doliprane" });
    productRepository.findMedicineByBarcode = async (bc) => (bc === "6224003298064" ? { medicine_id: 5 } : null);
    productRepository.findUomByBarcode = async () => null;

    await assert.rejects(
      () =>
        productService.createMedicineUom(
          5,
          { uom_name: "carton", conversion_factor: 12, barcode: "6224003298064", is_purchase_default: true, is_sale_default: false },
          1,
        ),
      /already assigned to a medicine/i,
    );

    const cleared = [];
    productRepository.clearUomDefaultTx = async (_c, medId, col) => cleared.push([medId, col]);
    productRepository.createUomTx = async () => 42;
    productRepository.findUomById = async () => ({
      uom_id: 42,
      medicine_id: 5,
      uom_name: "carton",
      conversion_factor: 12,
      barcode: "6224003299001",
      is_purchase_default: 1,
      is_sale_default: 0,
      is_active: 1,
    });
    auditLogger.logAudit = async () => {};

    const created = await withMockTx(() =>
      productService.createMedicineUom(
        5,
        { uom_name: "carton", conversion_factor: 12, barcode: "6224003299001", is_purchase_default: true, is_sale_default: false },
        1,
      ),
    );
    assert.equal(created.uom_id, 42);
    assert.deepEqual(cleared, [[5, "is_purchase_default"]]);
  } finally {
    Object.assign(productRepository, {
      findMedicineById: origs.findMedicineById,
      findMedicineByBarcode: origs.findMedicineByBarcode,
      findUomByBarcode: origs.findUomByBarcode,
      clearUomDefaultTx: origs.clearUomDefaultTx,
      createUomTx: origs.createUomTx,
      findUomById: origs.findUomById,
    });
    auditLogger.logAudit = origs.logAudit;
  }
});

test("M7 saleService blocks selling batch past effective shelf removal_date", async () => {
  const origs = {
    findBranchById: userRepository.findBranchById,
    findMedicineById: productRepository.findMedicineById,
    createSaleInvoice: saleRepository.createSaleInvoice,
    lockBatchInventoryForSale: saleRepository.lockBatchInventoryForSale,
  };

  try {
    userRepository.findBranchById = async () => ({ branch_id: 1, is_active: 1 });
    productRepository.findMedicineById = async () => ({ medicine_id: 3, is_active: 1 });
    saleRepository.createSaleInvoice = async () => 999;
    saleRepository.lockBatchInventoryForSale = async () => ({
      inventory_id: 1,
      branch_id: 1,
      batch_id: 7,
      medicine_id: 3,
      batch_number: "REM-001",
      available_quantity: 10,
      selling_price: 40,
      is_expired: 0,
      effective_removal_date: "2026-12-01",
      is_past_removal_date: 1,
    });

    await withMockTx(async () => {
      await assert.rejects(
        () =>
          saleService.recordSale(
            { branch_id: 1, items: [{ medicine_id: 3, batch_id: 7, quantity: 1 }], notes: null },
            { userId: 1, roleName: "admin", branchId: null },
          ),
        /shelf removal date/i,
      );
    });
  } finally {
    userRepository.findBranchById = origs.findBranchById;
    productRepository.findMedicineById = origs.findMedicineById;
    saleRepository.createSaleInvoice = origs.createSaleInvoice;
    saleRepository.lockBatchInventoryForSale = origs.lockBatchInventoryForSale;
  }
});
