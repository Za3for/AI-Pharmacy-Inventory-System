const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const env = require("../../config/env");

const execFileAsync = promisify(execFile);

/**
 * Runs the read-only 3-Agent AI Inventory Audit via remote HTTP (`AI_AUDIT_URL` / `AI_CHATBOT_URL` origin)
 * when configured (e.g. Railway cloud), or falls back to local `AI/run_audit_cli.py` in development.
 */
async function executeAiAudit({ auditId, traceId, scope = "FULL_INVENTORY", branchIds = [] }) {
  const auditUrl = env.aiAuditUrl;
  if (auditUrl) {
    const response = await fetch(auditUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.aiAgentApiKey && { "X-Agent-Api-Key": env.aiAgentApiKey }),
      },
      body: JSON.stringify({
        audit_id: auditId,
        trace_id: traceId,
        scope,
        branch_ids: Array.isArray(branchIds) ? branchIds : [],
      }),
      signal: AbortSignal.timeout(60000),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`AI audit HTTP error (${response.status}): ${errText || response.statusText}`);
    }

    return response.json();
  }

  const aiDir = path.resolve(__dirname, "../../../../AI");
  const winPython = path.join(aiDir, ".venv", "Scripts", "python.exe");
  const nixPython = path.join(aiDir, ".venv", "bin", "python");
  const pythonExe = fs.existsSync(winPython)
    ? winPython
    : fs.existsSync(nixPython)
      ? nixPython
      : "python3";
  const scriptPath = path.join(aiDir, "run_audit_cli.py");

  const aiEnv = { ...process.env };
  for (const k of [
    "DB_USER",
    "DB_PASSWORD",
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_READ_HOST",
    "DB_READ_PORT",
    "JWT_SECRET",
    "ADMIN_SETUP_SECRET",
  ]) {
    delete aiEnv[k];
  }

  const { stdout } = await execFileAsync(
    pythonExe,
    [
      scriptPath,
      "--audit-id",
      auditId,
      "--trace-id",
      traceId,
      "--scope",
      scope,
      "--branch-ids",
      (branchIds || []).join(","),
    ],
    {
      cwd: aiDir,
      env: aiEnv,
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  return JSON.parse(stdout);
}

module.exports = { executeAiAudit };
