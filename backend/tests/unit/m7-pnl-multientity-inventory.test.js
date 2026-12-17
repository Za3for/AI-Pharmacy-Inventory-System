const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const inventoryService = require("../../src/features/inventory/inventory.service");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const reportService = require("../../src/features/reports/report.service");
const reportRepository = require("../../src/features/reports/report.repository");
const branchService = require("../../src/features/branches/branch.service");
const branchRepository = require("../../src/features/branches/branch.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const { encryptSecret, decryptSecret } = require("../../src/shared/utils/crypto-secrets");

const orig = {
  execute: pool.execute,
  findBlindCycleCountClassATasks: inventoryRepository.findBlindCycleCountClassATasks,
  findReturnWindowBatches: inventoryRepository.findReturnWindowBatches,
  findDeadStockItems: inventoryRepository.findDeadStockItems,
  findByIdBranch: branchRepository.findById,
  updateBranch: branchRepository.updateBranch,
  logAudit: auditLogger.logAudit,
};

afterEach(() => {
  pool.execute = orig.execute;
  inventoryRepository.findBlindCycleCountClassATasks = orig.findBlindCycleCountClassATasks;
  inventoryRepository.findReturnWindowBatches = orig.findReturnWindowBatches;
  inventoryRepository.findDeadStockItems = orig.findDeadStockItems;
  branchRepository.findById = orig.findByIdBranch;
  branchRepository.updateBranch = orig.updateBranch;
  auditLogger.logAudit = orig.logAudit;
});

describe("Milestone M7 — Return Window, Dead Stock, Blind Cycle Count, Branch P&L & Multi-Entity", () => {
  it("M7.1: Blind Class-A Cycle Count omits system quantity and blocks cross-branch IDOR", async () => {
    await assert.rejects(
      () =>
        inventoryService.getBlindCycleCountTasks(
          { branchId: 99 },
          { userId: 4, roleName: "inventory_staff", branchId: 2 },
        ),
      (err) => err.statusCode === 403,
    );

    pool.execute = async () => [
      [
        {
          branch_id: 2,
          branch_name: "Maadi",
          batch_id: 10,
          batch_number: "B-10",
          expiry_date: "2028-01-01",
          medicine_id: 5,
          medicine_name: "Augmentin",
          barcode: "62210001",
          unit: "Box",
        },
      ],
      [],
    ];

    const tasks = await inventoryService.getBlindCycleCountTasks(
      {},
      { userId: 4, roleName: "inventory_staff", branchId: 2 },
    );
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].abc_class, "A");
    assert.equal(tasks[0].quantity, undefined, "blind task must NOT expose system quantity");
    assert.equal(tasks[0].system_quantity, undefined);
  });

  it("M7.2: Branch P&L separates COGS, Scrap, and OPEX and flags bleeding branches", async () => {
    await assert.rejects(
      () =>
        reportService.getBranchPnl(
          { branchId: 5 },
          { userId: 2, roleName: "manager", branchId: 1 },
        ),
      (err) => err.statusCode === 403,
    );

    let step = 0;
    pool.execute = async () => {
      step += 1;
      if (step === 1) return [[{ branch_id: 1, branch_name: "Maadi", branch_code: "BR-01" }], []];
      if (step === 2) return [[{ branch_id: 1, revenue: 10000, cogs: 8000 }], []];
      if (step === 3) return [[{ branch_id: 1, scrap_loss: 500 }], []];
      return [[{ branch_id: 1, total_opex: 2000 }], []];
    };

    const pnl = await reportRepository.getBranchPnlReport({ branchId: 1 });
    assert.equal(pnl.items.length, 1);
    assert.equal(pnl.items[0].revenue, 10000);
    assert.equal(pnl.items[0].cogs, 8000);
    assert.equal(pnl.items[0].gross_profit, 2000);
    assert.equal(pnl.items[0].scrap_loss, 500);
    assert.equal(pnl.items[0].opex, 2000);
    assert.equal(pnl.items[0].net_profit, -500);
    assert.equal(pnl.items[0].is_bleeding, true);
  });

  it("M7.3: AES-256-GCM encrypts eta_client_secret, redacts audit log, and strips ciphertext from response", async () => {
    const cipher = encryptSecret("eta-live-secret-999");
    assert.ok(cipher.startsWith("v1:"));
    assert.notEqual(cipher, "eta-live-secret-999");
    assert.equal(decryptSecret(cipher), "eta-live-secret-999");

    let persistedFields = null;
    let auditLogged = null;
    branchRepository.findById = async () => ({
      branch_id: 1,
      branch_name: "Maadi",
      branch_code: "BR-01",
      tax_registration_no: "123-456-789",
      gln_code: "6220000000001",
      eta_pos_serial: "POS-01",
      eta_client_id: "client-1",
      eta_client_secret_enc: cipher,
      has_eta_secret: 1,
      is_active: 1,
      user_count: 3,
    });
    branchRepository.updateBranch = async (_id, fields) => {
      persistedFields = fields;
      return 1;
    };
    auditLogger.logAudit = async (entry) => {
      auditLogged = entry;
    };

    const updated = await branchService.updateBranch(
      1,
      { tax_registration_no: "123-456-789", eta_client_secret: "eta-live-secret-999" },
      1,
    );

    assert.ok(persistedFields.eta_client_secret_enc.startsWith("v1:"));
    assert.equal(persistedFields.eta_client_secret, undefined);
    assert.equal(auditLogged.details.eta_client_secret, "[ENCRYPTED_UPDATED]");
    assert.equal(updated.eta_client_secret, undefined);
    assert.equal(updated.eta_client_secret_enc, undefined);
    assert.equal(updated.has_eta_secret, true);
  });
});
