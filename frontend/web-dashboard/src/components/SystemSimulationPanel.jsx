import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  Download,
  FlaskConical,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { usePreferences } from '../services/preferences';
import { Button, Card } from './ui';

export default function SystemSimulationPanel() {
  const { tr } = usePreferences();
  const [infra, setInfra] = useState(null);
  const [runs, setRuns] = useState([]);
  const [activeRun, setActiveRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [infraRes, runsRes] = await Promise.all([
        apiRequest('/simulation/infra'),
        apiRequest('/simulation/runs'),
      ]);
      setInfra(infraRes?.data ?? infraRes ?? null);
      const list = Array.isArray(runsRes) ? runsRes : runsRes?.data || [];
      setRuns(list);
      if (list.length > 0 && !activeRun) {
        setActiveRun(list[0]);
      }
    } catch (err) {
      setError(err.message || 'Failed to load simulation center');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRunSimulation = async () => {
    setRunning(true);
    setError('');
    try {
      const res = await apiRequest('/simulation/run', { method: 'POST' });
      const newRun = res?.data ?? res;
      if (newRun) {
        setActiveRun(newRun);
        setRuns((prev) => [newRun, ...prev]);
        if (newRun.infrastructure) setInfra(newRun.infrastructure);
      }
    } catch (err) {
      setError(err.message || 'Simulation run failed');
    } finally {
      setRunning(false);
    }
  };

  const handleExportJson = () => {
    if (!activeRun) return;
    const blob = new Blob([JSON.stringify(activeRun, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeRun.runId || 'simulation'}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const badgeStyle = (status) => {
    if (status === 'PASSED' || status === 'HEALTHY' || status === 'ACTIVE') {
      return { background: 'rgba(16,185,129,0.18)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.35)' };
    }
    if (status === 'BLOCKED' || status === 'NOT_CONFIGURED' || status === 'LOCAL_DUMP_ONLY') {
      return { background: 'rgba(245,158,11,0.18)', color: '#fcd34d', border: '1px solid rgba(245,158,11,0.35)' };
    }
    return { background: 'rgba(244,63,94,0.18)', color: '#fda4af', border: '1px solid rgba(244,63,94,0.35)' };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header Banner */}
      <Card style={{ borderColor: 'rgba(167, 139, 250, 0.35)', background: 'linear-gradient(135deg, rgba(167,139,250,0.08), rgba(56,189,248,0.06))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <FlaskConical size={18} color="#c4b5fd" />
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f8fafc' }}>
                {tr('System Simulation Center (Isolated Sandbox)', 'مركز المحاكاة والاختبار الشامل (بيئة معزولة)')}
              </h3>
              <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 9px', borderRadius: '999px', background: 'rgba(167,139,250,0.18)', color: '#ddd6fe', border: '1px solid rgba(167,139,250,0.35)' }}>
                {tr('NON-DESTRUCTIVE • NO REAL DATA MODIFIED', 'آمن ومعزول • لا يمس المخزون الفعلي')}
              </span>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: '12.5px', color: '#94a3b8' }}>
              {tr(
                'Runs synthetic 5-branch / 30-medicine / 100-batch simulation, AI Agent math & safety checks, MySQL READ-ONLY permission probes, and live infrastructure health verification.',
                'ينفذ محاكاة كاملة (5 فروع، 30 دواء، 100 تشغيلة)، فحص حسابات الـ 3 وكلاء، اختبار صلاحيات القراءة فقط على MySQL، وفحص البنية التحتية.',
              )}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={loadAll} disabled={loading || running}>
              <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
            </Button>
            {activeRun && (
              <Button variant="secondary" onClick={handleExportJson}>
                <Download size={14} /> {tr('Export JSON', 'تصدير JSON')}
              </Button>
            )}
            <Button onClick={handleRunSimulation} disabled={running}>
              <Play size={14} /> {running ? tr('Running Tests 1-12...', 'جاري تشغيل الاختبارات...') : tr('Run Full Simulation', 'تشغيل المحاكاة الكاملة')}
            </Button>
          </div>
        </div>
      </Card>

      {error && (
        <Card style={{ borderColor: 'rgba(244,63,94,0.45)', background: 'rgba(244,63,94,0.08)' }}>
          <div style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>
        </Card>
      )}

      {/* Infrastructure Health Strip */}
      {infra && (
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <Database size={16} color="#38bdf8" />
            <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>
              {tr('Live Database & Infrastructure Health', 'حالة قاعدة البيانات والبنية التحتية الحية')}
            </h4>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '10px' }}>
            {[
              { label: tr('Primary MySQL', 'قاعدة البيانات الرئيسية'), status: infra.primaryDb?.status, detail: `MySQL ${infra.primaryDb?.version || '—'}` },
              { label: tr('Binary Logging', 'سجل التغييرات Binlog'), status: infra.binaryLogging?.enabled ? 'ACTIVE' : 'NOT_CONFIGURED', detail: `Format: ${infra.binaryLogging?.format}` },
              { label: tr('Read Replica', 'نسخة القراءة المتماثلة'), status: infra.readReplica?.status, detail: infra.readReplica?.configured ? 'Configured' : 'Single-node local MySQL' },
              { label: tr('Standby Failover', 'التبديل التلقائي Standby'), status: infra.standbyFailover?.status, detail: 'Not provisioned locally' },
              { label: tr('Backup & Cloud', 'النسخ الاحتياطي والسحابة'), status: infra.backup?.status, detail: infra.backup?.mysqldumpAvailable ? 'mysqldump OK • Cloud N/A' : 'Unavailable' },
              { label: tr('AI Chatbot (:8001)', 'خدمة الشات بوت الذكي'), status: infra.aiServices?.chatbotHealthy ? 'HEALTHY' : 'FAILED', detail: infra.aiServices?.pythonCliAvailable ? 'Python CLI Ready' : 'Missing CLI' },
            ].map((item) => (
              <div key={item.label} style={{ padding: '11px 13px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.14)' }}>
                <div style={{ fontSize: '11.5px', color: '#94a3b8', fontWeight: 600 }}>{item.label}</div>
                <div style={{ marginTop: '6px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', ...badgeStyle(item.status) }}>
                    {item.status}
                  </span>
                </div>
                <div style={{ fontSize: '11.5px', color: '#cbd5e1', marginTop: '6px' }}>{item.detail}</div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Active Run Scenario Results */}
      {activeRun && (
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <div>
              <h4 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>
                {tr('Simulation Results', 'نتائج المحاكاة')} — <span style={{ fontFamily: 'monospace', color: '#38bdf8' }}>{activeRun.runId}</span>
              </h4>
              <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '3px' }}>
                {activeRun.summary?.passed} {tr('Passed', 'ناجح')} • {activeRun.summary?.failed} {tr('Failed', 'فاشل')} • {activeRun.summary?.blocked} {tr('Blocked (Missing Infra)', 'معلّق لنقص بنية تحتية')}
              </div>
            </div>
            <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '4px 10px', borderRadius: '999px', ...badgeStyle(activeRun.summary?.failed > 0 ? 'FAILED' : 'PASSED') }}>
              {activeRun.summary?.overallStatus}
            </span>
          </div>

          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>{tr('Scenario', 'السيناريو')}</th>
                  <th>{tr('Status', 'الحالة')}</th>
                  <th>{tr('Duration', 'المدة')}</th>
                  <th>{tr('Verified Checks / Blocker Details', 'التفاصيل والفحوصات')}</th>
                </tr>
              </thead>
              <tbody>
                {(activeRun.scenarios || []).map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 700, color: '#f8fafc' }}>
                      <div>{s.name}</div>
                      <div style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace' }}>{s.id}</div>
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', ...badgeStyle(s.status) }}>
                        {s.status === 'PASSED' ? <CheckCircle2 size={12} /> : s.status === 'BLOCKED' ? <AlertTriangle size={12} /> : <XCircle size={12} />}
                        {s.status}
                      </span>
                    </td>
                    <td style={{ fontFamily: 'monospace', fontSize: '12px', color: '#94a3b8' }}>{s.durationMs} ms</td>
                    <td style={{ fontSize: '12px', color: '#cbd5e1', maxWidth: '420px' }}>
                      {s.blocker ? (
                        <span style={{ color: '#fcd34d' }}>{s.blocker}</span>
                      ) : (
                        <span>
                          {Object.entries(s.checks || {})
                            .map(([k, v]) => `${k}: ${v ? '✓' : '✗'}`)
                            .join(' • ')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Historical Simulation Runs */}
      {runs.length > 0 && (
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Activity size={16} color="#a78bfa" />
            <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>
              {tr('Historical Simulation Runs', 'سجل تشغيلات المحاكاة السابقة')} ({runs.length})
            </h4>
          </div>
          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Run ID</th>
                  <th>Timestamp</th>
                  <th>Passed / Failed / Blocked</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.runId}>
                    <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{r.runId}</td>
                    <td style={{ fontSize: '12px', color: '#94a3b8' }}>{new Date(r.completedAt).toLocaleString()}</td>
                    <td>
                      <span style={{ color: '#6ee7b7' }}>{r.summary?.passed}</span> /{' '}
                      <span style={{ color: '#fda4af' }}>{r.summary?.failed}</span> /{' '}
                      <span style={{ color: '#fcd34d' }}>{r.summary?.blocked}</span>
                    </td>
                    <td style={{ fontSize: '12px' }}>{r.summary?.overallStatus}</td>
                    <td>
                      <Button variant={activeRun?.runId === r.runId ? 'primary' : 'secondary'} style={{ padding: '4px 10px', fontSize: '11.5px' }} onClick={() => setActiveRun(r)}>
                        <ShieldCheck size={13} /> {tr('Inspect', 'عرض')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
