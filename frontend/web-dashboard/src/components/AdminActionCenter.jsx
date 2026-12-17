import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  Bot,
  CheckCircle2,
  RefreshCw,
  ShoppingCart,
  XCircle,
} from 'lucide-react';
import {
  decidePurchase,
  decideRecommendation,
  decideTransfer,
  getNotifications,
  getPurchases,
  getRecommendations,
  getTransfers,
  markNotificationRead,
} from '../services/pharmacyApi';
import { getAiAlerts, getLiveAgentsTelemetry } from '../services/agentMonitoringApi';
import { getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { Button, Card, StatusBadge } from './ui';

export default function AdminActionCenter({ onActionCompleted }) {
  const { tr } = usePreferences();
  const user = getUser();
  const [tab, setTab] = useState('shortages');
  const [notifications, setNotifications] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [criticalAlerts, setCriticalAlerts] = useState([]);
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetchActionCenterData = async () => {
    const [notifRes, trRes, puRes, recRes, alertRes, agRes] = await Promise.all([
      getNotifications().catch(() => ({ items: [] })),
      getTransfers().catch(() => ({ items: [] })),
      getPurchases().catch(() => ({ items: [] })),
      getRecommendations().catch(() => ({ items: [] })),
      getAiAlerts({ severity: 'Critical', status: 'Open', limit: 20 }).catch(() => []),
      getLiveAgentsTelemetry().catch(() => []),
    ]);
    const unreadNotifs = (notifRes.items || []).filter((n) => !n.is_read);
    const groupedNotifs = [];
    let monitoringGroup = null;
    for (const n of unreadNotifs) {
      const isPeriodic = /Periodic AI Monitoring Report/i.test(String(n.title || ''));
      if (isPeriodic) {
        if (!monitoringGroup) {
          monitoringGroup = { ...n, _groupCount: 1 };
          groupedNotifs.push(monitoringGroup);
        } else {
          monitoringGroup._groupCount += 1;
          monitoringGroup.title = `${n.title} (×${monitoringGroup._groupCount})`;
        }
      } else {
        groupedNotifs.push(n);
      }
    }
    return {
      groupedNotifs,
      transfers: (trRes.items || []).filter((t) => t.status === 'pending'),
      purchases: (puRes.items || []).filter((p) => p.status === 'pending'),
      recommendations: (recRes.items || []).filter((r) => r.status === 'pending'),
      criticalAlerts: Array.isArray(alertRes) ? alertRes : (alertRes?.items || []),
      agents: Array.isArray(agRes) ? agRes : [],
    };
  };

  const applyData = (data) => {
    setNotifications(data.groupedNotifs);
    setTransfers(data.transfers);
    setPurchases(data.purchases);
    setRecommendations(data.recommendations);
    setCriticalAlerts(data.criticalAlerts);
    setAgents(data.agents);
    setLastUpdated(new Date());
  };

  const load = async () => {
    setError('');
    try {
      const data = await fetchActionCenterData();
      applyData(data);
    } catch (err) {
      setError(err.message || 'Failed to load Admin Action Center');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchActionCenterData()
      .then((data) => {
        if (!active) return;
        setError('');
        applyData(data);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Failed to load Admin Action Center');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const runAction = async (key, fn, msg) => {
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(msg);
      await load();
      if (onActionCompleted) onActionCompleted();
    } catch (err) {
      setError(err.message || 'Action failed');
    } finally {
      setBusyKey('');
    }
  };

  const tabs = [
    { id: 'shortages', label: tr('Branch Shortages', 'بلاغات الفروع'), count: notifications.length, icon: Bell },
    { id: 'transfers', label: tr('Pending Transfers', 'تحويلات معلقة'), count: transfers.length, icon: ArrowLeftRight },
    { id: 'purchases', label: tr('Pending Purchases', 'مشتريات معلقة'), count: purchases.length, icon: ShoppingCart },
    { id: 'recommendations', label: tr('AI Recommendations', 'توصيات الذكاء الاصطناعي'), count: recommendations.length, icon: Bot },
    { id: 'alerts', label: tr('Critical Alerts', 'تنبيهات حرجة'), count: criticalAlerts.length, icon: AlertTriangle },
    { id: 'agents', label: tr('Agent Health', 'حالة الوكلاء'), count: agents.length, icon: Activity },
  ];

  return (
    <Card style={{ marginBottom: '18px', borderColor: 'rgba(56, 189, 248, 0.3)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
            {tr('Admin Action Center', 'مركز إجراءات الأدمن المركزي')}
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            {tr(
              'Review and approve branch shortage reports, pending transfers, purchases, AI recommendations, and critical alerts from one place.',
              'متابعة واعتماد بلاغات النواقص، التحويلات، المشتريات، توصيات الذكاء الاصطناعي، والتنبيهات الحرجة من مكان واحد.',
            )}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {lastUpdated && (
            <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
              {tr('Updated:', 'آخر تحديث:')} {lastUpdated.toLocaleTimeString()}
            </span>
          )}
          <Button variant="secondary" onClick={load} disabled={loading} style={{ padding: '7px 12px', fontSize: '12px' }}>
            <RefreshCw size={13} /> {tr('Refresh', 'تحديث')}
          </Button>
        </div>
      </div>

      {/* macOS / iOS Segmented Control */}
      <div
        style={{
          display: 'inline-flex',
          gap: '4px',
          flexWrap: 'wrap',
          padding: '4px',
          borderRadius: '12px',
          backgroundColor: 'var(--bg-soft)',
          border: '1px solid var(--border-soft)',
          marginBottom: '14px',
          maxWidth: '100%',
        }}
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 11px',
                borderRadius: '9px',
                border: 'none',
                fontSize: '12px',
                fontWeight: active ? 600 : 500,
                backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                boxShadow: active ? '0 1px 4px rgba(0, 0, 0, 0.16)' : 'none',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                transition: 'background-color 0.15s ease, color 0.15s ease',
              }}
            >
              <Icon size={13} />
              <span>{t.label}</span>
              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '999px',
                  background: active
                    ? 'var(--forest)'
                    : t.count > 0
                      ? 'rgba(10, 132, 255, 0.18)'
                      : 'rgba(255, 255, 255, 0.08)',
                  color: active ? '#ffffff' : t.count > 0 ? '#64b5ff' : 'var(--text-muted)',
                }}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div style={{ marginBottom: '10px', padding: '9px 12px', borderRadius: '10px', background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.35)', color: '#6ee7b7', fontSize: '12.5px', fontWeight: 600 }}>
          {notice}
        </div>
      )}
      {error && (
        <div style={{ marginBottom: '10px', padding: '9px 12px', borderRadius: '10px', background: 'rgba(244,63,94,0.12)', border: '1px solid rgba(244,63,94,0.35)', color: '#fda4af', fontSize: '12.5px', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '18px', color: 'var(--text-muted)', fontSize: '13px' }}>{tr('Loading action queue...', 'جاري تحميل قائمة الإجراءات...')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {tab === 'shortages' && (
            notifications.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{tr('No unread branch shortage reports.', 'لا توجد بلاغات فروع غير مقروءة.')}</div>
            ) : (
              notifications.slice(0, 6).map((n) => (
                <div key={n.notification_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ flex: '1 1 260px' }}>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: 'var(--text-primary)' }}>{n.title}</div>
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>{n.message}</div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Link to="/recommendations" style={{ textDecoration: 'none' }}>
                      <Button variant="secondary" style={{ padding: '6px 12px', fontSize: '12px' }}>{tr('Review', 'مراجعة')}</Button>
                    </Link>
                    <Button
                      variant="secondary"
                      disabled={busyKey === `notif:${n.notification_id}`}
                      style={{ padding: '6px 12px', fontSize: '12px' }}
                      onClick={() => runAction(`notif:${n.notification_id}`, () => markNotificationRead(n.notification_id), tr('Notification dismissed.', 'تم إغلاق الإشعار.'))}
                    >
                      {tr('Dismiss', 'تجاهل')}
                    </Button>
                  </div>
                </div>
              ))
            )
          )}

          {tab === 'transfers' && (
            transfers.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{tr('No pending transfer approvals.', 'لا توجد تحويلات بانتظار الموافقة.')}</div>
            ) : (
              transfers.slice(0, 6).map((t) => (
                <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong style={{ fontSize: '13.5px' }}>#{t.id} · {t.medicineName}</strong>
                      <StatusBadge status={t.status} />
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                      {t.quantity} {tr('units', 'وحدة')} · {t.fromBranchName} → {t.toBranchName}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button variant="danger" disabled={busyKey === `tr:${t.id}`} style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => runAction(`tr:${t.id}`, () => decideTransfer(t.id, 'reject'), tr(`Transfer #${t.id} rejected.`, `تم رفض التحويل #${t.id}.`))}>
                      <XCircle size={14} /> {tr('Reject', 'رفض')}
                    </Button>
                    <Button variant="success" disabled={busyKey === `tr:${t.id}`} style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => runAction(`tr:${t.id}`, () => decideTransfer(t.id, 'approve'), tr(`Transfer #${t.id} approved.`, `تمت الموافقة على التحويل #${t.id}.`))}>
                      <CheckCircle2 size={14} /> {tr('Approve', 'موافقة')}
                    </Button>
                  </div>
                </div>
              ))
            )
          )}

          {tab === 'purchases' && (
            purchases.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{tr('No pending purchase approvals.', 'لا توجد طلبات شراء معلقة.')}</div>
            ) : (
              purchases.slice(0, 6).map((p) => (
                <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong style={{ fontSize: '13.5px' }}>PO #{p.id} · {p.medicineName}</strong>
                      <StatusBadge status={p.status} />
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                      {p.quantity} {tr('units', 'وحدة')} · {p.branchName} · {p.supplier}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button variant="danger" disabled={busyKey === `po:${p.id}`} style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => runAction(`po:${p.id}`, () => decidePurchase(p.id, 'reject'), tr(`Purchase #${p.id} rejected.`, `تم رفض أمر الشراء #${p.id}.`))}>
                      <XCircle size={14} /> {tr('Reject', 'رفض')}
                    </Button>
                    <Button variant="success" disabled={busyKey === `po:${p.id}`} style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => runAction(`po:${p.id}`, () => decidePurchase(p.id, 'approve'), tr(`Purchase #${p.id} approved.`, `تمت الموافقة على أمر الشراء #${p.id}.`))}>
                      <CheckCircle2 size={14} /> {tr('Approve', 'موافقة')}
                    </Button>
                  </div>
                </div>
              ))
            )
          )}

          {tab === 'recommendations' && (
            recommendations.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{tr('No AI recommendations awaiting review.', 'لا توجد توصيات بانتظار المراجعة.')}</div>
            ) : (
              recommendations.slice(0, 6).map((r) => (
                <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ flex: '1 1 260px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '13.5px' }}>{r.medicineName}</strong>
                      <StatusBadge status={r.type} />
                      <StatusBadge status={r.status} />
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                      {r.suggestedQty} {tr('units', 'وحدة')} · {r.fromBranchName} → {r.toBranchName}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button variant="danger" disabled={busyKey === `rec:${r.id}`} style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => runAction(`rec:${r.id}`, () => decideRecommendation(r.id, 'reject', user?.name), tr(`Recommendation #${r.id} rejected.`, `تم رفض التوصية #${r.id}.`))}>
                      <XCircle size={14} /> {tr('Reject', 'رفض')}
                    </Button>
                    <Button variant="success" disabled={busyKey === `rec:${r.id}`} style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => runAction(`rec:${r.id}`, () => decideRecommendation(r.id, 'approve', user?.name), tr(`Recommendation #${r.id} approved & executed.`, `تمت الموافقة وتنفيذ التوصية #${r.id}.`))}>
                      <CheckCircle2 size={14} /> {tr('Approve & Execute', 'موافقة وتنفيذ')}
                    </Button>
                  </div>
                </div>
              ))
            )
          )}

          {tab === 'alerts' && (
            criticalAlerts.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{tr('No open AI inventory alerts.', 'لا توجد تنبيهات مخزون مفتوحة.')}</div>
            ) : (
              criticalAlerts.slice(0, 6).map((a) => (
                <div key={a.alert_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong style={{ fontSize: '13.5px' }}>{a.medicine_name}</strong>
                      <StatusBadge status={a.severity === 'Critical' ? 'critical' : 'warning'} label={a.severity} />
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                      {a.branch_name} · {a.category} · {a.message}
                    </div>
                  </div>
                  <Link to="/ai-monitoring?tab=alerts" className="btn-pill btn-pill-soft" style={{ padding: '6px 12px', fontSize: '12px' }}>
                    {tr('Inspect Alert', 'فحص التنبيه')}
                  </Link>
                </div>
              ))
            )
          )}

          {tab === 'agents' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
              {agents.map((ag) => (
                <div key={ag.agent_id} style={{ padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '13.5px' }}>{ag.name || ag.agent_name || ag.title || ag.agent_id}</strong>
                    <StatusBadge status={ag.status === 'Healthy' ? 'active' : 'warning'} label={ag.status} />
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '6px' }}>
                    {tr('Runs:', 'الدفعات:')} {ag.total_executions} · {tr('Avg:', 'المتوسط:')} {ag.avg_execution_duration_ms}ms
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
