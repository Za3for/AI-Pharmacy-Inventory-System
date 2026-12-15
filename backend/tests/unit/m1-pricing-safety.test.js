const { describe, it, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const AppError = require("../../src/shared/errors/app-error");
const auditLogger = require("../../src/shared/utils/audit-logger");
const { validateCreateBatch } = require("../../src/features/products/product.validator");
const { validateReceivePurchase } = require("../../src/features/purchases/purchase.validator");
const productRepository = require("../../src/features/products/product.repository");
const supplierRepository = require("../../src/features/suppliers/supplier.repository");
const purchaseService = require("../../src/features/purchases/purchase.service");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const saleService = require("../../src/features/sales/sale.service");
const saleRepository = require("../../src/features/sales/sale.repository");
const userRepository = require("../../src/features/users/user.repository");
const chatbotService = require("../../src/features/chatbot/chatbot.service");
const auditService = require("../../src/features/audits/audit.service");

const runMiddleware = (middleware, req) =>
  new Promise((resolve) => {
    middleware(req, {}, (err) => resolve(err || null));
  });

const createMockConn = (executeImpl = async () => [[]]) => ({
  beginTransaction: async () => {},
  commit: async () => {},
  rollback: async () => {},
  release: () => {},
  execute: executeImpl,
});

describe("Milestone 1 — Pricing & Financial Safety (P0)", () => {
  beforeEach(() => {
    mock.method(auditLogger, "logAudit", async () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("validateCreateBatch rejects omitted or zero selling_price with 400", async () => {
    const missingPriceErr = await runMiddleware(validateCreateBatch, {
      body: {
        medicine_id: 1,
        batch_number: "B-ZERO-1",
        expiry_date: "2028-01-01",
        purchase_price: 20,
      },
    });
    assert.ok(missingPriceErr instanceof AppError);
    assert.equal(missingPriceErr.statusCode, 400);

    const zeroPriceErr = await runMiddleware(validateCreateBatch, {
      body: {
        medicine_id: 1,
        batch_number: "B-ZERO-2",
        expiry_date: "2028-01-01",
        purchase_price: 20,
        selling_price: 0,
      },
    });
    assert.ok(zeroPriceErr instanceof AppError);
    assert.equal(zeroPriceErr.statusCode, 400);

    const validReq = {
      body: {
        medicine_id: 1,
        batch_number: "B-OK-1",
        expiry_date: "2028-01-01",
        purchase_price: 20,
        selling_price: 35,
      },
    };
    assert.equal(await runMiddleware(validateCreateBatch, validReq), null);
    assert.equal(validReq.body.selling_price, 35);
  });

  it("validateReceivePurchase rejects explicit selling_price <= 0", async () => {
    const err = await runMiddleware(validateReceivePurchase, {
      body: {
        items: [
          {
            purchase_item_id: 1,
            received_quantity: 5,
            batch_number: "B-REC-0",
            expiry_date: "2028-06-01",
            selling_price: 0,
          },
        ],
      },
    });
    assert.ok(err instanceof AppError);
    assert.equal(err.statusCode, 400);
  });

  it("receivePurchase resolves latest positive selling_price or rejects when both unit_cost and history are 0", async () => {
    const conn = createMockConn(async () => [[]]);
    mock.method(pool, "getConnection", async () => conn);
    mock.method(purchaseRepository, "lockPurchaseForUpdate", async () => ({
      purchase_id: 50,
      branch_id: 1,
      status: "approved",
    }));
    mock.method(purchaseRepository, "lockPurchaseItemsForUpdate", async () => [
      { purchase_item_id: 100, medicine_id: 7, quantity: 10, received_quantity: 0, unit_cost: 0 },
    ]);

    await assert.rejects(
      () =>
        purchaseService.receivePurchase(
          50,
          [
            {
              purchase_item_id: 100,
              received_quantity: 5,
              batch_number: "B-ZERO-RCV",
              expiry_date: "2028-06-01",
            },
          ],
          { userId: 1, roleName: "admin", branchId: 1 },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("saleService.recordSale refuses selling a batch whose selling_price <= 0", async () => {
    const conn = createMockConn();
    mock.method(pool, "getConnection", async () => conn);
    mock.method(userRepository, "findBranchById", async () => ({ branch_id: 1, is_active: 1 }));
    mock.method(productRepository, "findMedicineById", async () => ({ medicine_id: 1, is_active: 1 }));
    mock.method(saleRepository, "createSaleInvoice", async () => 500);
    mock.method(saleRepository, "lockBatchInventoryForSale", async () => ({
      inventory_id: 1,
      medicine_id: 1,
      batch_id: 99,
      batch_number: "ZERO-PRICE",
      quantity: 10,
      available_quantity: 10,
      selling_price: 0,
      is_expired: 0,
      is_past_removal_date: 0,
    }));

    await assert.rejects(
      () =>
        saleService.recordSale(
          { branch_id: 1, items: [{ medicine_id: 1, batch_id: 99, quantity: 1 }] },
          { userId: 2, roleName: "pharmacist", branchId: 1 },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it("chatbotService.executeChatbotAction rejects PO creation when no positive unit_cost exists and uses latest price when present", async () => {
    mock.method(supplierRepository, "findAll", async () => [{ supplier_id: 3, is_active: 1 }]);
    mock.method(productRepository, "findMedicineById", async () => ({ medicine_id: 10, is_active: 1 }));
    mock.method(pool, "execute", async () => [[]]);

    // Case 1: no historical batch price & no payload.unit_cost -> must reject with 400 (never create 0-cost PO)
    await assert.rejects(
      () =>
        chatbotService.executeChatbotAction(
          {
            action_type: "create_purchase_order",
            payload: { branch_id: 1, medicine_id: 10, quantity: 5 },
          },
          { userId: 1, roleName: "manager", branchId: 1 },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );

    // Case 2: historical positive batch purchase_price exists -> must pass it to createPurchase (not 0)
    mock.restoreAll();
    mock.method(auditLogger, "logAudit", async () => {});
    mock.method(supplierRepository, "findAll", async () => [{ supplier_id: 3, is_active: 1 }]);
    mock.method(productRepository, "findMedicineById", async () => ({ medicine_id: 10, is_active: 1 }));
    mock.method(pool, "execute", async (sql) => {
      if (String(sql).includes("FROM batches")) {
        return [[{ purchase_price: 42.5, selling_price: 60 }]];
      }
      return [[]];
    });
    let capturedOrder = null;
    mock.method(purchaseService, "createPurchase", async (order) => {
      capturedOrder = order;
      return { purchase_id: 777, ...order };
    });

    const res = await chatbotService.executeChatbotAction(
      {
        action_type: "create_purchase_order",
        payload: { branch_id: 1, medicine_id: 10, quantity: 5 },
      },
      { userId: 1, roleName: "manager", branchId: 1 },
    );
    assert.equal(res.result.purchase_id, 777);
    assert.equal(capturedOrder.items[0].unit_cost, 42.5);
  });

  it("auditService.approveRecommendation rejects purchase approval when resolved unit_cost is 0", async () => {
    const conn = createMockConn(async (sql) => {
      const q = String(sql);
      if (q.includes("FROM audit_recommendations")) {
        return [[{
          recommendation_id: "REC-001",
          audit_id: "AUD-1",
          medicine_id: 10,
          source_branch_id: null,
          destination_branch_id: 1,
          recommendation_type: "PURCHASE",
          recommended_purchase_qty: 12,
          approval_status: "PENDING",
        }]];
      }
      if (q.includes("FROM suppliers")) return [[{ supplier_id: 1 }]];
      if (q.includes("FROM batches")) return [[{ purchase_price: 0 }]];
      return [[{ live_qty: 0 }]];
    });
    mock.method(pool, "getConnection", async () => conn);

    await assert.rejects(
      () =>
        auditService.approveRecommendation(
          "REC-001",
          { note: "approve test" },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => err instanceof AppError && err.statusCode === 400,
    );
  });
});
