import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  MailOpen,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { decideRecommendation, getBranches } from '../services/pharmacyApi';
import {
  getAiAlertDetails,
  getAiAlerts,
  getAiAlertStatistics,
  updateAiAlertStatus,
} from '../services/agentMonitoringApi';
import { Button, Card, ModalPortal } from './ui';
import { usePreferences } from '../services/preferences';

const SEV_COLORS = {
  Critical: { bg: 'rgba(244,63,94,0.2)', color: '#fda4af' },
  High: { bg: 'rgba(249,115,22,0.2)', color: '#fdba74' },
  Medium: { bg: 'rgba(245,158,11,0.18)', color: '#fcd34d' },
  Low: { bg: 'rgba(59, 91, 255,0.15)', color: '#93a8ff' },
  Informational: { bg: 'rgba(148,163,184,0.16)', color: '#cbd5e1' },
};

const CATEGORIES = [
  'STOCK_SHORTAGE',
  'SURPLUS_INVENTORY',
  'EXPIRATION_RISK',
  'TRANSFER_OPPORTUNITY',
  'PURCHASE_REQUIRED',
  'DATA_INCONSISTENCY',
  'UNUSUAL_CONSUMPTION',
  'AGENT_EXECUTION_FAILURE',
];

function fmtTime(val) {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return String(val);
  }
}

export default function AiAlertsPanel({ onAlertChanged, initialSeverity = '', initialKey = 0 }) {
  const { tr } = usePreferences();
  const [branches, setBranches] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [stats, setStats] = useState({ total_open: 0, critical: 0, unread: 0, resolved: 0 });
  const [loading, setLoading] = useState(true);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  // Rich Modal State
  const [selectedAlertId, setSelectedAlertId] = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [alertDetail, setAlertDetail] = useState(null);
  const [showCalcDetails, setShowCalcDetails] = useState(true);

  const [branchId, setBranchId] = useState('');
  const [severity, setSeverity] = useState(initialSeverity);
  const [prevInitSeverity, setPrevInitSeverity] = useState({ initialSeverity, initialKey });
  if (prevInitSeverity.initialSeverity !== initialSeverity || prevInitSeverity.initialKey !== initialKey) {
    setPrevInitSeverity({ initialSeverity, initialKey });
    setSeverity(initialSeverity);
  }
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [aRes, sRes] = await Promise.all([
        getAiAlerts({ branchId, severity, category, status, q }),
        getAiAlertStatistics(),
      ]);
      setAlerts(Array.isArray(aRes) ? aRes : []);
      if (sRes) setStats(sRes);
    } catch (err) {
      setError(err.message || 'Failed to load AI Alerts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    getBranches().then((r) => setBranches(r.items || [])).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      getAiAlerts({ branchId, severity, category, status, q }),
      getAiAlertStatistics(),
    ])
      .then(([aRes, sRes]) => {
        if (!active) return;
        setError('');
        setAlerts(Array.isArray(aRes) ? aRes : []);
        if (sRes) setStats(sRes);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load AI Alerts');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId, severity, category, status]);

  const handleOpenAlert = async (alert) => {
    setSelectedAlertId(alert.alert_id);
    setAlertDetail(alert);
    setModalLoading(true);
    setModalError('');
    try {
      const full = await getAiAlertDetails(alert.alert_id);
      setAlertDetail(full);
      if (!alert.is_read) {
        await updateAiAlertStatus(alert.alert_id, { is_read: true }).catch(() => {});
        load();
        onAlertChanged?.();
      }
    } catch (err) {
      setModalError(err.message || 'Failed to load full alert analysis');
    } finally {
      setModalLoading(false);
    }
  };

  const handleStatusChange = async (alertId, nextStatus) => {
    setUpdatingStatus(true);
    setModalError('');
    try {
      const updated = await updateAiAlertStatus(alertId, { status: nextStatus, is_read: true });
      setAlerts((prev) => prev.map((a) => (a.alert_id === alertId ? { ...a, ...updated } : a)));
      setSelectedAlertId(null);
      setAlertDetail(null);
      setBanner(`Alert ${alertId} updated to ${nextStatus} (No inventory modified).`);
      await load();
      onAlertChanged?.();
    } catch (err) {
      setModalError(err.message || 'Failed to update alert status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleRecAction = async (rec, action) => {
    setUpdatingStatus(true);
    setModalError('');
    try {
      await decideRecommendation(rec.recommendation_id, action === 'approve' ? 'approved' : 'rejected', 'Admin');
      setBanner(
        action === 'approve'
          ? `Recommendation #${rec.recommendation_id} approved & executed by Backend.`
          : `Recommendation #${rec.recommendation_id} rejected.`,
      );
      const refreshed = await getAiAlertDetails(selectedAlertId);
      setAlertDetail(refreshed);
      await load();
      onAlertChanged?.();
    } catch (err) {
      setModalError(err.message || 'Failed to process recommendation');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const inv = alertDetail?.inventory_analysis || null;
  const dist = inv?.distribution || null;
  const crossBranches = alertDetail?.cross_branch_comparison || [];
  const rec = alertDetail?.recommendation || null;
  const timeline = alertDetail?.agents_timeline || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Counters */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
        {[
          { label: tr('Total Open Alerts', 'إجمالي التنبيهات المفتوحة'), val: stats.total_open, color: '#3b5bff' },
          { label: tr('Critical Alerts', 'تنبيهات حرجة'), val: stats.critical, color: '#f43f5e' },
          { label: tr('Unread Alerts', 'تنبيهات غير مقروءة'), val: stats.unread, color: '#fbbf24' },
          { label: tr('Resolved Alerts', 'تنبيهات تم حلها'), val: stats.resolved, color: '#10b981' },
        ].map((c) => (
          <Card key={c.label} style={{ padding: '15px' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>{c.label}</div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: c.color, marginTop: '4px' }}>{c.val}</div>
          </Card>
        ))}
      </div>

      {/* Filters & Table */}
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={17} color="#fbbf24" /> {tr('AI Alerts Center', 'مركز تنبيهات الذكاء الاصطناعي')} ({alerts.length})
          </h3>
          <Button variant="secondary" style={{ fontSize: '12px' }} onClick={load} disabled={loading}>
            <RefreshCw size={13} /> {tr('Refresh Alerts', 'تحديث التنبيهات')}
          </Button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px', marginBottom: '14px' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', top: '50%', insetInlineStart: '11px', transform: 'translateY(-50%)', color: '#64748b' }} />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder={tr('Search medicine...', 'ابحث عن دواء...')}
              className="field-input"
              style={{ paddingInlineStart: '32px', fontSize: '12.5px' }}
            />
          </div>
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
            <option value="">{tr('All Branches', 'كل الفروع')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
            <option value="">{tr('All Severities', 'كل المستويات')}</option>
            {Object.keys(SEV_COLORS).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
            <option value="">{tr('All Categories', 'كل التصنيفات')}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="field-input" style={{ fontSize: '12.5px' }}>
            <option value="active">{tr('Active (Open & Under Review)', 'النشطة (مفتوح وقيد المراجعة)')}</option>
            <option value="">{tr('All Statuses', 'كل الحالات')}</option>
            {['Open', 'Under Review', 'Resolved', 'Dismissed'].map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>

        {banner && (
          <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'rgba(16,185,129,0.14)', border: '1px solid rgba(16,185,129,0.35)', color: '#6ee7b7', fontSize: '13px', fontWeight: 600, marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{banner}</span>
            <button type="button" onClick={() => setBanner('')} style={{ background: 'none', border: 'none', color: '#6ee7b7', cursor: 'pointer' }}><X size={14} /></button>
          </div>
        )}
        {error && <div style={{ color: '#fda4af', fontSize: '13px', marginBottom: '10px' }}>{error}</div>}

        {loading ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>{tr('Loading AI Alerts...', 'جاري تحميل تنبيهات الذكاء الاصطناعي...')}</div>
        ) : alerts.length === 0 ? (
          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>{tr('No alerts match your current filters.', 'لا توجد تنبيهات مطابقة للفلاتر الحالية.')}</div>
        ) : (
          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>{tr('Alert ID', 'معرّف التنبيه')}</th>
                  <th>{tr('Medicine', 'الدواء')}</th>
                  <th>{tr('Branch', 'الفرع')}</th>
                  <th>{tr('Category', 'التصنيف')}</th>
                  <th>{tr('Detected / Expected', 'المكتشف / المتوقع')}</th>
                  <th>{tr('Severity', 'الأهمية')}</th>
                  <th>{tr('Status', 'الحالة')}</th>
                  <th>{tr('Inspect', 'فحص')}</th>
                </tr>
              </thead>
              <tbody>
                {alerts.slice(0, 60).map((a) => {
                  const sev = SEV_COLORS[a.severity] || SEV_COLORS.Medium;
                  return (
                    <tr key={a.alert_id} style={{ opacity: a.is_read ? 0.88 : 1, fontWeight: a.is_read ? 400 : 600 }}>
                      <td style={{ fontFamily: 'monospace', fontSize: '11.5px' }}>
                        {!a.is_read && <span style={{ display: 'inline-block', width: '7px', height: '7px', borderRadius: '50%', background: '#3b5bff', marginInlineEnd: '6px' }} />}
                        {a.alert_id}
                      </td>
                      <td style={{ fontWeight: 700 }}>{a.medicine_name || `Medicine #${a.medicine_id}`}</td>
                      <td>{a.branch_name || `Branch #${a.branch_id}`}</td>
                      <td style={{ fontSize: '12px' }}>{a.category.replace(/_/g, ' ')}</td>
                      <td>
                        {Number(a.detected_qty)} / {a.expected_qty != null ? Number(a.expected_qty) : tr('Insufficient Data', 'بيانات غير كافية')}
                      </td>
                      <td>
                        <span style={{ padding: '3px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: sev.bg, color: sev.color }}>
                          {a.severity}
                        </span>
                      </td>
                      <td>{a.status}</td>
                      <td>
                        <Button variant="secondary" style={{ padding: '4px 10px', fontSize: '11.5px' }} onClick={() => handleOpenAlert(a)}>
                          <Eye size={13} /> {tr('Details', 'التفاصيل')}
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

      {/* COMPREHENSIVE INTELLIGENT ALERT DETAILS MODAL */}
      {selectedAlertId && alertDetail && (
        <ModalPortal>
        <div
          role="dialog"
          aria-modal="true"
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '18px', zIndex: 110 }}
          onClick={() => !updatingStatus && setSelectedAlertId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '940px',
              maxHeight: '90vh',
              overflowY: 'auto',
              borderRadius: '22px',
              background: 'linear-gradient(145deg, #1f1f23, rgba(7, 11, 22, 0.99))',
              border: '1px solid rgba(148,163,184,0.22)',
              boxShadow: '0 28px 70px rgba(0,0,0,0.85)',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
            }}
          >
            {/* 1. PROBLEM OVERVIEW */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', borderBottom: '1px solid rgba(148,163,184,0.14)', paddingBottom: '14px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 800, color: '#f8fafc' }}>
                    {alertDetail.medicine_name} (ID #{alertDetail.medicine_id})
                  </h2>
                  <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: (SEV_COLORS[alertDetail.severity] || SEV_COLORS.Medium).bg, color: (SEV_COLORS[alertDetail.severity] || SEV_COLORS.Medium).color }}>
                    {alertDetail.severity}
                  </span>
                  <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: 'rgba(59, 91, 255,0.15)', color: '#93a8ff' }}>
                    Alert: {alertDetail.status}
                  </span>
                  {alertDetail.lifecycle_stage && (
                    <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: 'rgba(167,139,250,0.18)', color: '#c4b5fd' }}>
                      Stage: {alertDetail.lifecycle_stage}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '6px' }}>
                  {alertDetail.alert_id} • {alertDetail.category?.replace(/_/g, ' ')} • {alertDetail.branch_name} • Detected {fmtTime(alertDetail.detected_at)} by {alertDetail.detecting_agent}
                </div>
                <p style={{ margin: '10px 0 0', padding: '10px 13px', borderRadius: '11px', background: 'rgba(59, 91, 255,0.08)', border: '1px solid rgba(59, 91, 255,0.2)', color: '#e2e8f0', fontSize: '13px', lineHeight: 1.5 }}>
                  {alertDetail.description}
                </p>
              </div>
              <button type="button" disabled={updatingStatus} onClick={() => setSelectedAlertId(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            {modalError && (
              <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'rgba(244,63,94,0.16)', border: '1px solid rgba(244,63,94,0.35)', color: '#fecdd3', fontSize: '12.5px', fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            {modalLoading && !inv ? (
              <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>Loading live MySQL inventory &amp; cross-branch analysis...</div>
            ) : (
              <>
                {/* 2. INVENTORY ANALYSIS + VISUAL DISTRIBUTION */}
                {inv && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <Package size={15} color="#3b5bff" /> Inventory Analysis — {alertDetail.branch_name}
                    </h4>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '9px' }}>
                      {[
                        { label: 'Available Stock', val: `${inv.current_available_stock} ${alertDetail.unit || ''}`, color: '#f8fafc' },
                        { label: 'Reserved Stock', val: inv.reserved_stock, color: '#94a3b8' },
                        { label: 'Avg Daily Demand', val: inv.avg_daily_demand !== null ? `${inv.avg_daily_demand}/day` : 'Insufficient Data', color: inv.avg_daily_demand !== null ? '#a78bfa' : '#fbbf24' },
                        { label: 'Forecast (14d)', val: inv.forecasted_demand_14d !== null ? inv.forecasted_demand_14d : 'Insufficient Data', color: inv.forecasted_demand_14d !== null ? '#3b5bff' : '#fbbf24' },
                        { label: 'Safety Stock', val: inv.safety_stock !== null ? inv.safety_stock : 'Insufficient Data', color: '#3b5bff' },
                        { label: 'Target Stock', val: inv.target_stock !== null ? inv.target_stock : 'Insufficient Data', color: '#6ee7b7' },
                        {
                          label: 'Surplus / Shortage',
                          val:
                            inv.surplus_or_shortage !== null
                              ? inv.surplus_or_shortage > 0
                                ? `+${inv.surplus_or_shortage} Surplus`
                                : `${inv.surplus_or_shortage} Shortage`
                              : 'Insufficient Data',
                          color:
                            inv.surplus_or_shortage === null
                              ? '#fbbf24'
                              : inv.surplus_or_shortage < 0
                                ? '#fb7185'
                                : '#34d399',
                        },
                      ].map((m) => (
                        <div key={m.label} style={{ padding: '10px 11px', borderRadius: '11px', background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(148,163,184,0.12)' }}>
                          <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600 }}>{m.label}</div>
                          <div style={{ fontSize: '14.5px', fontWeight: 800, color: m.color, marginTop: '3px' }}>{m.val}</div>
                        </div>
                      ))}
                    </div>

                    {/* Visual Stock Distribution Chart */}
                    {dist && (() => {
                      const totalDist = Math.max(1, dist.must_remain_in_branch + dist.transferable_surplus + dist.unavailable_or_reserved);
                      const remainPct = Math.round((dist.must_remain_in_branch / totalDist) * 100);
                      const surplusPct = Math.round((dist.transferable_surplus / totalDist) * 100);
                      const unavailPct = Math.max(0, 100 - remainPct - surplusPct);
                      return (
                        <div style={{ padding: '12px 14px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.12)' }}>
                          <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#cbd5e1', marginBottom: '8px' }}>
                            Branch Stock Distribution Breakdown
                          </div>
                          <div style={{ display: 'flex', height: '12px', borderRadius: '999px', overflow: 'hidden', background: '#1f1f23', marginBottom: '8px' }}>
                            {remainPct > 0 && <div style={{ width: `${remainPct}%`, background: '#3b5bff' }} title={`Must Remain: ${dist.must_remain_in_branch}`} />}
                            {surplusPct > 0 && <div style={{ width: `${surplusPct}%`, background: '#10b981' }} title={`Transferable Surplus: ${dist.transferable_surplus}`} />}
                            {unavailPct > 0 && <div style={{ width: `${unavailPct}%`, background: '#f43f5e' }} title={`Reserved / Expired: ${dist.unavailable_or_reserved}`} />}
                          </div>
                          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '11.5px', color: '#94a3b8' }}>
                            <span><strong style={{ color: '#3b5bff' }}>■</strong> Must Remain (Safety): {dist.must_remain_in_branch}</span>
                            <span><strong style={{ color: '#10b981' }}>■</strong> Transferable Surplus: {dist.transferable_surplus}</span>
                            <span><strong style={{ color: '#f43f5e' }}>■</strong> Unavailable / Reserved: {dist.unavailable_or_reserved}</span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Batch Expiration Table */}
                    {inv.batches?.length > 0 && (
                      <div className="table-scroll">
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>Batch #</th>
                              <th>Qty</th>
                              <th>Reserved</th>
                              <th>Expiry Date</th>
                              <th>Condition</th>
                            </tr>
                          </thead>
                          <tbody>
                            {inv.batches.map((b) => (
                              <tr key={b.batch_id}>
                                <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{b.batch_number}</td>
                                <td style={{ fontWeight: 700 }}>{b.quantity}</td>
                                <td>{b.reserved_quantity}</td>
                                <td>{b.expiry_date || '—'}</td>
                                <td style={{ fontWeight: 700, color: b.is_expired ? '#fda4af' : b.is_near_expiry ? '#fcd34d' : '#6ee7b7' }}>
                                  {b.is_expired ? 'Expired (Blocked)' : b.is_near_expiry ? 'Expiring <= 30d' : 'Valid'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. CROSS-BRANCH ANALYSIS */}
                {crossBranches.length > 0 && (
                  <div>
                    <h4 style={{ margin: '0 0 8px', fontSize: '14px', fontWeight: 800, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <Building2 size={15} color="#a78bfa" /> Cross-Branch Stock Comparison
                    </h4>
                    <div className="table-scroll">
                      <table className="clean-table">
                        <thead>
                          <tr>
                            <th>Branch</th>
                            <th>Current Stock</th>
                            <th>Required</th>
                            <th>Avg Demand</th>
                            <th>Surplus / Shortage</th>
                            <th>Nearest Expiry</th>
                            <th>Role</th>
                          </tr>
                        </thead>
                        <tbody>
                          {crossBranches.map((cb) => (
                            <tr
                              key={cb.branch_id}
                              style={{
                                background: cb.is_alert_branch
                                  ? 'rgba(244,63,94,0.08)'
                                  : cb.role_tag === 'Potential Source'
                                    ? 'rgba(16,185,129,0.07)'
                                    : undefined,
                              }}
                            >
                              <td style={{ fontWeight: 700 }}>
                                {cb.branch_name} {cb.is_alert_branch && <span style={{ fontSize: '10px', color: '#fda4af' }}>(Alert Branch)</span>}
                              </td>
                              <td style={{ fontWeight: 700 }}>{cb.current_stock}</td>
                              <td>{cb.required_stock !== null ? cb.required_stock : 'Insufficient Data'}</td>
                              <td>{cb.avg_daily_demand !== null ? `${cb.avg_daily_demand}/d` : 'Insufficient Data'}</td>
                              <td style={{ fontWeight: 700, color: cb.surplus_or_shortage === null ? '#fbbf24' : cb.surplus_or_shortage < 0 ? '#fb7185' : '#34d399' }}>
                                {cb.surplus_or_shortage === null ? 'Insufficient Data' : cb.surplus_or_shortage > 0 ? `+${cb.surplus_or_shortage}` : cb.surplus_or_shortage}
                              </td>
                              <td style={{ fontSize: '12px' }}>{cb.nearest_expiry || '—'}</td>
                              <td style={{ fontSize: '11.5px', fontWeight: 700, color: cb.role_tag === 'Potential Source' ? '#6ee7b7' : cb.role_tag === 'Destination (Need)' ? '#fda4af' : '#94a3b8' }}>
                                {cb.role_tag}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 4. AI RECOMMENDATION */}
                <div style={{ padding: '14px 16px', borderRadius: '14px', background: 'rgba(59, 91, 255, 0.09)', border: '1px solid rgba(59, 91, 255, 0.25)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#ddd6fe', display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <Bot size={15} color="#a78bfa" /> Decision Agent Recommendation
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowCalcDetails((v) => !v)}
                      style={{ background: 'none', border: 'none', color: '#c4b5fd', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      {showCalcDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Calculation Details
                    </button>
                  </div>

                  {rec ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13.5px', fontWeight: 700, color: '#f8fafc', marginBottom: '6px' }}>
                        <span>#{rec.recommendation_id}</span>
                        <span>• {String(rec.recommendation_type).toUpperCase()} {rec.recommended_quantity} units</span>
                        <span>({rec.source_branch_name} <ArrowRight size={13} style={{ verticalAlign: 'middle' }} /> {rec.destination_branch_name})</span>
                        <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '11px', background: 'rgba(59, 91, 255,0.18)', color: '#93a8ff' }}>
                          {rec.validation_status}
                        </span>
                        <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '11px', background: 'rgba(245,158,11,0.18)', color: '#fcd34d' }}>
                          Status: {rec.status}
                        </span>
                      </div>
                      {showCalcDetails && (
                        <div style={{ fontSize: '12.5px', color: '#cbd5e1', lineHeight: 1.55 }}>
                          <div><strong>Reason:</strong> {rec.reason}</div>
                          {rec.validation_notes && <div style={{ marginTop: '4px', color: '#6ee7b7' }}><strong>Validation:</strong> {rec.validation_notes}</div>}
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ fontSize: '12.5px', color: '#cbd5e1', lineHeight: 1.5 }}>
                      No active transfer or purchase recommendation exists for this branch &amp; medicine right now.
                      {inv?.avg_daily_demand === null && ' (30-day sales demand is Insufficient Data; review batch expiry or run Full AI Audit.)'}
                    </div>
                  )}
                </div>

                {/* 5. AI AGENTS EXECUTION TIMELINE */}
                {timeline && (
                  <div>
                    <h4 style={{ margin: '0 0 10px', fontSize: '14px', fontWeight: 800, color: '#cbd5e1', display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <Activity size={15} color="#10b981" /> Three-Agent Execution Timeline (Read-Only Telemetry)
                    </h4>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px' }}>
                      <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.14)' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#10b981' }}>1. Monitoring Agent ({timeline.monitoring.status})</div>
                        <div style={{ fontSize: '11px', color: '#64748b', margin: '2px 0 6px' }}>{timeline.monitoring.execution_id || 'N/A'} • {fmtTime(timeline.monitoring.executed_at)}</div>
                        <div style={{ fontSize: '12px', color: '#cbd5e1' }}>{timeline.monitoring.supporting_data}</div>
                      </div>

                      <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.14)' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#3b5bff' }}>2. Decision Agent ({timeline.decision.status})</div>
                        <div style={{ fontSize: '11px', color: '#64748b', margin: '2px 0 6px' }}>{timeline.decision.execution_id || 'N/A'} • {fmtTime(timeline.decision.executed_at)}</div>
                        <div style={{ fontSize: '12px', color: '#cbd5e1' }}>{timeline.decision.calculations_performed}</div>
                      </div>

                      <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.14)' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#a78bfa' }}>
                          <ShieldCheck size={12} style={{ verticalAlign: 'middle' }} /> 3. Validation Agent ({timeline.validation.validation_result})
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', margin: '2px 0 6px' }}>{timeline.validation.execution_id || 'N/A'} • {fmtTime(timeline.validation.executed_at)}</div>
                        <div style={{ fontSize: '12px', color: '#cbd5e1' }}>{timeline.validation.notes}</div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* 6. CONTEXTUAL ADMIN ACTIONS */}
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', paddingTop: '12px', borderTop: '1px solid rgba(148,163,184,0.14)' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {rec && String(rec.status).toLowerCase() === 'pending' && (
                  <>
                    <Button variant="success" disabled={updatingStatus} style={{ fontSize: '12px' }} onClick={() => handleRecAction(rec, 'approve')}>
                      <Check size={13} /> Approve Recommendation
                    </Button>
                    <Button variant="danger" disabled={updatingStatus} style={{ fontSize: '12px' }} onClick={() => handleRecAction(rec, 'reject')}>
                      <XCircle size={13} /> Reject Recommendation
                    </Button>
                  </>
                )}
                {alertDetail.status !== 'Under Review' && alertDetail.status !== 'Resolved' && (
                  <Button variant="secondary" disabled={updatingStatus} style={{ fontSize: '12px' }} onClick={() => handleStatusChange(alertDetail.alert_id, 'Under Review')}>
                    <MailOpen size={13} /> Mark Under Review
                  </Button>
                )}
                {alertDetail.status !== 'Resolved' && (
                  <Button variant="success" disabled={updatingStatus} style={{ fontSize: '12px' }} onClick={() => handleStatusChange(alertDetail.alert_id, 'Resolved')}>
                    <CheckCircle2 size={13} /> Mark Alert Resolved
                  </Button>
                )}
                {alertDetail.status !== 'Dismissed' && alertDetail.status !== 'Resolved' && (
                  <Button variant="danger" disabled={updatingStatus} style={{ fontSize: '12px' }} onClick={() => handleStatusChange(alertDetail.alert_id, 'Dismissed')}>
                    Dismiss Alert
                  </Button>
                )}
              </div>
              <Button variant="secondary" disabled={updatingStatus} style={{ fontSize: '12px' }} onClick={() => setSelectedAlertId(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
