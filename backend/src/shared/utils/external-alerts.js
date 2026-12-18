const mailer = require("./mailer");

/**
 * Zero-dependency external alert dispatcher for critical pharmacy notifications.
 * Supports Telegram Bot API, WhatsApp Cloud API (Meta), Email (via mailer.js),
 * and generic webhook relays. Never throws uncaught errors into core flows.
 */
const dispatchCriticalAlert = async (
  { title, message, severity = "Critical", branchId = null, metadata = {} },
  { fetchFn = global.fetch, mailerFn = mailer.sendEmail } = {},
) => {
  const dispatched = [];
  const errors = [];
  const formattedText = `[Autonomix ${severity}] ${title}\n${message}${branchId ? `\nBranch #${branchId}` : ""}`;

  const tasks = [];

  // 1. Telegram Bot API
  const tgToken = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const tgChatId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
  if (tgToken && tgChatId && typeof fetchFn === "function") {
    tasks.push(
      fetchFn(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: tgChatId,
          text: formattedText,
          disable_web_page_preview: true,
        }),
      }).then((res) => {
        if (!res.ok) throw new Error(`Telegram HTTP ${res.status}`);
        dispatched.push("telegram");
      }),
    );
  }

  // 2. WhatsApp Cloud API (Meta Graph API)
  const waToken = String(process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
  const waPhoneId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const waTo = String(process.env.WHATSAPP_ALERT_TO || "").trim();
  if (waToken && waPhoneId && waTo && typeof fetchFn === "function") {
    tasks.push(
      fetchFn(`https://graph.facebook.com/v21.0/${encodeURIComponent(waPhoneId)}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${waToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: waTo,
          type: "text",
          text: { body: formattedText },
        }),
      }).then((res) => {
        if (!res.ok) throw new Error(`WhatsApp HTTP ${res.status}`);
        dispatched.push("whatsapp");
      }),
    );
  }

  // 3. Email alert (if ALERT_EMAIL_TO is configured)
  const alertEmailTo = String(process.env.ALERT_EMAIL_TO || "").trim();
  if (alertEmailTo && typeof mailerFn === "function") {
    tasks.push(
      mailerFn(
        {
          to: alertEmailTo,
          subject: `[Autonomix ${severity}] ${title}`,
          text: formattedText,
          html: `<div dir="rtl" style="font-family:Segoe UI,Tahoma,Arial,sans-serif;padding:16px;"><h3>${title}</h3><p>${message}</p></div>`,
        },
        { fetchFn },
      ).then((r) => {
        if (r?.sent) dispatched.push("email");
      }),
    );
  }

  // 4. Generic Webhook
  const webhookUrl = String(process.env.ALERT_WEBHOOK_URL || "").trim();
  if (webhookUrl && typeof fetchFn === "function") {
    tasks.push(
      fetchFn(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, message, severity, branch_id: branchId, metadata }),
      }).then((res) => {
        if (!res.ok) throw new Error(`Alert webhook HTTP ${res.status}`);
        dispatched.push("webhook");
      }),
    );
  }

  const settled = await Promise.allSettled(tasks);
  for (const s of settled) {
    if (s.status === "rejected") {
      errors.push(s.reason?.message || String(s.reason));
    }
  }

  return { dispatched, errors };
};

module.exports = {
  dispatchCriticalAlert,
};
