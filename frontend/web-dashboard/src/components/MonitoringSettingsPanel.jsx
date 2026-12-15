import { useEffect, useState } from 'react';
import { Pause, Play, RefreshCw, Save, Settings } from 'lucide-react';
import { getBranches } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import {
  getMonitoringSettings,
  pauseAutomaticMonitoring,
  resumeAutomaticMonitoring,
  runAutomaticMonitoringNow,
  updateMonitoringSettings,
} from '../services/agentMonitoringApi';
import { Button, Card } from './ui';

function fmt(val) {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return String(val);
  }
}

export default function MonitoringSettingsPanel({ onUpdated }) {
  const { tr } = usePreferences();
  const [branches, setBranches] = useState([]);
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const [s, b] = await Promise.all([
        getMonitoringSettings(),
        getBranches().catch(() => ({ items: [] })),
      ]);
      setSettings(s);
      setBranches(b.items || []);
    } catch (err) {
      setError(err.message || 'Failed to load settings');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMsg('');
    setError('');
    try {
      const updated = await updateMonitoringSettings(settings);
      setSettings(updated);
      setMsg('Automatic monitoring schedule & thresholds saved.');
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePauseResume = async () => {
    if (!settings) return;
    setSaving(true);
    setMsg('');
    try {
      const updated = settings.is_paused
        ? await resumeAutomaticMonitoring()
        : await pauseAutomaticMonitoring();
      setSettings(updated);
      setMsg(updated.is_paused ? 'Automatic monitoring paused.' : 'Automatic monitoring resumed.');
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    setRunningNow(true);
    setMsg('');
    setError('');
    try {
      const res = await runAutomaticMonitoringNow();
      setMsg(`Automatic scan finished (${res.alerts_processed ?? 0} alerts, ${res.recommendations_processed ?? 0} recommendations).`);
      await load();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningNow(false);
    }
  };

  if (!settings) {
    return <Card>Loading Monitoring Settings...</Card>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Live Schedule Status Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>Monitoring Status</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: settings.is_paused || !settings.enabled ? '#fbbf24' : '#10b981', marginTop: '4px' }}>
            {settings.is_paused ? 'Paused' : settings.enabled ? 'Active (Auto)' : 'Disabled'}
          </div>
        </Card>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>Current Schedule</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#3b5bff', marginTop: '4px' }}>
            Every {settings.monitoring_interval_minutes} min
          </div>
        </Card>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>Last Automatic Run</div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#f8fafc', marginTop: '6px' }}>{fmt(settings.last_run_at)}</div>
        </Card>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>Next Scheduled Run</div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#a78bfa', marginTop: '6px' }}>{fmt(settings.next_run_at)}</div>
        </Card>
      </div>

      {msg && <div style={{ padding: '11px 14px', borderRadius: '11px', background: 'rgba(16,185,129,0.14)', border: '1px solid rgba(16,185,129,0.35)', color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{msg}</div>}
      {error && <div style={{ padding: '11px 14px', borderRadius: '11px', background: 'rgba(244,63,94,0.14)', border: '1px solid rgba(244,63,94,0.35)', color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>}

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
          <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={17} color="#3b5bff" /> Automatic Monitoring Configuration
          </h3>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant="secondary" disabled={runningNow} onClick={handleRunNow}>
              <RefreshCw size={14} /> {runningNow ? 'Scanning...' : 'Run Auto-Scan Now'}
            </Button>
            <Button variant={settings.is_paused ? 'success' : 'danger'} disabled={saving} onClick={handlePauseResume}>
              {settings.is_paused ? <><Play size={14} /> Resume Monitoring</> : <><Pause size={14} /> Pause Monitoring</>}
            </Button>
          </div>
        </div>

        <form onSubmit={handleSave} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, gridColumn: '1 / -1', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(settings.enabled)}
              onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))}
            />
            Enable Automatic Always-On AI Inventory Monitoring
          </label>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              Inventory Monitoring Interval (minutes)
            </label>
            <input
              type="number"
              min="1"
              max="1440"
              value={settings.monitoring_interval_minutes}
              onChange={(e) => setSettings((s) => ({ ...s, monitoring_interval_minutes: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              Expiration Risk Analysis Interval (hours)
            </label>
            <input
              type="number"
              min="1"
              max="168"
              value={settings.expiry_interval_hours}
              onChange={(e) => setSettings((s) => ({ ...s, expiry_interval_hours: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              Scheduled Full Audit Interval (days)
            </label>
            <input
              type="number"
              min="1"
              max="90"
              value={settings.full_audit_interval_days}
              onChange={(e) => setSettings((s) => ({ ...s, full_audit_interval_days: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              Near-Expiry Alert Window (days)
            </label>
            <input
              type="number"
              min="7"
              max="180"
              value={settings.near_expiry_days}
              onChange={(e) => setSettings((s) => ({ ...s, near_expiry_days: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              Shortage Threshold Ratio (vs minimum_stock)
            </label>
            <input
              type="number"
              step="0.1"
              min="0.2"
              max="3"
              value={settings.shortage_threshold_ratio}
              onChange={(e) => setSettings((s) => ({ ...s, shortage_threshold_ratio: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              Surplus Detection Multiplier (vs minimum_stock)
            </label>
            <input
              type="number"
              step="0.2"
              min="1.2"
              max="10"
              value={settings.surplus_multiplier}
              onChange={(e) => setSettings((s) => ({ ...s, surplus_multiplier: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div
            style={{
              gridColumn: '1 / -1',
              marginTop: '6px',
              paddingTop: '14px',
              borderTop: '1px solid rgba(148,163,184,0.18)',
            }}
          >
            <div style={{ fontSize: '13.5px', fontWeight: 700, marginBottom: '2px' }}>
              {tr('Live AI Replenishment & Expiry Policy (No Redeploy)', 'سياسات الذكاء الاصطناعي للتعويض والصلاحية (فورية بدون إعادة نشر)')}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              {tr(
                'Applied live by Backend reports and AI Agents within 60 seconds after saving.',
                'تُطبّق تلقائياً على تقارير النظام والـ AI Agents خلال 60 ثانية من الحفظ بدون إعادة تشغيل السيرفر.',
              )}
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              {tr('Safety Stock Buffer (days)', 'مخزون الأمان (أيام)')}
            </label>
            <input
              type="number"
              min="1"
              max="90"
              value={settings.safety_stock_days ?? 7}
              onChange={(e) => setSettings((s) => ({ ...s, safety_stock_days: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              {tr('Target Cycle Cover (days)', 'تغطية دورة الطلب المستهدفة (أيام)')}
            </label>
            <input
              type="number"
              min="1"
              max="180"
              value={settings.cycle_cover_days ?? 14}
              onChange={(e) => setSettings((s) => ({ ...s, cycle_cover_days: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              {tr('Source Branch Retention (days)', 'حد الاحتفاظ بالفرع المُرسِل (أيام)')}
            </label>
            <input
              type="number"
              min="0"
              max="180"
              value={settings.retention_stock_days ?? 14}
              onChange={(e) => setSettings((s) => ({ ...s, retention_stock_days: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              {tr('Default Lead Time (days)', 'زمن التوريد الافتراضي (أيام)')}
            </label>
            <input
              type="number"
              min="0"
              max="60"
              value={settings.default_lead_time_days ?? 2}
              onChange={(e) => setSettings((s) => ({ ...s, default_lead_time_days: Number(e.target.value) }))}
              className="field-input"
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '5px' }}>
              {tr('Min Shelf Life on Arrival (days)', 'أقل صلاحية متبقية عند الوصول (أيام)')}
            </label>
            <input
              type="number"
              min="1"
              max="365"
              value={settings.min_remaining_shelf_life_on_arrival_days ?? 30}
              onChange={(e) =>
                setSettings((s) => ({ ...s, min_remaining_shelf_life_on_arrival_days: Number(e.target.value) }))
              }
              className="field-input"
            />
          </div>

          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '6px' }}>
              Included Branches (leave all unchecked to monitor ALL branches)
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', padding: '10px', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.16)' }}>
              {branches.map((b) => {
                const list = (settings.included_branch_ids || []).map(String);
                const checked = list.includes(String(b.id));
                return (
                  <label key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const idNum = Number(b.id);
                        setSettings((s) => {
                          const currentNums = (s.included_branch_ids || []).map(Number).filter(Number.isFinite);
                          return {
                            ...s,
                            included_branch_ids: e.target.checked
                              ? [...new Set([...currentNums, idNum])]
                              : currentNums.filter((x) => x !== idNum),
                          };
                        });
                      }}
                    />
                    {b.name}
                  </label>
                );
              })}
            </div>
          </div>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" disabled={saving}>
              <Save size={14} /> {saving ? 'Saving...' : 'Save Monitoring Settings'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
