const { describe, it, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const auditRepository = require("../../src/features/audits/audit.repository");
const auditService = require("../../src/features/audits/audit.service");
const chatbotService = require("../../src/features/chatbot/chatbot.service");
const monitoringScheduler = require("../../src/features/monitoring/monitoring.scheduler");
const reportRepository = require("../../src/features/reports/report.repository");

describe("Milestone 4 — Stability, Concurrency Locks, Error Logging & Shutdown (P1)", () => {
  afterEach(() => {
    mock.restoreAll();
    if (typeof monitoringScheduler.stopScheduler === "function") {
      monitoringScheduler.stopScheduler();
    }
  });

  it("auditService.startAudit coalesces concurrent requests into a single audit creation", async () => {
    let createdCount = 0;
    const audits = [];
    mock.method(auditRepository, "findAllAudits", async () => {
      await new Promise((r) => setTimeout(r, 15));
      return [...audits];
    });
    mock.method(auditRepository, "createAudit", async (a) => {
      createdCount += 1;
      audits.unshift(a);
      return a;
    });
    mock.method(auditRepository, "upsertAuditEvent", async () => {});
    mock.method(auditRepository, "updateAudit", async () => {});
    mock.method(global, "setImmediate", () => {});

    const admin = { userId: 1, roleName: "admin", branchId: null, fullName: "Admin" };
    const [a1, a2] = await Promise.all([
      auditService.startAudit({ scope: "FULL_INVENTORY", branchIds: [] }, admin),
      auditService.startAudit({ scope: "FULL_INVENTORY", branchIds: [] }, admin),
    ]);

    assert.equal(createdCount, 1);
    assert.equal(a1.audit_id, a2.audit_id);
  });

  it("syncValidatedRecommendations prevents duplicate pending inserts under concurrent calls", async () => {
    const { syncValidatedRecommendations } = require("../../src/shared/utils/recommendation-sync");
    const pendingSet = new Set();
    let insertCount = 0;

    const fakeConn = {
      execute: async (sql, params) => {
        const q = String(sql);
        if (q.includes("GET_LOCK")) return [[{ locked: 1 }]];
        if (q.includes("RELEASE_LOCK")) return [[{ released: 1 }]];
        if (q.includes("FROM ai_recommendations")) {
          const key = `${params[0]}:${params[1]}`;
          return [pendingSet.has(key) ? [{ recommendation_id: 1 }] : []];
        }
        if (q.includes("FROM transfers") || q.includes("FROM purchases")) return [[]];
        if (q.includes("INSERT INTO ai_recommendations")) {
          await new Promise((r) => setTimeout(r, 10));
          const key = `${params[1]}:${params[3]}`;
          pendingSet.add(key);
          insertCount += 1;
          return [{ insertId: insertCount }];
        }
        return [[]];
      },
      release: () => {},
    };
    mock.method(pool, "getConnection", async () => fakeConn);

    const recs = [
      {
        validation_status: "VALIDATED",
        recommendation_type: "PURCHASE",
        destination_branch_id: 1,
        source_branch_id: null,
        medicine_id: 55,
        recommended_purchase_qty: 20,
        avg_daily_demand: 2,
        inventory_snapshot_qty: 3,
        calculation_explanation: "Need restock",
      },
    ];

    await Promise.all([
      syncValidatedRecommendations(recs, { agentName: "Scheduler", confidenceScore: 92 }),
      syncValidatedRecommendations(recs, { agentName: "Audit", confidenceScore: 90 }),
    ]);

    assert.equal(insertCount, 1);
  });

  it("chatbotService.askChatbot logs AI service errors before falling back to SQL", async () => {
    const origUrl = process.env.AI_CHATBOT_URL;
    process.env.AI_CHATBOT_URL = "http://127.0.0.1:1/unreachable";
    const errorsLogged = [];
    mock.method(console, "error", (...args) => errorsLogged.push(args.join(" ")));
    mock.method(global, "fetch", async () => {
      throw new Error("Simulated AI timeout");
    });
    mock.method(reportRepository, "getDashboardStats", async () => ({
      total_units: 100,
      tracked_medicines: 5,
      expiring_soon_batches_count: 1,
      pending_transfers: 0,
      pending_purchases: 0,
    }));

    try {
      const res = await chatbotService.askChatbot(
        { question: "ملخص المخزون" },
        { userId: 1, roleName: "admin", branchId: null },
      );
      assert.equal(res.source, "builtin_readonly_assistant");
      assert.ok(errorsLogged.some((line) => /Simulated AI timeout/i.test(line)));
    } finally {
      if (origUrl === undefined) delete process.env.AI_CHATBOT_URL;
      else process.env.AI_CHATBOT_URL = origUrl;
    }
  });

  it("monitoringScheduler exports stopScheduler to cleanly release timers on shutdown", () => {
    assert.equal(typeof monitoringScheduler.stopScheduler, "function");
    monitoringScheduler.stopScheduler();
  });
});
