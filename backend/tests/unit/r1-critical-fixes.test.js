const test = require("node:test");
const assert = require("node:assert/strict");

const chatbotService = require("../../src/features/chatbot/chatbot.service");
const recommendationService = require("../../src/features/recommendations/recommendation.service");
const auditLogger = require("../../src/shared/utils/audit-logger");
const monitoringRepository = require("../../src/features/monitoring/monitoring.repository");
const branchRepository = require("../../src/features/branches/branch.repository");
const pool = require("../../src/config/db");

test("R1.1: chatbotService.executeChatbotAction passes 3 arguments (recId, {}, user) to approveRecommendation", async () => {
  const origApprove = recommendationService.approveRecommendation;
  const origLog = auditLogger.logAudit;
  const origExecute = pool.execute;
  let capturedArgs = null;

  pool.execute = async () => [[]];
  recommendationService.approveRecommendation = async (...args) => {
    capturedArgs = args;
    return { recommendation_id: args[0], status: "approved" };
  };
  auditLogger.logAudit = async () => {};

  try {
    const adminUser = { userId: 1, roleName: "admin", branchId: 1 };
    const out = await chatbotService.executeChatbotAction(
      {
        action_type: "decide_recommendation",
        payload: { recommendation_id: 42, decision: "approve" },
      },
      adminUser,
    );

    assert.equal(out.action_type, "decide_recommendation");
    assert.ok(Array.isArray(capturedArgs));
    assert.equal(capturedArgs.length, 3);
    assert.equal(capturedArgs[0], 42);
    assert.deepEqual(capturedArgs[1], {});
    assert.deepEqual(capturedArgs[2], adminUser);
  } finally {
    recommendationService.approveRecommendation = origApprove;
    auditLogger.logAudit = origLog;
    pool.execute = origExecute;
  }
});

test("R1.1: monitoringRepository.updateAlertStatus handles empty/non-whitelisted fields without ReferenceError", async () => {
  const origExecute = pool.execute;
  const calls = [];
  pool.execute = async (sql, params) => {
    calls.push({ sql, params });
    return [[{ alert_id: "ALT-1", status: "Active" }]];
  };

  try {
    const alert = await monitoringRepository.updateAlertStatus("ALT-1", { disallowed_col: "x" });
    assert.equal(alert.alert_id, "ALT-1");
    assert.equal(calls.length, 1);
    assert.match(calls[0].sql, /SELECT a\.\*/);
  } finally {
    pool.execute = origExecute;
  }
});

test("R1.1: branchRepository.deleteBranchCascade cleans M5/M7/M8 tables and preserves audit_logs hash chain", async () => {
  const origGetConn = pool.getConnection;
  const executedSql = [];
  const fakeConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql) => {
      executedSql.push(sql);
      if (/SELECT user_id FROM users/.test(sql)) {
        return [[{ user_id: 10 }, { user_id: 11 }]];
      }
      if (/DELETE FROM branches/.test(sql)) {
        return [{ affectedRows: 1 }];
      }
      return [{ affectedRows: 0 }];
    },
  };

  pool.getConnection = async () => fakeConn;

  try {
    const res = await branchRepository.deleteBranchCascade(99);
    assert.equal(res.deleted_rows, 1);
    assert.equal(res.deleted_users_count, 2);

    const joined = executedSql.join("\n");
    assert.match(joined, /DELETE FROM inventory_scraps/);
    assert.match(joined, /DELETE FROM cycle_counts/);
    assert.match(joined, /DELETE FROM supplier_returns/);
    assert.match(joined, /DELETE FROM location_transfers/);
    assert.match(joined, /DELETE FROM inventory_location_stock/);
    assert.match(joined, /DELETE FROM branch_locations/);
    assert.match(joined, /DELETE FROM branch_orderpoints/);
    assert.match(joined, /UPDATE audit_logs SET user_id = NULL/);
    assert.doesNotMatch(joined, /DELETE FROM audit_logs/);
  } finally {
    pool.getConnection = origGetConn;
  }
});
