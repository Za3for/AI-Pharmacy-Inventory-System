const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const EventEmitter = require("node:events");

const pool = require("../../src/config/db");
const externalAlerts = require("../../src/shared/utils/external-alerts");
const realtimeHub = require("../../src/shared/utils/realtime-hub");
const redisClient = require("../../src/shared/utils/redis-client");
const pilotKpisService = require("../../src/features/reports/pilot-kpis.service");

describe("P2/P3 Backend — External Alerts, SSE Real-Time Hub, Redis Distributed State & readPool", () => {
  const origEnv = {
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
    WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_ALERT_TO: process.env.WHATSAPP_ALERT_TO,
    ALERT_EMAIL_TO: process.env.ALERT_EMAIL_TO,
    ALERT_WEBHOOK_URL: process.env.ALERT_WEBHOOK_URL,
    REDIS_URL: process.env.REDIS_URL,
  };
  const origReadPool = pool.readPool;

  afterEach(() => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    pool.readPool = origReadPool;
    realtimeHub._resetForTests();
  });

  it("P2-ExternalAlerts: dispatches critical alerts to Telegram, WhatsApp, and Email cleanly", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123:tg_secret";
    process.env.TELEGRAM_CHAT_ID = "-100999";
    process.env.WHATSAPP_ACCESS_TOKEN = "wa_token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "987654";
    process.env.WHATSAPP_ALERT_TO = "201001234567";
    process.env.ALERT_EMAIL_TO = "ops@pharmacy.test";
    delete process.env.ALERT_WEBHOOK_URL;

    const calledUrls = [];
    const fakeFetch = async (url) => {
      calledUrls.push(url);
      return { ok: true, status: 200 };
    };
    const fakeMailer = async () => ({ sent: true, provider: "resend" });

    const res = await externalAlerts.dispatchCriticalAlert(
      { title: "Critical Shortage", message: "Insulin stock = 0", severity: "Critical", branchId: 2 },
      { fetchFn: fakeFetch, mailerFn: fakeMailer },
    );

    assert.equal(res.errors.length, 0);
    assert.ok(res.dispatched.includes("telegram"));
    assert.ok(res.dispatched.includes("whatsapp"));
    assert.ok(res.dispatched.includes("email"));
    assert.ok(calledUrls.some((u) => u.includes("api.telegram.org")));
    assert.ok(calledUrls.some((u) => u.includes("graph.facebook.com/v21.0/987654/messages")));
  });

  it("P2-SSE: realtimeHub enforces strict branch isolation between connected clients", () => {
    const makeClient = (user) => {
      const req = new EventEmitter();
      req.user = user;
      const chunks = [];
      const res = {
        headers: {},
        setHeader(k, v) { this.headers[k] = v; },
        write(chunk) { chunks.push(chunk); },
        flushHeaders() {},
      };
      realtimeHub.subscribe(req, res);
      return { req, chunks };
    };

    const admin = makeClient({ userId: 1, roleName: "admin", branchId: null });
    const mgrBranch1 = makeClient({ userId: 2, roleName: "manager", branchId: 1 });
    const mgrBranch2 = makeClient({ userId: 3, roleName: "manager", branchId: 2 });

    const delivered = realtimeHub.publish({
      event: "notification_created",
      branchId: 1,
      roleName: "manager",
      data: { title: "Branch 1 Alert" },
    });

    // Delivered to admin + mgrBranch1 (NOT mgrBranch2!)
    assert.equal(delivered, 2);
    assert.ok(admin.chunks.some((c) => c.includes("Branch 1 Alert")));
    assert.ok(mgrBranch1.chunks.some((c) => c.includes("Branch 1 Alert")));
    assert.equal(mgrBranch2.chunks.some((c) => c.includes("Branch 1 Alert")), false);

    // Disconnect cleanup
    admin.req.emit("close");
    mgrBranch1.req.emit("close");
    mgrBranch2.req.emit("close");
    assert.equal(realtimeHub.getStats().activeClients, 0);
  });

  it("P3-Redis: parses redis/rediss URLs, encodes/decodes RESP cleanly, and falls back when REDIS_URL unset", async () => {
    const parsed = redisClient.parseRedisUrl("rediss://default:s3cr3t@redis.railway.internal:6380/2");
    assert.deepEqual(parsed, {
      useTls: true,
      host: "redis.railway.internal",
      port: 6380,
      username: "default",
      password: "s3cr3t",
      db: 2,
    });

    assert.equal(redisClient.encodeResp(["SET", "k", "v"]), "*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$1\r\nv\r\n");
    assert.equal(redisClient.parseRespReply(Buffer.from("+OK\r\n")).value, "OK");
    assert.equal(redisClient.parseRespReply(Buffer.from(":42\r\n")).value, 42);
    assert.equal(redisClient.parseRespReply(Buffer.from("$5\r\nhello\r\n")).value, "hello");
    assert.equal(redisClient.parseRespReply(Buffer.from("$-1\r\n")).value, null);

    // Without REDIS_URL, acquireLock returns true (single-instance mode) and rate limit store works in memory
    delete process.env.REDIS_URL;
    assert.equal(redisClient.isConfigured(), false);
    assert.equal(await redisClient.acquireLock("test:lock", 30), true);
    const store = redisClient.createRateLimitStore({ prefix: "t", windowMs: 10000 });
    const hit1 = await store.increment("127.0.0.1");
    assert.equal(hit1.totalHits, 1);
    store.shutdown();
  });

  it("P3-ReadReplica: getPilotKpis routes read-only analytics queries to pool.readPool when configured", async () => {
    let readPoolHits = 0;
    pool.readPool = {
      execute: async (sql) => {
        readPoolHits += 1;
        const q = String(sql);
        if (q.includes("actual_demand")) return [[{ medicine_id: 1, actual_demand: 20, forecast_demand: 18 }]];
        if (q.includes("stockout_skus")) return [[{ total_skus: 10, stockout_skus: 1 }]];
        if (q.includes("expiry_loss_value")) return [[{ expiry_loss_value: 0 }]];
        if (q.includes("near_expiry_exposure_value")) return [[{ near_expiry_exposure_value: 500 }]];
        if (q.includes("accepted_recs")) return [[{ total_recs: 2, accepted_recs: 2, reviewed_recs: 2 }]];
        if (q.includes("dismissed_alerts")) return [[{ dismissed_alerts: 0, resolved_alerts: 1 }]];
        return [[]];
      },
    };

    const kpis = await pilotKpisService.getPilotKpis(
      { branchId: null, days: 30 },
      { userId: 1, roleName: "admin", branchId: null },
    );
    assert.equal(readPoolHits, 6, "All 6 read-only KPI queries must route through pool.readPool");
    assert.equal(kpis.forecast_accuracy.active_demand.wape_pct, 10);
    assert.equal(kpis.stockout.stockout_rate_pct, 10);
  });
});
