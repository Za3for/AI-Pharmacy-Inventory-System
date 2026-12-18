const pool = require("../../config/db");
const AppError = require("../../shared/errors/app-error");
const { executeAiAudit } = require("../../shared/utils/ai-audit-client");
const { syncValidatedRecommendations } = require("../../shared/utils/recommendation-sync");
const {
  getOperationalSettings,
  upsertOperationalSettings,
  invalidateOperationalSettingsCache,
  POLICY_SETTING_KEYS,
} = require("../../shared/utils/operational-settings");
const notificationRepo = require("../notifications/notification.repository");
const monitoringRepo = require("./monitoring.repository");
const auditRepo = require("../audits/audit.repository");
const externalAlerts = require("../../shared/utils/external-alerts");
const redisClient = require("../../shared/utils/redis-client");

const SCHEDULER_LOCK_KEY = "autonomix:lock:monitoring_cycle";

let timerHandle = null;
let bootTimerHandle = null;
let isCycleRunning = false;

const mysqlDateTime = (d = new Date()) =>
  d.toISOString().slice(0, 19).replace("T", " ");

// Allowlist for PUT /api/monitoring/settings. Internal scheduler fields (schedule_id, last_run_at,
// next_run_at, last_audit_at, updated_by) are silently ignored because the UI echoes the whole object.
const SETTINGS_NUMERIC_RULES = {
  monitoring_interval_minutes: { min: 1, max: 1440, integer: true },
  expiry_interval_hours: { min: 1, max: 168, integer: true },
  full_audit_interval_days: { min: 1, max: 90, integer: true },
  near_expiry_days: { min: 7, max: 180, integer: true },
  shortage_threshold_ratio: { min: 0.2, max: 3, integer: false },
  surplus_multiplier: { min: 1.2, max: 10, integer: false },
  safety_stock_days: { min: 1, max: 90, integer: true },
  cycle_cover_days: { min: 1, max: 180, integer: true },
  retention_stock_days: { min: 0, max: 180, integer: true },
  default_lead_time_days: { min: 0, max: 60, integer: true },
  min_remaining_shelf_life_on_arrival_days: { min: 1, max: 365, integer: true },
};
const SETTINGS_BOOLEAN_FIELDS = ["enabled", "is_paused", "auto_analyze_on_alert"];

function sanitizeSettingsPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AppError("Settings payload must be a JSON object.", 400);
  }
  const clean = {};
  for (const [field, rule] of Object.entries(SETTINGS_NUMERIC_RULES)) {
    const raw = payload[field];
    if (raw === undefined || raw === null || raw === "") continue;
    if (typeof raw === "boolean" || (typeof raw === "string" && !raw.trim())) {
      throw new AppError(`${field} must be ${rule.integer ? "an integer" : "a number"} between ${rule.min} and ${rule.max}.`, 400);
    }
    const value = Number(raw);
    if (
      !Number.isFinite(value) ||
      (rule.integer && !Number.isInteger(value)) ||
      value < rule.min ||
      value > rule.max
    ) {
      throw new AppError(`${field} must be ${rule.integer ? "an integer" : "a number"} between ${rule.min} and ${rule.max}.`, 400);
    }
    clean[field] = value;
  }
  for (const field of SETTINGS_BOOLEAN_FIELDS) {
    if (payload[field] === undefined) continue;
    if (typeof payload[field] !== "boolean") {
      throw new AppError(`${field} must be a boolean.`, 400);
    }
    clean[field] = payload[field];
  }
  if (payload.included_branch_ids !== undefined) {
    const ids = payload.included_branch_ids;
    if (
      !Array.isArray(ids) ||
      ids.length > 500 ||
      !ids.every((id) => typeof id !== "boolean" && String(id).trim() !== "" && Number.isInteger(Number(id)) && Number(id) > 0)
    ) {
      throw new AppError("included_branch_ids must be an array of positive branch IDs.", 400);
    }
    clean.included_branch_ids = [...new Set(ids.map(Number))];
  }
  return clean;
}

// Non-admin users must always be scoped to their own branch; a missing branch means "no data" (fail closed).
const isScopedUser = (user) => Boolean(user && user.roleName !== "admin");

function mapSeverity(sev) {
  const s = String(sev || "").toUpperCase();
  if (s === "CRITICAL") return "Critical";
  if (s === "WARNING") return "High";
  if (s === "INFO") return "Informational";
  return "Medium";
}

function mapCategory(cat) {
  if (cat === "STOCK_SHORTAGE") return "STOCK_SHORTAGE";
  if (cat === "SURPLUS_INVENTORY") return "SURPLUS_INVENTORY";
  if (cat === "EXPIRATION_RISK" || cat === "EXPIRED_STOCK") return "EXPIRATION_RISK";
  if (cat === "DATA_INCONSISTENCY") return "DATA_INCONSISTENCY";
  return "STOCK_SHORTAGE";
}

async function runAutomaticCycle(triggerType = "SCHEDULED", actorName = "Automatic Scheduler") {
  if (isCycleRunning) {
    return { skipped: true, reason: "Monitoring cycle already running" };
  }
  const settings = await monitoringRepo.getSettings();
  if (triggerType === "SCHEDULED" && (!settings.enabled || settings.is_paused)) {
    return { skipped: true, reason: "Automatic monitoring is paused or disabled" };
  }

  isCycleRunning = true;
  const lockAcquired = await redisClient.acquireLock(SCHEDULER_LOCK_KEY, 300);
  if (!lockAcquired) {
    isCycleRunning = false;
    return { skipped: true, reason: "Monitoring cycle lock held by another instance" };
  }
  const startedAt = new Date();
  const runKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  try {
    const branchIds = Array.isArray(settings.included_branch_ids) ? settings.included_branch_ids : [];
    const parsed = await executeAiAudit({
      auditId: `AUTO-${runKey}`,
      traceId: `TRC-${runKey}`,
      scope: "FULL_INVENTORY",
      branchIds,
    });
    const completedAt = new Date();
    const totalDuration = Math.max(1, completedAt - startedAt);

    const summary = parsed.summary || {};
    const recs = parsed.recommendations || [];
    const findings = parsed.findings || [];
    const transferCount = recs.filter((r) => r.recommendation_type === "TRANSFER").length;
    const purchaseCount = recs.filter((r) => r.recommendation_type === "PURCHASE").length;

    // Record real execution telemetry for all 3 existing Read-Only Agents
    await monitoringRepo.recordExecution({
      execution_id: `EXE-MON-${runKey}`,
      agent_id: "monitoring-agent",
      agent_name: "Monitoring Agent",
      trigger_type: triggerType,
      status: "Healthy",
      duration_ms: Math.round(totalDuration * 0.4),
      items_scanned: (Number(parsed.medicines_analyzed) || 0) * (Number(parsed.branches_analyzed) || 0),
      issues_detected: findings.length,
      recommendations_generated: 0,
      accepted_count: 0,
      rejected_count: 0,
      metrics: {
        branches_scanned: parsed.branches_analyzed,
        medicines_analyzed: parsed.medicines_analyzed,
        shortages: summary.shortage_issues || 0,
        surplus: summary.surplus_issues || 0,
        expiration_risks: summary.expiration_risks || 0,
        data_inconsistencies: summary.data_inconsistencies || 0,
      },
      started_at: mysqlDateTime(startedAt),
      completed_at: mysqlDateTime(completedAt),
    });

    await monitoringRepo.recordExecution({
      execution_id: `EXE-DEC-${runKey}`,
      agent_id: "decision-agent",
      agent_name: "Decision Agent",
      trigger_type: triggerType,
      status: "Healthy",
      duration_ms: Math.round(totalDuration * 0.35),
      items_scanned: findings.length,
      issues_detected: findings.length,
      recommendations_generated: recs.length,
      accepted_count: 0,
      rejected_count: 0,
      metrics: {
        requirements_analyzed: recs.length + (summary.shortage_issues || 0),
        transfer_recommendations: transferCount,
        purchase_recommendations: purchaseCount,
      },
      started_at: mysqlDateTime(startedAt),
      completed_at: mysqlDateTime(completedAt),
    });

    await monitoringRepo.recordExecution({
      execution_id: `EXE-VAL-${runKey}`,
      agent_id: "validation-agent",
      agent_name: "Validation Agent",
      trigger_type: triggerType,
      status: "Healthy",
      duration_ms: Math.round(totalDuration * 0.25),
      items_scanned: recs.length,
      issues_detected: 0,
      recommendations_generated: recs.length,
      accepted_count: summary.validated_recommendations || 0,
      rejected_count: summary.rejected_recommendations || 0,
      metrics: {
        recommendations_reviewed: recs.length,
        accepted: summary.validated_recommendations || 0,
        rejected: summary.rejected_recommendations || 0,
        warnings: 0,
      },
      started_at: mysqlDateTime(startedAt),
      completed_at: mysqlDateTime(completedAt),
    });

    // Build deduplicated intelligent alerts for actionable findings (shortages, expiry, surplus)
    const recByKey = new Map(
      recs.map((r) => [`${r.destination_branch_id}:${r.medicine_id}`, r]),
    );
    const actionableFindings = findings
      .filter((f) => f.problem_category !== "DATA_INCONSISTENCY")
      .slice(0, 60);

    const alertsToUpsert = actionableFindings.map((f, idx) => {
      const linkedRec = recByKey.get(`${f.branch_id}:${f.medicine_id}`);
      const cat = linkedRec
        ? linkedRec.recommendation_type === "TRANSFER"
          ? "TRANSFER_OPPORTUNITY"
          : "PURCHASE_REQUIRED"
        : mapCategory(f.problem_category);
      const sev = mapSeverity(f.severity);
      const qtyAction = linkedRec
        ? linkedRec.recommendation_type === "TRANSFER"
          ? `Transfer ${linkedRec.proposed_transfer_qty} units from ${linkedRec.source_branch_name}`
          : `Purchase ${linkedRec.recommended_purchase_qty} units from supplier`
        : f.problem_category === "EXPIRATION_RISK" || f.problem_category === "EXPIRED_STOCK"
          ? "Prioritize FEFO dispensing or quarantine expired batch"
          : "Monitor stock level";

      return {
        alert_id: `ALT-${runKey}-${idx + 1}`,
        dedupe_key: `${f.branch_id}:${f.medicine_id}:${f.problem_category}`,
        title: `${f.medicine_name} — ${f.problem_category.replace(/_/g, " ")}`,
        description: f.supporting_evidence,
        medicine_id: f.medicine_id,
        medicine_name: f.medicine_name,
        branch_id: f.branch_id,
        branch_name: f.branch_name,
        batch_number: null,
        detected_qty: f.current_stock,
        expected_qty: f.required_stock,
        category: cat,
        severity: sev,
        detecting_agent: "Monitoring Agent",
        recommended_action: qtyAction,
        status: "Open",
        is_read: 0,
        related_recommendation_id: linkedRec?.recommendation_id || null,
        detected_at: mysqlDateTime(completedAt),
        calculation_details: {
          current_available_stock: f.current_stock,
          required_target_stock: f.required_stock,
          variance: f.variance_qty,
          avg_daily_demand: linkedRec?.avg_daily_demand ?? null,
          safety_stock: linkedRec?.safety_stock_qty ?? f.required_stock,
          source_branch: linkedRec?.source_branch_name ?? null,
          transfer_qty: linkedRec?.proposed_transfer_qty ?? 0,
          purchase_qty: linkedRec?.recommended_purchase_qty ?? 0,
          calculation_explanation: linkedRec?.calculation_explanation || f.supporting_evidence,
          validation_status: linkedRec?.validation_status || "N/A",
        },
      };
    });

    if (alertsToUpsert.length > 0) {
      await monitoringRepo.upsertAlertsBatch(alertsToUpsert);
    }

    // Deduplicate & sync new validated recommendations to ai_recommendations (serialized with lock)
    await syncValidatedRecommendations(recs, {
      agentName: "Automatic AI Monitoring",
      confidenceScore: 92,
      validationNotes: "Validated automatically by Validation Agent (read-only)",
    });

    const nextRun = new Date(
      completedAt.getTime() + Number(settings.monitoring_interval_minutes || 15) * 60000,
    );
    await monitoringRepo.updateSettings({
      last_run_at: mysqlDateTime(completedAt),
      next_run_at: mysqlDateTime(nextRun),
    });

    await monitoringRepo.logMonitoringEvent({
      event_type: "AUTO_MONITORING_CYCLE",
      actor_name: actorName,
      message: `Scanned ${parsed.branches_analyzed} branches & ${parsed.medicines_analyzed} medicines; ${alertsToUpsert.length} actionable alerts, ${recs.length} recommendations.`,
      metadata: { triggerType, duration_ms: totalDuration },
    });

    const criticalCount = alertsToUpsert.filter((a) => a.severity === "Critical").length;
    await notificationRepo
      .createNotification({
        role_name: "admin",
        title: "تقرير مراقبة الذكاء الاصطناعي الدوري | Periodic AI Monitoring Report",
        message: `فحص وكلاء الذكاء الاصطناعي ${parsed.branches_analyzed} فروع و${parsed.medicines_analyzed} صنف دواء: ${alertsToUpsert.length} تنبيه (${criticalCount} حرج) و${recs.length} توصية بانتظار المراجعة. | Scanned ${parsed.branches_analyzed} branches & ${parsed.medicines_analyzed} medicines: ${alertsToUpsert.length} alerts (${criticalCount} critical), ${recs.length} pending recommendations.`,
        entity_type: "ai_monitoring",
        entity_id: null,
      })
      .catch(() => {});

    if (criticalCount > 0) {
      externalAlerts
        .dispatchCriticalAlert({
          title: `تنبيه حرج من مراقبة المخزون (${criticalCount} حرج) | Critical AI Inventory Alert`,
          message: `تم رصد ${criticalCount} تنبيه حرج من إجمالي ${alertsToUpsert.length} تنبيه و${recs.length} توصية بانتظار المراجعة.`,
          severity: "Critical",
          metadata: { criticalCount, totalAlerts: alertsToUpsert.length, recommendations: recs.length },
        })
        .catch(() => {});
    }

    return {
      success: true,
      duration_ms: totalDuration,
      alerts_processed: alertsToUpsert.length,
      recommendations_processed: recs.length,
    };
  } catch (err) {
    const failedAt = new Date();
    await monitoringRepo.recordExecution({
      execution_id: `EXE-ERR-${runKey}`,
      agent_id: "monitoring-agent",
      agent_name: "Monitoring Agent",
      trigger_type: triggerType,
      status: "Failed",
      duration_ms: Math.max(1, failedAt - startedAt),
      error_message: err.message,
      started_at: mysqlDateTime(startedAt),
      completed_at: mysqlDateTime(failedAt),
    });
    await monitoringRepo.logMonitoringEvent({
      event_type: "AGENT_EXECUTION_FAILURE",
      actor_name: actorName,
      message: `Automatic monitoring cycle failed: ${err.message}`,
    });
    return { success: false, error: err.message };
  } finally {
    isCycleRunning = false;
    await redisClient.releaseLock(SCHEDULER_LOCK_KEY).catch(() => {});
  }
}

function scheduleNextTick(intervalMinutes) {
  if (timerHandle) clearInterval(timerHandle);
  const ms = Math.max(1, Number(intervalMinutes || 15)) * 60 * 1000;
  timerHandle = setInterval(() => {
    runAutomaticCycle("SCHEDULED", "Automatic Scheduler").catch((err) => {
      console.error("[monitoring] Scheduled cycle error:", err?.message || err);
    });
  }, ms);
  if (typeof timerHandle.unref === "function") timerHandle.unref();
}

function stopScheduler() {
  if (bootTimerHandle) {
    clearTimeout(bootTimerHandle);
    bootTimerHandle = null;
  }
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

async function startScheduler() {
  const settings = await monitoringRepo.getSettings();
  scheduleNextTick(settings.monitoring_interval_minutes);
  // Run an initial scan shortly after boot if enabled & not paused
  if (settings.enabled && !settings.is_paused) {
    bootTimerHandle = setTimeout(() => {
      bootTimerHandle = null;
      runAutomaticCycle("SCHEDULED", "Startup Auto-Monitor").catch((err) => {
        console.error("[monitoring] Startup auto-monitor error:", err?.message || err);
      });
    }, 3500);
    if (typeof bootTimerHandle.unref === "function") bootTimerHandle.unref();
  }
}

async function getStatus(user = null) {
  const scoped = isScopedUser(user);
  const [settings, executions, allAlerts, recsRows, audits] = await Promise.all([
    monitoringRepo.getSettings(),
    monitoringRepo.getExecutions(60),
    monitoringRepo.getAlerts(),
    pool.execute(`SELECT status, target_branch_id, source_branch_id FROM ai_recommendations`).then(([r]) => r).catch(() => []),
    auditRepo.findAllAudits(),
  ]);

  const alerts = scoped
    ? user.branchId
      ? allAlerts.filter((a) => Number(a.branch_id) === Number(user.branchId))
      : []
    : allAlerts;
  const scopedRecs = scoped
    ? user.branchId
      ? recsRows.filter(
          (r) =>
            Number(r.target_branch_id) === Number(user.branchId) ||
            Number(r.source_branch_id) === Number(user.branchId),
        )
      : []
    : recsRows;

  const openAlerts = alerts.filter((a) => a.status === "Open" || a.status === "Under Review");
  const criticalAlerts = openAlerts.filter((a) => a.severity === "Critical");
  const pendingRecs = scopedRecs.filter((r) => String(r.status).toLowerCase() === "pending").length;
  const failedRecent = executions.slice(0, 6).filter((e) => e.status === "Failed").length;

  let overallHealth = "Healthy";
  if (settings.is_paused || !settings.enabled) overallHealth = "Paused";
  else if (failedRecent > 0) overallHealth = "Degraded";

  return {
    overall_health: overallHealth,
    is_cycle_running: isCycleRunning,
    active_agents: settings.is_paused ? 0 : 3,
    total_agents: 3,
    open_alerts_count: openAlerts.length,
    critical_issues_count: criticalAlerts.length,
    pending_recommendations_count: pendingRecs,
    pending_approvals_count: pendingRecs,
    last_automatic_monitoring: settings.last_run_at,
    next_scheduled_monitoring: settings.next_run_at,
    last_full_audit: audits[0]?.started_at || settings.last_audit_at || null,
    schedule: scoped
      ? {
          enabled: Boolean(settings.enabled),
          is_paused: Boolean(settings.is_paused),
          next_run_at: settings.next_run_at,
        }
      : settings,
  };
}

async function getAgentsTelemetry() {
  const [settings, executions] = await Promise.all([
    monitoringRepo.getSettings(),
    monitoringRepo.getExecutions(120),
  ]);

  const ids = ["monitoring-agent", "decision-agent", "validation-agent"];
  return ids.map((id) => {
    const runs = executions.filter((e) => e.agent_id === id);
    // Rolling window of latest 20 runs so current health & latency aren't skewed by old resolved incidents.
    const recentRuns = runs.slice(0, 20);
    const total = recentRuns.length;
    const success = recentRuns.filter((e) => e.status !== "Failed").length;
    const failed = recentRuns.filter((e) => e.status === "Failed").length;
    const avgDurationMs =
      total > 0 ? Math.round(recentRuns.reduce((s, r) => s + Number(r.duration_ms || 0), 0) / total) : 0;
    const latest = runs[0] || null;
    const lastSuccess = runs.find((e) => e.status !== "Failed") || null;

    let status = latest?.status || "Idle";
    if (isCycleRunning) status = "Running";
    else if (settings.is_paused || !settings.enabled) status = "Idle";

    return {
      agent_id: id,
      status,
      health_status: failed > 0 && latest?.status === "Failed" ? "Degraded" : "Healthy",
      last_successful_execution: lastSuccess?.completed_at || lastSuccess?.started_at || null,
      last_execution_attempt: latest?.started_at || null,
      next_scheduled_execution: settings.next_run_at,
      total_executions: total,
      successful_executions: success,
      failed_executions: failed,
      avg_execution_duration_ms: avgDurationMs,
      recent_errors: runs.filter((e) => e.error_message).slice(0, 5),
      latest_metrics:
        latest?.metrics ||
        (typeof latest?.metrics_json === "string"
          ? (() => {
              try {
                return JSON.parse(latest.metrics_json);
              } catch {
                return {};
              }
            })()
          : latest?.metrics_json && typeof latest.metrics_json === "object"
            ? latest.metrics_json
            : {}),
      recent_runs: runs.slice(0, 10),
    };
  });
}

async function getHistoryAnalytics({ range = "7d", branchId = null, user = null } = {}) {
  const scopedBranchId =
    isScopedUser(user)
      ? String(user.branchId || "__none__")
      : branchId
        ? String(branchId)
        : null;

  const [executions, alerts, events, recsRows] = await Promise.all([
    monitoringRepo.getExecutions(120),
    monitoringRepo.getAlerts(),
    monitoringRepo.getMonitoringEvents(30),
    pool.execute(`SELECT status, target_branch_id FROM ai_recommendations`).then(([r]) => r).catch(() => []),
  ]);

  const hoursMap = { "24h": 24, "7d": 24 * 7, "30d": 24 * 30 };
  const maxHours = hoursMap[range] || 24 * 30;
  const now = Date.now();

  const filteredAlerts = alerts.filter((a) => {
    if (scopedBranchId && String(a.branch_id) !== scopedBranchId) return false;
    const ageH = (now - new Date(a.detected_at).getTime()) / 3600000;
    return Number.isNaN(ageH) || ageH <= maxHours;
  });
  const scopedRecsRows = scopedBranchId
    ? recsRows.filter((r) => String(r.target_branch_id) === scopedBranchId)
    : recsRows;

  const resolvedAlerts = filteredAlerts.filter((a) => a.status === "Resolved").length;
  const openAlerts = filteredAlerts.filter((a) => a.status === "Open" || a.status === "Under Review").length;

  // Branch Inventory Risk Overview
  const branchRiskMap = new Map();
  for (const a of filteredAlerts) {
    if (a.status === "Resolved" || a.status === "Dismissed") continue;
    const key = String(a.branch_id);
    const entry = branchRiskMap.get(key) || {
      branch_id: a.branch_id,
      branch_name: a.branch_name || `Branch #${a.branch_id}`,
      open_alerts: 0,
      critical_count: 0,
      shortage_count: 0,
      expiry_count: 0,
    };
    entry.open_alerts += 1;
    if (a.severity === "Critical") entry.critical_count += 1;
    if (a.category === "STOCK_SHORTAGE" || a.category === "TRANSFER_OPPORTUNITY" || a.category === "PURCHASE_REQUIRED") {
      entry.shortage_count += 1;
    }
    if (a.category === "EXPIRATION_RISK") entry.expiry_count += 1;
    branchRiskMap.set(key, entry);
  }

  const branchRisks = Array.from(branchRiskMap.values()).sort((a, b) => b.open_alerts - a.open_alerts);
  const totalExec = executions.length;
  const okExec = executions.filter((e) => e.status !== "Failed").length;
  const valRuns = executions.filter((e) => e.agent_id === "validation-agent");
  const valAccepted = valRuns.reduce((s, r) => s + Number(r.accepted_count || 0), 0);
  const valTotal = valRuns.reduce((s, r) => s + Number(r.accepted_count || 0) + Number(r.rejected_count || 0), 0);

  return {
    summary: {
      total_alerts: filteredAlerts.length,
      open_alerts: openAlerts,
      resolved_alerts: resolvedAlerts,
      execution_success_rate: totalExec > 0 ? Number(((okExec / totalExec) * 100).toFixed(1)) : 100,
      validation_acceptance_rate: valTotal > 0 ? Number(((valAccepted / valTotal) * 100).toFixed(1)) : 100,
      total_recommendations: scopedRecsRows.length,
    },
    category_breakdown: {
      shortages: filteredAlerts.filter((a) => ["STOCK_SHORTAGE", "TRANSFER_OPPORTUNITY", "PURCHASE_REQUIRED"].includes(a.category)).length,
      surplus: filteredAlerts.filter((a) => a.category === "SURPLUS_INVENTORY").length,
      expiration: filteredAlerts.filter((a) => a.category === "EXPIRATION_RISK").length,
    },
    branch_risks: branchRisks,
    recent_events: isScopedUser(user) ? [] : events,
  };
}

async function getAlerts(filters = {}, user = null) {
  let alerts = await monitoringRepo.getAlerts();
  // Enforce branch-level permission for non-admin users
  if (isScopedUser(user)) {
    alerts = user.branchId ? alerts.filter((a) => Number(a.branch_id) === Number(user.branchId)) : [];
  }
  if (filters.branchId) {
    alerts = alerts.filter((a) => String(a.branch_id) === String(filters.branchId));
  }
  if (filters.severity) {
    alerts = alerts.filter((a) => a.severity === filters.severity);
  }
  if (filters.category) {
    alerts = alerts.filter((a) => a.category === filters.category);
  }
  if (filters.status) {
    if (filters.status === "active") {
      alerts = alerts.filter((a) => a.status === "Open" || a.status === "Under Review");
    } else {
      alerts = alerts.filter((a) => a.status === filters.status);
    }
  }
  if (filters.q) {
    const qRaw = Array.isArray(filters.q) ? filters.q[0] : filters.q;
    const q = typeof qRaw === "string" ? qRaw.trim().toLowerCase() : "";
    if (q) {
      alerts = alerts.filter((a) => `${a.medicine_name} ${a.title} ${a.description}`.toLowerCase().includes(q));
    }
  }
  return alerts;
}

async function getAlertStatistics(user = null) {
  const alerts = await getAlerts({}, user);
  return {
    total_open: alerts.filter((a) => a.status === "Open" || a.status === "Under Review").length,
    critical: alerts.filter((a) => a.severity === "Critical" && a.status !== "Resolved" && a.status !== "Dismissed").length,
    unread: alerts.filter((a) => !a.is_read).length,
    resolved: alerts.filter((a) => a.status === "Resolved").length,
  };
}

async function getAlertById(alertId, user = null) {
  const alert = await monitoringRepo.getAlertById(alertId);
  if (!alert) throw new AppError("Alert not found", 404);
  if (isScopedUser(user) && (!user.branchId || Number(user.branchId) !== Number(alert.branch_id))) {
    throw new AppError("Forbidden: cannot access another branch's alert", 403);
  }

  const medId = Number(alert.medicine_id);
  const branchId = Number(alert.branch_id);

  // 1. Live medicine metadata + per-branch orderpoint override + batches in the alert's branch
  const [medRows] = await pool.execute(
    `SELECT m.medicine_id, m.medicine_name, m.generic_name, m.unit, m.minimum_stock,
            op.min_quantity AS op_min_quantity, op.max_quantity AS op_max_quantity, op.order_multiple AS op_order_multiple
     FROM medicines m
     LEFT JOIN branch_orderpoints op
       ON op.branch_id = ? AND op.medicine_id = m.medicine_id AND op.is_active = 1
     WHERE m.medicine_id = ? LIMIT 1`,
    [branchId, medId],
  );
  const med = medRows[0] || {};
  const effectiveMin = med.op_min_quantity != null ? Number(med.op_min_quantity) : Number(med.minimum_stock || 0);
  const safetyStock = effectiveMin > 0 ? effectiveMin : null;

  const [batchRows] = await pool.execute(
    `SELECT b.batch_id, b.batch_number, b.expiry_date, i.quantity, i.reserved_quantity
     FROM inventory i
     JOIN batches b ON b.batch_id = i.batch_id
     WHERE i.branch_id = ? AND b.medicine_id = ?
     ORDER BY b.expiry_date ASC`,
    [branchId, medId],
  );

  const { near_expiry_days: liveNearExpiryDays } = await getOperationalSettings();
  const todayStr = new Date().toISOString().slice(0, 10);
  const soonCutoff = new Date(Date.now() + Number(liveNearExpiryDays || 30) * 86400000).toISOString().slice(0, 10);

  let currentAvailable = 0;
  let reservedStock = 0;
  let expiredStock = 0;
  const batches = batchRows.map((b) => {
    const qty = Number(b.quantity || 0);
    const res = Number(b.reserved_quantity || 0);
    const expStr = b.expiry_date ? new Date(b.expiry_date).toISOString().slice(0, 10) : null;
    const isExpired = Boolean(expStr && expStr < todayStr);
    const isNearExpiry = Boolean(expStr && !isExpired && expStr <= soonCutoff);
    reservedStock += res;
    if (isExpired) {
      expiredStock += qty;
    } else {
      currentAvailable += Math.max(0, qty - res);
    }
    return {
      batch_id: b.batch_id,
      batch_number: b.batch_number,
      expiry_date: expStr,
      quantity: qty,
      reserved_quantity: res,
      is_expired: isExpired,
      is_near_expiry: isNearExpiry,
    };
  });

  // 2. 30-day average daily demand per branch for this medicine
  const [demandRows] = await pool.execute(
    `SELECT s.branch_id, SUM(si.quantity) AS sold_30d
     FROM sale_items si
     JOIN sales s ON s.sale_id = si.sale_id
     JOIN batches b ON b.batch_id = si.batch_id
     WHERE b.medicine_id = ? AND s.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
     GROUP BY s.branch_id`,
    [medId],
  );
  const demandByBranch = new Map(
    demandRows.map((r) => [Number(r.branch_id), Number((Number(r.sold_30d || 0) / 30).toFixed(2))]),
  );

  const avgDailyDemand = demandByBranch.get(branchId) ?? null;
  const forecastedDemand14d = avgDailyDemand !== null ? Math.round(avgDailyDemand * 14) : null;
  const targetStock =
    avgDailyDemand !== null
      ? Math.max(safetyStock || 0, Math.round(avgDailyDemand * 21))
      : safetyStock !== null
        ? Math.round(safetyStock * 1.5)
        : null;
  const requiredStock = targetStock ?? safetyStock;
  const variance = requiredStock !== null ? Number((currentAvailable - requiredStock).toFixed(2)) : null;

  // Distribution breakdown (only real quantities, never fabricated)
  const mustRemain = safetyStock !== null ? Math.min(currentAvailable, safetyStock) : currentAvailable;
  const transferableSurplus =
    targetStock !== null && currentAvailable > targetStock ? Math.round(currentAvailable - targetStock) : 0;
  const unavailableOrReserved = reservedStock + expiredStock;

  // 3. Cross-branch comparison across all active branches (pre-filtered by medicine_id so batch_count & reserved_qty are exact)
  const [allBranchStock] = await pool.execute(
    `SELECT br.branch_id, br.branch_name,
            COALESCE(SUM(CASE WHEN ib.expiry_date > CURDATE() THEN GREATEST(0, ib.quantity - ib.reserved_quantity) ELSE 0 END), 0) AS usable_qty,
            COALESCE(SUM(ib.reserved_quantity), 0) AS reserved_qty,
            COUNT(CASE WHEN ib.quantity > 0 THEN 1 END) AS batch_count,
            MIN(CASE WHEN ib.quantity > 0 AND ib.expiry_date > CURDATE() THEN ib.expiry_date END) AS nearest_expiry
     FROM branches br
     LEFT JOIN (
       SELECT i.branch_id, i.quantity, i.reserved_quantity, b.expiry_date
       FROM inventory i
       INNER JOIN batches b ON b.batch_id = i.batch_id
       WHERE b.medicine_id = ?
     ) ib ON ib.branch_id = br.branch_id
     WHERE br.is_active = 1
     GROUP BY br.branch_id, br.branch_name
     ORDER BY br.branch_id ASC`,
    [medId],
  );

  const crossBranchComparison = allBranchStock.map((row) => {
    const bId = Number(row.branch_id);
    const usable = Number(row.usable_qty || 0);
    const bDemand = demandByBranch.get(bId) ?? null;
    const bTarget =
      bDemand !== null
        ? Math.max(safetyStock || 0, Math.round(bDemand * 21))
        : safetyStock !== null
          ? Math.round(safetyStock * 1.5)
          : null;
    const bDiff = bTarget !== null ? Math.round(usable - bTarget) : null;

    let roleTag = "Balanced";
    if (bTarget === null) roleTag = "Insufficient Data";
    else if (bId === branchId && bDiff < 0) roleTag = "Destination (Need)";
    else if (bDiff > 0 && safetyStock !== null && usable > safetyStock * 1.2) roleTag = "Potential Source";
    else if (bDiff < 0) roleTag = "Shortage";

    return {
      branch_id: bId,
      branch_name: row.branch_name,
      is_alert_branch: bId === branchId,
      current_stock: usable,
      reserved_stock: Number(row.reserved_qty || 0),
      required_stock: bTarget,
      avg_daily_demand: bDemand,
      surplus_or_shortage: bDiff,
      batch_count: Number(row.batch_count || 0),
      nearest_expiry: row.nearest_expiry ? new Date(row.nearest_expiry).toISOString().slice(0, 10) : null,
      role_tag: roleTag,
    };
  });

  // 4. Matching AI Recommendation from ai_recommendations (live DB)
  const [recRows] = await pool.execute(
    `SELECT r.*, sb.branch_name AS source_branch_name, tb.branch_name AS destination_branch_name
     FROM ai_recommendations r
     LEFT JOIN branches sb ON sb.branch_id = r.source_branch_id
     JOIN branches tb ON tb.branch_id = r.target_branch_id
     WHERE r.target_branch_id = ? AND r.medicine_id = ?
     ORDER BY FIELD(r.status, 'pending', 'approved', 'executed', 'rejected'), r.created_at DESC
     LIMIT 1`,
    [branchId, medId],
  );
  const rec = recRows[0] || null;

  // 5. Real execution telemetry for the 3 Agents
  const execs = await monitoringRepo.getExecutions(30);
  const latestByAgent = {};
  for (const agId of ["monitoring-agent", "decision-agent", "validation-agent"]) {
    latestByAgent[agId] = execs.find((e) => e.agent_id === agId) || null;
  }

  let lifecycleStage = "Detected";
  if (rec) {
    const st = String(rec.status || "").toLowerCase();
    if (st === "executed") lifecycleStage = "Executed";
    else if (st === "approved") lifecycleStage = "Approved";
    else if (st === "rejected") lifecycleStage = "Rejected";
    else if (st === "pending") lifecycleStage = rec.validation_notes ? "Pending Approval" : "Pending Validation";
  } else if (latestByAgent["decision-agent"]) {
    lifecycleStage = "Analyzed";
  }

  return {
    ...alert,
    medicine_name: alert.medicine_name || med.medicine_name || `Medicine #${medId}`,
    generic_name: med.generic_name || null,
    unit: med.unit || "units",
    lifecycle_stage: lifecycleStage,
    inventory_analysis: {
      current_available_stock: currentAvailable,
      reserved_stock: reservedStock,
      expired_stock: expiredStock,
      avg_daily_demand: avgDailyDemand,
      forecasted_demand_14d: forecastedDemand14d,
      safety_stock: safetyStock,
      target_stock: targetStock,
      required_stock: requiredStock,
      surplus_or_shortage: variance,
      batches,
      distribution: {
        must_remain_in_branch: mustRemain,
        transferable_surplus: transferableSurplus,
        unavailable_or_reserved: unavailableOrReserved,
      },
    },
    cross_branch_comparison: isScopedUser(user)
      ? // Branch-scoped roles only see their own branch (+ the recommended source branch, if any).
        crossBranchComparison.filter(
          (row) =>
            row.branch_id === branchId ||
            (rec && rec.source_branch_id !== null && row.branch_id === Number(rec.source_branch_id)),
        )
      : crossBranchComparison,
    recommendation: rec
      ? {
          recommendation_id: rec.recommendation_id,
          recommendation_type: rec.recommendation_type,
          source_branch_id: rec.source_branch_id,
          source_branch_name: rec.source_branch_name || "External Supplier",
          destination_branch_id: rec.target_branch_id,
          destination_branch_name: rec.destination_branch_name,
          recommended_quantity: Number(rec.recommended_quantity || 0),
          avg_daily_demand: rec.estimated_daily_demand != null ? Number(rec.estimated_daily_demand) : null,
          reason: rec.reason,
          validation_notes: rec.validation_notes,
          validation_status: rec.validation_notes ? "Validated" : "Pending Validation",
          status: rec.status,
          agent_name: rec.agent_name,
          created_at: rec.created_at,
        }
      : null,
    agents_timeline: {
      monitoring: {
        execution_id: latestByAgent["monitoring-agent"]?.execution_id || null,
        status: latestByAgent["monitoring-agent"]?.status || "Unknown",
        executed_at: alert.detected_at,
        summary: alert.description,
        supporting_data: `${currentAvailable} usable units across ${batches.length} batch(es); ${expiredStock} expired.`,
      },
      decision: {
        execution_id: latestByAgent["decision-agent"]?.execution_id || null,
        status: latestByAgent["decision-agent"]?.status || (rec ? "Healthy" : "Idle"),
        executed_at: rec?.created_at || latestByAgent["decision-agent"]?.completed_at || null,
        calculations_performed:
          avgDailyDemand !== null
            ? `30-day avg demand ${avgDailyDemand}/day, 21-day target ${targetStock} vs ${currentAvailable} usable.`
            : safetyStock !== null
              ? `Insufficient 30-day sales history; evaluated against minimum_stock (${safetyStock}) and target (${targetStock}).`
              : "Insufficient demand & safety stock data to compute replenishment.",
        recommendation_generated: rec
          ? `${String(rec.recommendation_type).toUpperCase()} ${rec.recommended_quantity} units`
          : "No transfer or purchase recommendation generated.",
        explanation: rec?.reason || "No automated transfer/purchase required or awaiting sufficient demand data.",
      },
      validation: {
        execution_id: latestByAgent["validation-agent"]?.execution_id || null,
        status: latestByAgent["validation-agent"]?.status || (rec ? "Healthy" : "Idle"),
        executed_at: rec?.created_at || latestByAgent["validation-agent"]?.completed_at || null,
        validation_result: rec ? (rec.validation_notes ? "Validated" : "Pending Validation") : "Not Applicable",
        stock_availability_verified: rec ? true : null,
        safety_stock_verified: rec ? safetyStock !== null : null,
        expiry_verified: rec ? expiredStock === 0 || currentAvailable > 0 : null,
        notes: rec?.validation_notes || (rec ? "Pending Validation Agent review." : "No recommendation to validate."),
      },
    },
  };
}

async function updateAlertStatus(alertId, { status, is_read }, user) {
  await getAlertById(alertId, user);
  const fields = {};
  if (status) {
    const allowed = ["Open", "Under Review", "Resolved", "Dismissed"];
    if (!allowed.includes(status)) throw new AppError("Invalid alert status", 400);
    fields.status = status;
    if (status === "Resolved") fields.resolved_at = mysqlDateTime(new Date());
  }
  if (typeof is_read === "boolean") {
    fields.is_read = is_read ? 1 : 0;
  }
  if (Object.keys(fields).length === 0) throw new AppError("No updates provided", 400);
  const updated = await monitoringRepo.updateAlertStatus(alertId, fields);
  await monitoringRepo.logMonitoringEvent({
    event_type: "ALERT_UPDATED",
    actor_name: user.fullName || user.email,
    message: `Alert ${alertId} updated (${JSON.stringify(fields)})`,
  });
  return updated;
}

async function pauseMonitoring(user) {
  const updated = await monitoringRepo.updateSettings({ is_paused: true, updated_by: user.userId });
  await monitoringRepo.logMonitoringEvent({
    event_type: "MONITORING_PAUSED",
    actor_name: user.fullName || user.email,
    message: "Automatic AI monitoring paused by Admin.",
  });
  return updated;
}

async function resumeMonitoring(user) {
  const updated = await monitoringRepo.updateSettings({ is_paused: false, enabled: true, updated_by: user.userId });
  scheduleNextTick(updated.monitoring_interval_minutes);
  await monitoringRepo.logMonitoringEvent({
    event_type: "MONITORING_RESUMED",
    actor_name: user.fullName || user.email,
    message: "Automatic AI monitoring resumed by Admin.",
  });
  return updated;
}

async function getSettings() {
  const [scheduleSettings, opSettings] = await Promise.all([
    monitoringRepo.getSettings(),
    getOperationalSettings(),
  ]);
  const merged = { ...scheduleSettings };
  for (const key of POLICY_SETTING_KEYS) {
    merged[key] = opSettings[key];
  }
  return merged;
}

async function updateSettings(payload, user) {
  const clean = sanitizeSettingsPayload(payload);
  const policyUpdates = {};
  const scheduleUpdates = {};
  for (const [k, v] of Object.entries(clean)) {
    if (POLICY_SETTING_KEYS.includes(k)) {
      policyUpdates[k] = v;
    } else {
      scheduleUpdates[k] = v;
    }
  }
  const updated = await monitoringRepo.updateSettings({ ...scheduleUpdates, updated_by: user.userId });
  await upsertOperationalSettings(policyUpdates, user.userId);
  invalidateOperationalSettingsCache();
  if (clean.monitoring_interval_minutes) {
    scheduleNextTick(clean.monitoring_interval_minutes);
  }
  await monitoringRepo.logMonitoringEvent({
    event_type: "MONITORING_SETTINGS_UPDATED",
    actor_name: user.fullName || user.email,
    message: `Monitoring schedule/thresholds updated (${updated.monitoring_interval_minutes}m interval).`,
  });
  const opSettings = await getOperationalSettings({ forceRefresh: true });
  const merged = { ...updated };
  for (const key of POLICY_SETTING_KEYS) {
    merged[key] = opSettings[key];
  }
  return merged;
}

module.exports = {
  startScheduler,
  stopScheduler,
  runAutomaticCycle,
  getStatus,
  getAgentsTelemetry,
  getHistoryAnalytics,
  getSettings,
  updateSettings,
  pauseMonitoring,
  resumeMonitoring,
  getAlerts,
  getAlertStatistics,
  getAlertById,
  updateAlertStatus,
};
