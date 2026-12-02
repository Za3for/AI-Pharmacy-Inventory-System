const { describe, it, after } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const userRepository = require("../../src/features/users/user.repository");
const branchRepository = require("../../src/features/branches/branch.repository");
const roleRepository = require("../../src/features/roles/role.repository");
const productRepository = require("../../src/features/products/product.repository");
const supplierRepository = require("../../src/features/suppliers/supplier.repository");
const inventoryRepository = require("../../src/features/inventory/inventory.repository");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const saleRepository = require("../../src/features/sales/sale.repository");
const reportRepository = require("../../src/features/reports/report.repository");

describe("Database Connectivity & Repository Smoke Tests", () => {
  after(async () => {
    await pool.end();
  });

  it("connects to MySQL and verifies all core tables exist", async () => {
    const conn = await pool.getConnection();
    try {
      const [ping] = await conn.query("SELECT 1 AS ok");
      assert.equal(ping[0].ok, 1);

      const [cols] = await conn.query("SHOW COLUMNS FROM users LIKE 'account_status'");
      assert.equal(cols.length, 1);

      const requiredTables = [
        "users",
        "roles",
        "branches",
        "categories",
        "medicines",
        "batches",
        "suppliers",
        "inventory",
        "stock_movements",
        "purchases",
        "purchase_items",
        "transfers",
        "transfer_items",
        "audit_logs",
      ];

      const [tables] = await conn.query("SHOW TABLES");
      const tableNames = new Set(tables.map((t) => Object.values(t)[0]));
      for (const name of requiredTables) {
        assert.ok(tableNames.has(name), `Expected table '${name}' to exist`);
      }
    } finally {
      conn.release();
    }
  });

  it("all feature repository read queries execute cleanly against live MySQL", async () => {
    const adminRole = await userRepository.findRoleById(1);
    assert.equal(adminRole.role_name, "admin");

    assert.ok(Array.isArray(await roleRepository.findAll()));
    assert.ok(Array.isArray(await branchRepository.findAll()));
    assert.ok(Array.isArray(await userRepository.getAllUsers()));
    assert.ok(Array.isArray(await productRepository.findAllCategories()));
    assert.ok(Array.isArray(await productRepository.findAllMedicines()));
    assert.ok(Array.isArray(await productRepository.findAllBatches()));
    assert.ok(Array.isArray(await supplierRepository.findAll()));
    assert.ok(Array.isArray(await inventoryRepository.findInventory()));
    assert.ok(Array.isArray(await inventoryRepository.findMovements()));
    assert.ok(Array.isArray(await purchaseRepository.findAll()));
    assert.ok(Array.isArray(await saleRepository.findSales()));

    const dashboard = await reportRepository.getDashboardStats();
    assert.equal(typeof dashboard.total_units, "number");
    assert.ok(Array.isArray(await reportRepository.getLowStockReport()));
    assert.ok(Array.isArray(await reportRepository.getSurplusStockReport()));
    assert.ok(Array.isArray(await reportRepository.getExpiringBatchesReport()));
    assert.ok(Array.isArray(await reportRepository.getSalesSummaryReport()));
    assert.ok(Array.isArray(await reportRepository.getAuditLogs()));
  });
});
