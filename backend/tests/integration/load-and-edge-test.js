/**
 * Non-destructive Edge-Case & 20-User Concurrent Load Test
 * Tests Backend (:5000) + AI Chatbot (:8001) + MySQL under concurrent load & edge inputs.
 */
const env = require("../../src/config/env");

const BASE = `http://127.0.0.1:${env.port}/api`;

async function req(path, { method = "GET", token = null, body = undefined } = {}) {
  const t0 = performance.now();
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, ms: Math.round(performance.now() - t0), json };
}

function summarizeLatencies(results) {
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const sum = times.reduce((a, b) => a + b, 0);
  const p95Idx = Math.min(times.length - 1, Math.floor(times.length * 0.95));
  const statusCounts = {};
  for (const r of results) {
    statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
  }
  return {
    total: results.length,
    statusCounts,
    server5xx: results.filter((r) => r.status >= 500).length,
    minMs: times[0] ?? 0,
    avgMs: Math.round(sum / (times.length || 1)),
    p95Ms: times[p95Idx] ?? 0,
    maxMs: times[times.length - 1] ?? 0,
  };
}

async function main() {
  const loginRes = await req("/auth/login", {
    method: "POST",
    body: { email: "manager.main@pharmacy.local", password: "DemoUser123!" },
  });
  if (!loginRes.ok) {
    throw new Error(`Demo manager login failed: ${loginRes.status}`);
  }
  const token = loginRes.json.data.token;

  // 1. Chatbot & API Edge Cases
  const edgeCases = [
    { name: "Empty string question", body: { question: "" } },
    { name: "Whitespace-only question", body: { question: "    " } },
    { name: "Missing question field", body: {} },
    { name: "Very long text (2500 chars)", body: { question: "Panadol ".repeat(312) } },
    { name: "Weird symbols + XSS + SQLi", body: { question: "💊🔥 <script>alert(1)</script> '; DROP TABLE inventory; --" } },
    { name: "Arabic low-stock query", body: { question: "ايه الأدوية اللي قربت تخلص؟" } },
    { name: "English expiry query", body: { question: "Which batches are close to expiry?" } },
  ];

  const edgeResults = [];
  for (const ec of edgeCases) {
    const r = await req("/chatbot/ask", { method: "POST", token, body: ec.body });
    edgeResults.push({
      name: ec.name,
      status: r.status,
      ms: r.ms,
      validJson: r.json !== null,
      crashed5xx: r.status >= 500,
    });
  }

  // 2. Concurrent Load Tests (20 users)
  const healthBurst = await Promise.all(
    Array.from({ length: 20 }, () => req("/health/db"))
  );
  const inventoryBurst = await Promise.all(
    Array.from({ length: 20 }, () => req("/inventory", { token }))
  );
  const chatbotBurst = await Promise.all(
    Array.from({ length: 15 }, (_, i) =>
      req("/chatbot/ask", {
        method: "POST",
        token,
        body: { question: i % 2 === 0 ? "What medicines are low in stock?" : "Which batches are near expiry?" },
      })
    )
  );

  console.log(
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        edgeCases: edgeResults,
        loadTests: {
          concurrent20HealthDb: summarizeLatencies(healthBurst),
          concurrent20Inventory: summarizeLatencies(inventoryBurst),
          concurrent15Chatbot: summarizeLatencies(chatbotBurst),
        },
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
