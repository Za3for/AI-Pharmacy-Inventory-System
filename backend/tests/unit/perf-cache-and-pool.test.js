const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const env = require("../../src/config/env");
const reportRepository = require("../../src/features/reports/report.repository");
const { withTransaction } = require("../../src/shared/utils/branch-scope");
const { passwordLimiter } = require("../../src/shared/middleware/rate-limit.middleware");

describe("Report 30s TTL cache and in-flight deduplication", () => {
  let origExecute;

  beforeEach(() => {
    origExecute = pool.execute;
    reportRepository.setReportCacheTestMode(true);
  });

  afterEach(() => {
    pool.execute = origExecute;
    reportRepository.setReportCacheTestMode(false);
  });

  it("caches getDashboardStats per branchId and invalidates on clearReportCache()", async () => {
    let calls = 0;
    pool.execute = async (sql) => {
      calls += 1;
      if (sql.includes("system_settings")) return [[], []];
      if (sql.includes("tracked_medicines")) {
        return [[{ tracked_medicines: 100, total_units: 500, available_units: 490, total_cost_value: 1000, total_retail_value: 1500, expired_batches_count: 1, expiring_soon_batches_count: 2 }], []];
      }
      if (sql.includes("pending_users")) {
        return [[{ pending_users: 0, pending_purchases: 1, pending_transfers: 2 }], []];
      }
      return [[{ units_sold_today: 5, revenue_today: 250 }], []];
    };

    const first = await reportRepository.getDashboardStats(null);
    const callsAfterFirst = calls;
    const second = await reportRepository.getDashboardStats(null);

    assert.equal(second.total_units, 500);
    assert.equal(calls, callsAfterFirst, "second call for same branchId must hit 30s TTL cache");
    assert.deepEqual(second, first);

    // Different branchId must use a separate cache key (no cross-branch leakage)
    await reportRepository.getDashboardStats(3);
    assert.ok(calls > callsAfterFirst, "different branchId must not reuse all-branches cache");

    // clearReportCache() forces a fresh DB query
    const callsBeforeClear = calls;
    reportRepository.clearReportCache();
    await reportRepository.getDashboardStats(null);
    assert.ok(calls > callsBeforeClear, "clearReportCache() must invalidate cached report");
  });

  it("deduplicates concurrent in-flight getLowStockReport requests", async () => {
    let calls = 0;
    pool.execute = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return [[{ branch_id: 1, branch_name: "Maadi", medicine_id: 7, medicine_name: "Panadol", unit: "Box", minimum_stock: 10, usable_available_quantity: 2 }], []];
    };

    const [a, b, c] = await Promise.all([
      reportRepository.getLowStockReport(1),
      reportRepository.getLowStockReport(1),
      reportRepository.getLowStockReport(1),
    ]);

    assert.equal(calls, 1, "3 concurrent identical calls should execute only 1 DB query");
    assert.equal(a.length, 1);
    assert.equal(a[0].shortage_amount, 8);
    assert.deepEqual(b, a);
    assert.deepEqual(c, a);
  });

  it("invalidates report cache automatically after withTransaction commits", async () => {
    let calls = 0;
    pool.execute = async () => {
      calls += 1;
      return [[{ branch_id: 1, branch_name: "Maadi", medicine_id: 7, medicine_name: "Panadol", unit: "Box", minimum_stock: 10, usable_available_quantity: 2 }], []];
    };

    await reportRepository.getLowStockReport(1);
    await reportRepository.getLowStockReport(1);
    assert.equal(calls, 1, "second read before commit should hit cache");

    const fakePool = {
      getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
      }),
    };
    await withTransaction(fakePool, async () => "ok");

    await reportRepository.getLowStockReport(1);
    assert.equal(calls, 2, "read after committed transaction must re-query MySQL");
  });

  it("env.parseCorsOrigin fails closed in production and allows explicit origins", () => {
    assert.throws(() => env.parseCorsOrigin("", "production"), /CORS_ORIGIN/);
    assert.throws(() => env.parseCorsOrigin("*", "production"), /CORS_ORIGIN/);
    assert.deepEqual(
      env.parseCorsOrigin("https://app.example.com, https://admin.example.com", "production"),
      ["https://app.example.com", "https://admin.example.com"],
    );
    assert.equal(env.parseCorsOrigin("", "development"), "*");
  });

  it("passwordLimiter enforces max 5 attempts per window", async () => {
    passwordLimiter.resetAll();
    const runOnce = () =>
      new Promise((resolve) => {
        const req = { ip: "10.99.0.1", headers: {}, socket: { remoteAddress: "10.99.0.1" } };
        const res = { setHeader: () => {}, getHeader: () => undefined };
        passwordLimiter(req, res, (err) => resolve(err || null));
      });

    for (let i = 0; i < 5; i += 1) {
      assert.equal(await runOnce(), null, `attempt ${i + 1} should pass`);
    }
    const sixth = await runOnce();
    assert.ok(sixth && sixth.statusCode === 429, "6th attempt must be blocked with 429");
    passwordLimiter.resetAll();
  });
});
