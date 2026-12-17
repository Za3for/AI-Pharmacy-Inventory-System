const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const env = require("../../src/config/env");
const pool = require("../../src/config/db");
const authService = require("../../src/features/auth/auth.service");
const authenticateToken = require("../../src/shared/middleware/auth.middleware");
const userRepository = require("../../src/features/users/user.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const recommendationService = require("../../src/features/recommendations/recommendation.service");
const recommendationRepository = require("../../src/features/recommendations/recommendation.repository");
const saleRepository = require("../../src/features/sales/sale.repository");
const productRepository = require("../../src/features/products/product.repository");
const supplierRepository = require("../../src/features/suppliers/supplier.repository");
const purchaseRepository = require("../../src/features/purchases/purchase.repository");
const { assertDemoSeedAllowed: assertSeedDemo } = require("../../src/scripts/seed-demo");
const { assertDemoSeedAllowed: assertSeedRandom } = require("../../src/db/seedLargeRandom");

const REPO_ROOT = path.resolve(__dirname, "../../..");

describe("Tasks 1, 2, 3 — Security Cleanup, JWT token_version Revocation & AI Freshness", () => {
  const originals = {
    findByEmail: userRepository.findByEmail,
    findById: userRepository.findById,
    findByIdWithPassword: userRepository.findByIdWithPassword,
    updatePassword: userRepository.updatePassword,
    incrementTokenVersion: userRepository.incrementTokenVersion,
    logAudit: auditLogger.logAudit,
    getConnection: pool.getConnection,
    lockForUpdate: recommendationRepository.lockForUpdate,
    markReviewedStatus: recommendationRepository.markReviewedStatus,
    markExecuted: recommendationRepository.markExecuted,
    findRecById: recommendationRepository.findById,
    lockFefoBatches: saleRepository.lockFefoBatchesForMedicine,
    findMedById: productRepository.findMedicineById,
    findSupplierById: supplierRepository.findById,
    createPurchase: purchaseRepository.createPurchase,
    createPurchaseItem: purchaseRepository.createPurchaseItem,
  };

  afterEach(() => {
    userRepository.findByEmail = originals.findByEmail;
    userRepository.findById = originals.findById;
    userRepository.findByIdWithPassword = originals.findByIdWithPassword;
    userRepository.updatePassword = originals.updatePassword;
    userRepository.incrementTokenVersion = originals.incrementTokenVersion;
    auditLogger.logAudit = originals.logAudit;
    pool.getConnection = originals.getConnection;
    recommendationRepository.lockForUpdate = originals.lockForUpdate;
    recommendationRepository.markReviewedStatus = originals.markReviewedStatus;
    recommendationRepository.markExecuted = originals.markExecuted;
    recommendationRepository.findById = originals.findRecById;
    saleRepository.lockFefoBatchesForMedicine = originals.lockFefoBatches;
    productRepository.findMedicineById = originals.findMedById;
    supplierRepository.findById = originals.findSupplierById;
    purchaseRepository.createPurchase = originals.createPurchase;
    purchaseRepository.createPurchaseItem = originals.createPurchaseItem;
  });

  it("Task 1: docs have no exposed passwords, schema.sql has no DROP DATABASE, and demo seeds block production", () => {
    const readme = fs.readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
    const deployDemo = fs.readFileSync(path.join(REPO_ROOT, "DEPLOY_DEMO.md"), "utf8");
    const schemaSql = fs.readFileSync(path.join(REPO_ROOT, "database/schema.sql"), "utf8");

    for (const pattern of [
      /IDENTIFIED\s+BY\s+'[^'<]/i,
      /\|\s*[^|]*@[^|]+\s*\|\s*[^|]*(?:@|!|#)\d+/i,
      /DB_PASSWORD`?\s*\|\s*`?(?!<|your_)(?=[A-Za-z0-9!@#$%^&*_-]*\d)[A-Za-z0-9!@#$%^&*_-]{6,}/i,
    ]) {
      assert.equal(pattern.test(readme), false, `README.md matched credential leak pattern ${pattern}`);
      assert.equal(pattern.test(deployDemo), false, `DEPLOY_DEMO.md matched credential leak pattern ${pattern}`);
    }
    assert.equal(/DROP\s+DATABASE/i.test(schemaSql), false, "schema.sql must not contain DROP DATABASE");

    for (const guard of [assertSeedDemo, assertSeedRandom]) {
      assert.throws(() => guard({ NODE_ENV: "production", ALLOW_DEMO_SEED: "true" }), /production/i);
      assert.throws(() => guard({ NODE_ENV: "development" }), /ALLOW_DEMO_SEED/i);
      assert.doesNotThrow(() => guard({ NODE_ENV: "development", ALLOW_DEMO_SEED: "true" }));
    }
  });

  it("Task 2: JWT embeds tv and old token is immediately rejected (401) after logout or deactivation", async () => {
    const pwHash = await bcrypt.hash("StrongPass!123", 4);
    let currentTv = 1;
    let currentStatus = "active";

    userRepository.findByEmail = async () => ({
      user_id: 42,
      branch_id: 1,
      branch_is_active: 1,
      role_id: 3,
      role_name: "pharmacist",
      full_name: "Test Pharmacist",
      email: "pharm@test.local",
      password_hash: pwHash,
      account_status: currentStatus,
      token_version: currentTv,
    });
    userRepository.findById = async () => ({
      user_id: 42,
      branch_id: 1,
      branch_is_active: 1,
      role_id: 3,
      role_name: "pharmacist",
      full_name: "Test Pharmacist",
      email: "pharm@test.local",
      account_status: currentStatus,
      token_version: currentTv,
    });
    userRepository.incrementTokenVersion = async () => {
      currentTv += 1;
      return 1;
    };
    auditLogger.logAudit = async () => {};

    const { token } = await authService.login("pharm@test.local", "StrongPass!123", "127.0.0.1");
    const decoded = jwt.verify(token, env.jwt.secret);
    assert.equal(decoded.tv, 1);

    const runMiddleware = (tok) =>
      new Promise((resolve) => {
        const req = { headers: { authorization: `Bearer ${tok}` } };
        authenticateToken(req, {}, (err) => resolve({ err, req }));
      });

    // Valid before logout
    const beforeLogout = await runMiddleware(token);
    assert.equal(beforeLogout.err, undefined);
    assert.equal(beforeLogout.req.user.userId, 42);

    // Logout increments token_version -> old token immediately rejected with 401
    await authService.logout(42);
    assert.equal(currentTv, 2);

    const afterLogout = await runMiddleware(token);
    assert.ok(afterLogout.err);
    assert.equal(afterLogout.err.statusCode, 401);
    assert.match(afterLogout.err.message, /revoked/i);

    // Re-login gets tv=2; then simulate admin deactivation (increments tv -> 3 & sets status='inactive')
    const { token: token2 } = await authService.login("pharm@test.local", "StrongPass!123", "127.0.0.1");
    assert.equal(jwt.verify(token2, env.jwt.secret).tv, 2);
    currentTv = 3;
    currentStatus = "inactive";

    const afterDeactivate = await runMiddleware(token2);
    assert.ok(afterDeactivate.err);
    assert.equal(afterDeactivate.err.statusCode, 401);
    assert.match(afterDeactivate.err.message, /revoked/i);
  });

  it("Task 3: approveRecommendation blocks stale recommendation with 409 STALE_RECOMMENDATION when target stock recovered", async () => {
    const fakeConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    };
    pool.getConnection = async () => fakeConn;

    let markedStatus = null;
    let loggedAction = null;
    recommendationRepository.lockForUpdate = async () => ({
      recommendation_id: 77,
      recommendation_type: "purchase",
      target_branch_id: 2,
      source_branch_id: null,
      medicine_id: 10,
      recommended_quantity: 20,
      status: "pending",
    });
    recommendationRepository.markReviewedStatus = async (_conn, _id, { status }) => {
      markedStatus = status;
    };
    auditLogger.logAudit = async ({ action }) => {
      loggedAction = action;
    };
    productRepository.findMedicineById = async () => ({
      medicine_id: 10,
      minimum_stock: 20,
      is_active: true,
    });
    // Target branch now has 100 units (>= threshold max(20*2, 20+20) = 40) -> STALE!
    saleRepository.lockFefoBatchesForMedicine = async () => [
      { batch_id: 501, available_quantity: 100 },
    ];

    await assert.rejects(
      () =>
        recommendationService.approveRecommendation(
          77,
          { supplier_id: 1, unit_cost: 50 },
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => err.statusCode === 409 && err.code === "STALE_RECOMMENDATION" && /STALE_RECOMMENDATION/.test(err.message),
    );
    assert.equal(markedStatus, "expired");
    assert.equal(loggedAction, "RECOMMENDATION_MARKED_STALE");
  });

  it("Task 3 (Transfer Source Freshness): rejects with 409 STALE_RECOMMENDATION when source branch surplus disappears below minimum_stock", async () => {
    const fakeConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    };
    pool.getConnection = async () => fakeConn;

    let markedStatus = null;
    recommendationRepository.lockForUpdate = async () => ({
      recommendation_id: 78,
      recommendation_type: "transfer",
      source_branch_id: 1,
      target_branch_id: 2,
      medicine_id: 10,
      recommended_quantity: 20,
      status: "pending",
    });
    recommendationRepository.markReviewedStatus = async (_conn, _id, { status }) => {
      markedStatus = status;
    };
    auditLogger.logAudit = async () => {};
    productRepository.findMedicineById = async () => ({
      medicine_id: 10,
      minimum_stock: 20,
      is_active: true,
    });
    // Target branch (2) is still low (5 units), but Source branch (1) dropped to 25 units
    // Transferring 20 would leave only 5 (< minimum_stock 20) -> surplus disappeared!
    saleRepository.lockFefoBatchesForMedicine = async (_conn, branchId) =>
      branchId === 2
        ? [{ batch_id: 601, available_quantity: 5 }]
        : [{ batch_id: 602, available_quantity: 25 }];

    await assert.rejects(
      () =>
        recommendationService.approveRecommendation(
          78,
          {},
          { userId: 1, roleName: "admin", branchId: null },
        ),
      (err) => err.statusCode === 409 && err.code === "STALE_RECOMMENDATION" && /surplus disappeared/i.test(err.message),
    );
    assert.equal(markedStatus, "expired");
  });
});
