const test = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const monitoringScheduler = require("../../src/features/monitoring/monitoring.scheduler");
const monitoringRepo = require("../../src/features/monitoring/monitoring.repository");
const auditRepo = require("../../src/features/audits/audit.repository");
const { syncValidatedRecommendations } = require("../../src/shared/utils/recommendation-sync");
const {
  bruteForceGuard,
  recordFailedLogin,
  clearFailedLogins,
} = require("../../src/shared/middleware/brute-force.middleware");
const chatbotController = require("../../src/features/chatbot/chatbot.controller");
const chatbotService = require("../../src/features/chatbot/chatbot.service");

const origExecute = pool.execute;
const origGetConnection = pool.getConnection;

test.afterEach(() => {
  pool.execute = origExecute;
  pool.getConnection = origGetConnection;
});

test("MED-01: updateSettings rejects boolean/whitespace numeric values with 400", async () => {
  await assert.rejects(
    () => monitoringScheduler.updateSettings({ safety_stock_days: true }, { userId: 1, fullName: "Admin" }),
    (err) => err.statusCode === 400,
  );
  await assert.rejects(
    () => monitoringScheduler.updateSettings({ retention_stock_days: "   " }, { userId: 1, fullName: "Admin" }),
    (err) => err.statusCode === 400,
  );
});

test("MED-03 & LOW-01: getStatus scopes counts and hides admin schedule for managers; getAlerts handles array q without 500", async () => {
  const origGetSettings = monitoringRepo.getSettings;
  const origGetExecs = monitoringRepo.getExecutions;
  const origGetAlerts = monitoringRepo.getAlerts;
  const origFindAudits = auditRepo.findAllAudits;

  monitoringRepo.getSettings = async () => ({
    enabled: true,
    is_paused: false,
    monitoring_interval_minutes: 15,
    near_expiry_days: 30,
    next_run_at: "2026-12-16T00:00:00Z",
    last_run_at: "2026-12-15T23:45:00Z",
  });
  monitoringRepo.getExecutions = async () => [];
  monitoringRepo.getAlerts = async () => [
    { alert_id: "A1", branch_id: 1, status: "Open", severity: "Critical", medicine_name: "Panadol", title: "Low", description: "" },
    { alert_id: "A2", branch_id: 2, status: "Open", severity: "Critical", medicine_name: "Concor", title: "Low", description: "" },
  ];
  auditRepo.findAllAudits = async () => [];
  pool.execute = async () => [[
    { status: "pending", target_branch_id: 1, source_branch_id: null },
    { status: "pending", target_branch_id: 2, source_branch_id: 3 },
  ]];

  try {
    const managerStatus = await monitoringScheduler.getStatus({ userId: 5, roleName: "manager", branchId: 1 });
    assert.equal(managerStatus.open_alerts_count, 1);
    assert.equal(managerStatus.pending_recommendations_count, 1);
    assert.equal(managerStatus.schedule.monitoring_interval_minutes, undefined, "admin schedule fields must be hidden from manager");

    // LOW-01: Express parses ?q=a&q=b as array — must not throw TypeError
    const filtered = await monitoringScheduler.getAlerts({ q: ["panadol", "other"] }, { userId: 1, roleName: "admin", branchId: null });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].alert_id, "A1");
  } finally {
    monitoringRepo.getSettings = origGetSettings;
    monitoringRepo.getExecutions = origGetExecs;
    monitoringRepo.getAlerts = origGetAlerts;
    auditRepo.findAllAudits = origFindAudits;
  }
});

test("MED-04: syncValidatedRecommendations aborts on GET_LOCK timeout and preserves split TRANSFER+PURCHASE legs", async () => {
  const insertedTypes = [];
  let lockReturn = 0;

  pool.getConnection = async () => ({
    execute: async (sql, params) => {
      if (sql.includes("GET_LOCK")) return [[{ locked: lockReturn }]];
      if (sql.includes("RELEASE_LOCK")) return [[{ released: 1 }]];
      if (sql.includes("SELECT recommendation_id FROM ai_recommendations")) {
        // Dedup check includes recommendation_type
        const match = insertedTypes.find((t) => t === params[2]);
        return [match ? [{ recommendation_id: 1 }] : []];
      }
      if (sql.includes("INSERT INTO ai_recommendations")) {
        insertedTypes.push(params[0]);
        return [{ insertId: insertedTypes.length }];
      }
      return [[]];
    },
    release: () => {},
  });

  const recs = [
    { validation_status: "VALIDATED", recommendation_type: "TRANSFER", source_branch_id: 1, destination_branch_id: 2, medicine_id: 10, proposed_transfer_qty: 20 },
    { validation_status: "VALIDATED", recommendation_type: "PURCHASE", source_branch_id: null, destination_branch_id: 2, medicine_id: 10, recommended_purchase_qty: 30 },
  ];

  // When GET_LOCK returns 0 (timeout), must skip without inserting!
  const skipped = await syncValidatedRecommendations(recs);
  assert.equal(skipped.inserted, 0);
  assert.equal(skipped.skippedLockTimeout, true);

  // When GET_LOCK returns 1, BOTH transfer leg and purchase leg must be persisted!
  lockReturn = 1;
  const ok = await syncValidatedRecommendations(recs);
  assert.equal(ok.inserted, 2);
  assert.deepEqual(insertedTypes, ["transfer", "purchase"]);
});

test("MED-05: bruteForceGuard locks attacking IP without remotely locking out legitimate branch IP", async () => {
  const targetEmail = "admin-dos-test@pharmacy.test";
  clearFailedLogins(targetEmail, "1.1.1.1");
  clearFailedLogins(targetEmail, "2.2.2.2");

  for (let i = 0; i < 5; i += 1) {
    await recordFailedLogin(targetEmail, "1.1.1.1", { applyDelay: false });
  }

  let attackerErr = null;
  bruteForceGuard({ body: { email: targetEmail }, ip: "1.1.1.1" }, { setHeader: () => {} }, (err) => {
    attackerErr = err;
  });
  assert.equal(attackerErr?.statusCode, 429, "attacker IP must be locked");

  let branchErr = null;
  bruteForceGuard({ body: { email: targetEmail }, ip: "2.2.2.2" }, { setHeader: () => {} }, (err) => {
    branchErr = err;
  });
  assert.equal(branchErr, undefined, "legitimate branch IP must NOT be remotely locked out");

  clearFailedLogins(targetEmail, "1.1.1.1");
});

test("LOW-01: chatbotController.askStream sanitizes unexpected internal error messages", async () => {
  const origAsk = chatbotService.askChatbot;
  chatbotService.askChatbot = async () => {
    throw new Error("ER_ACCESS_DENIED_ERROR internal DB details");
  };
  let written = "";
  const req = { body: { question: "hello" }, user: { userId: 1, roleName: "admin" }, on: () => {} };
  const res = {
    writableEnded: false,
    setHeader: () => {},
    write: (chunk) => { written += chunk; },
    end: () => { res.writableEnded = true; },
  };
  try {
    await chatbotController.askStream(req, res);
    assert.ok(!written.includes("ER_ACCESS_DENIED_ERROR"), "must not leak internal DB errors over SSE");
    assert.ok(written.includes("Chatbot request failed."));
  } finally {
    chatbotService.askChatbot = origAsk;
  }
});

test("Telemetry rolling window: getAgentsTelemetry computes success/avg over latest 20 runs only", async () => {
  const origGetSettings = monitoringRepo.getSettings;
  const origGetExecs = monitoringRepo.getExecutions;

  monitoringRepo.getSettings = async () => ({ enabled: true, is_paused: false, next_run_at: null });
  // 20 recent Healthy runs (2000ms) followed by 50 old Failed runs (60000ms)
  const fakeExecs = [
    ...Array.from({ length: 20 }, (_, i) => ({
      agent_id: "monitoring-agent",
      status: "Healthy",
      duration_ms: 2000,
      started_at: `2026-12-15T19:${String(20 - i).padStart(2, "0")}:00Z`,
    })),
    ...Array.from({ length: 50 }, (_, i) => ({
      agent_id: "monitoring-agent",
      status: "Failed",
      duration_ms: 60000,
      started_at: `2026-12-14T10:${String(i).padStart(2, "0")}:00Z`,
    })),
  ];
  monitoringRepo.getExecutions = async () => fakeExecs;

  try {
    const telemetry = await monitoringScheduler.getAgentsTelemetry();
    const mon = telemetry.find((a) => a.agent_id === "monitoring-agent");
    assert.equal(mon.total_executions, 20);
    assert.equal(mon.successful_executions, 20);
    assert.equal(mon.failed_executions, 0);
    assert.equal(mon.avg_execution_duration_ms, 2000);
  } finally {
    monitoringRepo.getSettings = origGetSettings;
    monitoringRepo.getExecutions = origGetExecs;
  }
});
