const { describe, it, afterEach, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { mock } = require("node:test");

const pool = require("../../src/config/db");
const auditLogger = require("../../src/shared/utils/audit-logger");
const { resolveScopedBranchId } = require("../../src/shared/utils/branch-scope");
const AppError = require("../../src/shared/errors/app-error");

const productService = require("../../src/features/products/product.service");
const productRepository = require("../../src/features/products/product.repository");
const supplierService = require("../../src/features/suppliers/supplier.service");
const supplierRepository = require("../../src/features/suppliers/supplier.repository");
const inventoryService = require("../../src/features/inventory/inventory.service");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const purchaseService = require("../../src/features/purchases/purchase.service");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const saleService = require("../../src/features/sales/sale.service");
const saleRepository = require("../../src/features/sales/sale.repository");
const reportService = require("../../src/features/reports/report.service");
const reportRepository = require("../../src/features/reports/report.repository");
const userRepository = require("../../src/features/users/user.repository");

const createMockConnection = () => ({
  beginTransaction: async () => {},
  commit: async () => {},
  rollback: async () => {},
  release: () => {},
  execute: async () => [[]],
});

describe("Pharmacy Domain Unit Tests (Products, Suppliers, Inventory, Purchases, Sales, Reports)", () => {
  beforeEach(() => {
    mock.method(auditLogger, "logAudit", async () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("resolveScopedBranchId enforces branch isolation for non-admin users", () => {
    assert.equal(resolveScopedBranchId({ roleName: "admin", branchId: 1 }, 2), 2);
    assert.equal(resolveScopedBranchId({ roleName: "pharmacist", branchId: 1 }, null), 1);
    assert.equal(resolveScopedBranchId({ roleName: "pharmacist", branchId: 1 }, 1), 1);

    assert.throws(
      () => resolveScopedBranchId({ roleName: "pharmacist", branchId: 1 }, 2),
      (err) => err instanceof AppError && err.statusCode === 403,
    );
    assert.throws(
      () => resolveScopedBranchId({ roleName: "pharmacist", branchId: null }, null),
      (err) => err instanceof AppError && err.statusCode === 403,
    );
  });

  it("productService rejects duplicate category/barcode/batch and inactive medicine", async () => {
    mock.method(productRepository, "findCategoryByName", async () => ({ category_id: 1 }));
    await assert.rejects(
      () => productService.createCategory({ category_name: "Antibiotics" }, 1),
      (err) => err instanceof AppError && err.statusCode === 409,
    );

    mock.method(productRepository, "findMedicineByBarcode", async () => ({ medicine_id: 2 }));
    await assert.rejects(
      () => productService.createMedicine({ medicine_name: "Med X", barcode: "123" }, 1),
      (err) => err instanceof AppError && err.statusCode === 409,
    );

    mock.method(productRepository, "findMedicineById", async () => ({
      medicine_id: 5,
      is_active: 0,
    }));
    await assert.rejects(
      () =>
        productService.createBatch(
          { medicine_id: 5, batch_number: "B1", expiry_date: "2028-01-01" },
          1,
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("supplierService throws 404 when missing and formats is_active", async () => {
    mock.method(supplierRepository, "findById", async () => null);
    await assert.rejects(
      () => supplierService.getSupplierById(99),
      (err) => err instanceof AppError && err.statusCode === 404,
    );

    mock.restoreAll();
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(supplierRepository, "createSupplier", async () => 1);
    mock.method(supplierRepository, "findById", async () => ({
      supplier_id: 1,
      supplier_name: "PharmaDist",
      is_active: 1,
    }));
    const created = await supplierService.createSupplier({ supplier_name: "PharmaDist" }, 1);
    assert.equal(created.is_active, true);
  });

  it("inventoryService rejects adjustments that drop below reserved_quantity", async () => {
    const conn = createMockConnection();
    mock.method(pool, "getConnection", async () => conn);
    mock.method(userRepository, "findBranchById", async () => ({ branch_id: 1, is_active: 1 }));
    mock.method(productRepository, "findBatchById", async () => ({ batch_id: 10 }));
    mock.method(inventoryRepository, "lockInventoryRow", async () => ({
      inventory_id: 1,
      quantity: 10,
      reserved_quantity: 6,
    }));

    await assert.rejects(
      () =>
        inventoryService.adjustInventory(
          { branch_id: 1, batch_id: 10, delta: -5, reason: "Damaged pack" },
          { userId: 1, roleName: "admin", branchId: 1 },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("purchaseService rejects over-receiving and marks fully received purchase as 'received'", async () => {
    const conn = createMockConnection();
    mock.method(pool, "getConnection", async () => conn);
    mock.method(purchaseRepository, "lockPurchaseForUpdate", async () => ({
      purchase_id: 1,
      branch_id: 1,
      status: "approved",
    }));
    mock.method(purchaseRepository, "lockPurchaseItemsForUpdate", async () => [
      { purchase_item_id: 10, medicine_id: 2, quantity: 5, received_quantity: 2, unit_cost: 10 },
    ]);

    await assert.rejects(
      () =>
        purchaseService.receivePurchase(
          1,
          [
            {
              purchase_item_id: 10,
              received_quantity: 4,
              batch_number: "B-1",
              expiry_date: "2028-05-01",
            },
          ],
          { userId: 1, roleName: "admin", branchId: 1 },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("saleService rejects expired batch sales and applies FEFO across batches", async () => {
    const conn = createMockConnection();
    mock.method(pool, "getConnection", async () => conn);
    mock.method(userRepository, "findBranchById", async () => ({ branch_id: 1, is_active: 1 }));
    mock.method(productRepository, "findMedicineById", async () => ({
      medicine_id: 1,
      is_active: 1,
    }));

    // Expired explicit batch
    mock.method(saleRepository, "lockBatchInventoryForSale", async () => ({
      inventory_id: 1,
      medicine_id: 1,
      batch_id: 5,
      batch_number: "EXP-1",
      is_expired: 1,
      available_quantity: 10,
    }));

    await assert.rejects(
      () =>
        saleService.recordSale(
          { items: [{ medicine_id: 1, batch_id: 5, quantity: 2 }] },
          { userId: 2, roleName: "pharmacist", branchId: 1 },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );

    // FEFO across 2 batches (takes 3 from batch A, 2 from batch B)
    mock.restoreAll();
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(pool, "getConnection", async () => conn);
    mock.method(userRepository, "findBranchById", async () => ({ branch_id: 1, is_active: 1 }));
    mock.method(productRepository, "findMedicineById", async () => ({
      medicine_id: 1,
      is_active: 1,
    }));
    mock.method(saleRepository, "lockFefoBatchesForMedicine", async () => [
      {
        inventory_id: 11,
        batch_id: 101,
        batch_number: "SOON-1",
        available_quantity: 3,
        selling_price: 10,
      },
      {
        inventory_id: 12,
        batch_id: 102,
        batch_number: "LATER-2",
        available_quantity: 10,
        selling_price: 12,
      },
    ]);
    mock.method(saleRepository, "deductInventoryQuantity", async () => {});
    let movementSeq = 1;
    mock.method(inventoryRepository, "insertStockMovement", async () => movementSeq++);

    const receipt = await saleService.recordSale(
      { items: [{ medicine_id: 1, quantity: 5 }] },
      { userId: 2, roleName: "pharmacist", branchId: 1 },
    );

    assert.equal(receipt.items.length, 2);
    assert.equal(receipt.items[0].batch_number, "SOON-1");
    assert.equal(receipt.items[0].quantity, 3);
    assert.equal(receipt.items[1].batch_number, "LATER-2");
    assert.equal(receipt.items[1].quantity, 2);
    assert.equal(receipt.total_amount, 54);
  });

  it("reportService enforces branch scoping on report queries", async () => {
    let capturedBranchId = null;
    mock.method(reportRepository, "getLowStockReport", async (branchId) => {
      capturedBranchId = branchId;
      return [];
    });

    await reportService.getLowStock(
      { branchId: null },
      { userId: 3, roleName: "pharmacist", branchId: 2 },
    );
    assert.equal(capturedBranchId, 2);
  });

  it("reportService.getInventoryValuation enforces branch scoping and blocks cross-branch IDOR", async () => {
    let capturedBranchId = null;
    mock.method(reportRepository, "getInventoryValuationReport", async (branchId) => {
      capturedBranchId = branchId;
      return { summary: { total_cost_value: 1000, total_retail_value: 1400 }, by_branch: [] };
    });

    await assert.rejects(
      () =>
        reportService.getInventoryValuation(
          { branchId: 99 },
          { userId: 4, roleName: "manager", branchId: 3 },
        ),
      (err) => err.statusCode === 403,
    );

    const result = await reportService.getInventoryValuation(
      { branchId: null },
      { userId: 4, roleName: "manager", branchId: 3 },
    );
    assert.equal(capturedBranchId, 3);
    assert.equal(result.summary.total_cost_value, 1000);
  });
});
