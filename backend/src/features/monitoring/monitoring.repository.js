const fs = require("fs");
const path = require("path");
const pool = require("../../config/db");

const STORE_FILE = path.resolve(__dirname, "../../../data/monitoring_store.json");

const DEFAULT_SETTINGS = {
  schedule_id: 1,
  enabled: true,
  is_paused: false,
  monitoring_interval_minutes: 15,
  expiry_interval_hours: 6,
  full_audit_interval_days: 7,
  included_branch_ids: [],
  near_expiry_days: 30,
  shortage_threshold_ratio: 1.0,
  surplus_multiplier: 2.0,
  auto_analyze_on_alert: true,
  last_run_at: null,
  next_run_at: null,
  last_audit_at: null,
};

function readStore() {
  try {
    if (!fs.existsSync(STORE_FILE)) {
      return {
        settings: { ...DEFAULT_SETTINGS },
        executions: [],
        alerts: [],
        events: [],
      };
    }
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
    return {
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      executions: parsed.executions || [],
      alerts: parsed.alerts || [],
      events: parsed.events || [],
    };
  } catch {
    return {
      settings: { ...DEFAULT_SETTINGS },
      executions: [],
      alerts: [],
      events: [],
    };
  }
}

function writeStore(store) {
  try {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
  } catch (err) {
    console.error("[monitoring.repository] Failed to write fallback JSON store:", err?.message || err);
  }
}

async function tryDb(fn, fallbackFn) {
  try {
    return await fn();
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE" || err?.errno === 1146) {
      return fallbackFn();
    }
    throw err;
  }
}

const parseJsonArray = (raw) => {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const getSettings = async () =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(`SELECT * FROM monitoring_schedules WHERE schedule_id = 1 LIMIT 1`);
      if (rows.length === 0) {
        await pool.execute(
          `INSERT INTO monitoring_schedules (schedule_id, enabled, is_paused, monitoring_interval_minutes, expiry_interval_hours, full_audit_interval_days)
           VALUES (1, 1, 0, 15, 6, 7)`,
        );
        return { ...DEFAULT_SETTINGS };
      }
      const r = rows[0];
      return {
        ...DEFAULT_SETTINGS,
        ...r,
        enabled: Boolean(r.enabled),
        is_paused: Boolean(r.is_paused),
        auto_analyze_on_alert: Boolean(r.auto_analyze_on_alert),
        included_branch_ids: parseJsonArray(r.included_branch_ids_json),
      };
    },
    () => readStore().settings,
  );

const updateSettings = async (updates) =>
  tryDb(
    async () => {
      const curr = await getSettings();
      const merged = { ...curr, ...updates };
      await pool.execute(
        `UPDATE monitoring_schedules
         SET enabled = ?, is_paused = ?, monitoring_interval_minutes = ?, expiry_interval_hours = ?,
             full_audit_interval_days = ?, included_branch_ids_json = ?, near_expiry_days = ?,
             shortage_threshold_ratio = ?, surplus_multiplier = ?, auto_analyze_on_alert = ?,
             last_run_at = ?, next_run_at = ?, last_audit_at = ?, updated_by = ?
         WHERE schedule_id = 1`,
        [
          merged.enabled ? 1 : 0,
          merged.is_paused ? 1 : 0,
          Number(merged.monitoring_interval_minutes || 15),
          Number(merged.expiry_interval_hours || 6),
          Number(merged.full_audit_interval_days || 7),
          JSON.stringify(merged.included_branch_ids || []),
          Number(merged.near_expiry_days || 30),
          Number(merged.shortage_threshold_ratio || 1.0),
          Number(merged.surplus_multiplier || 2.0),
          merged.auto_analyze_on_alert ? 1 : 0,
          merged.last_run_at ?? null,
          merged.next_run_at ?? null,
          merged.last_audit_at ?? null,
          merged.updated_by ?? null,
        ],
      );
      return merged;
    },
    () => {
      const store = readStore();
      store.settings = { ...store.settings, ...updates };
      writeStore(store);
      return store.settings;
    },
  );

const recordExecution = async (exec) =>
  tryDb(
    async () => {
      await pool.execute(
        `INSERT INTO agent_executions
         (execution_id, agent_id, agent_name, trigger_type, status, duration_ms, items_scanned, issues_detected, recommendations_generated, accepted_count, rejected_count, metrics_json, error_message, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          exec.execution_id,
          exec.agent_id,
          exec.agent_name,
          exec.trigger_type,
          exec.status,
          exec.duration_ms || 0,
          exec.items_scanned || 0,
          exec.issues_detected || 0,
          exec.recommendations_generated || 0,
          exec.accepted_count || 0,
          exec.rejected_count || 0,
          exec.metrics ? JSON.stringify(exec.metrics) : null,
          exec.error_message ?? null,
          exec.started_at,
          exec.completed_at,
        ],
      );
    },
    () => {
      const store = readStore();
      store.executions.unshift(exec);
      store.executions = store.executions.slice(0, 120);
      writeStore(store);
    },
  );

const getExecutions = async (limit = 100) =>
  tryDb(
    async () => {
      const safeLimit = Math.max(1, Math.min(500, parseInt(limit, 10) || 100));
      const [rows] = await pool.execute(
        `SELECT * FROM agent_executions ORDER BY started_at DESC LIMIT ${safeLimit}`,
      );
      return rows;
    },
    () => readStore().executions.slice(0, limit),
  );

const upsertAlertsBatch = async (alerts) =>
  tryDb(
    async () => {
      for (const a of alerts) {
        const [existing] = await pool.execute(
          `SELECT alert_id FROM inventory_alerts WHERE dedupe_key = ? AND status IN ('Open', 'Under Review') LIMIT 1`,
          [a.dedupe_key],
        );
        if (existing.length > 0) {
          await pool.execute(
            `UPDATE inventory_alerts SET detected_qty = ?, expected_qty = ?, severity = ?, description = ?, calculation_details_json = ? WHERE alert_id = ?`,
            [
              a.detected_qty,
              a.expected_qty,
              a.severity,
              a.description,
              JSON.stringify(a.calculation_details || {}),
              existing[0].alert_id,
            ],
          );
        } else {
          await pool.execute(
            `INSERT INTO inventory_alerts
             (alert_id, dedupe_key, title, description, medicine_id, branch_id, batch_number, detected_qty, expected_qty, category, severity, detecting_agent, recommended_action, status, is_read, calculation_details_json, related_recommendation_id, detected_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', 0, ?, ?, ?)`,
            [
              a.alert_id,
              a.dedupe_key,
              a.title,
              a.description,
              a.medicine_id,
              a.branch_id,
              a.batch_number ?? null,
              a.detected_qty ?? 0,
              a.expected_qty ?? null,
              a.category,
              a.severity,
              a.detecting_agent,
              a.recommended_action ?? null,
              JSON.stringify(a.calculation_details || {}),
              a.related_recommendation_id ?? null,
              a.detected_at,
            ],
          );
        }
      }
    },
    () => {
      const store = readStore();
      for (const a of alerts) {
        const idx = store.alerts.findIndex(
          (x) => x.dedupe_key === a.dedupe_key && (x.status === "Open" || x.status === "Under Review"),
        );
        if (idx >= 0) {
          store.alerts[idx] = {
            ...store.alerts[idx],
            detected_qty: a.detected_qty,
            expected_qty: a.expected_qty,
            severity: a.severity,
            description: a.description,
            calculation_details: a.calculation_details,
            related_recommendation_id: a.related_recommendation_id || store.alerts[idx].related_recommendation_id,
          };
        } else {
          store.alerts.unshift(a);
        }
      }
      store.alerts = store.alerts.slice(0, 250);
      writeStore(store);
    },
  );

const getAlerts = async () =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT a.*, m.medicine_name, b.branch_name
         FROM inventory_alerts a
         LEFT JOIN medicines m ON m.medicine_id = a.medicine_id
         LEFT JOIN branches b ON b.branch_id = a.branch_id
         ORDER BY a.detected_at DESC
         LIMIT 200`,
      );
      return rows;
    },
    () => readStore().alerts,
  );

const getAlertById = async (alertId) =>
  tryDb(
    async () => {
      const [rows] = await pool.execute(
        `SELECT a.*, m.medicine_name, b.branch_name
         FROM inventory_alerts a
         LEFT JOIN medicines m ON m.medicine_id = a.medicine_id
         LEFT JOIN branches b ON b.branch_id = a.branch_id
         WHERE a.alert_id = ? LIMIT 1`,
        [alertId],
      );
      return rows[0] || null;
    },
    () => readStore().alerts.find((a) => a.alert_id === alertId) || null,
  );

const ALLOWED_ALERT_UPDATE_FIELDS = new Set([
  "status",
  "is_read",
  "resolved_at",
  "severity",
  "title",
  "description",
  "recommendation_text",
  "dedupe_key",
]);

const updateAlertStatus = async (alertId, fields) =>
  tryDb(
    async () => {
      const keys = Object.keys(fields || {}).filter((k) => ALLOWED_ALERT_UPDATE_FIELDS.has(k));
      if (keys.length === 0) return getAlertById(alertId);
      const sets = keys.map((k) => `${k} = ?`).join(", ");
      const vals = keys.map((k) => fields[k]);
      try {
        await pool.execute(`UPDATE inventory_alerts SET ${sets} WHERE alert_id = ?`, [...vals, alertId]);
      } catch (err) {
        // Fallback for older schemas where UNIQUE KEY (dedupe_key, status) blocks resolving recurring alerts:
        if ((err?.code === "ER_DUP_ENTRY" || err?.errno === 1062) && (fields.status === "Resolved" || fields.status === "Dismissed")) {
          const suffix = `:${String(alertId).slice(-8)}`;
          await pool.execute(
            `UPDATE inventory_alerts SET ${sets}, dedupe_key = CONCAT(LEFT(dedupe_key, 110), ?) WHERE alert_id = ?`,
            [...vals, suffix, alertId],
          );
        } else {
          throw err;
        }
      }
      return getAlertById(alertId);
    },
    () => {
      const store = readStore();
      const idx = store.alerts.findIndex((a) => a.alert_id === alertId);
      if (idx < 0) return null;
      store.alerts[idx] = { ...store.alerts[idx], ...fields };
      writeStore(store);
      return store.alerts[idx];
    },
  );

const logMonitoringEvent = async (ev) =>
  tryDb(
    async () => {
      await pool.execute(
        `INSERT INTO monitoring_events (event_type, actor_name, message, metadata_json) VALUES (?, ?, ?, ?)`,
        [ev.event_type, ev.actor_name ?? null, ev.message, ev.metadata ? JSON.stringify(ev.metadata) : null],
      );
    },
    () => {
      const store = readStore();
      store.events.unshift({ event_id: store.events.length + 1, ...ev, created_at: new Date().toISOString() });
      store.events = store.events.slice(0, 100);
      writeStore(store);
    },
  );

const getMonitoringEvents = async (limit = 40) =>
  tryDb(
    async () => {
      const safeLimit = Math.max(1, Math.min(500, parseInt(limit, 10) || 40));
      const [rows] = await pool.execute(
        `SELECT * FROM monitoring_events ORDER BY created_at DESC LIMIT ${safeLimit}`,
      );
      return rows;
    },
    () => readStore().events.slice(0, limit),
  );

module.exports = {
  getSettings,
  updateSettings,
  recordExecution,
  getExecutions,
  upsertAlertsBatch,
  getAlerts,
  getAlertById,
  updateAlertStatus,
  logMonitoringEvent,
  getMonitoringEvents,
};
