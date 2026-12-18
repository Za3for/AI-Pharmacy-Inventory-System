const env = require("../../config/env");

/**
 * Zero-dependency transactional email sender using Node's native fetch.
 * Supports:
 *  1. Resend API (`RESEND_API_KEY`)
 *  2. SendGrid API (`SENDGRID_API_KEY`)
 *  3. Custom JSON webhook relay (`MAIL_WEBHOOK_URL` + optional `MAIL_WEBHOOK_TOKEN`)
 */
const resolveFrontendBaseUrl = () => {
  const explicit = String(process.env.FRONTEND_URL || "").trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  if (Array.isArray(env.corsOrigin) && env.corsOrigin.length > 0) {
    return String(env.corsOrigin[0]).trim().replace(/\/+$/, "");
  }
  return "http://localhost:5173";
};

const sendEmail = async ({ to, subject, html, text }, { fetchFn = global.fetch } = {}) => {
  const from = String(process.env.MAIL_FROM || "Autonomix Pharmacy <no-reply@autonomix.app>").trim();
  const resendKey = String(process.env.RESEND_API_KEY || "").trim();
  const sendgridKey = String(process.env.SENDGRID_API_KEY || "").trim();
  const webhookUrl = String(process.env.MAIL_WEBHOOK_URL || "").trim();

  if (typeof fetchFn !== "function") {
    return { sent: false, provider: "none", reason: "fetch_unavailable" };
  }

  if (resendKey) {
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Resend API error (${res.status}): ${errText.slice(0, 200)}`);
    }
    return { sent: true, provider: "resend" };
  }

  if (sendgridKey) {
    const res = await fetchFn("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sendgridKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }],
        from: { email: from.includes("<") ? from.match(/<([^>]+)>/)?.[1] || from : from },
        subject,
        content: [
          { type: "text/plain", value: text },
          { type: "text/html", value: html },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`SendGrid API error (${res.status}): ${errText.slice(0, 200)}`);
    }
    return { sent: true, provider: "sendgrid" };
  }

  if (webhookUrl) {
    const headers = { "Content-Type": "application/json" };
    const webhookToken = String(process.env.MAIL_WEBHOOK_TOKEN || "").trim();
    if (webhookToken) headers.Authorization = `Bearer ${webhookToken}`;
    const res = await fetchFn(webhookUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ from, to, subject, html, text }),
    });
    if (!res.ok) {
      throw new Error(`Mail webhook error (${res.status})`);
    }
    return { sent: true, provider: "webhook" };
  }

  if (env.nodeEnv === "production") {
    console.warn(
      "[mailer] No email provider configured (set RESEND_API_KEY, SENDGRID_API_KEY, or MAIL_WEBHOOK_URL). Password reset email was NOT delivered.",
    );
  }
  return { sent: false, provider: "none", reason: "provider_not_configured" };
};

const sendPasswordResetEmail = async ({ to, fullName, resetToken }, options = {}) => {
  const baseUrl = resolveFrontendBaseUrl();
  const resetUrl = `${baseUrl}/login?resetToken=${encodeURIComponent(resetToken)}`;
  const safeName = String(fullName || "User").replace(/[<>&"]/g, "");

  const subject = "إعادة تعيين كلمة المرور — Autonomix Password Reset";
  const text = [
    `مرحباً ${safeName}،`,
    "تلقينا طلباً لإعادة تعيين كلمة المرور لحسابك في نظام Autonomix.",
    `رابط إعادة التعيين (صالح لمدة 15 دقيقة ولمرة واحدة فقط): ${resetUrl}`,
    "",
    `Hello ${safeName},`,
    `Reset your Autonomix password (valid for 15 minutes, single-use): ${resetUrl}`,
    "If you did not request this, you can safely ignore this email.",
  ].join("\n");

  const html = `
    <div dir="rtl" style="font-family:Segoe UI,Tahoma,Arial,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="color:#0f172a;margin-top:0;">إعادة تعيين كلمة المرور — Autonomix</h2>
      <p>مرحباً <strong>${safeName}</strong>،</p>
      <p>تلقينا طلباً لإعادة تعيين كلمة المرور لحسابك. اضغط على الزر التالي (الرابط صالح لمدة <strong>15 دقيقة</strong> ولمرة واحدة فقط):</p>
      <p style="text-align:center;margin:24px 0;">
        <a href="${resetUrl}" style="background:#0f766e;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">
          إعادة تعيين كلمة المرور / Reset Password
        </a>
      </p>
      <p style="font-size:12px;color:#64748b;">إذا لم تطلب تغيير كلمة المرور، تجاهل هذه الرسالة ولن يتغير أي شيء في حسابك.</p>
    </div>
  `;

  return sendEmail({ to, subject, html, text }, options);
};

module.exports = {
  sendEmail,
  sendPasswordResetEmail,
  resolveFrontendBaseUrl,
};
