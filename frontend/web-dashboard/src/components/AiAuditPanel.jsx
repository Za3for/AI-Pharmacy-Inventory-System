import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  History,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { getBranches, getMedicines } from '../services/pharmacyApi';
import {
  approveAuditRecommendation,
  getAuditFullDetails,
  getAuditHistory,
  getAuditProgressOnly,
  rejectAuditRecommendation,
  startFullAudit,
} from '../services/agentMonitoringApi';
import { Button, Card, ModalPortal } from './ui';
import { usePreferences } from '../services/preferences';

const AUDIT_SCOPES = [
  { id: 'FULL_INVENTORY', label: 'Full Inventory Audit' },
  { id: 'STOCK_SHORTAGE', label: 'Stock Shortage Analysis' },
  { id: 'SURPLUS_INVENTORY', label: 'Surplus Inventory Analysis' },
  { id: 'EXPIRATION_RISK', label: 'Expiration Risk Analysis' },
  { id: 'STOCK_DISTRIBUTION', label: 'Stock Distribution Analysis' },
];

const STEP_COLORS = {
  Pending: '#64748b',
  Running: '#3b5bff',
  Completed: '#10b981',
  Failed: '#f43f5e',
  Skipped: '#94a3b8',
};

function fmtDate(val) {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(val);
  }
}

function parseJsonSafe(val, fallback) {
  if (!val) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export default function AiAuditPanel({ onAuditCompleted, initialSection = 'summary', initialKey = 0 }) {
  const { tr } = usePreferences();
  const [branches, setBranches] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [summaryDetailView, setSummaryDetailView] = useState('branches'); // 'branches' | 'medicines' | null
  const [history, setHistory] = useState([]);
  const [activeAuditId, setActiveAuditId] = useState(null);
  const [activeDetails, setActiveDetails] = useState(null);
  const [progressEvents, setProgressEvents] = useState([]);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Launch modal
  const [showLaunchModal, setShowLaunchModal] = useState(false);
  const [selectedScope, setSelectedScope] = useState('FULL_INVENTORY');
  const [branchMode, setBranchMode] = useState('all'); // 'all' | 'select'
  const [selectedBranchIds, setSelectedBranchIds] = useState([]);
  const [starting, setStarting] = useState(false);

  // Report sub-view & filters
  const [reportSection, setReportSection] = useState(initialSection); // summary | problems | recommendations | validation | approvals | history
  const [prevInitSection, setPrevInitSection] = useState({ initialSection, initialKey });
  if (prevInitSection.initialSection !== initialSection || prevInitSection.initialKey !== initialKey) {
    setPrevInitSection({ initialSection, initialKey });
    setReportSection(initialSection);
  }
  const [findingCatFilter, setFindingCatFilter] = useState('all');
  const [findingSevFilter, setFindingSevFilter] = useState('all');
  const [findingSearch, setFindingSearch] = useState('');
  const [historyScopeFilter, setHistoryScopeFilter] = useState('all');

  // Approval note modal
  const [reviewModal, setReviewModal] = useState(null); // { rec, decision: 'APPROVED' | 'REJECTED' }
  const [reviewNote, setReviewNote] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  // History View Report pop-up modal
  const [historyReportModal, setHistoryReportModal] = useState(null); // { auditId, loading, error, data }

  const openHistoryReportModal = async (auditId) => {
    setHistoryReportModal({ auditId, loading: true, error: '', data: null });
    try {
      const data = await getAuditFullDetails(auditId);
      setHistoryReportModal({ auditId, loading: false, error: '', data });
    } catch (err) {
      setHistoryReportModal({ auditId, loading: false, error: err.message || 'Failed to load audit report.', data: null });
    }
  };

  const loadHistory = async (autoSelectFirst = false) => {
    try {
      const items = await getAuditHistory();
      setHistory(items);
      if (autoSelectFirst && items.length > 0 && !activeAuditId) {
        setActiveAuditId(items[0].audit_id);
      }
    } catch {
      // Ignore initial empty history error
    }
  };

  useEffect(() => {
    let active = true;
    getBranches().then((r) => { if (active) setBranches(r.items || []); }).catch(() => {});
    getMedicines({ limit: 200 }).then((r) => { if (active) setMedicines(r.items || []); }).catch(() => {});
    getAuditHistory()
      .then((items) => {
        if (!active) return;
        setHistory(items);
        if (items.length > 0) {
          setActiveAuditId((prev) => prev || items[0].audit_id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Load details when activeAuditId changes
  useEffect(() => {
    if (!activeAuditId) return undefined;
    let cancelled = false;
    getAuditFullDetails(activeAuditId)
      .then((res) => {
        if (cancelled) return;
        setActiveDetails(res);
        setProgressEvents(res.events || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingReport(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeAuditId]);

  // Poll real-time progress while audit is RUNNING
  useEffect(() => {
    const status = activeDetails?.report?.status;
    if (!activeAuditId || (status !== 'RUNNING' && status !== 'PENDING')) return undefined;

    let cancelled = false;
    let inFlight = false;

    const timer = setInterval(async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const prog = await getAuditProgressOnly(activeAuditId);
        if (cancelled) return;
        setProgressEvents(prog.events || []);
        if (prog.audit?.status && prog.audit.status !== 'RUNNING' && prog.audit.status !== 'PENDING') {
          const full = await getAuditFullDetails(activeAuditId);
          if (cancelled) return;
          setActiveDetails(full);
          setProgressEvents(full.events || []);
          await loadHistory(false);
          if (!cancelled) onAuditCompleted?.();
        }
      } catch {
        // Ignore transient poll errors
      } finally {
        inFlight = false;
      }
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAuditId, activeDetails?.report?.status]);

  const handleStartAudit = async () => {
    setError('');
    setBanner('');
    setStarting(true);
    try {
      const branchIds = branchMode === 'all' ? [] : selectedBranchIds;
      const created = await startFullAudit({ scope: selectedScope, branchIds });
      setShowLaunchModal(false);
      setActiveAuditId(created.audit_id);
      setActiveDetails({ report: created, events: [], findings: [], recommendations: [], validations: [] });
      setReportSection('summary');
      await loadHistory(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const handleReviewSubmit = async () => {
    if (!reviewModal) return;
    setReviewBusy(true);
    setError('');
    setBanner('');
    try {
      const { rec, decision } = reviewModal;
      if (decision === 'APPROVED') {
        const res = await approveAuditRecommendation(rec.recommendation_id, reviewNote);
        setBanner(`Recommendation ${rec.recommendation_id} revalidated and executed (${res.executed_entity_type} #${res.executed_entity_id}).`);
      } else {
        await rejectAuditRecommendation(rec.recommendation_id, reviewNote);
        setBanner(`Recommendation ${rec.recommendation_id} rejected by human reviewer.`);
      }
      setReviewModal(null);
      setReviewNote('');
      const refreshed = await getAuditFullDetails(activeAuditId);
      setActiveDetails(refreshed);
    } catch (err) {
      setError(err.message);
      setReviewModal(null);
      if (activeAuditId) {
        getAuditFullDetails(activeAuditId).then(setActiveDetails).catch(() => {});
      }
    } finally {
      setReviewBusy(false);
    }
  };

  const report = activeDetails?.report || null;
  const summary = parseJsonSafe(report?.summary_json, {});
  const insights = parseJsonSafe(report?.insights_json, []);
  const findings = useMemo(() => activeDetails?.findings || [], [activeDetails?.findings]);
  const recommendations = activeDetails?.recommendations || [];
  const validations = activeDetails?.validations || [];
  const pendingApprovals = recommendations.filter((r) => r.approval_status === 'PENDING' && r.validation_status === 'VALIDATED');

  const filteredFindings = useMemo(() => {
    const q = findingSearch.trim().toLowerCase();
    return findings.filter((f) => {
      if (findingCatFilter !== 'all' && f.problem_category !== findingCatFilter) return false;
      if (findingSevFilter !== 'all' && f.severity !== findingSevFilter) return false;
      if (q) {
        const hay = `${f.medicine_name} ${f.branch_name} ${f.problem_category} ${f.supporting_evidence}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [findings, findingCatFilter, findingSevFilter, findingSearch]);

  const filteredHistory = useMemo(() => {
    if (historyScopeFilter === 'all') return history;
    return history.filter((h) => h.audit_scope === historyScopeFilter);
  }, [history, historyScopeFilter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* PROMINENT RUN FULL AI AUDIT CARD */}
      <Card
        style={{
          padding: '22px 24px',
          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.1) 0%, rgba(59, 91, 255, 0.1) 50%, rgba(59, 91, 255, 0.1) 100%)',
          border: '1px solid rgba(59, 91, 255, 0.3)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div style={{ maxWidth: '660px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#3b5bff', letterSpacing: '0.08em', marginBottom: '6px' }}>
            <Sparkles size={13} /> {tr('FULL 3-AGENT READ-ONLY AUDIT', 'فحص شامل بالوكلاء الثلاثة (بدون تعديل المخزون)')}
          </div>
          <h3 style={{ margin: '0 0 6px', fontSize: '19px', fontWeight: 800, color: '#f8fafc' }}>
            {tr('AI Inventory Audit & Analysis', 'فحص وتحليل المخزون بالذكاء الاصطناعي (AI Audit)')}
          </h3>
          <p style={{ margin: 0, fontSize: '13px', color: '#cbd5e1', lineHeight: 1.55 }}>
            {tr(
              'Analyze inventory across all branches, detect potential problems, evaluate stock distribution, and generate AI-powered recommendations.',
              'تحليل المخزون عبر جميع الفروع، اكتشاف المشاكل المحتملة، تقييم توزيع المخزون، وتوليد توصيات ذكية.',
            )}
          </p>
        </div>

        <Button
          onClick={() => setShowLaunchModal(true)}
          style={{
            padding: '12px 22px',
            fontSize: '14px',
            fontWeight: 800,
            background: 'linear-gradient(135deg, #3b5bff 0%, #2563eb 100%)',
            color: '#ffffff',
            border: 'none',
            boxShadow: '0 10px 26px rgba(37, 99, 235, 0.38)',
          }}
        >
          <Play size={16} /> {tr('Run Full AI Audit', 'تشغيل تدقيق AI شامل')}
        </Button>
      </Card>

      {error && (
        <div style={{ padding: '12px 16px', borderRadius: '12px', background: 'rgba(244,63,94,0.14)', border: '1px solid rgba(244,63,94,0.35)', color: '#fecdd3', fontSize: '13px', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {banner && (
        <div style={{ padding: '12px 16px', borderRadius: '12px', background: 'rgba(16,185,129,0.14)', border: '1px solid rgba(16,185,129,0.35)', color: '#6ee7b7', fontSize: '13px', fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} style={{ background: 'none', border: 'none', color: '#6ee7b7', cursor: 'pointer' }}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* REAL-TIME 7-STEP AUDIT PROGRESS */}
      {report && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Activity size={17} color="#3b5bff" /> {tr('Active Audit Progress', 'تقدم الفحص الحالي')} — {report.audit_id}
              </h3>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                {tr('Trace:', 'التتبع:')} {report.trace_id} • {tr('Scope:', 'النطاق:')} {report.audit_scope} • {tr('Branches:', 'الفروع:')} {report.selected_branches_label}
              </div>
            </div>
            <span
              style={{
                padding: '5px 12px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 800,
                background: report.status === 'COMPLETED' ? 'rgba(16,185,129,0.16)' : report.status === 'FAILED' ? 'rgba(244,63,94,0.18)' : 'rgba(59, 91, 255,0.18)',
                color: report.status === 'COMPLETED' ? '#6ee7b7' : report.status === 'FAILED' ? '#fda4af' : '#93a8ff',
              }}
            >
              {report.status}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}>
            {progressEvents.map((ev) => {
              const color = STEP_COLORS[ev.status] || '#64748b';
              return (
                <div
                  key={ev.step_number}
                  style={{
                    padding: '11px 12px',
                    borderRadius: '12px',
                    background: 'rgba(255,255,255,0.03)',
                    border: `1px solid ${ev.status === 'Running' ? 'rgba(59, 91, 255,0.45)' : 'rgba(148,163,184,0.14)'}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <span style={{ fontSize: '10.5px', fontWeight: 800, color }}>
                      STEP {ev.step_number} • {ev.status.toUpperCase()}
                    </span>
                    {ev.duration_ms != null && (
                      <span style={{ fontSize: '10px', color: '#64748b' }}>{ev.duration_ms}ms</span>
                    )}
                  </div>
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#f8fafc' }}>{ev.step_name}</div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px', lineHeight: 1.4 }}>
                    {ev.message || ev.agent_name}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* REPORT SUB-NAVIGATION */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { id: 'summary', label: tr('Executive Report & Insights', 'التقرير التنفيذي والرؤى'), icon: FileText },
          { id: 'problems', label: `${tr('Detected Problems', 'المشاكل المكتشفة')} (${findings.length})`, icon: AlertTriangle },
          { id: 'recommendations', label: `${tr('AI Recommendations', 'توصيات الذكاء الاصطناعي')} (${recommendations.length})`, icon: Sparkles },
          { id: 'validation', label: `${tr('Validation Results', 'نتائج التحقق')} (${validations.length})`, icon: ShieldCheck },
          { id: 'approvals', label: `${tr('Pending Approvals', 'موافقات معلقة')} (${pendingApprovals.length})`, icon: ClipboardCheck },
          { id: 'history', label: `${tr('Audit History', 'سجل التدقيق')} (${history.length})`, icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = reportSection === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setReportSection(t.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '8px 13px',
                borderRadius: '10px',
                border: active ? '1px solid rgba(59, 91, 255,0.45)' : '1px solid rgba(148,163,184,0.16)',
                background: active ? 'rgba(59, 91, 255,0.16)' : '#1f1f23',
                color: active ? '#f8fafc' : '#94a3b8',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Icon size={13} color={active ? '#3b5bff' : '#64748b'} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* A, B, F: EXECUTIVE SUMMARY, HEALTH OVERVIEW & DETAILED PROBLEM/RECOMMENDATION ANALYSIS */}
      {reportSection === 'summary' && report && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
            {[
              { label: tr('Branches Analyzed', 'الفروع المحللة'), val: report.branches_analyzed, hint: tr('Click to view branches ↓', 'اضغط لعرض الفروع ↓'), color: '#3b5bff', active: summaryDetailView === 'branches', onClick: () => setSummaryDetailView((v) => (v === 'branches' ? null : 'branches')) },
              { label: tr('Medicines Analyzed', 'الأدوية المحللة'), val: report.medicines_analyzed, hint: tr('Click to view medicines ↓', 'اضغط لعرض الأدوية ↓'), color: '#a78bfa', active: summaryDetailView === 'medicines', onClick: () => setSummaryDetailView((v) => (v === 'medicines' ? null : 'medicines')) },
              { label: tr('Total Detected Issues', 'إجمالي المشاكل المكتشفة'), val: report.total_findings, hint: tr('Click to inspect all →', 'اضغط لفحص الكل ←'), color: '#fbbf24', onClick: () => setReportSection('problems') },
              { label: tr('Validated Recommendations', 'التوصيات المعتمدة'), val: report.validated_count, hint: tr('Passed safety checks →', 'اجتازت فحوصات الأمان ←'), color: '#10b981', onClick: () => setReportSection('recommendations') },
              { label: tr('Rejected by Validation', 'مرفوضة من التحقق'), val: report.rejected_count, hint: tr('Blocked unsafe proposals →', 'مقترحات غير آمنة محجوبة ←'), color: '#f43f5e', onClick: () => setReportSection('validation') },
              { label: tr('Snapshot Timestamp', 'وقت الفحص'), val: fmtDate(report.snapshot_at), hint: `${tr('Scope:', 'النطاق:')} ${report.audit_scope}`, color: '#cbd5e1', small: true, onClick: null },
            ].map((k) => (
              <Card
                key={k.label}
                style={{
                  padding: '15px',
                  cursor: k.onClick ? 'pointer' : 'default',
                  borderColor: k.active ? k.color : undefined,
                }}
                onClick={k.onClick || undefined}
              >
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', fontWeight: 600 }}>{k.label}</div>
                <div style={{ fontSize: k.small ? '13px' : '24px', fontWeight: 800, color: k.color, marginTop: '5px' }}>{k.val}</div>
                <div style={{ fontSize: '10.5px', color: '#94a3b8', marginTop: '4px' }}>{k.hint}</div>
              </Card>
            ))}
          </div>

          {/* ANALYZED BRANCHES / MEDICINES BREAKDOWN LIST */}
          {summaryDetailView && (
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="topbar-pill"
                    style={{
                      borderColor: summaryDetailView === 'branches' ? '#3b5bff' : undefined,
                      color: summaryDetailView === 'branches' ? '#3b5bff' : undefined,
                    }}
                    onClick={() => setSummaryDetailView('branches')}
                  >
                    {tr('Branches Analyzed', 'الفروع المحللة')} ({branches.length || report.branches_analyzed})
                  </button>
                  <button
                    type="button"
                    className="topbar-pill"
                    style={{
                      borderColor: summaryDetailView === 'medicines' ? '#a78bfa' : undefined,
                      color: summaryDetailView === 'medicines' ? '#a78bfa' : undefined,
                    }}
                    onClick={() => setSummaryDetailView('medicines')}
                  >
                    {tr('Medicines Analyzed', 'الأدوية المحللة')} ({medicines.length || report.medicines_analyzed})
                  </button>
                </div>
                <button type="button" className="topbar-pill" onClick={() => setSummaryDetailView(null)}>
                  {tr('Hide Details', 'إخفاء التفاصيل')}
                </button>
              </div>

              {summaryDetailView === 'branches' && (
                <div className="table-scroll">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Branch', 'الفرع')}</th>
                        <th>{tr('Code', 'الكود')}</th>
                        <th>{tr('Manager', 'المدير')}</th>
                        <th>{tr('Total Units', 'إجمالي الوحدات')}</th>
                        <th>{tr('Active Batches', 'الدفعات النشطة')}</th>
                        <th>{tr('Low Stock', 'نقص المخزون')}</th>
                        <th>{tr('Audit Issues', 'مشاكل التدقيق')}</th>
                        <th>{tr('Recommendations', 'التوصيات')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branches.length === 0 ? (
                        <tr>
                          <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                            Loading branch breakdown...
                          </td>
                        </tr>
                      ) : (
                        branches.map((b) => {
                          const branchFindings = findings.filter((f) => f.branch_name === b.name).length;
                          const branchRecs = recommendations.filter(
                            (r) => r.destination_branch_name === b.name || r.source_branch_name === b.name,
                          ).length;
                          return (
                            <tr key={b.id}>
                              <td style={{ fontWeight: 700, color: '#f8fafc' }}>{b.name}</td>
                              <td style={{ fontFamily: 'monospace', fontSize: '12px', color: '#94a3b8' }}>{b.code}</td>
                              <td>{b.managerName}</td>
                              <td style={{ fontWeight: 700, color: '#3b5bff' }}>{Number(b.totalUnits || 0).toLocaleString()}</td>
                              <td>{Number(b.batchCount || 0)}</td>
                              <td style={{ color: Number(b.lowStockCount || 0) > 0 ? '#fb7185' : '#34d399', fontWeight: 700 }}>
                                {Number(b.lowStockCount || 0)}
                              </td>
                              <td style={{ color: branchFindings > 0 ? '#fbbf24' : '#94a3b8', fontWeight: 700 }}>{branchFindings}</td>
                              <td style={{ color: branchRecs > 0 ? '#34d399' : '#94a3b8', fontWeight: 700 }}>{branchRecs}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {summaryDetailView === 'medicines' && (
                <div className="table-scroll" style={{ maxHeight: '320px', overflowY: 'auto' }}>
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>Medicine</th>
                        <th>Generic Name</th>
                        <th>Category</th>
                        <th>Unit</th>
                        <th>Min Stock</th>
                        <th>Audit Issues</th>
                        <th>Recommendations</th>
                      </tr>
                    </thead>
                    <tbody>
                      {medicines.length === 0 ? (
                        <tr>
                          <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                            Loading medicines breakdown...
                          </td>
                        </tr>
                      ) : (
                        medicines.map((m) => {
                          const medFindings = findings.filter((f) => f.medicine_name === m.name).length;
                          const medRecs = recommendations.filter((r) => r.medicine_name === m.name).length;
                          return (
                            <tr key={m.id}>
                              <td style={{ fontWeight: 700, color: '#f8fafc' }}>{m.name}</td>
                              <td style={{ color: '#94a3b8' }}>{m.genericName}</td>
                              <td>{m.category}</td>
                              <td>{m.unit}</td>
                              <td style={{ fontWeight: 700 }}>{m.minThreshold}</td>
                              <td style={{ color: medFindings > 0 ? '#fbbf24' : '#94a3b8', fontWeight: 700 }}>{medFindings}</td>
                              <td style={{ color: medRecs > 0 ? '#34d399' : '#94a3b8', fontWeight: 700 }}>{medRecs}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '16px' }}>
            <Card>
              <h3 style={{ margin: '0 0 12px', fontSize: '15.5px', fontWeight: 700 }}>{tr('Inventory Health Overview (Click to Filter)', 'نظرة عامة على صحة المخزون (اضغط للتصفية)')}</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {[
                  { label: tr('Stock Shortages', 'نقص المخزون'), desc: tr('Below minimum stock', 'أقل من الحد الأدنى'), val: summary.shortage_issues ?? 0, color: '#fb7185', onClick: () => { setFindingCatFilter('STOCK_SHORTAGE'); setReportSection('problems'); } },
                  { label: tr('Surplus Inventory', 'فائض المخزون'), desc: tr('Safe excess to share', 'فائض آمن للمشاركة'), val: summary.surplus_issues ?? 0, color: '#3b5bff', onClick: () => { setFindingCatFilter('SURPLUS_INVENTORY'); setReportSection('problems'); } },
                  { label: tr('Expiration Risks', 'مخاطر الصلاحية'), desc: tr('Expired or expiring <=30d', 'منتهي أو ينتهي خلال 30 يوم'), val: summary.expiration_risks ?? 0, color: '#fbbf24', onClick: () => { setFindingCatFilter('EXPIRATION_RISK'); setReportSection('problems'); } },
                  { label: tr('Transfer Opportunities', 'فرص التحويل'), desc: tr('Inter-branch rebalancing', 'توازن المخزون بين الفروع'), val: summary.transfer_opportunities ?? 0, color: '#34d399', onClick: () => setReportSection('recommendations') },
                  { label: tr('Purchase Recommendations', 'توصيات الشراء'), desc: tr('Supplier restock needed', 'إعادة طلب من المورد'), val: summary.purchase_recommendations ?? 0, color: '#a78bfa', onClick: () => setReportSection('recommendations') },
                  { label: tr('Data Inconsistencies', 'عدم اتساق البيانات'), desc: tr('Missing demand history', 'بيانات طلب غير مكتملة'), val: summary.data_inconsistencies ?? 0, color: '#94a3b8', onClick: () => { setFindingCatFilter('DATA_INCONSISTENCY'); setReportSection('problems'); } },
                ].map((s) => (
                  <div
                    key={s.label}
                    onClick={s.onClick}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '11px',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#cbd5e1' }}>{s.label}</div>
                    <div style={{ fontSize: '21px', fontWeight: 800, color: s.color, margin: '2px 0' }}>{s.val}</div>
                    <div style={{ fontSize: '10.5px', color: '#64748b' }}>{s.desc}</div>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <h3 style={{ margin: '0 0 12px', fontSize: '15.5px', fontWeight: 700 }}>{tr('Audit Insights (Plain-Language Summary)', 'ملخص نتائج الفحص')}</h3>
              {insights.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>
                  {loadingReport ? tr('Analyzing...', 'جاري التحليل...') : tr('Run an audit to generate natural-language insights.', 'شغّل التدقيق لتوليد ملخص تحليلي.')}
                </div>
              ) : (
                <ul style={{ margin: 0, paddingInlineStart: '18px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', color: '#cbd5e1', lineHeight: 1.5 }}>
                  {insights.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* DETAILED TABLES RIGHT ON THE EXECUTIVE REPORT */}
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>
                  Detected Problems &amp; Why ({findings.length})
                </h3>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Exact branch, medicine, stock comparison, and detection reason for every issue.
                </div>
              </div>
              <button type="button" className="topbar-pill" onClick={() => setReportSection('problems')}>
                Open Full Filter View →
              </button>
            </div>
            {findings.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>No problems detected in this audit scope.</div>
            ) : (
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Problem ID</th>
                      <th>Medicine</th>
                      <th>Branch</th>
                      <th>Category</th>
                      <th>Current</th>
                      <th>Required</th>
                      <th>Severity</th>
                      <th>Why / Supporting Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {findings.map((f) => (
                      <tr key={f.finding_id}>
                        <td style={{ fontFamily: 'monospace', fontSize: '12px', color: '#94a3b8' }}>{f.finding_id}</td>
                        <td style={{ fontWeight: 700, color: '#f8fafc' }}>{f.medicine_name}</td>
                        <td>{f.branch_name}</td>
                        <td style={{ fontSize: '12px', color: '#3b5bff' }}>{f.problem_category.replace(/_/g, ' ')}</td>
                        <td style={{ fontWeight: 700 }}>{Math.round(Number(f.current_stock))}</td>
                        <td>{Math.round(Number(f.required_stock))}</td>
                        <td>
                          <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: f.severity === 'CRITICAL' ? 'rgba(244,63,94,0.2)' : 'rgba(245,158,11,0.18)', color: f.severity === 'CRITICAL' ? '#fda4af' : '#fcd34d' }}>
                            {f.severity}
                          </span>
                        </td>
                        <td style={{ fontSize: '12px', color: '#cbd5e1', maxWidth: '320px' }}>{f.supporting_evidence}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>
                  Recommended Solutions &amp; Reasoning ({recommendations.length})
                </h3>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Full action breakdown showing source branch, destination branch, quantity, and calculation logic.
                </div>
              </div>
              <button type="button" className="topbar-pill" onClick={() => setReportSection('approvals')}>
                Review &amp; Approve ({pendingApprovals.length}) →
              </button>
            </div>
            {recommendations.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>No replenishment recommendations needed.</div>
            ) : (
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Rec ID</th>
                      <th>Medicine</th>
                      <th>Action &amp; Qty</th>
                      <th>Source Branch → Destination Branch</th>
                      <th>Status</th>
                      <th>Calculation &amp; Reasoning</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recommendations.map((r) => {
                      const qty = r.recommendation_type === 'TRANSFER' ? r.proposed_transfer_qty : r.recommended_purchase_qty;
                      return (
                        <tr key={r.recommendation_id}>
                          <td style={{ fontFamily: 'monospace', fontSize: '12px', color: '#94a3b8' }}>{r.recommendation_id}</td>
                          <td style={{ fontWeight: 700, color: '#f8fafc' }}>{r.medicine_name}</td>
                          <td>
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: 'rgba(16,185,129,0.16)', color: '#6ee7b7' }}>
                              {r.recommendation_type} {Number(qty)} units
                            </span>
                          </td>
                          <td style={{ fontSize: '12.5px', color: '#c4b5fd' }}>
                            {r.source_branch_name || 'External Supplier'} → <strong>{r.destination_branch_name}</strong>
                          </td>
                          <td>
                            <span style={{ fontSize: '11px', fontWeight: 700, color: r.approval_status === 'PENDING' ? '#fbbf24' : '#34d399' }}>
                              {r.approval_status}
                            </span>
                          </td>
                          <td style={{ fontSize: '12px', color: '#cbd5e1', maxWidth: '340px' }}>{r.calculation_explanation}</td>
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

      {/* C: DETECTED PROBLEMS TABLE */}
      {reportSection === 'problems' && (
        <Card>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', marginBottom: '14px' }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', top: '50%', insetInlineStart: '11px', transform: 'translateY(-50%)', color: '#64748b' }} />
              <input
                type="text"
                value={findingSearch}
                onChange={(e) => setFindingSearch(e.target.value)}
                placeholder="Search medicine, branch, evidence..."
                className="field-input"
                style={{ paddingInlineStart: '32px', fontSize: '12.5px' }}
              />
            </div>
            <select value={findingCatFilter} onChange={(e) => setFindingCatFilter(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
              <option value="all">All Categories</option>
              <option value="STOCK_SHORTAGE">Stock Shortage</option>
              <option value="SURPLUS_INVENTORY">Surplus Inventory</option>
              <option value="EXPIRATION_RISK">Expiration Risk</option>
              <option value="EXPIRED_STOCK">Expired Stock</option>
              <option value="DATA_INCONSISTENCY">Data Inconsistency</option>
            </select>
            <select value={findingSevFilter} onChange={(e) => setFindingSevFilter(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
              <option value="all">All Severities</option>
              <option value="CRITICAL">Critical</option>
              <option value="WARNING">Warning</option>
              <option value="INFO">Info</option>
            </select>
          </div>

          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Problem ID</th>
                  <th>Medicine</th>
                  <th>Branch</th>
                  <th>Category</th>
                  <th>Current</th>
                  <th>Required</th>
                  <th>Variance</th>
                  <th>Severity</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {filteredFindings.slice(0, 60).map((f) => (
                  <tr key={f.finding_id}>
                    <td style={{ fontFamily: 'monospace', fontSize: '11.5px' }}>{f.finding_id}</td>
                    <td style={{ fontWeight: 700 }}>{f.medicine_name}</td>
                    <td>{f.branch_name}</td>
                    <td style={{ fontSize: '12px' }}>{f.problem_category.replace(/_/g, ' ')}</td>
                    <td>{Math.round(Number(f.current_stock))}</td>
                    <td>{Math.round(Number(f.required_stock))}</td>
                    <td style={{ fontWeight: 700, color: Number(f.variance_qty) < 0 ? '#fb7185' : '#34d399' }}>
                      {Math.round(Number(f.variance_qty)) > 0 ? `+${Math.round(Number(f.variance_qty))}` : Math.round(Number(f.variance_qty))}
                    </td>
                    <td>
                      <span style={{ padding: '3px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: f.severity === 'CRITICAL' ? 'rgba(244,63,94,0.2)' : f.severity === 'WARNING' ? 'rgba(245,158,11,0.18)' : 'rgba(59, 91, 255,0.15)', color: f.severity === 'CRITICAL' ? '#fda4af' : f.severity === 'WARNING' ? '#fcd34d' : '#93a8ff' }}>
                        {f.severity}
                      </span>
                    </td>
                    <td style={{ maxWidth: '240px', fontSize: '12px', color: '#94a3b8' }}>{f.supporting_evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* D: AI RECOMMENDATIONS TABLE */}
      {reportSection === 'recommendations' && (
        <Card>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>AI Recommendations ({recommendations.length})</h3>
          {recommendations.length === 0 ? (
            <div style={{ padding: '22px', textAlign: 'center', color: 'var(--text-muted)' }}>No recommendations generated for this audit.</div>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Rec ID</th>
                    <th>Medicine</th>
                    <th>Source</th>
                    <th>Destination</th>
                    <th>Type</th>
                    <th>Transfer Qty</th>
                    <th>Purchase Qty</th>
                    <th>Calculation Explanation</th>
                    <th>Validation</th>
                    <th>Priority</th>
                  </tr>
                </thead>
                <tbody>
                  {recommendations.map((r) => (
                    <tr key={r.recommendation_id}>
                      <td style={{ fontFamily: 'monospace', fontSize: '11.5px' }}>{r.recommendation_id}</td>
                      <td style={{ fontWeight: 700 }}>{r.medicine_name}</td>
                      <td>{r.source_branch_name || 'External Supplier'}</td>
                      <td>{r.destination_branch_name}</td>
                      <td style={{ fontWeight: 700, color: r.recommendation_type === 'TRANSFER' ? '#3b5bff' : '#a78bfa' }}>{r.recommendation_type}</td>
                      <td>{Number(r.proposed_transfer_qty || 0)}</td>
                      <td>{Number(r.recommended_purchase_qty || 0)}</td>
                      <td style={{ maxWidth: '260px', fontSize: '12px', color: '#cbd5e1' }}>{r.calculation_explanation}</td>
                      <td style={{ fontWeight: 700, color: r.validation_status === 'VALIDATED' ? '#6ee7b7' : '#fda4af' }}>{r.validation_status}</td>
                      <td>{r.priority}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* E: VALIDATION RESULTS */}
      {reportSection === 'validation' && (
        <Card>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Validation Agent Analytical Review</h3>
          {validations.length === 0 ? (
            <div style={{ padding: '22px', textAlign: 'center', color: 'var(--text-muted)' }}>No validation records for this audit.</div>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Recommendation ID</th>
                    <th>Status</th>
                    <th>Recalculated Qty</th>
                    <th>Source Stock OK</th>
                    <th>Safety Stock OK</th>
                    <th>Expiry OK</th>
                    <th>Rejection Reason / Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {validations.map((v, i) => (
                    <tr key={v.validation_id || i}>
                      <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{v.recommendation_id}</td>
                      <td style={{ fontWeight: 700, color: v.is_valid ? '#6ee7b7' : '#fda4af' }}>{v.validation_status}</td>
                      <td>{Number(v.recalculated_qty || 0)}</td>
                      <td>{v.source_stock_verified ? 'Yes' : 'No'}</td>
                      <td>{v.safety_stock_verified ? 'Yes' : 'No'}</td>
                      <td>{v.expiry_verified ? 'Yes' : 'No'}</td>
                      <td style={{ fontSize: '12px', color: '#94a3b8' }}>{v.rejection_reason || 'All safety & expiry checks passed'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* 7: PENDING HUMAN APPROVALS */}
      {reportSection === 'approvals' && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Pending Recommendations (Human Review Queue)</h3>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
                Backend revalidates live stock &amp; permissions immediately before executing any approved transfer or purchase.
              </div>
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700, color: '#6ee7b7' }}>
              <Lock size={13} /> Human Approval Required
            </span>
          </div>

          {banner && (
            <div style={{ marginBottom: '12px', padding: '10px 14px', borderRadius: '10px', background: 'rgba(16,185,129,0.14)', border: '1px solid rgba(16,185,129,0.35)', color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>
              {banner}
            </div>
          )}
          {error && (
            <div style={{ marginBottom: '12px', padding: '10px 14px', borderRadius: '10px', background: 'rgba(244,63,94,0.14)', border: '1px solid rgba(244,63,94,0.35)', color: '#fecdd3', fontSize: '13px', fontWeight: 600 }}>
              {error}
            </div>
          )}

          {recommendations.length === 0 ? (
            <div style={{ padding: '22px', textAlign: 'center', color: 'var(--text-muted)' }}>No recommendations to review.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {recommendations.map((rec) => {
                const qty = rec.recommendation_type === 'TRANSFER' ? rec.proposed_transfer_qty : rec.recommended_purchase_qty;
                const isPending = rec.approval_status === 'PENDING' && rec.validation_status === 'VALIDATED';
                return (
                  <div
                    key={rec.recommendation_id}
                    style={{
                      padding: '14px 16px',
                      borderRadius: '14px',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(148,163,184,0.16)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '12px',
                    }}
                  >
                    <div style={{ maxWidth: '640px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '14.5px', color: '#f8fafc' }}>{rec.medicine_name}</strong>
                        <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: 'rgba(59, 91, 255,0.15)', color: '#93a8ff' }}>
                          {rec.recommendation_type} ({Number(qty)} units)
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: rec.approval_status === 'EXECUTED' ? 'rgba(16,185,129,0.18)' : rec.approval_status === 'PENDING' ? 'rgba(245,158,11,0.18)' : 'rgba(244,63,94,0.18)', color: rec.approval_status === 'EXECUTED' ? '#6ee7b7' : rec.approval_status === 'PENDING' ? '#fcd34d' : '#fda4af' }}>
                          {rec.approval_status}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                        {rec.source_branch_name || 'Supplier'} → {rec.destination_branch_name} • {rec.calculation_explanation}
                      </div>
                    </div>

                    {isPending && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <Button variant="success" style={{ fontSize: '12px' }} onClick={() => setReviewModal({ rec, decision: 'APPROVED' })}>
                          <Check size={14} /> Approve &amp; Execute
                        </Button>
                        <Button variant="danger" style={{ fontSize: '12px' }} onClick={() => setReviewModal({ rec, decision: 'REJECTED' })}>
                          <XCircle size={14} /> Reject
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* 8: AUDIT HISTORY */}
      {reportSection === 'history' && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Audit History</h3>
            <div style={{ display: 'flex', gap: '8px' }}>
              <select value={historyScopeFilter} onChange={(e) => setHistoryScopeFilter(e.target.value)} className="field-input" style={{ fontSize: '12.5px', width: 'auto' }}>
                <option value="all">All Scopes</option>
                {AUDIT_SCOPES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
              <Button variant="secondary" style={{ fontSize: '12px' }} onClick={() => loadHistory(false)}>
                <RefreshCw size={13} /> Refresh
              </Button>
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div style={{ padding: '22px', textAlign: 'center', color: 'var(--text-muted)' }}>No previous audits found. Click &ldquo;Run Full AI Audit&rdquo; to create your first audit.</div>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Audit ID</th>
                    <th>Scope</th>
                    <th>Branches</th>
                    <th>Findings</th>
                    <th>Validated / Rejected</th>
                    <th>Status</th>
                    <th>Started</th>
                    <th>Open</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((h) => (
                    <tr key={h.audit_id}>
                      <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{h.audit_id}</td>
                      <td>{h.audit_scope}</td>
                      <td>{h.selected_branches_label}</td>
                      <td>{h.total_findings}</td>
                      <td>
                        <span style={{ color: '#6ee7b7' }}>{h.validated_count}</span> / <span style={{ color: '#fda4af' }}>{h.rejected_count}</span>
                      </td>
                      <td>{h.status}</td>
                      <td style={{ fontSize: '11.5px', color: '#94a3b8' }}>{fmtDate(h.started_at)}</td>
                      <td>
                        <Button
                          variant={activeAuditId === h.audit_id ? 'primary' : 'secondary'}
                          style={{ padding: '4px 10px', fontSize: '11.5px' }}
                          onClick={() => openHistoryReportModal(h.audit_id)}
                        >
                          View Report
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

      {/* HISTORY VIEW REPORT POP-UP MODAL */}
      {historyReportModal && (() => {
        const modalReport = historyReportModal.data?.report;
        const modalSummary = parseJsonSafe(modalReport?.summary_json, {});
        const modalInsights = Array.isArray(modalSummary.insights) ? modalSummary.insights : [];
        const modalFindings = historyReportModal.data?.findings || [];
        const modalRecs = historyReportModal.data?.recommendations || [];
        return (
          <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(2, 6, 23, 0.8)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
              zIndex: 120,
            }}
            onClick={() => setHistoryReportModal(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: '960px',
                maxHeight: '88vh',
                overflowY: 'auto',
                borderRadius: '20px',
                background: 'linear-gradient(145deg, #1f1f23, rgba(9, 14, 28, 0.99))',
                border: '1px solid rgba(59, 91, 255, 0.35)',
                padding: '24px',
                boxShadow: '0 24px 64px rgba(0, 0, 0, 0.85)',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#3b5bff', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    AI Audit Report Details
                  </div>
                  <h3 style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 800, color: '#f8fafc', fontFamily: 'monospace' }}>
                    {historyReportModal.auditId}
                    {modalReport && (
                      <span style={{ fontFamily: 'inherit', fontSize: '12px', fontWeight: 600, color: '#94a3b8', marginInlineStart: '10px' }}>
                        {modalReport.audit_scope} • {modalReport.selected_branches_label} • {fmtDate(modalReport.snapshot_at)}
                      </span>
                    )}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryReportModal(null)}
                  style={{ background: 'rgba(148,163,184,0.12)', border: '1px solid rgba(148,163,184,0.22)', borderRadius: '999px', width: '32px', height: '32px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#cbd5e1', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              {historyReportModal.loading && (
                <div style={{ padding: '28px', textAlign: 'center', color: '#94a3b8', fontSize: '13.5px' }}>
                  Loading audit report details...
                </div>
              )}

              {historyReportModal.error && (
                <div style={{ padding: '14px', borderRadius: '12px', background: 'rgba(244,63,94,0.12)', border: '1px solid rgba(244,63,94,0.35)', color: '#fda4af', fontSize: '13px' }}>
                  {historyReportModal.error}
                </div>
              )}

              {!historyReportModal.loading && !historyReportModal.error && modalReport && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px' }}>
                    {[
                      { label: 'Branches Analyzed', val: modalReport.branches_analyzed, color: '#3b5bff' },
                      { label: 'Medicines Analyzed', val: modalReport.medicines_analyzed, color: '#a78bfa' },
                      { label: 'Detected Issues', val: modalReport.total_findings, color: '#fbbf24' },
                      { label: 'Validated Recs', val: modalReport.validated_count, color: '#10b981' },
                      { label: 'Rejected Recs', val: modalReport.rejected_count, color: '#f43f5e' },
                    ].map((k) => (
                      <div key={k.label} style={{ padding: '11px 13px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.14)' }}>
                        <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>{k.label}</div>
                        <div style={{ fontSize: '20px', fontWeight: 800, color: k.color, marginTop: '3px' }}>{k.val}</div>
                      </div>
                    ))}
                  </div>

                  {modalInsights.length > 0 && (
                    <div style={{ padding: '12px 14px', borderRadius: '12px', background: 'rgba(59, 91, 255,0.06)', border: '1px solid rgba(59, 91, 255,0.2)' }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#93a8ff', marginBottom: '6px' }}>Audit Insights</div>
                      <ul style={{ margin: 0, paddingInlineStart: '18px', fontSize: '12.5px', color: '#cbd5e1', lineHeight: 1.5 }}>
                        {modalInsights.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc', marginBottom: '8px' }}>
                      Detected Problems ({modalFindings.length})
                    </div>
                    {modalFindings.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: '#94a3b8' }}>No problems detected in this audit.</div>
                    ) : (
                      <div className="table-scroll" style={{ maxHeight: '220px', overflowY: 'auto' }}>
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>ID</th>
                              <th>Medicine</th>
                              <th>Branch</th>
                              <th>Category</th>
                              <th>Current / Req</th>
                              <th>Severity</th>
                              <th>Evidence</th>
                            </tr>
                          </thead>
                          <tbody>
                            {modalFindings.map((f) => (
                              <tr key={f.finding_id}>
                                <td style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#94a3b8' }}>{f.finding_id}</td>
                                <td style={{ fontWeight: 600, color: '#f8fafc' }}>{f.medicine_name}</td>
                                <td>{f.branch_name}</td>
                                <td style={{ fontSize: '11.5px', color: '#3b5bff' }}>{f.problem_category.replace(/_/g, ' ')}</td>
                                <td>{Math.round(Number(f.current_stock))} / {Math.round(Number(f.required_stock))}</td>
                                <td>
                                  <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: f.severity === 'CRITICAL' ? 'rgba(244,63,94,0.2)' : 'rgba(245,158,11,0.18)', color: f.severity === 'CRITICAL' ? '#fda4af' : '#fcd34d' }}>
                                    {f.severity}
                                  </span>
                                </td>
                                <td style={{ fontSize: '12px', color: '#cbd5e1' }}>{f.supporting_evidence}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc', marginBottom: '8px' }}>
                      Recommended Solutions ({modalRecs.length})
                    </div>
                    {modalRecs.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: '#94a3b8' }}>No recommendations generated in this audit.</div>
                    ) : (
                      <div className="table-scroll" style={{ maxHeight: '220px', overflowY: 'auto' }}>
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>Rec ID</th>
                              <th>Medicine</th>
                              <th>Action &amp; Qty</th>
                              <th>Route</th>
                              <th>Status</th>
                              <th>Reasoning</th>
                            </tr>
                          </thead>
                          <tbody>
                            {modalRecs.map((r) => {
                              const qty = r.recommendation_type === 'TRANSFER' ? r.proposed_transfer_qty : r.recommended_purchase_qty;
                              return (
                                <tr key={r.recommendation_id}>
                                  <td style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#94a3b8' }}>{r.recommendation_id}</td>
                                  <td style={{ fontWeight: 600, color: '#f8fafc' }}>{r.medicine_name}</td>
                                  <td>
                                    <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: 'rgba(16,185,129,0.16)', color: '#6ee7b7' }}>
                                      {r.recommendation_type} {Number(qty)}
                                    </span>
                                  </td>
                                  <td style={{ fontSize: '12px', color: '#c4b5fd' }}>
                                    {r.source_branch_name || 'External Supplier'} → {r.destination_branch_name}
                                  </td>
                                  <td style={{ fontSize: '11.5px', fontWeight: 700, color: r.approval_status === 'PENDING' ? '#fbbf24' : '#34d399' }}>
                                    {r.approval_status}
                                  </td>
                                  <td style={{ fontSize: '12px', color: '#cbd5e1' }}>{r.calculation_explanation}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
                {modalReport && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setActiveAuditId(modalReport.audit_id);
                      setHistoryReportModal(null);
                      setReportSection('summary');
                    }}
                  >
                    Open in Full Workspace
                  </Button>
                )}
                <Button onClick={() => setHistoryReportModal(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
          </ModalPortal>
        );
      })()}

      {/* LAUNCH CONFIRMATION MODAL */}
      {showLaunchModal && (
        <ModalPortal>
        <div
          role="dialog"
          aria-modal="true"
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 120 }}
          onClick={() => !starting && setShowLaunchModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '520px', borderRadius: '20px', background: 'linear-gradient(145deg, #1f1f23, rgba(9, 14, 28, 0.99))', border: '1px solid rgba(59, 91, 255,0.3)', padding: '24px', boxShadow: '0 24px 60px rgba(0,0,0,0.8)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#f8fafc' }}>Run Full AI Inventory Audit</h3>
              <button type="button" onClick={() => !starting && setShowLaunchModal(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: 0, lineHeight: 1.5 }}>
              Executes Monitoring, Decision, and Validation Agents sequentially in <strong>read-only mode</strong>. No inventory records will be modified.
            </p>

            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#cbd5e1', marginBottom: '6px' }}>Audit Scope</label>
              <select value={selectedScope} onChange={(e) => setSelectedScope(e.target.value)} className="field-input">
                {AUDIT_SCOPES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#cbd5e1', marginBottom: '6px' }}>Target Branches</label>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                <Button type="button" variant={branchMode === 'all' ? 'primary' : 'secondary'} style={{ fontSize: '12px' }} onClick={() => setBranchMode('all')}>
                  All Branches (Default)
                </Button>
                <Button type="button" variant={branchMode === 'select' ? 'primary' : 'secondary'} style={{ fontSize: '12px' }} onClick={() => setBranchMode('select')}>
                  Select Specific Branches
                </Button>
              </div>
              {branchMode === 'select' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '10px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.16)' }}>
                  {branches.map((b) => {
                    const checked = selectedBranchIds.includes(String(b.id));
                    return (
                      <label key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer', color: '#e2e8f0' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const idStr = String(b.id);
                            setSelectedBranchIds((prev) => (e.target.checked ? [...prev, idStr] : prev.filter((x) => x !== idStr)));
                          }}
                        />
                        {b.name}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <Button variant="secondary" disabled={starting} onClick={() => setShowLaunchModal(false)}>Cancel</Button>
              <Button disabled={starting || (branchMode === 'select' && selectedBranchIds.length === 0)} onClick={handleStartAudit}>
                <CheckCircle2 size={15} /> {starting ? 'Starting Audit...' : 'Confirm & Start Audit'}
              </Button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* HUMAN APPROVAL / REJECTION NOTE MODAL */}
      {reviewModal && (
        <ModalPortal>
        <div
          role="dialog"
          aria-modal="true"
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 125 }}
          onClick={() => !reviewBusy && setReviewModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: '100%', maxWidth: '460px', borderRadius: '20px', background: '#0f172a', border: '1px solid rgba(148,163,184,0.22)', padding: '22px' }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '16.5px', fontWeight: 800 }}>
              {reviewModal.decision === 'APPROVED' ? 'Confirm Approval & Backend Execution' : 'Reject AI Recommendation'}
            </h3>
            <p style={{ fontSize: '12.5px', color: '#94a3b8', margin: '0 0 12px' }}>
              {reviewModal.rec.medicine_name} — {reviewModal.rec.recommendation_type} ({reviewModal.rec.destination_branch_name})
            </p>
            <textarea
              rows={3}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Optional approval or rejection note..."
              className="field-input"
              style={{ marginBottom: '14px', width: '100%' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <Button variant="secondary" disabled={reviewBusy} onClick={() => setReviewModal(null)}>Cancel</Button>
              <Button
                variant={reviewModal.decision === 'APPROVED' ? 'success' : 'danger'}
                disabled={reviewBusy}
                onClick={handleReviewSubmit}
              >
                {reviewBusy ? 'Processing...' : reviewModal.decision === 'APPROVED' ? 'Revalidate & Execute' : 'Confirm Reject'}
              </Button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
