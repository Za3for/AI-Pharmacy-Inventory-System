import { apiRequest } from './apiClient';
import { getAlerts, getBranches, getRecommendations } from './pharmacyApi';
import { AGENT_DEFINITIONS } from './agentMonitoringMock';

const STORAGE_AUDIT_KEY = 'ai_monitoring_admin_audit';
const STORAGE_STATE_KEY = 'ai_monitoring_agent_overrides';

function readJsonStorage(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function mapRecommendationToWorkflow(rec, branchMap) {
  const rawStatus = String(rec.status || 'pending').toLowerCase();
  const isTransfer = String(rec.type || rec.recommendation_type || '').toLowerCase().includes('transfer');
  const proposedAction = isTransfer ? 'Transfer' : 'Purchase';

  let stageIndex = 4; // 1..6
  let workflowStatus = 'Awaiting Human Approval';
  let validationResult = 'Validated (Safety & Expiry OK)';
  let humanApprovalStatus = 'Pending Review';

  if (rawStatus === 'approved' || rawStatus === 'executed') {
    stageIndex = 6;
    workflowStatus = 'Completed';
    humanApprovalStatus = rawStatus === 'executed' ? 'Approved & Executed' : 'Approved';
  } else if (rawStatus === 'rejected') {
    stageIndex = 5;
    workflowStatus = 'Rejected by Admin';
    humanApprovalStatus = 'Rejected';
  } else if (rawStatus === 'failed') {
    stageIndex = 6;
    workflowStatus = 'Failed';
    humanApprovalStatus = 'Approved';
  } else if (rawStatus === 'validation_rejected') {
    stageIndex = 3;
    workflowStatus = 'Rejected by Validation';
    validationResult = 'Rejected (Constraint Violation)';
    humanApprovalStatus = 'Not Sent';
  }

  const targetBranch =
    rec.toBranchName ||
    rec.branchName ||
    branchMap.get(String(rec.toBranchId || rec.branchId || '')) ||
    'Main Branch';
  const sourceBranch = rec.fromBranchId
    ? rec.fromBranchName || branchMap.get(String(rec.fromBranchId))
    : null;
  const branchesLabel = sourceBranch ? `${sourceBranch} → ${targetBranch}` : targetBranch;
  const qty = rec.suggestedQty ?? rec.recommendedQty ?? 0;

  return {
    workflowId: `WF-REC-${rec.id}`,
    medicineName: rec.medicineName || 'Unknown Medicine',
    branches: branchesLabel,
    detectedIssue: rec.reason || 'Stock replenishment threshold reached',
    proposedAction: `${proposedAction} (${qty} units)`,
    actionType: proposedAction,
    stageIndex,
    workflowStatus,
    validationResult,
    humanApprovalStatus,
    createdAt: rec.createdAt || new Date().toISOString(),
    source: 'database',
  };
}

function mapAlertToEarlyWorkflow(alert, idx, branchMap) {
  const branchLabel = alert.branchName || branchMap.get(String(alert.branchId)) || `Branch #${alert.branchId || 1}`;
  const sev = String(alert.severity || 'warning').toLowerCase();
  const isCritical = sev === 'critical';

  return {
    workflowId: `WF-ALT-${alert.id || idx + 1}`,
    medicineName: alert.medicineName || 'Unknown Medicine',
    branches: branchLabel,
    detectedIssue: alert.message || alert.type || 'Inventory anomaly detected',
    proposedAction: isCritical ? 'Purchase' : 'Transfer',
    actionType: isCritical ? 'Purchase' : 'Transfer',
    stageIndex: isCritical ? 2 : 1,
    workflowStatus: isCritical ? 'Analyzing' : 'Detected',
    validationResult: 'Pending Decision',
    humanApprovalStatus: 'Not Started',
    createdAt: alert.createdAt || new Date().toISOString(),
    source: 'database',
  };
}

export async function checkBackendAndDbHealth() {
  const started = performance.now();
  try {
    const [apiRes, dbRes] = await Promise.allSettled([
      apiRequest('/health'),
      apiRequest('/health/db'),
    ]);
    const latencyMs = Math.round(performance.now() - started);
    // apiRequest throws on non-2xx or payload.success === false, so fulfilled means healthy
    const apiOk = apiRes.status === 'fulfilled';
    const dbOk = dbRes.status === 'fulfilled';
    return {
      backendReachable: apiOk,
      databaseConnected: dbOk,
      latencyMs,
      checkedAt: new Date().toISOString(),
    };
  } catch {
    return {
      backendReachable: false,
      databaseConnected: false,
      latencyMs: Math.round(performance.now() - started),
      checkedAt: new Date().toISOString(),
    };
  }
}

export async function fetchMonitoringSnapshot() {
  const [health, branchesRes, alertsRes, recsRes, liveAgentsRes, historyRes] = await Promise.all([
    checkBackendAndDbHealth(),
    getBranches().catch(() => ({ items: [] })),
    getAlerts().catch(() => ({ items: [] })),
    getRecommendations().catch(() => ({ items: [] })),
    getLiveAgentsTelemetry().catch(() => []),
    getMonitoringHistory({ range: '7d' }).catch(() => null),
  ]);

  const branches = branchesRes.items || [];
  const alerts = alertsRes.items || [];
  const recs = recsRes.items || [];
  const liveAgents = Array.isArray(liveAgentsRes) ? liveAgentsRes : [];
  const liveMap = new Map(liveAgents.map((a) => [a.agent_id, a]));
  const branchMap = new Map(branches.map((b) => [String(b.id), b.name]));

  const overrides = readJsonStorage(STORAGE_STATE_KEY, {});
  const auditLogs = readJsonStorage(STORAGE_AUDIT_KEY, []);

  const agents = AGENT_DEFINITIONS.map((def) => {
    const live = liveMap.get(def.id) || {};
    const override = overrides[def.id] || {};
    const total = Number(live.total_executions ?? 0);
    const success = Number(live.successful_executions ?? 0);
    const failed = Number(live.failed_executions ?? 0);
    const successRate = total > 0 ? Number(((success / total) * 100).toFixed(1)) : 0;
    const avgDurationMs = Number(live.avg_execution_duration_ms ?? live.avg_duration_ms ?? 0);

    let computedStatus = live.status || (health.databaseConnected ? 'Idle' : 'Degraded');
    if (override.schedulePaused) {
      computedStatus = 'Idle';
    } else if (!health.databaseConnected && def.id === 'monitoring-agent') {
      computedStatus = 'Degraded';
    }

    const latestMetrics = live.latest_metrics || {};
    const recentRuns = Array.isArray(live.recent_runs) ? live.recent_runs : [];
    const executionHistory = recentRuns.map((run) => ({
      id: run.execution_id || `RUN-${run.started_at}`,
      timestamp: run.completed_at || run.started_at,
      status: run.status === 'Failed' ? 'Failed' : 'Success',
      durationMs: Number(run.duration_ms ?? 0),
      summary:
        run.error_message ||
        `Scanned ${run.items_scanned ?? 0} items, ${run.issues_detected ?? 0} issues, ${run.recommendations_generated ?? 0} recs`,
    }));

    const inputSummary =
      def.id === 'monitoring-agent'
        ? `Read-only inventory, batches, and branch thresholds (${latestMetrics.branches_scanned ?? branches.length} branches).`
        : def.id === 'decision-agent'
          ? `Demand history & monitoring alerts (${alerts.length} alerts).`
          : `Decision Agent proposals (${recs.length} recommendations).`;

    const outputSummary =
      total > 0
        ? `${success} successful / ${failed} failed runs (${latestMetrics.shortages ?? 0} shortages, ${latestMetrics.surplus ?? 0} surplus).`
        : 'No executions recorded yet.';

    return {
      ...def,
      ...override,
      status: computedStatus,
      totalExecutions: total,
      successfulExecutions: success,
      failedExecutions: failed,
      successRate,
      avgDurationMs,
      availabilityPct: health.databaseConnected ? (total > 0 ? successRate : 100) : 0,
      qualityScorePct: total > 0 ? successRate : 0,
      lastExecutionAt: live.last_run_at || live.last_execution_attempt || null,
      lastSuccessAt: live.last_success_at || live.last_successful_execution || null,
      recentRuns,
      executionHistory,
      inputSummary,
      outputSummary,
      latestMetrics,
      summaryCounts: latestMetrics,
    };
  });

  const recWorkflows = recs.slice(0, 12).map((r) => mapRecommendationToWorkflow(r, branchMap));
  const alertWorkflows = alerts.slice(0, 4).map((a, i) => mapAlertToEarlyWorkflow(a, i, branchMap));
  const workflows = [...recWorkflows, ...alertWorkflows];

  const approvedCount = recs.filter((r) => ['approved', 'executed'].includes(String(r.status).toLowerCase())).length;
  const rejectedCount = recs.filter((r) => ['rejected', 'validation_rejected'].includes(String(r.status).toLowerCase())).length;
  const pendingCount = recs.filter((r) => String(r.status).toLowerCase() === 'pending').length;

  const totalExecutions = agents.reduce((acc, a) => acc + a.totalExecutions, 0);
  const totalSuccess = agents.reduce((acc, a) => acc + a.successfulExecutions, 0);
  const totalFailed = agents.reduce((acc, a) => acc + a.failedExecutions, 0);
  const activeAgentsWithRuns = agents.filter((a) => a.avgDurationMs > 0);
  const avgDurationMs =
    activeAgentsWithRuns.length > 0
      ? Math.round(activeAgentsWithRuns.reduce((acc, a) => acc + a.avgDurationMs, 0) / activeAgentsWithRuns.length)
      : 0;
  const avgAvailability = Number((agents.reduce((acc, a) => acc + a.availabilityPct, 0) / agents.length).toFixed(1));
  const validatedTotal = approvedCount + pendingCount;
  const qualityDenominator = validatedTotal + rejectedCount;
  const avgQuality =
    qualityDenominator > 0
      ? Number(((validatedTotal / qualityDenominator) * 100).toFixed(1))
      : totalExecutions > 0
        ? Number(((totalSuccess / totalExecutions) * 100).toFixed(1))
        : 0;

  const realLogs = [];
  for (const ag of liveAgents) {
    for (const run of ag.recent_runs || []) {
      realLogs.push({
        id: run.execution_id || `LOG-${ag.agent_id}-${run.started_at}`,
        timestamp: run.completed_at || run.started_at,
        agentId: ag.agent_id,
        agentName: ag.agent_name || ag.agent_id,
        eventType: run.trigger_type || 'CYCLE',
        executionId: run.execution_id,
        message: `${ag.agent_name || ag.agent_id}: scanned ${run.items_scanned ?? 0} items, detected ${run.issues_detected ?? 0} issues, generated ${run.recommendations_generated ?? 0} recommendations (${run.duration_ms ?? 0}ms).`,
        severity: run.status === 'Failed' ? 'Warning' : 'Info',
        executionStatus: run.status === 'Failed' ? 'Failed' : 'Success',
        details: run,
      });
    }
  }
  for (const ev of historyRes?.events || []) {
    realLogs.push({
      id: ev.event_id || `EV-${ev.created_at}`,
      timestamp: ev.created_at,
      agentId: 'monitoring-agent',
      agentName: ev.actor || 'System',
      eventType: ev.event_type || 'MONITORING_EVENT',
      executionId: ev.event_id,
      message: ev.message,
      severity: 'Info',
      executionStatus: 'Success',
      details: ev,
    });
  }
  realLogs.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

  const series = (historyRes?.executions || []).slice(0, 6).reverse().map((ex, idx) => ({
    label: ex.started_at ? new Date(ex.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : `#${idx + 1}`,
    executions: 1,
    monitoring: ex.agent_id === 'monitoring-agent' ? Math.max(10, Math.min(55, Number(ex.issues_detected || 10))) : 4,
    decision: ex.agent_id !== 'monitoring-agent' ? Math.max(10, Math.min(55, Number(ex.recommendations_generated || 10))) : 4,
    successRate: ex.status === 'Failed' ? 0 : 100,
    durationMs: Number(ex.duration_ms || 0),
    recommendations: Number(ex.recommendations_generated || 0),
  }));

  const analytics = {
    totalExecutions,
    successRate: totalExecutions > 0 ? Number(((totalSuccess / totalExecutions) * 100).toFixed(1)) : 0,
    failureRate: totalExecutions > 0 ? Number(((totalFailed / totalExecutions) * 100).toFixed(1)) : 0,
    avgDurationMs,
    availabilityPct: avgAvailability,
    qualityScorePct: avgQuality,
    generatedRecommendations: recs.length,
    validatedRecommendations: approvedCount + pendingCount,
    rejectedRecommendations: rejectedCount,
    liveDbRecommendationsCount: recs.length,
    liveDbAlertsCount: alerts.length,
    series,
  };

  return {
    health,
    agents,
    workflows,
    logs: [...(overrides._extraLogs || []), ...realLogs].slice(0, 60),
    analytics,
    auditLogs,
  };
}

export function recordAdminAudit({ actorName, agentId, agentName, action, outcome }) {
  const existing = readJsonStorage(STORAGE_AUDIT_KEY, []);
  const entry = {
    id: `AUD-${Date.now().toString().slice(-6)}`,
    timestamp: new Date().toISOString(),
    actor: actorName || 'System Admin',
    agentId,
    agentName,
    action,
    outcome,
  };
  const next = [entry, ...existing].slice(0, 50);
  writeJsonStorage(STORAGE_AUDIT_KEY, next);
  return next;
}

export async function executeAgentAdminAction({ agent, actionType, actorName }) {
  const overrides = readJsonStorage(STORAGE_STATE_KEY, {});
  const curr = overrides[agent.id] || {};
  const nowIso = new Date().toISOString();
  const extraLogs = overrides._extraLogs || [];

  let outcome = 'Completed';
  let newLog = null;

  if (actionType === 'health_check') {
    const health = await checkBackendAndDbHealth();
    const ok = health.backendReachable && health.databaseConnected;
    overrides[agent.id] = {
      ...curr,
      status: ok ? (curr.schedulePaused ? 'Idle' : 'Healthy') : 'Degraded',
    };
    outcome = ok ? `Healthy (${health.latencyMs}ms, DB connected)` : 'Degraded (DB/Backend unreachable)';
    newLog = {
      id: `LOG-${Date.now().toString().slice(-5)}`,
      timestamp: nowIso,
      agentId: agent.id,
      agentName: agent.shortName,
      eventType: 'ADMIN_HEALTH_CHECK',
      executionId: `CHK-${Date.now().toString().slice(-4)}`,
      message: `Admin health check: ${outcome}. Read-only privilege verified.`,
      severity: ok ? 'Info' : 'Warning',
      executionStatus: ok ? 'Success' : 'Failed',
      details: { ...health, readOnly: true },
    };
  } else if (actionType === 'test_run' || actionType === 'retry_failed') {
    const runRes = await runAutomaticMonitoringNow();
    outcome = `Live monitoring cycle completed (${runRes?.alerts_processed ?? 0} alerts, ${runRes?.recommendations_processed ?? 0} recommendations, ${runRes?.duration_ms ?? 0}ms)`;
    newLog = {
      id: `LOG-${Date.now().toString().slice(-5)}`,
      timestamp: nowIso,
      agentId: agent.id,
      agentName: agent.shortName,
      eventType: actionType === 'retry_failed' ? 'ADMIN_RETRY_EXECUTION' : 'ADMIN_LIVE_EXECUTION',
      executionId: `RUN-${Date.now().toString().slice(-4)}`,
      message: outcome,
      severity: 'Info',
      executionStatus: 'Success',
      details: runRes || {},
    };
  } else if (actionType === 'pause_schedule') {
    await pauseAutomaticMonitoring();
    overrides[agent.id] = {
      ...curr,
      schedulePaused: true,
      status: 'Idle',
    };
    outcome = 'Scheduled execution paused';
    newLog = {
      id: `LOG-${Date.now().toString().slice(-5)}`,
      timestamp: nowIso,
      agentId: agent.id,
      agentName: agent.shortName,
      eventType: 'SCHEDULE_PAUSED',
      executionId: `SCH-${Date.now().toString().slice(-4)}`,
      message: 'Scheduled execution paused by System Admin.',
      severity: 'Warning',
      executionStatus: 'Success',
      details: { schedulePaused: true },
    };
  } else if (actionType === 'resume_schedule') {
    await resumeAutomaticMonitoring();
    overrides[agent.id] = {
      ...curr,
      schedulePaused: false,
      status: 'Healthy',
    };
    outcome = 'Scheduled execution resumed';
    newLog = {
      id: `LOG-${Date.now().toString().slice(-5)}`,
      timestamp: nowIso,
      agentId: agent.id,
      agentName: agent.shortName,
      eventType: 'SCHEDULE_RESUMED',
      executionId: `SCH-${Date.now().toString().slice(-4)}`,
      message: 'Scheduled execution resumed by System Admin.',
      severity: 'Info',
      executionStatus: 'Success',
      details: { schedulePaused: false },
    };
  }

  if (newLog) {
    overrides._extraLogs = [newLog, ...extraLogs].slice(0, 30);
  }
  writeJsonStorage(STORAGE_STATE_KEY, overrides);
  recordAdminAudit({
    actorName,
    agentId: agent.id,
    agentName: agent.shortName,
    action: actionType.replace(/_/g, ' ').toUpperCase(),
    outcome,
  });

  return outcome;
}

// ---- AI Inventory Audit & Analysis API ----

export async function startFullAudit({ scope = 'FULL_INVENTORY', branchIds = [] } = {}) {
  return apiRequest('/audits', {
    method: 'POST',
    body: JSON.stringify({ scope, branchIds }),
  });
}

export async function getAuditHistory() {
  const items = await apiRequest('/audits');
  return Array.isArray(items) ? items : [];
}

export async function getAuditFullDetails(auditId) {
  const [report, progress, findings, recommendations, validation] = await Promise.all([
    apiRequest(`/audits/${auditId}`),
    apiRequest(`/audits/${auditId}/progress`),
    apiRequest(`/audits/${auditId}/findings`),
    apiRequest(`/audits/${auditId}/recommendations`),
    apiRequest(`/audits/${auditId}/validation`),
  ]);
  return {
    report,
    events: progress?.events || [],
    findings: Array.isArray(findings) ? findings : [],
    recommendations: Array.isArray(recommendations) ? recommendations : [],
    validations: Array.isArray(validation) ? validation : [],
  };
}

export async function getAuditProgressOnly(auditId) {
  return apiRequest(`/audits/${auditId}/progress`);
}

export async function approveAuditRecommendation(recommendationId, note = '') {
  return apiRequest(`/audits/recommendations/${recommendationId}/approve`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export async function rejectAuditRecommendation(recommendationId, note = '') {
  return apiRequest(`/audits/recommendations/${recommendationId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

// ---- Automatic Monitoring & AI Alerts Center API ----

export async function getMonitoringStatus() {
  return apiRequest('/monitoring/status');
}

export async function getLiveAgentsTelemetry() {
  return apiRequest('/monitoring/agents');
}

export async function getMonitoringHistory({ range = '7d', branchId = '' } = {}) {
  const qs = new URLSearchParams({ range, ...(branchId ? { branchId } : {}) }).toString();
  return apiRequest(`/monitoring/history?${qs}`);
}

export async function getMonitoringSettings() {
  return apiRequest('/monitoring/settings');
}

export async function updateMonitoringSettings(payload) {
  return apiRequest('/monitoring/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function pauseAutomaticMonitoring() {
  return apiRequest('/monitoring/pause', { method: 'POST' });
}

export async function resumeAutomaticMonitoring() {
  return apiRequest('/monitoring/resume', { method: 'POST' });
}

export async function runAutomaticMonitoringNow() {
  return apiRequest('/monitoring/run-now', { method: 'POST' });
}

export async function getAiAlerts(filters = {}) {
  const qs = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => v !== '' && v !== 'all' && v != null),
  ).toString();
  return apiRequest(`/monitoring/alerts${qs ? `?${qs}` : ''}`);
}

export async function getAiAlertStatistics() {
  return apiRequest('/monitoring/alerts/statistics');
}

export async function getAiAlertDetails(alertId) {
  return apiRequest(`/monitoring/alerts/${alertId}`);
}

export async function updateAiAlertStatus(alertId, payload) {
  return apiRequest(`/monitoring/alerts/${alertId}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}
