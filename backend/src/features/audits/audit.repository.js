const fs = require("fs");
const path = require("path");
const pool = require("../../config/db");
const env = require("../../config/env");
const AppError = require("../../shared/errors/app-error");

const FALLBACK_FILE = path.resolve(__dirname, "../../../data/audits_store.json");

function isEphemeralFallbackAllowed() {
  return (process.env.NODE_ENV || env.nodeEnv) !== "production";
}

function readFallbackStore() {
  if (!isEphemeralFallbackAllowed()) {
    return { audits: [], events: [], findings: [], recommendations: [], validations: [], approvals: [] };
  }
  try {
    if (!fs.existsSync(FALLBACK_FILE)) {
      return { audits: [], events: [], findings: [], recommendations: [], validations: [], approvals: [] };
    }
    return JSON.parse(fs.readFileSync(FALLBACK_FILE, "utf8"));
  } catch {
    return { audits: [], events: [], findings: [], recommendations: [], validations: [], approvals: [] };
  }
}

function writeFallbackStore(store) {
  if (!isEphemeralFallbackAllowed()) {
    throw new AppError(
      "Audit tables are not initialized in MySQL; ephemeral JSON fallback is disabled in production.",
      503,
    );
  }
  try {
    fs.mkdirSync(path.dirname(FALLBACK_FILE), { recursive: true });
    fs.writeFileSync(FALLBACK_FILE, JSON.stringify(store, null, 2), "utf8");
  } catch (err) {
    console.error("[audit.repository] Failed to write fallback JSON store:", err?.message || err);
  }
}

async function tryDb(fn, fallbackFn) {
  try {
    return await fn();
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) {
      if (!isEphemeralFallbackAllowed()) {
        throw new AppError(
          "Audit tables are missing in MySQL; ephemeral local JSON storage is disabled in production.",
          503,
        );
      }
      return fallbackFn();
    }
    throw err;
  }
}

const createAudit = async (audit) =>
  tryDb(
    async () => {
      await pool.execute(
        `INSERT INTO inventory_audits
         (audit_id, trace_id, audit_scope, branch_ids_json, selected_branches_label, status, current_stage, snapshot_at, triggered_by, started_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          audit.audit_id,
          audit.trace_id,
          audit.audit_scope,
          JSON.stringify(audit.branch_ids || []),
          audit.selected_branches_label,
          audit.status,
          audit.current_stage,
          audit.snapshot_at,
          audit.triggered_by,
          audit.started_at,
        ],
      );
      return audit;
    },
    () => {
      const store = readFallbackStore();
      store.audits.unshift(audit);
      writeFallbackStore(store);
      return audit;
    },
  );

const ALLOWED_AUDIT_UPDATE_FIELDS = new Set([
  "status",
  "current_stage",
  "branches_analyzed",
  "medicines_analyzed",
  "selected_branches_label",
  "total_findings",
  "total_recommendations",
  "validated_count",
  "rejected_count",
  "summary_json",
  "insights_json",
  "completed_at",
  "error_message",
]);

const ALLOWED_RECOMMENDATION_UPDATE_FIELDS = new Set([
  "approval_status",
  "validation_status",
  "validation_reason",
  "status",
  "reviewed_by",
  "reviewed_at",
  "review_note",
  "executed_operation_id",
]);

const updateAudit = async (auditId, fields) =>
  tryDb(
    async () => {
      const keys = Object.keys(fields || {}).filter((k) => ALLOWED_AUDIT_UPDATE_FIELDS.has(k));
      if (keys.length === 0) return;
      const sets = keys.map((k) => `${k} = ?`).join(", ");
      const vals = keys.map((k) =>
        k.endsWith("_json") && fields[k] !== null && typeof fields[k] !== "string"
          ? JSON.stringify(fields[k])
          : fields[k],
      );
      await pool.execute(`UPDATE inventory_audits SET ${sets} WHERE audit_id = ?`, [...vals, auditId]);
    },
    () => {
      const store = readFallbackStore();
      const idx = store.audits.findIndex((a) => a.audit_id === auditId);
      if (idx >= 0) {
        store.audits[idx] = { ...store.audits[idx], ...fields };
        writeFallbackStore(store);
      }
    },
  );

const upsertAuditEvent = async (event) =>
  tryDb(
    async () => {
      const [existing] = await pool.execute(
        `SELECT event_id FROM audit_events WHERE audit_id = ? AND step_number = ? LIMIT 1`,
        [event.audit_id, event.step_number],
      );
      if (existing.length > 0) {
        await pool.execute(
          `UPDATE audit_events SET status = ?, message = ?, metadata_json = ?, started_at = COALESCE(?, started_at), completed_at = ?, duration_ms = ? WHERE event_id = ?`,
          [
            event.status,
            event.message ?? null,
            event.metadata ? JSON.stringify(event.metadata) : null,
            event.started_at ?? null,
            event.completed_at ?? null,
            event.duration_ms ?? null,
            existing[0].event_id,
          ],
        );
      } else {
        await pool.execute(
          `INSERT INTO audit_events (audit_id, trace_id, step_number, step_name, agent_name, status, message, metadata_json, started_at, completed_at, duration_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            event.audit_id,
            event.trace_id,
            event.step_number,
            event.step_name,
            event.agent_name ?? null,
            event.status,
            event.message ?? null,
            event.metadata ? JSON.stringify(event.metadata) : null,
            event.started_at ?? null,
            event.completed_at ?? null,
            event.duration_ms ?? null,
          ],
        );
      }
    },
    () => {
      const store = readFallbackStore();
      const idx = store.events.findIndex(
        (e) => e.audit_id === event.audit_id && e.step_number === event.step_number,
      );
      if (idx >= 0) {
        store.events[idx] = { ...store.events[idx], ...event };
      } else {
        store.events.push({ event_id: store.events.length + 1, ...event });
      }
      writeFallbackStore(store);
    },
  );

const normalizeFindingSeverity = (severity) => {
  const s = String(severity || "").trim().toUpperCase();
  if (s === "CRITICAL" || s === "HIGH") return "CRITICAL";
  if (s === "WARNING" || s === "MEDIUM") return "WARNING";
  return "INFO";
};

const saveAuditResults = async (auditId, { findings, recommendations, validations }) =>
  tryDb(
    async () => {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        for (const f of findings) {
          await conn.execute(
            `INSERT INTO audit_findings (finding_id, audit_id, medicine_id, branch_id, problem_category, current_stock, required_stock, variance_qty, severity, supporting_evidence)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              f.finding_id,
              auditId,
              f.medicine_id,
              f.branch_id,
              f.problem_category,
              f.current_stock,
              f.required_stock,
              f.variance_qty,
              normalizeFindingSeverity(f.severity),
              f.supporting_evidence,
            ],
          );
        }
        for (const r of recommendations) {
          await conn.execute(
            `INSERT INTO audit_recommendations
             (recommendation_id, audit_id, medicine_id, source_branch_id, destination_branch_id, recommendation_type, proposed_transfer_qty, recommended_purchase_qty, avg_daily_demand, safety_stock_qty, calculation_explanation, expected_impact, priority, validation_status, approval_status, inventory_snapshot_qty)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              r.recommendation_id,
              auditId,
              r.medicine_id,
              r.source_branch_id,
              r.destination_branch_id,
              r.recommendation_type,
              r.proposed_transfer_qty,
              r.recommended_purchase_qty,
              r.avg_daily_demand,
              r.safety_stock_qty,
              r.calculation_explanation,
              r.expected_impact,
              r.priority,
              r.validation_status,
              r.approval_status,
              r.inventory_snapshot_qty,
            ],
          );
        }
        for (const v of validations) {
          await conn.execute(
            `INSERT INTO recommendation_validations
             (audit_id, recommendation_id, is_valid, validation_status, recalculated_qty, source_stock_verified, safety_stock_verified, expiry_verified, rejection_reason, warnings_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              auditId,
              v.recommendation_id,
              v.is_valid ? 1 : 0,
              v.validation_status,
              v.recalculated_qty,
              v.source_stock_verified ? 1 : 0,
              v.safety_stock_verified ? 1 : 0,
              v.expiry_verified ? 1 : 0,
              v.rejection_reason,
              JSON.stringify(v.warnings || []),
            ],
          );
        }
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    },
    () => {
      const store = readFallbackStore();
      store.findings.push(...findings.map((f) => ({ ...f, audit_id: auditId })));
      store.recommendations.push(...recommendations.map((r) => ({ ...r, audit_id: auditId })));
      store.validations.push(...validations.map((v, i) => ({ validation_id: store.validations.length + i + 1, ...v, audit_id: auditId })));
      writeFallbackStore(store);
    },
  );

const findAllAudits = async () =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT a.*, u.full_name AS triggered_by_name
         FROM inventory_audits a
         LEFT JOIN users u ON u.user_id = a.triggered_by
         ORDER BY a.started_at DESC
         LIMIT 50`,
      );
      return rows;
    },
    () => readFallbackStore().audits,
  );

const findAuditById = async (auditId) =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT a.*, u.full_name AS triggered_by_name
         FROM inventory_audits a
         LEFT JOIN users u ON u.user_id = a.triggered_by
         WHERE a.audit_id = ? LIMIT 1`,
        [auditId],
      );
      return rows[0] || null;
    },
    () => readFallbackStore().audits.find((a) => a.audit_id === auditId) || null,
  );

const findAuditEvents = async (auditId) =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT * FROM audit_events WHERE audit_id = ? ORDER BY step_number ASC`,
        [auditId],
      );
      return rows;
    },
    () => readFallbackStore().events.filter((e) => e.audit_id === auditId).sort((a, b) => a.step_number - b.step_number),
  );

const findAuditFindings = async (auditId) =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT f.*, m.medicine_name, b.branch_name
         FROM audit_findings f
         JOIN medicines m ON m.medicine_id = f.medicine_id
         JOIN branches b ON b.branch_id = f.branch_id
         WHERE f.audit_id = ?`,
        [auditId],
      );
      return rows;
    },
    () => readFallbackStore().findings.filter((f) => f.audit_id === auditId),
  );

const findAuditRecommendations = async (auditId) =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT r.*, m.medicine_name, sb.branch_name AS source_branch_name, db.branch_name AS destination_branch_name
         FROM audit_recommendations r
         JOIN medicines m ON m.medicine_id = r.medicine_id
         LEFT JOIN branches sb ON sb.branch_id = r.source_branch_id
         JOIN branches db ON db.branch_id = r.destination_branch_id
         WHERE r.audit_id = ?`,
        [auditId],
      );
      return rows;
    },
    () => readFallbackStore().recommendations.filter((r) => r.audit_id === auditId),
  );

const findAuditValidations = async (auditId) =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT * FROM recommendation_validations WHERE audit_id = ?`,
        [auditId],
      );
      return rows;
    },
    () => readFallbackStore().validations.filter((v) => v.audit_id === auditId),
  );

const findRecommendationById = async (recommendationId) =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT r.*, m.medicine_name, sb.branch_name AS source_branch_name, db.branch_name AS destination_branch_name
         FROM audit_recommendations r
         JOIN medicines m ON m.medicine_id = r.medicine_id
         LEFT JOIN branches sb ON sb.branch_id = r.source_branch_id
         JOIN branches db ON db.branch_id = r.destination_branch_id
         WHERE r.recommendation_id = ? LIMIT 1`,
        [recommendationId],
      );
      return rows[0] || null;
    },
    () => readFallbackStore().recommendations.find((r) => r.recommendation_id === recommendationId) || null,
  );

const updateRecommendationApproval = async (recommendationId, fields, approvalEntry) =>
  tryDb(
    async () => {
      const keys = Object.keys(fields || {}).filter((k) => ALLOWED_RECOMMENDATION_UPDATE_FIELDS.has(k));
      if (keys.length > 0) {
        const sets = keys.map((k) => `${k} = ?`).join(", ");
        const vals = keys.map((k) => fields[k]);
        await pool.execute(`UPDATE audit_recommendations SET ${sets} WHERE recommendation_id = ?`, [...vals, recommendationId]);
      }
      if (approvalEntry) {
        await pool.execute(
          `INSERT INTO recommendation_approvals
           (recommendation_id, audit_id, reviewer_user_id, decision, review_note, live_revalidation_passed, revalidation_message, executed_operation_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            recommendationId,
            approvalEntry.audit_id,
            approvalEntry.reviewer_user_id,
            approvalEntry.decision,
            approvalEntry.review_note ?? null,
            approvalEntry.live_revalidation_passed ? 1 : 0,
            approvalEntry.revalidation_message ?? null,
            approvalEntry.executed_operation_id ?? null,
          ],
        );
      }
    },
    () => {
      const store = readFallbackStore();
      const idx = store.recommendations.findIndex((r) => r.recommendation_id === recommendationId);
      if (idx >= 0) {
        store.recommendations[idx] = { ...store.recommendations[idx], ...fields };
      }
      if (approvalEntry) {
        store.approvals.push({ approval_id: store.approvals.length + 1, ...approvalEntry, reviewed_at: new Date().toISOString() });
      }
      writeFallbackStore(store);
    },
  );

module.exports = {
  createAudit,
  updateAudit,
  upsertAuditEvent,
  saveAuditResults,
  findAllAudits,
  findAuditById,
  findAuditEvents,
  findAuditFindings,
  findAuditRecommendations,
  findAuditValidations,
  findRecommendationById,
  updateRecommendationApproval,
};
