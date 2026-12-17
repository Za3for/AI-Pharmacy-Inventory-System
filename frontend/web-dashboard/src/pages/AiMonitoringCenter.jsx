import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  Eye,
  FileSearch,
  FlaskConical,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import {
  executeAgentAdminAction,
  fetchMonitoringSnapshot,
  getLiveAgentsTelemetry,
  getMonitoringHistory,
  getMonitoringStatus,
} from '../services/agentMonitoringApi';
import AiAuditPanel from '../components/AiAuditPanel';
import AiAlertsPanel from '../components/AiAlertsPanel';
import MonitoringSettingsPanel from '../components/MonitoringSettingsPanel';
import SystemSimulationPanel from '../components/SystemSimulationPanel';
import { AsyncState, Button, Card, PageHeader } from '../components/ui';

const AGENT_STATUS_STYLES = {
  Healthy: { bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(16, 185, 129, 0.4)', color: '#6ee7b7', dot: '#10b981' },
  Running: { bg: 'rgba(59, 91, 255, 0.16)', border: 'rgba(59, 91, 255, 0.45)', color: '#93a8ff', dot: '#3b5bff' },
  Failed: { bg: 'rgba(244, 63, 94, 0.18)', border: 'rgba(244, 63, 94, 0.45)', color: '#fda4af', dot: '#f43f5e' },
  Delayed: { bg: 'rgba(245, 158, 11, 0.18)', border: 'rgba(245, 158, 11, 0.45)', color: '#fcd34d', dot: '#f59e0b' },
  Idle: { bg: 'rgba(148, 163, 184, 0.16)', border: 'rgba(148, 163, 184, 0.35)', color: '#cbd5e1', dot: '#94a3b8' },
  Degraded: { bg: 'rgba(249, 115, 22, 0.18)', border: 'rgba(249, 115, 22, 0.45)', color: '#fdba74', dot: '#f97316' },
};

const WORKFLOW_STATUS_STYLES = {
  Detected: { bg: 'rgba(59, 91, 255, 0.15)', color: '#93a8ff' },
  Analyzing: { bg: 'rgba(59, 91, 255, 0.18)', color: '#c4b5fd' },
  'Awaiting Validation': { bg: 'rgba(245, 158, 11, 0.18)', color: '#fcd34d' },
  Validated: { bg: 'rgba(16, 185, 129, 0.16)', color: '#6ee7b7' },
  'Rejected by Validation': { bg: 'rgba(244, 63, 94, 0.18)', color: '#fda4af' },
  'Awaiting Human Approval': { bg: 'rgba(245, 158, 11, 0.2)', color: '#fde68a' },
  Approved: { bg: 'rgba(16, 185, 129, 0.2)', color: '#6ee7b7' },
  'Rejected by Admin': { bg: 'rgba(244, 63, 94, 0.18)', color: '#fda4af' },
  Completed: { bg: 'rgba(20, 184, 166, 0.2)', color: '#5eead4' },
  Failed: { bg: 'rgba(244, 63, 94, 0.22)', color: '#fecdd3' },
};

const SEVERITY_STYLES = {
  Info: { bg: 'rgba(59, 91, 255, 0.15)', color: '#93a8ff' },
  Warning: { bg: 'rgba(245, 158, 11, 0.18)', color: '#fcd34d' },
  Error: { bg: 'rgba(244, 63, 94, 0.18)', color: '#fda4af' },
  Critical: { bg: 'rgba(225, 29, 72, 0.28)', color: '#fecdd3' },
};

const WORKFLOW_STEPS = [
  '1. Monitoring Detects',
  '2. Decision Analyzes',
  '3. Validation Reviews',
  '4. Sent to Admin',
  '5. Human Approves',
  '6. Backend Executes',
];

const AGENT_STATUS_LABELS_AR = {
  Healthy: 'سليم',
  Running: 'قيد التشغيل',
  Failed: 'فشل',
  Delayed: 'متأخر',
  Idle: 'خامل',
  Degraded: 'أداء منخفض',
};

const WORKFLOW_STATUS_LABELS_AR = {
  Detected: 'تم الاكتشاف',
  Analyzing: 'جاري التحليل',
  'Awaiting Validation': 'بانتظار التحقق',
  Validated: 'تم التحقق',
  'Rejected by Validation': 'مرفوض من التحقق',
  'Awaiting Human Approval': 'بانتظار موافقة بشرية',
  Approved: 'تمت الموافقة',
  'Rejected by Admin': 'مرفوض من الأدمن',
  Completed: 'مكتمل',
  Failed: 'فشل',
};

const _MON_AR = {
  name: 'الوكيل 1: وكيل المراقبة (Monitoring)',
  roleTag: 'مراقبة فقط (Read-Only)',
  description: 'يفحص مستويات المخزون، نوافذ انتهاء الصلاحية، والحدود الحرجة في كل الفروع لإصدار تنبيهات مبكرة.',
};
const _DEC_AR = {
  name: 'الوكيل 2: وكيل القرار (Decision)',
  roleTag: 'تحليل فقط (Read-Only)',
  description: 'يحلل سرعة الاستهلاك، احتياجات الفروع، والفائض بين الفروع لاقتراح أفضل التحويلات أو أوامر الشراء.',
};
const _VAL_AR = {
  name: 'الوكيل 3: وكيل التحقق (Validation)',
  roleTag: 'تدقيق فقط (Read-Only)',
  description: 'يراجع مقترحات وكيل القرار مقابل المخزون الفعلي، حدود الأمان، وقواعد الصلاحية قبل المراجعة البشرية.',
};

const AGENT_INFO_AR = {
  'monitoring-agent': _MON_AR,
  'agent-1': _MON_AR,
  'decision-agent': _DEC_AR,
  'agent-2': _DEC_AR,
  'validation-agent': _VAL_AR,
  'agent-3': _VAL_AR,
};

function AgentStatusBadge({ status, isRtl = false }) {
  const s = AGENT_STATUS_STYLES[status] || AGENT_STATUS_STYLES.Idle;
  const label = isRtl ? (AGENT_STATUS_LABELS_AR[status] || status) : status;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '4px 10px',
        borderRadius: '999px',
        fontSize: '11.5px',
        fontWeight: 700,
        backgroundColor: s.bg,
        border: `1px solid ${s.border}`,
        color: s.color,
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: s.dot, boxShadow: `0 0 8px ${s.dot}` }} />
      {label}
    </span>
  );
}

function formatTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso);
  }
}

function formatReadableKey(key) {
  return String(key || '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatReadableValue(val) {
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (val === null || val === undefined || val === '') return '—';
  return String(val).replace(/_/g, ' ');
}

export default function AiMonitoringCenter() {
  const { isRtl, tr } = usePreferences();
  const user = getUser();
  const isAdmin = canManageAdmin(user);

  const [snapshot, setSnapshot] = useState(null);
  const [liveStatus, setLiveStatus] = useState(null);
  const [historyData, setHistoryData] = useState(null);
  const [historyRange, setHistoryRange] = useState('7d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchParams] = useSearchParams();
  const initialTabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(
    ['overview', 'alerts', 'audit', 'simulation', 'analytics', 'settings'].includes(initialTabParam)
      ? initialTabParam
      : 'overview',
  );
  const [prevTabParam, setPrevTabParam] = useState(initialTabParam);
  if (prevTabParam !== initialTabParam) {
    setPrevTabParam(initialTabParam);
    if (['overview', 'alerts', 'audit', 'simulation', 'analytics', 'settings'].includes(initialTabParam)) {
      setActiveTab(initialTabParam);
    }
  }
  const [snapshotTime, setSnapshotTime] = useState(0);
  const [alertSeverityFilter, setAlertSeverityFilter] = useState('');
  const [auditInitialSection, setAuditInitialSection] = useState('summary');
  const [navNonce, setNavNonce] = useState(0);
  const [showGuide, setShowGuide] = useState(true);
  const [actionBanner, setActionBanner] = useState('');
  const [busyAction, setBusyAction] = useState('');

  // Modals
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [configAgent, setConfigAgent] = useState(null);
  const [selectedLog, setSelectedLog] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // { agent, actionType, title, description }

  // Logs Filters
  const [logSearch, setLogSearch] = useState('');
  const [logAgentFilter, setLogAgentFilter] = useState('all');

  useEffect(() => {
    if (!selectedAgent && !configAgent && !selectedLog && !confirmAction) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedAgent(null);
        setConfigAgent(null);
        setSelectedLog(null);
        setConfirmAction(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedAgent, configAgent, selectedLog, confirmAction]);
  const [logSeverityFilter, setLogSeverityFilter] = useState('all');
  const [logStatusFilter, setLogStatusFilter] = useState('all');
  const [logDateFilter, setLogDateFilter] = useState('all');

  // Workflow Filter
  const [workflowStatusFilter, setWorkflowStatusFilter] = useState('all');

  const fetchMonitoringBundle = useCallback((rangeOverride) =>
    Promise.all([
      fetchMonitoringSnapshot(),
      getMonitoringStatus().catch(() => null),
      getLiveAgentsTelemetry().catch(() => []),
      getMonitoringHistory({ range: rangeOverride }).catch(() => null),
    ]).then(([snap, st, ag, hist]) => {
      if (Array.isArray(ag) && ag.length > 0 && snap?.agents) {
        const agMap = new Map(ag.map((x) => [x.agent_id, x]));
        snap.agents = snap.agents.map((a) => {
          const live = agMap.get(a.id);
          if (!live) return a;
          const total = live.total_executions > 0 ? live.total_executions : a.totalExecutions;
          const ok = live.total_executions > 0 ? live.successful_executions : a.successfulExecutions;
          const fail = live.total_executions > 0 ? live.failed_executions : a.failedExecutions;
          return {
            ...a,
            status: live.status || a.status,
            lastExecutionAt: live.last_execution_attempt || a.lastExecutionAt,
            lastSuccessAt: live.last_successful_execution || a.lastSuccessAt,
            nextScheduledAt: live.next_scheduled_execution || null,
            totalExecutions: total,
            successfulExecutions: ok,
            failedExecutions: fail,
            successRate: total > 0 ? Number(((ok / total) * 100).toFixed(1)) : 100,
            avgDurationMs: live.avg_execution_duration_ms > 0 ? live.avg_execution_duration_ms : a.avgDurationMs,
            liveMetrics: live.latest_metrics || {},
          };
        });
      }
      return { snap, st, hist };
    }), []);

  const loadData = (rangeOverride = historyRange) => {
    setError('');
    return fetchMonitoringBundle(rangeOverride)
      .then(({ snap, st, hist }) => {
        setSnapshot(snap);
        setSnapshotTime(Date.now());
        if (st) setLiveStatus(st);
        if (hist) setHistoryData(hist);
      })
      .catch((err) => setError(err.message || 'Failed to load AI monitoring telemetry'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    fetchMonitoringBundle(historyRange)
      .then(({ snap, st, hist }) => {
        if (!active) return;
        setError('');
        setSnapshot(snap);
        setSnapshotTime(Date.now());
        if (st) setLiveStatus(st);
        if (hist) setHistoryData(hist);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load AI monitoring telemetry');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAdmin, historyRange, fetchMonitoringBundle]);

  const handleAdminAction = async (agent, actionType) => {
    setBusyAction(`${agent.id}:${actionType}`);
    setActionBanner('');
    try {
      const outcome = await executeAgentAdminAction({
        agent,
        actionType,
        actorName: user?.fullName || user?.email || 'System Admin',
      });
      setActionBanner(`${agent.shortName}: ${outcome}`);
      await loadData();
      if (selectedAgent?.id === agent.id) {
        const refreshed = await fetchMonitoringSnapshot();
        setSelectedAgent(refreshed.agents.find((a) => a.id === agent.id) || null);
      }
    } catch (err) {
      setError(err.message || 'Action failed');
    } finally {
      setBusyAction('');
      setConfirmAction(null);
    }
  };

  const requestConfirmOrRun = (agent, actionType) => {
    const needsConfirm = ['retry_failed', 'pause_schedule', 'resume_schedule'].includes(actionType);
    if (!needsConfirm) {
      handleAdminAction(agent, actionType);
      return;
    }
    const labels = {
      retry_failed: {
        title: `Retry Failed Execution — ${agent.shortName}`,
        description:
          'This will re-run the latest failed read-only job for this agent and record the retry in the Admin Audit Log. Inventory data will NOT be modified.',
      },
      pause_schedule: {
        title: `Pause Scheduled Execution — ${agent.shortName}`,
        description:
          'Pausing stops automatic periodic runs until resumed. Existing recommendations remain untouched. Confirm pause?',
      },
      resume_schedule: {
        title: `Resume Scheduled Execution — ${agent.shortName}`,
        description:
          'Resuming restores automatic periodic read-only execution on the configured interval. Confirm resume?',
      },
    };
    setConfirmAction({ agent, actionType, ...labels[actionType] });
  };

  const filteredLogs = useMemo(() => {
    const list = snapshot?.logs || [];
    const q = logSearch.trim().toLowerCase();
    const now = snapshotTime;
    return list.filter((log) => {
      if (logAgentFilter !== 'all' && log.agentId !== logAgentFilter) return false;
      if (logSeverityFilter !== 'all' && log.severity !== logSeverityFilter) return false;
      if (logStatusFilter !== 'all' && log.executionStatus !== logStatusFilter) return false;
      if (logDateFilter !== 'all' && now > 0) {
        const ts = new Date(log.timestamp).getTime();
        const ageHours = (now - ts) / 3600000;
        if (logDateFilter === 'today' && ageHours > 24) return false;
        if (logDateFilter === '7d' && ageHours > 24 * 7) return false;
        if (logDateFilter === '30d' && ageHours > 24 * 30) return false;
      }
      if (q) {
        const hay = `${log.agentName} ${log.eventType} ${log.executionId} ${log.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot, snapshotTime, logSearch, logAgentFilter, logSeverityFilter, logStatusFilter, logDateFilter]);

  const filteredWorkflows = useMemo(() => {
    const list = snapshot?.workflows || [];
    if (workflowStatusFilter === 'all') return list;
    return list.filter((w) => w.workflowStatus === workflowStatusFilter);
  }, [snapshot, workflowStatusFilter]);

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title="AI Agents Monitoring Center" />
        <Card>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            System Administrator access is required to view and manage AI Agent telemetry.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={isRtl ? 'مركز مراقبة وكلاء الذكاء الاصطناعي' : 'AI Agents Monitoring Center'}
        subtitle={
          isRtl
            ? 'راقب أداء الوكلاء، راجع التنبيهات والموافقات، أو شغّل تدقيقاً شاملاً للمخزون بضغطة واحدة.'
            : 'Monitor AI agents automatically, review alerts & approvals, or run a full inventory audit anytime.'
        }
        action={
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <Button
              variant="secondary"
              onClick={() => setShowGuide((v) => !v)}
              style={{ fontSize: '12.5px' }}
            >
              {showGuide ? (isRtl ? 'إخفاء الدليل' : 'Hide Guide') : (isRtl ? 'كيف يعمل المركز؟' : '? How It Works')}
            </Button>
            <Button
              onClick={() => setActiveTab('audit')}
              style={{
                background: 'linear-gradient(135deg, #3b5bff 0%, #2563eb 100%)',
                color: '#ffffff',
                border: 'none',
                boxShadow: '0 6px 18px rgba(37, 99, 235, 0.3)',
              }}
            >
              <Sparkles size={15} /> {isRtl ? 'تشغيل تدقيق شامل' : 'Run Full AI Audit'}
            </Button>
            <Button variant="secondary" onClick={() => loadData()} disabled={loading}>
              <RefreshCw size={15} /> {isRtl ? 'تحديث' : 'Refresh'}
            </Button>
          </div>
        }
      />

      {/* Simple 3-Step Visual Guide for First-Time Clarity */}
      {showGuide && (
        <div
          style={{
            marginBottom: '16px',
            padding: '14px 16px',
            borderRadius: '16px',
            background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.08), rgba(59, 91, 255, 0.08))',
            border: '1px solid rgba(59, 91, 255, 0.24)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 800, color: '#e2e8f0' }}>
              <Lock size={14} color="#34d399" />
              <span>
                {isRtl
                  ? 'كيف يعمل النظام بأمان (الذكاء الاصطناعي يقرأ ويقترح فقط — أنت من يوافق):'
                  : 'How It Works Safely (AI Reads & Proposes — You Approve):'}
              </span>
            </div>
            {snapshot?.health && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
                <Database size={13} color={snapshot.health.databaseConnected ? '#10b981' : '#f43f5e'} />
                <span style={{ color: snapshot.health.databaseConnected ? '#6ee7b7' : '#fda4af' }}>
                  {snapshot.health.databaseConnected
                    ? isRtl
                      ? `قاعدة البيانات متصلة (${snapshot.health.latencyMs}ms)`
                      : `DB Connected (${snapshot.health.latencyMs}ms)`
                    : 'DB Disconnected'}
                </span>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
            {[
              {
                step: '1',
                title: isRtl ? 'فحص تلقائي مستمر' : '1. Automatic Scanning',
                desc: isRtl ? 'تراقب الوكلاء الفروع كل 15 دقيقة لاكتشاف النواقص والصلاحية.' : 'Agents scan all branches every 15 min for shortages & expiry risks.',
                color: '#10b981',
              },
              {
                step: '2',
                title: isRtl ? 'تنبيهات واقتراحات ذكية' : '2. Smart Alerts & Proposals',
                desc: isRtl ? 'تظهر المشاكل في تبويب التنبيهات مع حسابات واضحة للسبب والحل.' : 'Issues appear in Alerts & Approvals with clear math and reasoning.',
                color: '#3b5bff',
              },
              {
                step: '3',
                title: isRtl ? 'قرارك هو التنفيذ الوحيد' : '3. Human Approval Only',
                desc: isRtl ? 'لا يتغير أي رصيد مخزون إلا بعد موافقتك وتنفيذ الباك إند.' : 'Zero stock changes happen until you click Approve.',
                color: '#a78bfa',
              },
            ].map((g) => (
              <div
                key={g.step}
                style={{
                  padding: '10px 12px',
                  borderRadius: '11px',
                  background: '#1f1f23',
                  border: '1px solid rgba(148, 163, 184, 0.14)',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 800, color: g.color, marginBottom: '3px' }}>{g.title}</div>
                <div style={{ fontSize: '11.5px', color: '#94a3b8', lineHeight: 1.45 }}>{g.desc}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Needed Callout when items await review */}
      {liveStatus && (liveStatus.critical_issues_count > 0 || liveStatus.pending_approvals_count > 0) && (
        <div
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '14px',
            background: 'rgba(245, 158, 11, 0.1)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', color: '#fde68a', fontWeight: 600 }}>
            <AlertTriangle size={17} color="#fbbf24" />
            <span>
              {isRtl
                ? `يوجد ${liveStatus.critical_issues_count} تنبيه حرج و ${liveStatus.pending_approvals_count} توصية بانتظار موافقتك.`
                : `Action Needed: ${liveStatus.critical_issues_count} critical alert(s) and ${liveStatus.pending_approvals_count} proposal(s) waiting for your review.`}
            </span>
          </div>
          <Button
            variant="secondary"
            style={{ fontSize: '12px', borderColor: 'rgba(245,158,11,0.45)', color: '#fde68a' }}
            onClick={() => {
              setAlertSeverityFilter(liveStatus.critical_issues_count > 0 ? 'Critical' : '');
              setNavNonce((n) => n + 1);
              setActiveTab('alerts');
            }}
          >
            {isRtl ? 'مراجعة التنبيهات الآن ←' : 'Review Alerts Now →'}
          </Button>
        </div>
      )}

      {actionBanner && (
        <div
          style={{
            marginBottom: '16px',
            padding: '11px 15px',
            borderRadius: '12px',
            background: 'rgba(59, 91, 255, 0.14)',
            border: '1px solid rgba(59, 91, 255, 0.35)',
            color: '#bae6fd',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{actionBanner}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setActionBanner('')} style={{ background: 'none', border: 'none', color: '#bae6fd', cursor: 'pointer' }}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* EXECUTIVE ADMIN OVERVIEW STRIP */}
      {liveStatus && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
            gap: '10px',
            marginBottom: '18px',
          }}
        >
          <Card
            style={{ padding: '13px 15px', cursor: 'pointer' }}
            onClick={() => setActiveTab('overview')}
          >
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
              {isRtl ? 'صحة نظام الذكاء' : 'AI System Health'}
            </div>
            <div style={{ fontSize: '19px', fontWeight: 800, color: liveStatus.overall_health === 'Healthy' ? '#10b981' : '#fbbf24', marginTop: '3px' }}>
              {liveStatus.overall_health}
            </div>
            <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
              {liveStatus.active_agents}/{liveStatus.total_agents} {isRtl ? 'وكلاء نشطين' : 'Agents Active'}
            </div>
          </Card>

          <Card
            style={{ padding: '13px 15px', cursor: 'pointer' }}
            onClick={() => {
              setAlertSeverityFilter('');
              setNavNonce((n) => n + 1);
              setActiveTab('alerts');
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
              {isRtl ? 'التنبيهات المفتوحة' : 'Open AI Alerts'}
            </div>
            <div style={{ fontSize: '19px', fontWeight: 800, color: '#fbbf24', marginTop: '3px' }}>
              {liveStatus.open_alerts_count}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setAlertSeverityFilter('Critical');
                setNavNonce((n) => n + 1);
                setActiveTab('alerts');
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                fontSize: '11px',
                fontWeight: 700,
                color: '#fda4af',
                cursor: 'pointer',
              }}
            >
              {liveStatus.critical_issues_count} {isRtl ? 'حرج ←' : 'Critical →'}
            </button>
          </Card>

          <Card
            style={{ padding: '13px 15px', cursor: 'pointer' }}
            onClick={() => {
              setAuditInitialSection('approvals');
              setNavNonce((n) => n + 1);
              setActiveTab('audit');
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
              {isRtl ? 'موافقات معلقة' : 'Pending Approvals'}
            </div>
            <div style={{ fontSize: '19px', fontWeight: 800, color: '#3b5bff', marginTop: '3px' }}>
              {liveStatus.pending_approvals_count}
            </div>
            <div style={{ fontSize: '10.5px', color: '#93a8ff' }}>
              {isRtl ? 'مراجعة الطلبات ←' : 'Review Queue →'}
            </div>
          </Card>

          <Card
            style={{ padding: '13px 15px', cursor: 'pointer' }}
            onClick={() => setActiveTab('settings')}
          >
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
              {isRtl ? 'المراقبة التلقائية' : 'Auto Monitoring'}
            </div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#f8fafc', marginTop: '5px' }}>
              {isRtl ? 'آخر فحص:' : 'Last:'} {formatTime(liveStatus.last_automatic_monitoring)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#a78bfa' }}>
              {isRtl ? 'القادم:' : 'Next:'} {formatTime(liveStatus.next_scheduled_monitoring)}
            </div>
          </Card>

          <Card
            style={{ padding: '13px 15px', cursor: 'pointer' }}
            onClick={() => {
              setAuditInitialSection('summary');
              setNavNonce((n) => n + 1);
              setActiveTab('audit');
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
              {isRtl ? 'آخر تدقيق شامل' : 'Last Full Audit'}
            </div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#f8fafc', marginTop: '5px' }}>
              {formatTime(liveStatus.last_full_audit)}
            </div>
            <div style={{ fontSize: '10.5px', color: '#3b5bff' }}>
              {isRtl ? 'تشغيل التدقيق ←' : 'Run Full Audit →'}
            </div>
          </Card>
        </div>
      )}

      {/* Navigation Tabs — Midnight Navy Glass Segmented Bar */}
      <div
        style={{
          display: 'inline-flex',
          gap: '6px',
          flexWrap: 'wrap',
          marginBottom: '20px',
          padding: '6px',
          borderRadius: '16px',
          background: 'rgba(13, 20, 38, 0.8)',
          border: '1px solid rgba(148, 163, 184, 0.16)',
          boxShadow: '0 10px 28px rgba(2, 6, 23, 0.35)',
        }}
      >
        {[
          { id: 'overview', label: isRtl ? 'نظرة عامة والوكلاء' : 'Overview & Live Agents', icon: Bot },
          {
            id: 'alerts',
            label: `${isRtl ? 'التنبيهات والموافقات' : 'Alerts & Approvals'}${liveStatus?.open_alerts_count ? ` (${liveStatus.open_alerts_count})` : ''}`,
            icon: AlertTriangle,
          },
          { id: 'audit', label: isRtl ? 'التدقيق الشامل' : 'Full AI Audit', icon: Sparkles },
          { id: 'simulation', label: isRtl ? 'مركز المحاكاة' : 'Simulation Center', icon: FlaskConical },
          { id: 'analytics', label: isRtl ? 'التحليلات وسير العمل' : 'Analytics & Workflows', icon: TrendingUp },
          { id: 'settings', label: isRtl ? 'الإعدادات والسجلات' : 'Settings & Logs', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 15px',
                borderRadius: '11px',
                border: active
                  ? '1px solid rgba(59, 91, 255, 0.45)'
                  : '1px solid transparent',
                background: active
                  ? 'linear-gradient(135deg, rgba(59, 91, 255, 0.22), rgba(99, 102, 241, 0.22))'
                  : 'transparent',
                color: active ? '#f8fafc' : '#94a3b8',
                fontSize: '12.5px',
                fontWeight: active ? 700 : 600,
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                boxShadow: active ? '0 4px 14px rgba(59, 91, 255, 0.18)' : 'none',
              }}
            >
              <Icon size={14} color={active ? '#3b5bff' : '#64748b'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <AsyncState loading={loading} error={error} empty={!loading && !snapshot}>
        {snapshot && (
          <>
            {activeTab === 'alerts' && (
              <AiAlertsPanel
                initialSeverity={alertSeverityFilter}
                initialKey={navNonce}
                onAlertChanged={() => loadData()}
              />
            )}
            {activeTab === 'settings' && <MonitoringSettingsPanel onUpdated={() => loadData()} />}
            {activeTab === 'audit' && (
              <AiAuditPanel
                initialSection={auditInitialSection}
                initialKey={navNonce}
                onAuditCompleted={() => loadData()}
              />
            )}
            {activeTab === 'simulation' && <SystemSimulationPanel />}

            {/* SECTION 3 & 4: AGENTS OVERVIEW */}
            {(activeTab === 'overview' || activeTab === 'controls') && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
                  gap: '16px',
                  marginBottom: '20px',
                }}
              >
                {snapshot.agents.map((agent) => (
                  <Card
                    key={agent.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      padding: '20px',
                      border: '1px solid rgba(148, 163, 184, 0.16)',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '10px' }}>
                        <div>
                          <span
                            style={{
                              fontSize: '10px',
                              fontWeight: 800,
                              letterSpacing: '0.08em',
                              padding: '2px 8px',
                              borderRadius: '999px',
                              background: 'rgba(16, 185, 129, 0.12)',
                              border: '1px solid rgba(16, 185, 129, 0.25)',
                              color: '#6ee7b7',
                            }}
                          >
                            {isRtl ? (AGENT_INFO_AR[agent.id]?.roleTag || agent.roleTag) : agent.roleTag}
                          </span>
                          <h3 style={{ margin: '8px 0 4px', fontSize: '16.5px', fontWeight: 800, color: 'var(--text-primary)' }}>
                            {isRtl ? (AGENT_INFO_AR[agent.id]?.name || agent.name) : agent.name}
                          </h3>
                        </div>
                        <AgentStatusBadge status={agent.status} isRtl={isRtl} />
                      </div>

                      <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                        {isRtl ? (AGENT_INFO_AR[agent.id]?.description || agent.description) : agent.description}
                      </p>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, 1fr)',
                          gap: '8px',
                          marginBottom: '14px',
                        }}
                      >
                        <div style={{ padding: '9px 10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>{tr('Total Executions', 'إجمالي مرات التشغيل')}</div>
                          <div style={{ fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>{agent.totalExecutions}</div>
                        </div>
                        <div style={{ padding: '9px 10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>{tr('Success Rate', 'نسبة النجاح')}</div>
                          <div style={{ fontSize: '17px', fontWeight: 800, color: '#34d399' }}>{agent.successRate}%</div>
                        </div>
                        <div style={{ padding: '9px 10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>{tr('Successful / Failed', 'ناجح / فاشل')}</div>
                          <div style={{ fontSize: '14px', fontWeight: 800 }}>
                            <span style={{ color: '#6ee7b7' }}>{agent.successfulExecutions}</span>
                            <span style={{ color: '#64748b' }}> / </span>
                            <span style={{ color: agent.failedExecutions > 0 ? '#fda4af' : '#94a3b8' }}>{agent.failedExecutions}</span>
                          </div>
                        </div>
                        <div style={{ padding: '9px 10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>{tr('Last Execution', 'آخر تشغيل')}</div>
                          <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#cbd5e1', marginTop: '2px' }}>
                            {formatTime(agent.lastExecutionAt)}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '10px', borderTop: '1px solid rgba(148,163,184,0.12)' }}>
                      <Button style={{ flex: 1, justifyContent: 'center', fontSize: '12.5px' }} onClick={() => setSelectedAgent(agent)}>
                        <Eye size={14} /> {tr('View Details', 'عرض التفاصيل')}
                      </Button>
                      <Button
                        variant="secondary"
                        style={{ fontSize: '12.5px' }}
                        disabled={Boolean(busyAction)}
                        onClick={() => requestConfirmOrRun(agent, 'health_check')}
                      >
                        <Activity size={14} /> {tr('Health Check', 'فحص الحالة')}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* OVERVIEW QUICK SUMMARY SPLIT (HEALTH vs QUALITY + RECENT WORKFLOWS) */}
            {activeTab === 'overview' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                <Card>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <ShieldCheck size={17} color="#3b5bff" /> {tr('Agent Health vs Agent Quality', 'كفاءة الوكلاء مقابل دقة القرارات')}
                    </h3>
                    <button type="button" className="topbar-pill" onClick={() => setActiveTab('analytics')}>
                      {tr('Full Analytics →', 'التحليلات الكاملة ←')}
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div style={{ padding: '14px', borderRadius: '12px', background: 'rgba(59, 91, 255, 0.08)', border: '1px solid rgba(59, 91, 255, 0.24)' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#93a8ff' }}>{tr('AGENT HEALTH (Technical)', 'جاهزية الوكلاء (تقنياً)')}</div>
                      <div style={{ fontSize: '26px', fontWeight: 800, color: '#f8fafc', margin: '4px 0' }}>
                        {snapshot.analytics.availabilityPct}%
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#94a3b8' }}>
                        {tr(`Avg latency ${snapshot.analytics.avgDurationMs}ms • Service uptime`, `متوسط الاستجابة ${snapshot.analytics.avgDurationMs}ms • وقت التشغيل`)}
                      </div>
                    </div>
                    <div style={{ padding: '14px', borderRadius: '12px', background: 'rgba(167, 139, 250, 0.09)', border: '1px solid rgba(167, 139, 250, 0.25)' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#c4b5fd' }}>{tr('AGENT QUALITY (Analytical)', 'دقة القرارات (تحليلياً)')}</div>
                      <div style={{ fontSize: '26px', fontWeight: 800, color: '#f8fafc', margin: '4px 0' }}>
                        {snapshot.analytics.qualityScorePct}%
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#94a3b8' }}>
                        {tr(`${snapshot.analytics.validatedRecommendations} validated / ${snapshot.analytics.rejectedRecommendations} rejected`, `${snapshot.analytics.validatedRecommendations} معتمدة / ${snapshot.analytics.rejectedRecommendations} مرفوضة`)}
                      </div>
                    </div>
                  </div>
                </Card>

                <Card>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Activity size={17} color="#10b981" /> {tr('Latest AI Workflows', 'أحدث مسارات عمل الذكاء الاصطناعي')}
                    </h3>
                    <button type="button" className="topbar-pill" onClick={() => setActiveTab('analytics')}>
                      {tr(`Track All (${snapshot.workflows.length}) →`, `تتبع الكل (${snapshot.workflows.length}) ←`)}
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {snapshot.workflows.slice(0, 3).map((wf) => {
                      const st = WORKFLOW_STATUS_STYLES[wf.workflowStatus] || WORKFLOW_STATUS_STYLES.Detected;
                      const wfLabel = isRtl ? (WORKFLOW_STATUS_LABELS_AR[wf.workflowStatus] || wf.workflowStatus) : wf.workflowStatus;
                      return (
                        <div
                          key={wf.workflowId}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '11px',
                            background: 'rgba(255,255,255,0.03)',
                            border: '1px solid rgba(255,255,255,0.06)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>{wf.medicineName}</div>
                            <div style={{ fontSize: '11.5px', color: '#94a3b8' }}>
                              {wf.workflowId} • {wf.branches} • {wf.proposedAction}
                            </div>
                          </div>
                          <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: st.bg, color: st.color, whiteSpace: 'nowrap' }}>
                            {wfLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              </div>
            )}

            {/* SECTION 6: AI WORKFLOW TRACKING (inside Analytics & Workflows tab) */}
            {activeTab === 'analytics' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <Card>
                  <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>
                    {tr('End-to-End AI Decision & Execution Pipeline', 'مسار اتخاذ القرار والتنفيذ الكامل للذكاء الاصطناعي')}
                  </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                    {WORKFLOW_STEPS.map((step, i) => {
                      const stepAr = [
                        '1. المراقبة تكتشف',
                        '2. القرار يحلل',
                        '3. التحقق يراجع',
                        '4. يرسل للأدمن',
                        '5. موافقة بشرية',
                        '6. الباك إند ينفذ',
                      ][i] || step;
                      return (
                      <div
                        key={step}
                        style={{
                          padding: '11px 12px',
                          borderRadius: '12px',
                          background: 'rgba(59, 91, 255, 0.1)',
                          border: '1px solid rgba(59, 91, 255, 0.25)',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#e2e8f0',
                        }}
                      >
                        <div style={{ fontSize: '10px', color: i >= 4 ? '#93a8ff' : '#c4b5fd', marginBottom: '3px' }}>
                          {i >= 4 ? tr('HUMAN / BACKEND', 'موافقة بشرية / Backend') : tr('READ-ONLY AI', 'تحليل AI فقط')}
                        </div>
                        {isRtl ? stepAr : step}
                      </div>
                      );
                    })}
                  </div>
                </Card>

                <Card>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
                      {tr('Active & Historical Workflows', 'المسارات النشطة والتاريخية')} ({filteredWorkflows.length})
                    </h3>
                    <select
                      value={workflowStatusFilter}
                      onChange={(e) => setWorkflowStatusFilter(e.target.value)}
                      className="field-input"
                      style={{ width: 'auto', padding: '6px 12px', fontSize: '12.5px' }}
                    >
                      <option value="all">{tr('All Workflow Statuses', 'كل الحالات')}</option>
                      {Object.keys(WORKFLOW_STATUS_STYLES).map((st) => (
                        <option key={st} value={st}>{isRtl ? (WORKFLOW_STATUS_LABELS_AR[st] || st) : st}</option>
                      ))}
                    </select>
                  </div>

                  {filteredWorkflows.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      {tr('No workflows match the selected status filter.', 'لا توجد مسارات مطابقة للحالة المختارة.')}
                    </div>
                  ) : (
                    <div className="table-scroll">
                      <table className="clean-table">
                        <thead>
                          <tr>
                            <th>{tr('Trace ID', 'معرّف التتبع')}</th>
                            <th>{tr('Medicine', 'الدواء')}</th>
                            <th>{tr('Branch(es)', 'الفروع')}</th>
                            <th>{tr('Detected Issue', 'المشكلة المكتشفة')}</th>
                            <th>{tr('Proposed Action', 'الإجراء المقترح')}</th>
                            <th>{tr('Pipeline Progress', 'تقدم المسار')}</th>
                            <th>{tr('Validation', 'التحقق')}</th>
                            <th>{tr('Human Approval', 'الموافقة البشرية')}</th>
                            <th>{tr('Status', 'الحالة')}</th>
                            <th>{tr('Created', 'تاريخ الإنشاء')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredWorkflows.map((wf) => {
                            const st = WORKFLOW_STATUS_STYLES[wf.workflowStatus] || WORKFLOW_STATUS_STYLES.Detected;
                            return (
                              <tr key={wf.workflowId}>
                                <td style={{ fontFamily: 'monospace', fontSize: '12px', fontWeight: 700 }}>{wf.workflowId}</td>
                                <td style={{ fontWeight: 700 }}>{wf.medicineName}</td>
                                <td>{wf.branches}</td>
                                <td style={{ maxWidth: '200px', fontSize: '12px', color: 'var(--text-secondary)' }}>{wf.detectedIssue}</td>
                                <td>
                                  <span style={{ fontWeight: 700, color: wf.actionType === 'Transfer' ? '#3b5bff' : '#a78bfa' }}>
                                    {wf.proposedAction}
                                  </span>
                                </td>
                                <td>
                                  <div style={{ display: 'flex', gap: '3px', alignItems: 'center' }} title={`Stage ${wf.stageIndex} of 6`}>
                                    {[1, 2, 3, 4, 5, 6].map((n) => (
                                      <span
                                        key={n}
                                        style={{
                                          width: '14px',
                                          height: '6px',
                                          borderRadius: '999px',
                                          background: n <= wf.stageIndex ? '#3b5bff' : 'rgba(148,163,184,0.2)',
                                        }}
                                      />
                                    ))}
                                    <span style={{ fontSize: '11px', color: '#94a3b8', marginInlineStart: '4px' }}>{wf.stageIndex}/6</span>
                                  </div>
                                </td>
                                <td style={{ fontSize: '12px' }}>{wf.validationResult}</td>
                                <td style={{ fontSize: '12px', fontWeight: 600 }}>{wf.humanApprovalStatus}</td>
                                <td>
                                  <span style={{ padding: '4px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: st.bg, color: st.color, whiteSpace: 'nowrap' }}>
                                    {wf.workflowStatus}
                                  </span>
                                </td>
                                <td style={{ fontSize: '11.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatTime(wf.createdAt)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>
            )}

            {/* SECTION 7: LOGS & ERROR MONITORING (inside Settings & Logs tab) */}
            {activeTab === 'settings' && (
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
                    {tr('Agent Execution Logs & Error Stream', 'سجل تشغيل الوكلاء وتدفق الأخطاء')} ({filteredLogs.length})
                  </h3>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', top: '50%', insetInlineStart: '11px', transform: 'translateY(-50%)', color: '#64748b' }} />
                    <input
                      type="text"
                      value={logSearch}
                      onChange={(e) => setLogSearch(e.target.value)}
                      placeholder={tr('Search logs, ID, message...', 'ابحث في السجلات، المعرّف، الرسالة...')}
                      className="field-input"
                      style={{ paddingInlineStart: '32px', fontSize: '12.5px' }}
                    />
                  </div>
                  <select value={logAgentFilter} onChange={(e) => setLogAgentFilter(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
                    <option value="all">{tr('All Agents', 'كل الوكلاء')}</option>
                    {snapshot.agents.map((a) => (
                      <option key={a.id} value={a.id}>{a.shortName}</option>
                    ))}
                  </select>
                  <select value={logDateFilter} onChange={(e) => setLogDateFilter(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
                    <option value="all">{tr('All Dates', 'كل التواريخ')}</option>
                    <option value="today">{tr('Last 24 Hours', 'آخر 24 ساعة')}</option>
                    <option value="7d">{tr('Last 7 Days', 'آخر 7 أيام')}</option>
                    <option value="30d">{tr('Last 30 Days', 'آخر 30 يوم')}</option>
                  </select>
                  <select value={logSeverityFilter} onChange={(e) => setLogSeverityFilter(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
                    <option value="all">{tr('All Severities', 'كل المستويات')}</option>
                    <option value="Info">{tr('Info', 'معلومة')}</option>
                    <option value="Warning">{tr('Warning', 'تحذير')}</option>
                    <option value="Error">{tr('Error', 'خطأ')}</option>
                    <option value="Critical">{tr('Critical', 'حرج')}</option>
                  </select>
                  <select value={logStatusFilter} onChange={(e) => setLogStatusFilter(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
                    <option value="all">{tr('All Statuses', 'كل الحالات')}</option>
                    <option value="Success">{tr('Success', 'ناجح')}</option>
                    <option value="Failed">{tr('Failed', 'فاشل')}</option>
                  </select>
                </div>

                {filteredLogs.length === 0 ? (
                  <div style={{ padding: '26px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    {tr('No log entries match your current filters.', 'لا توجد سجلات مطابقة للفلاتر الحالية.')}
                  </div>
                ) : (
                  <div className="table-scroll">
                    <table className="clean-table">
                      <thead>
                        <tr>
                          <th>{tr('Timestamp', 'الوقت')}</th>
                          <th>{tr('Agent', 'الوكيل')}</th>
                          <th>{tr('Event Type', 'نوع الحدث')}</th>
                          <th>{tr('Execution ID', 'معرّف التشغيل')}</th>
                          <th>{tr('Message', 'الرسالة')}</th>
                          <th>{tr('Severity', 'الأهمية')}</th>
                          <th>{tr('Status', 'الحالة')}</th>
                          <th>{tr('Inspect', 'فحص')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredLogs.map((log) => {
                          const sev = SEVERITY_STYLES[log.severity] || SEVERITY_STYLES.Info;
                          return (
                            <tr key={log.id}>
                              <td style={{ fontSize: '11.5px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatTime(log.timestamp)}</td>
                              <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{log.agentName}</td>
                              <td style={{ fontFamily: 'monospace', fontSize: '11.5px' }}>{log.eventType}</td>
                              <td style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#93a8ff' }}>{log.executionId}</td>
                              <td style={{ maxWidth: '280px', fontSize: '12.5px' }}>{log.message}</td>
                              <td>
                                <span style={{ padding: '3px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: sev.bg, color: sev.color }}>
                                  {log.severity}
                                </span>
                              </td>
                              <td style={{ fontWeight: 700, color: log.executionStatus === 'Success' ? '#34d399' : '#fda4af' }}>
                                {log.executionStatus}
                              </td>
                              <td>
                                <Button variant="secondary" style={{ padding: '4px 10px', fontSize: '11.5px' }} onClick={() => setSelectedLog(log)}>
                                  <FileSearch size={13} /> Details
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            )}

            {/* SECTION 8: PERFORMANCE ANALYTICS */}
            {activeTab === 'analytics' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div
                  style={{
                    padding: '12px 16px',
                    borderRadius: '14px',
                    background: 'rgba(59, 91, 255, 0.1)',
                    border: '1px solid rgba(59, 91, 255, 0.28)',
                    fontSize: '12.5px',
                    color: '#ddd6fe',
                  }}
                >
                  <strong>{tr('Important Distinction:', 'توضيح مهم:')}</strong>{' '}
                  {tr(
                    'Agent Health measures technical liveness & uptime, whereas Agent Quality measures analytical correctness (validated vs rejected recommendations). An online agent is not automatically accurate.',
                    'كفاءة الوكلاء تقيس الجاهزية التقنية ووقت التشغيل، بينما دقة القرارات تقيس نسبة التوصيات المعتمدة مقابل المرفوضة. جاهزية الوكيل تقنياً لا تعني تلقائياً أن توصياته دقيقة.',
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '14px' }}>
                  {[
                    { label: tr('Total Executions', 'إجمالي مرات التشغيل'), value: snapshot.analytics.totalExecutions, color: '#3b5bff' },
                    { label: tr('Success Rate', 'نسبة النجاح'), value: `${snapshot.analytics.successRate}%`, color: '#10b981' },
                    { label: tr('Failure Rate', 'نسبة الفشل'), value: `${snapshot.analytics.failureRate}%`, color: '#f43f5e' },
                    { label: tr('Avg Duration', 'متوسط المدة'), value: `${snapshot.analytics.avgDurationMs} ms`, color: '#a78bfa' },
                    { label: tr('Agent Availability (Health)', 'جاهزية الوكلاء (Uptime)'), value: `${snapshot.analytics.availabilityPct}%`, color: '#22d3ee' },
                    { label: tr('Recommendation Quality', 'دقة التوصيات'), value: `${snapshot.analytics.qualityScorePct}%`, color: '#fbbf24' },
                  ].map((m) => (
                    <Card key={m.label} style={{ padding: '16px' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>{m.label}</div>
                      <div style={{ fontSize: '24px', fontWeight: 800, color: m.color, marginTop: '4px' }}>{m.value}</div>
                    </Card>
                  ))}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                  <Card>
                    <h3 style={{ margin: '0 0 12px', fontSize: '15.5px', fontWeight: 700 }}>
                      {tr('Execution History Over Time (Runs per 4h Window)', 'سجل التشغيل عبر الزمن (لكل 4 ساعات)')}
                    </h3>
                    <svg viewBox="0 0 420 170" style={{ width: '100%', height: '190px' }}>
                      {snapshot.analytics.series.map((pt, idx) => {
                        const x = 36 + idx * 62;
                        const monH = Math.max(8, pt.monitoring * 2);
                        const decH = Math.max(8, pt.decision * 2);
                        return (
                          <g key={pt.label}>
                            <rect x={x} y={135 - monH} width="16" height={monH} rx="4" fill="#3b5bff" opacity="0.88" />
                            <rect x={x + 20} y={135 - decH} width="16" height={decH} rx="4" fill="#a78bfa" opacity="0.88" />
                            <text x={x + 18} y="156" textAnchor="middle" fill="#94a3b8" fontSize="10">{pt.label}</text>
                          </g>
                        );
                      })}
                    </svg>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '18px', fontSize: '12px', color: '#94a3b8' }}>
                      <span><span style={{ color: '#3b5bff' }}>■</span> {tr('Monitoring Scans', 'فحوصات المراقبة')}</span>
                      <span><span style={{ color: '#a78bfa' }}>■</span> {tr('Decision & Validation Runs', 'تشغيل القرار والتحقق')}</span>
                    </div>
                  </Card>

                  <Card>
                    <h3 style={{ margin: '0 0 14px', fontSize: '15.5px', fontWeight: 700 }}>
                      {tr('Recommendation Quality Breakdown', 'تفصيل جودة التوصيات')}
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      {[
                        { label: tr('Generated Recommendations', 'التوصيات المولّدة'), val: snapshot.analytics.generatedRecommendations, max: snapshot.analytics.generatedRecommendations || 1, color: '#3b5bff' },
                        { label: tr('Validated by Agent 3', 'المعتمدة من الوكيل 3'), val: snapshot.analytics.validatedRecommendations, max: snapshot.analytics.generatedRecommendations || 1, color: '#10b981' },
                        { label: tr('Rejected by Validation / Admin', 'المرفوضة من التحقق / الأدمن'), val: snapshot.analytics.rejectedRecommendations, max: snapshot.analytics.generatedRecommendations || 1, color: '#f43f5e' },
                      ].map((row) => (
                        <div key={row.label}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', marginBottom: '5px' }}>
                            <span style={{ color: '#cbd5e1', fontWeight: 600 }}>{row.label}</span>
                            <strong style={{ color: row.color }}>{row.val}</strong>
                          </div>
                          <div style={{ height: '8px', borderRadius: '999px', background: 'rgba(148, 163, 184, 0.14)', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${Math.min(100, Math.round((row.val / row.max) * 100))}%`,
                                height: '100%',
                                borderRadius: '999px',
                                background: row.color,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>

                {/* BRANCH INVENTORY RISK OVERVIEW & MONITORING TRENDS */}
                {historyData && (
                  <Card>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>
                          {tr('Branch Inventory Risk Overview & Monitoring Trends', 'نظرة عامة على مخاطر الفروع واتجاهات المراقبة')}
                        </h3>
                        <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                          {tr(
                            `${historyData.summary?.open_alerts ?? 0} open alerts • ${historyData.summary?.resolved_alerts ?? 0} resolved • ${historyData.summary?.execution_success_rate ?? 100}% execution success`,
                            `${historyData.summary?.open_alerts ?? 0} تنبيه مفتوح • ${historyData.summary?.resolved_alerts ?? 0} تم حله • ${historyData.summary?.execution_success_rate ?? 100}% نسبة نجاح التشغيل`,
                          )}
                        </div>
                      </div>
                      <select
                        value={historyRange}
                        onChange={(e) => {
                          setHistoryRange(e.target.value);
                          loadData(e.target.value);
                        }}
                        className="field-input"
                        style={{ width: 'auto', fontSize: '12.5px', padding: '6px 12px' }}
                      >
                        <option value="24h">{tr('Last 24 Hours', 'آخر 24 ساعة')}</option>
                        <option value="7d">{tr('Last 7 Days', 'آخر 7 أيام')}</option>
                        <option value="30d">{tr('Last 30 Days', 'آخر 30 يوم')}</option>
                      </select>
                    </div>

                    {(historyData.branch_risks || []).length === 0 ? (
                      <div style={{ padding: '18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                        No open branch risk alerts in the selected timeframe.
                      </div>
                    ) : (
                      <div className="table-scroll">
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>Branch</th>
                              <th>Open Alerts</th>
                              <th>Critical Issues</th>
                              <th>Shortages</th>
                              <th>Expiration Risks</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {historyData.branch_risks.map((br) => (
                              <tr key={br.branch_id}>
                                <td style={{ fontWeight: 700 }}>{br.branch_name}</td>
                                <td style={{ fontWeight: 700, color: '#fbbf24' }}>{br.open_alerts}</td>
                                <td style={{ fontWeight: 700, color: br.critical_count > 0 ? '#fb7185' : '#6ee7b7' }}>{br.critical_count}</td>
                                <td>{br.shortage_count}</td>
                                <td>{br.expiry_count}</td>
                                <td>
                                  <Button variant="secondary" style={{ padding: '4px 10px', fontSize: '11.5px' }} onClick={() => setActiveTab('alerts')}>
                                    Inspect Alerts
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                )}
              </div>
            )}

            {/* SECTION 9: ADMIN CONTROLS & AUDIT LOG (inside Settings & Logs tab) */}
            {activeTab === 'settings' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <Card>
                  <h3 style={{ margin: '0 0 14px', fontSize: '16px', fontWeight: 700 }}>
                    {tr('Safe Agent Controls (Monitoring, Testing & Scheduling Only)', 'التحكم الآمن بالوكلاء (المراقبة والاختبار والجدولة فقط)')}
                  </h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {snapshot.agents.map((agent) => (
                      <div
                        key={agent.id}
                        style={{
                          padding: '14px 16px',
                          borderRadius: '14px',
                          background: 'rgba(255,255,255,0.03)',
                          border: '1px solid rgba(148,163,184,0.14)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '12px',
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <strong style={{ fontSize: '14.5px', color: '#f8fafc' }}>{agent.shortName}</strong>
                            <AgentStatusBadge status={agent.status} />
                          </div>
                          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '3px' }}>
                            Schedule: {agent.scheduleInterval} • DB Access: {agent.dbAccessMode}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <Button variant="secondary" style={{ fontSize: '12px' }} onClick={() => setSelectedAgent(agent)}>
                            <Eye size={13} /> Details
                          </Button>
                          <Button variant="secondary" style={{ fontSize: '12px' }} onClick={() => requestConfirmOrRun(agent, 'health_check')}>
                            <Activity size={13} /> Health Check
                          </Button>
                          <Button variant="secondary" style={{ fontSize: '12px' }} onClick={() => requestConfirmOrRun(agent, 'test_run')}>
                            <Play size={13} /> Test Run
                          </Button>
                          <Button variant="secondary" style={{ fontSize: '12px' }} onClick={() => requestConfirmOrRun(agent, 'retry_failed')}>
                            <RotateCcw size={13} /> Retry Failed
                          </Button>
                          {agent.schedulePaused ? (
                            <Button variant="success" style={{ fontSize: '12px' }} onClick={() => requestConfirmOrRun(agent, 'resume_schedule')}>
                              <Play size={13} /> Resume Schedule
                            </Button>
                          ) : (
                            <Button variant="danger" style={{ fontSize: '12px' }} onClick={() => requestConfirmOrRun(agent, 'pause_schedule')}>
                              <Pause size={13} /> Pause Schedule
                            </Button>
                          )}
                          <Button variant="secondary" style={{ fontSize: '12px' }} onClick={() => setConfigAgent(agent)}>
                            <Settings size={13} /> Config
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>

                <Card>
                  <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>
                    {tr('Administrative Control Audit Log', 'سجل تدقيق إجراءات التحكم الإداري')}
                  </h3>
                  {snapshot.auditLogs.length === 0 ? (
                    <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                      {tr('No administrative actions recorded yet in this session.', 'لا توجد إجراءات إدارية مسجلة في هذه الجلسة بعد.')}
                    </div>
                  ) : (
                    <div className="table-scroll">
                      <table className="clean-table">
                        <thead>
                          <tr>
                            <th>Timestamp</th>
                            <th>Admin</th>
                            <th>Agent</th>
                            <th>Action</th>
                            <th>Outcome</th>
                          </tr>
                        </thead>
                        <tbody>
                          {snapshot.auditLogs.map((a) => (
                            <tr key={a.id}>
                              <td style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{formatTime(a.timestamp)}</td>
                              <td style={{ fontWeight: 600 }}>{a.actor}</td>
                              <td>{a.agentName}</td>
                              <td style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#93a8ff' }}>{a.action}</td>
                              <td style={{ fontSize: '12.5px', color: '#6ee7b7' }}>{a.outcome}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>
            )}
          </>
        )}
      </AsyncState>

      {/* SECTION 5: AGENT DETAILS MODAL */}
      {selectedAgent && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.76)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 100,
          }}
          onClick={() => setSelectedAgent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '760px',
              maxHeight: '88vh',
              overflowY: 'auto',
              borderRadius: '20px',
              background: 'linear-gradient(145deg, #1f1f23, rgba(9, 14, 28, 0.99))',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.8)',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Cpu size={20} color="#3b5bff" />
                  <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 800, color: '#f8fafc' }}>{selectedAgent.name}</h2>
                  <AgentStatusBadge status={selectedAgent.status} />
                </div>
                <p style={{ margin: '6px 0 0', fontSize: '13px', color: '#94a3b8' }}>{selectedAgent.description}</p>
              </div>
              <button type="button" aria-label="Close agent details" onClick={() => setSelectedAgent(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '16px' }}>
              <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(255,255,255,0.04)' }}>
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>Avg Execution Time</div>
                <div style={{ fontSize: '18px', fontWeight: 800, color: '#3b5bff' }}>{selectedAgent.avgDurationMs} ms</div>
              </div>
              <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(255,255,255,0.04)' }}>
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>Success / Failed</div>
                <div style={{ fontSize: '18px', fontWeight: 800, color: '#6ee7b7' }}>
                  {selectedAgent.successfulExecutions} / {selectedAgent.failedExecutions}
                </div>
              </div>
              <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(255,255,255,0.04)' }}>
                <div style={{ fontSize: '11px', color: '#94a3b8' }}>Last Successful Run</div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#f8fafc', marginTop: '4px' }}>
                  {formatTime(selectedAgent.lastSuccessAt)}
                </div>
              </div>
            </div>

            <h4 style={{ margin: '0 0 8px', fontSize: '13.5px', color: '#cbd5e1' }}>Responsibilities</h4>
            <ul style={{ margin: '0 0 16px', paddingInlineStart: '18px', fontSize: '12.5px', color: '#94a3b8', lineHeight: 1.6 }}>
              {selectedAgent.responsibilities.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '16px' }}>
              <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(59, 91, 255, 0.08)', border: '1px solid rgba(59, 91, 255, 0.2)' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#93a8ff', marginBottom: '4px' }}>INPUT SUMMARY</div>
                <div style={{ fontSize: '12px', color: '#e2e8f0' }}>{selectedAgent.inputSummary}</div>
              </div>
              <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.2)' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#6ee7b7', marginBottom: '4px' }}>OUTPUT SUMMARY</div>
                <div style={{ fontSize: '12px', color: '#e2e8f0' }}>{selectedAgent.outputSummary}</div>
              </div>
            </div>

            {selectedAgent.validationBreakdown && (
              <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(167, 139, 250, 0.09)', border: '1px solid rgba(167, 139, 250, 0.25)', marginBottom: '16px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#c4b5fd', marginBottom: '6px' }}>
                  Validation Breakdown: {selectedAgent.validationBreakdown.accepted} Accepted • {selectedAgent.validationBreakdown.rejected} Rejected
                </div>
                <ul style={{ margin: 0, paddingInlineStart: '18px', fontSize: '12px', color: '#cbd5e1' }}>
                  {selectedAgent.validationBreakdown.topRejectionReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            <h4 style={{ margin: '0 0 8px', fontSize: '13.5px', color: '#cbd5e1' }}>Recent Execution History</h4>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Run ID</th>
                    <th>Time</th>
                    <th>Status</th>
                    <th>Duration</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedAgent.executionHistory || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8', padding: '16px' }}>
                        No execution runs recorded yet.
                      </td>
                    </tr>
                  ) : (
                    (selectedAgent.executionHistory || []).map((run) => (
                      <tr key={run.id}>
                        <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{run.id}</td>
                        <td style={{ fontSize: '11.5px', color: '#94a3b8' }}>{formatTime(run.timestamp)}</td>
                        <td style={{ fontWeight: 700, color: run.status === 'Success' ? '#34d399' : '#fda4af' }}>{run.status}</td>
                        <td>{run.durationMs} ms</td>
                        <td style={{ fontSize: '12px' }}>{run.summary}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CONFIG MODAL */}
      {configAgent && (
        <div
          role="dialog"
          aria-modal="true"
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 100 }}
          onClick={() => setConfigAgent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '520px', borderRadius: '20px', background: 'linear-gradient(145deg, #1f1f23, rgba(9, 14, 28, 0.99))', border: '1px solid rgba(148,163,184,0.2)', padding: '24px', boxShadow: '0 24px 60px rgba(0, 0, 0, 0.78)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Settings size={18} color="#3b5bff" />
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
                  Configuration — {configAgent.shortName}
                </h3>
              </div>
              <button type="button" aria-label="Close agent configuration" onClick={() => setConfigAgent(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
              {Object.entries(configAgent.config || {}).map(([k, v]) => (
                <div
                  key={k}
                  style={{
                    padding: '11px 13px',
                    borderRadius: '12px',
                    background: 'rgba(255, 255, 255, 0.035)',
                    border: '1px solid rgba(148, 163, 184, 0.14)',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8', marginBottom: '4px' }}>
                    {formatReadableKey(k)}
                  </div>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: k === 'writePermissions' ? '#6ee7b7' : '#f8fafc' }}>
                    {formatReadableValue(v)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* LOG DETAILS MODAL (Human-Readable) */}
      {selectedLog && (
        <div
          role="dialog"
          aria-modal="true"
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 100 }}
          onClick={() => setSelectedLog(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '560px', borderRadius: '20px', background: 'linear-gradient(145deg, #1f1f23, rgba(9, 14, 28, 0.99))', border: '1px solid rgba(148,163,184,0.22)', padding: '24px', boxShadow: '0 24px 60px rgba(0, 0, 0, 0.8)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0, fontSize: '17.5px', fontWeight: 800, color: '#f8fafc' }}>
                    {selectedLog.agentName}
                  </h3>
                  <span
                    style={{
                      padding: '3px 9px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      fontWeight: 700,
                      background: (SEVERITY_STYLES[selectedLog.severity] || SEVERITY_STYLES.Info).bg,
                      color: (SEVERITY_STYLES[selectedLog.severity] || SEVERITY_STYLES.Info).color,
                    }}
                  >
                    {selectedLog.severity}
                  </span>
                  <span
                    style={{
                      padding: '3px 9px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      fontWeight: 700,
                      background: selectedLog.executionStatus === 'Success' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(244, 63, 94, 0.18)',
                      color: selectedLog.executionStatus === 'Success' ? '#6ee7b7' : '#fda4af',
                    }}
                  >
                    {selectedLog.executionStatus}
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                  {formatTime(selectedLog.timestamp)} • Run {selectedLog.executionId}
                </div>
              </div>
              <button type="button" aria-label="Close log details" onClick={() => setSelectedLog(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            {/* Human-Readable Summary */}
            <div
              style={{
                padding: '13px 15px',
                borderRadius: '13px',
                background: 'rgba(59, 91, 255, 0.08)',
                border: '1px solid rgba(59, 91, 255, 0.22)',
                color: '#e2e8f0',
                fontSize: '13.5px',
                lineHeight: 1.55,
                marginBottom: '16px',
              }}
            >
              {selectedLog.message}
            </div>

            {/* Event Info Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px', marginBottom: '14px' }}>
              <div style={{ padding: '10px 12px', borderRadius: '11px', background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(148,163,184,0.12)' }}>
                <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600 }}>Event Type</div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#f8fafc', marginTop: '3px' }}>
                  {formatReadableKey(String(selectedLog.eventType || '').toLowerCase())}
                </div>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: '11px', background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(148,163,184,0.12)' }}>
                <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600 }}>Log ID</div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#93a8ff', marginTop: '3px' }}>
                  {selectedLog.id}
                </div>
              </div>
            </div>

            {/* Detailed Context Metrics */}
            {selectedLog.details && Object.keys(selectedLog.details).length > 0 && (
              <>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#cbd5e1', marginBottom: '8px' }}>
                  Execution Details
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
                  {Object.entries(selectedLog.details).map(([k, v]) => (
                    <div
                      key={k}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '11px',
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid rgba(148, 163, 184, 0.12)',
                      }}
                    >
                      <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600 }}>
                        {formatReadableKey(k)}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc', marginTop: '3px' }}>
                        {formatReadableValue(v)}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '18px' }}>
              <Button variant="secondary" onClick={() => setSelectedLog(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL FOR SENSITIVE ADMIN CONTROLS */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 110 }}
          onClick={() => !busyAction && setConfirmAction(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '440px', borderRadius: '18px', background: '#0f172a', border: '1px solid rgba(245,158,11,0.35)', padding: '22px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
              <AlertTriangle size={20} color="#fbbf24" />
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>{confirmAction.title}</h3>
            </div>
            <p style={{ fontSize: '13px', color: '#94a3b8', lineHeight: 1.55, margin: '0 0 18px' }}>
              {confirmAction.description}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <Button variant="secondary" disabled={Boolean(busyAction)} onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button
                disabled={Boolean(busyAction)}
                onClick={() => handleAdminAction(confirmAction.agent, confirmAction.actionType)}
              >
                <CheckCircle2 size={14} /> Confirm Action
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
