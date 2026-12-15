const test = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const reportRepository = require("../../src/features/reports/report.repository");
const reportService = require("../../src/features/reports/report.service");

const originalExecute = pool.execute;

test.afterEach(() => {
  pool.execute = originalExecute;
});

test("M5: operational-settings reads live DB overrides, caches for TTL, and invalidates on update", async () => {
  const opSettings = require("../../src/shared/utils/operational-settings");
  opSettings.invalidateOperationalSettingsCache();

  let dbCalls = 0;
  pool.execute = async (sql) => {
    dbCalls += 1;
    if (sql.includes("FROM monitoring_schedules")) {
      return [[{ near_expiry_days: 45, surplus_multiplier: 2.5, shortage_threshold_ratio: 1.2 }]];
    }
    if (sql.includes("FROM operational_settings")) {
      return [[
        { setting_key: "safety_stock_days", setting_value: "10" },
        { setting_key: "cycle_cover_days", setting_value: "18" },
        { setting_key: "retention_stock_days", setting_value: "12" },
        { setting_key: "default_lead_time_days", setting_value: "3" },
        { setting_key: "min_remaining_shelf_life_on_arrival_days", setting_value: "60" },
      ]];
    }
    return [[]];
  };

  const first = await opSettings.getOperationalSettings();
  assert.equal(first.near_expiry_days, 45);
  assert.equal(first.surplus_multiplier, 2.5);
  assert.equal(first.safety_stock_days, 10);
  assert.equal(first.cycle_cover_days, 18);
  assert.equal(first.min_remaining_shelf_life_on_arrival_days, 60);

  const callsAfterFirst = dbCalls;
  const cached = await opSettings.getOperationalSettings();
  assert.equal(cached.near_expiry_days, 45);
  assert.equal(dbCalls, callsAfterFirst, "second read within TTL must use cache");

  opSettings.invalidateOperationalSettingsCache();
  await opSettings.getOperationalSettings();
  assert.ok(dbCalls > callsAfterFirst, "invalidation must force fresh DB read");
});

test("M5: getExpiringBatchesReport and getSurplusStockReport use live settings defaults when params omitted", async () => {
  const opSettings = require("../../src/shared/utils/operational-settings");
  opSettings.invalidateOperationalSettingsCache();

  const observedParams = [];
  pool.execute = async (sql, params) => {
    if (sql.includes("FROM monitoring_schedules")) {
      return [[{ near_expiry_days: 50, surplus_multiplier: 3.0, shortage_threshold_ratio: 1.0 }]];
    }
    if (sql.includes("FROM operational_settings")) {
      const err = new Error("Table doesn't exist");
      err.code = "ER_NO_SUCH_TABLE";
      throw err;
    }
    observedParams.push({ sql, params });
    return [[]];
  };

  await reportRepository.getExpiringBatchesReport({ branchId: 1 });
  await reportRepository.getSurplusStockReport({ branchId: 1 });

  assert.equal(observedParams.length, 2);
  assert.equal(observedParams[0].params[0], 50, "expiring report should use live near_expiry_days=50");
  assert.equal(observedParams[1].params[2], 3, "surplus report should use live surplus_multiplier=3");
});

test("M5: getAiRoiSummary enforces anti-double-counting (Term A vs Term C disjoint, Term B separate from P&L)", async () => {
  const opSettings = require("../../src/shared/utils/operational-settings");
  opSettings.invalidateOperationalSettingsCache();

  pool.execute = async (sql) => {
    if (sql.includes("FROM monitoring_schedules")) {
      return [[{ near_expiry_days: 30, surplus_multiplier: 2.0, shortage_threshold_ratio: 1.0 }]];
    }
    if (sql.includes("FROM operational_settings")) {
      return [[]];
    }
    if (sql.includes("FROM transfers t")) {
      return [[
        // Row 1: Near-expiry batch (15 days left at transfer), 10 transferred, 8 sold before expiry
        // purchase=50, selling=80 -> MUST count ONLY in Term A (8 * 50 = 400), NEVER in Term C!
        {
          transfer_id: 101,
          batch_id: 501,
          destination_branch_id: 2,
          transferred_qty: 10,
          purchase_price: 50,
          selling_price: 80,
          days_to_expiry_at_transfer: 15,
          sold_after_transfer: 8,
          is_ai_recommended: 1,
        },
        // Row 2: Regular non-near-expiry batch (180 days left), 20 transferred, 15 sold after transfer
        // purchase=40, selling=60 -> MUST count ONLY in Term C (15 * (60 - 40) = 300), NEVER in Term A!
        {
          transfer_id: 102,
          batch_id: 502,
          destination_branch_id: 2,
          transferred_qty: 20,
          purchase_price: 40,
          selling_price: 60,
          days_to_expiry_at_transfer: 180,
          sold_after_transfer: 15,
          is_ai_recommended: 1,
        },
      ]];
    }
    if (sql.includes("expired_writeoff_cost")) {
      return [[{ expired_writeoff_cost: 120 }]];
    }
    return [[]];
  };

  assert.equal(typeof reportRepository.getAiRoiSummary, "function");
  const roi = await reportRepository.getAiRoiSummary({ branchId: 2, days: 30 });

  // Term A: 8 * 50 = 400 (near-expiry salvaged & actually sold)
  assert.equal(roi.realized_expiry_salvage_egp, 400);
  // Term C: 15 * (60 - 40) = 300 (non-near-expiry margin ONLY; Row 1 excluded!)
  assert.equal(roi.realized_stockout_margin_egp, 300);
  // Total realized P&L impact = Term A + Term C = 700 (Term B NOT summed in!)
  assert.equal(roi.total_realized_pnl_impact_egp, 700);
  // Term B (cashflow balance sheet metric kept separate): (10 * 50) + (20 * 40) = 1300
  assert.equal(roi.working_capital_freed_egp, 1300);
  assert.equal(roi.expired_writeoff_cost_egp, 120);
  assert.equal(roi.methodology.double_counting_prevented, true);
});

test("M5: reportService.getAiRoi blocks cross-branch access for branch manager", async () => {
  assert.equal(typeof reportService.getAiRoi, "function");
  await assert.rejects(
    () => reportService.getAiRoi({ branchId: 2, days: 30 }, { userId: 7, roleName: "manager", branchId: 1 }),
    (err) => err.statusCode === 403,
  );
});
