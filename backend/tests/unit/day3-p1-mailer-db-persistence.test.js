const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const pool = require("../../src/config/db");
const mailer = require("../../src/shared/utils/mailer");
const authService = require("../../src/features/auth/auth.service");
const userRepository = require("../../src/features/users/user.repository");
const auditLogger = require("../../src/shared/utils/audit-logger");
const auditRepository = require("../../src/features/audits/audit.repository");

describe("Day 3 (P1) Backend & DB — Password Reset Email & MySQL-First Persistence", () => {
  const origEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    MAIL_WEBHOOK_URL: process.env.MAIL_WEBHOOK_URL,
    MAIL_FROM: process.env.MAIL_FROM,
    FRONTEND_URL: process.env.FRONTEND_URL,
    NODE_ENV: process.env.NODE_ENV,
  };
  const origRepo = {
    findByEmail: userRepository.findByEmail,
    logAudit: auditLogger.logAudit,
    sendPasswordResetEmail: mailer.sendPasswordResetEmail,
    poolExecute: pool.execute,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    userRepository.findByEmail = origRepo.findByEmail;
    auditLogger.logAudit = origRepo.logAudit;
    mailer.sendPasswordResetEmail = origRepo.sendPasswordResetEmail;
    pool.execute = origRepo.poolExecute;
  });

  it("P1-1: mailer sends password reset email via Resend API with bilingual reset link", async () => {
    delete process.env.SENDGRID_API_KEY;
    delete process.env.MAIL_WEBHOOK_URL;
    process.env.RESEND_API_KEY = "re_test_12345";
    process.env.MAIL_FROM = "Autonomix <no-reply@autonomix.app>";
    process.env.FRONTEND_URL = "https://pharmacy.example.com";

    let capturedUrl = null;
    let capturedInit = null;
    const fakeFetch = async (url, init) => {
      capturedUrl = url;
      capturedInit = init;
      return { ok: true, status: 200, text: async () => '{"id":"msg_1"}' };
    };

    const res = await mailer.sendPasswordResetEmail(
      { to: "doc@pharmacy.test", fullName: "Dr. Ahmed", resetToken: "tok.abc.123" },
      { fetchFn: fakeFetch },
    );

    assert.equal(res.sent, true);
    assert.equal(res.provider, "resend");
    assert.equal(capturedUrl, "https://api.resend.com/emails");
    assert.equal(capturedInit.headers.Authorization, "Bearer re_test_12345");
    const body = JSON.parse(capturedInit.body);
    assert.deepEqual(body.to, ["doc@pharmacy.test"]);
    assert.match(body.html, /https:\/\/pharmacy\.example\.com\/login\?resetToken=tok\.abc\.123/);
  });

  it("P1-2: mailer supports SendGrid API when SENDGRID_API_KEY is configured", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.MAIL_WEBHOOK_URL;
    process.env.SENDGRID_API_KEY = "SG.test_key";
    process.env.MAIL_FROM = "no-reply@autonomix.app";

    let capturedUrl = null;
    const fakeFetch = async (url) => {
      capturedUrl = url;
      return { ok: true, status: 202, text: async () => "" };
    };

    const res = await mailer.sendPasswordResetEmail(
      { to: "mgr@pharmacy.test", fullName: "Manager", resetToken: "tok.xyz" },
      { fetchFn: fakeFetch },
    );
    assert.equal(res.sent, true);
    assert.equal(res.provider, "sendgrid");
    assert.equal(capturedUrl, "https://api.sendgrid.com/v3/mail/send");
  });

  it("P1-3: authService.forgotPassword invokes mailer and logs delivery status in audit_logs", async () => {
    let mailerCalledWith = null;
    let auditEntry = null;

    userRepository.findByEmail = async () => ({
      user_id: 7,
      full_name: "Pharmacist Ali",
      email: "ali@pharmacy.test",
      password_hash: "$2b$10$hashvalue",
      account_status: "active",
    });
    mailer.sendPasswordResetEmail = async (payload) => {
      mailerCalledWith = payload;
      return { sent: true, provider: "resend" };
    };
    auditLogger.logAudit = async (entry) => {
      auditEntry = entry;
    };

    const out = await authService.forgotPassword("ali@pharmacy.test");
    assert.ok(out.message);
    assert.ok(mailerCalledWith, "forgotPassword must invoke sendPasswordResetEmail");
    assert.equal(mailerCalledWith.to, "ali@pharmacy.test");
    assert.ok(mailerCalledWith.resetToken);
    assert.equal(auditEntry.details.email_delivered, true);
    assert.equal(auditEntry.details.mail_provider, "resend");
  });

  it("P1-4: auditRepository blocks ephemeral audits_store.json fallback in production (503 fail-closed)", async () => {
    process.env.NODE_ENV = "production";
    pool.execute = async () => {
      const err = new Error("Table 'inventory_audits' doesn't exist");
      err.code = "ER_NO_SUCH_TABLE";
      err.errno = 1146;
      throw err;
    };

    await assert.rejects(
      () => auditRepository.findAllAudits(),
      (err) => {
        assert.equal(err.statusCode, 503);
        assert.match(err.message, /ephemeral local JSON storage is disabled in production/i);
        return true;
      },
    );
  });
});
