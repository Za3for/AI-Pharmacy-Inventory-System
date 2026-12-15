import { useCallback, useEffect, useState } from 'react';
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

const NUMERIC_FIELDS = [
  { key: 'monitoring_interval_minutes', min: 1, max: 1440, integer: true, fallback: 15 },
  { key: 'expiry_interval_hours', min: 1, max: 168, integer: true, fallback: 6 },
  { key: 'full_audit_interval_days', min: 1, max: 90, integer: true, fallback: 7 },
  { key: 'near_expiry_days', min: 7, max: 180, integer: true, fallback: 30 },
  { key: 'shortage_threshold_ratio', min: 0.2, max: 3, integer: false, fallback: 1.0 },
  { key: 'surplus_multiplier', min: 1.2, max: 10, integer: false, fallback: 2.0 },
  { key: 'safety_stock_days', min: 1, max: 90, integer: true, fallback: 7 },
  { key: 'cycle_cover_days', min: 1, max: 180, integer: true, fallback: 14 },
  { key: 'retention_stock_days', min: 0, max: 180, integer: true, fallback: 14 },
  { key: 'default_lead_time_days', min: 0, max: 60, integer: true, fallback: 2 },
  { key: 'min_remaining_shelf_life_on_arrival_days', min: 1, max: 365, integer: true, fallback: 30 },
];

export default function MonitoringSettingsPanel({ onUpdated }) {
  const { tr } = usePreferences();
  const [branches, setBranches] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [s, b] = await Promise.all([
        getMonitoringSettings(),
        getBranches().catch(() => ({ items: [] })),
      ]);
      setSettings(s);
      setBranches(b.items || []);
    } catch (err) {
      setError(err.message || tr('Failed to load settings', 'فشل تحميل الإعدادات'));
    } finally {
      setLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [s, b] = await Promise.all([
          getMonitoringSettings(),
          getBranches().catch(() => ({ items: [] })),
        ]);
        if (!active) return;
        setSettings(s);
        setBranches(b.items || []);
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Failed to load settings');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleFieldChange = (key) => (e) => {
    const raw = e.target.value;
    setSettings((s) => ({ ...s, [key]: raw }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!settings) return;
    setMsg('');
    setError('');

    const payload = {
      enabled: Boolean(settings.enabled),
      is_paused: Boolean(settings.is_paused),
      auto_analyze_on_alert: Boolean(settings.auto_analyze_on_alert ?? true),
      included_branch_ids: (settings.included_branch_ids || []).map(Number).filter(Number.isFinite),
    };

    for (const rule of NUMERIC_FIELDS) {
      const raw = settings[rule.key];
      const strVal = raw === undefined || raw === null ? String(rule.fallback) : String(raw).trim();
      if (!strVal) {
        setError(tr(`Please enter a value for ${rule.key} (${rule.min}–${rule.max}).`, `يرجى إدخال قيمة للحقل ${rule.key} (${rule.min}–${rule.max}).`));
        return;
      }
      const num = Number(strVal);
      if (!Number.isFinite(num) || (rule.integer && !Number.isInteger(num)) || num < rule.min || num > rule.max) {
        setError(
          tr(
            `${rule.key} must be ${rule.integer ? 'an integer' : 'a number'} between ${rule.min} and ${rule.max}.`,
            `قيمة ${rule.key} يجب أن تكون بين ${rule.min} و ${rule.max}.`,
          ),
        );
        return;
      }
      payload[rule.key] = num;
    }

    setSaving(true);
    try {
      const updated = await updateMonitoringSettings(payload);
      setSettings(updated);
      setMsg(tr('Automatic monitoring schedule & AI policy thresholds saved.', 'تم حفظ جدول المراقبة وسياسات الذكاء الاصطناعي بنجاح.'));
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
    setError('');
    try {
      const updated = settings.is_paused
        ? await resumeAutomaticMonitoring()
        : await pauseAutomaticMonitoring();
      setSettings(updated);
      setMsg(
        updated.is_paused
          ? tr('Automatic monitoring paused.', 'تم إيقاف المراقبة التلقائية مؤقتاً.')
          : tr('Automatic monitoring resumed.', 'تم استئناف المراقبة التلقائية.'),
      );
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
      setMsg(
        tr(
          `Automatic scan finished (${res.alerts_processed ?? 0} alerts, ${res.recommendations_processed ?? 0} recommendations).`,
          `انتهى الفحص التلقائي (${res.alerts_processed ?? 0} تنبيه، ${res.recommendations_processed ?? 0} توصية).`,
        ),
      );
      await load();
      onUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningNow(false);
    }
  };

  if (loading && !settings) {
    return <Card>{tr('Loading Monitoring Settings...', 'جاري تحميل إعدادات المراقبة...')}</Card>;
  }

  if (!settings) {
    return (
      <Card>
        <div role="alert" style={{ color: '#fda4af', fontWeight: 600, marginBottom: '12px' }}>
          {error || tr('Failed to load monitoring settings.', 'فشل تحميل إعدادات المراقبة.')}
        </div>
        <Button variant="secondary" onClick={load}>
          <RefreshCw size={14} /> {tr('Retry', 'إعادة المحاولة')}
        </Button>
      </Card>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Live Schedule Status Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{tr('Monitoring Status', 'حالة المراقبة')}</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: settings.is_paused || !settings.enabled ? '#fbbf24' : '#10b981', marginTop: '4px' }}>
            {settings.is_paused
              ? tr('Paused', 'متوقفة مؤقتاً')
              : settings.enabled
                ? tr('Active (Auto)', 'نشطة (تلقائي)')
                : tr('Disabled', 'معطّلة')}
          </div>
        </Card>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{tr('Current Schedule', 'الجدول الحالي')}</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#3b5bff', marginTop: '4px' }}>
            {tr(`Every ${settings.monitoring_interval_minutes} min`, `كل ${settings.monitoring_interval_minutes} دقيقة`)}
          </div>
        </Card>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{tr('Last Automatic Run', 'آخر تشغيل تلقائي')}</div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '6px' }}>{fmt(settings.last_run_at)}</div>
        </Card>
        <Card style={{ padding: '15px' }}>
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{tr('Next Scheduled Run', 'التشغيل القادم')}</div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#a78bfa', marginTop: '6px' }}>{fmt(settings.next_run_at)}</div>
        </Card>
      </div>

      {msg && <div role="status" style={{ padding: '11px 14px', borderRadius: '11px', background: 'rgba(16,185,129,0.14)', border: '1px solid rgba(16,185,129,0.35)', color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{msg}</div>}
      {error && <div role="alert" style={{ padding: '11px 14px', borderRadius: '11px', background: 'rgba(244,63,94,0.14)', border: '1px solid rgba(244,63,94,0.35)', color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{error}</div>}

      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
          <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={17} color="#3b5bff" /> {tr('Automatic Monitoring Configuration', 'إعدادات المراقبة التلقائية')}
          </h3>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button variant="secondary" disabled={runningNow} onClick={handleRunNow}>
              <RefreshCw size={14} /> {runningNow ? tr('Scanning...', 'جاري الفحص...') : tr('Run Auto-Scan Now', 'تشغيل الفحص الآن')}
            </Button>
            <Button variant={settings.is_paused ? 'success' : 'danger'} disabled={saving} onClick={handlePauseResume}>
              {settings.is_paused
                ? <><Play size={14} /> {tr('Resume Monitoring', 'استئناف المراقبة')}</>
                : <><Pause size={14} /> {tr('Pause Monitoring', 'إيقاف المراقبة مؤقتاً')}</>}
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
            {tr('Enable Automatic Always-On AI Inventory Monitoring', 'تفعيل مراقبة المخزون التلقائية المستمرة بالذكاء الاصطناعي')}
          </label>

          <div>
            <label htmlFor="mon-interval" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Inventory Monitoring Interval (minutes)', 'فترة فحص المخزون (دقائق)')}
            </label>
            <input
              id="mon-interval"
              type="number"
              min="1"
              max="1440"
              required
              value={settings.monitoring_interval_minutes ?? ''}
              onChange={handleFieldChange('monitoring_interval_minutes')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-expiry-interval" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Expiration Risk Analysis Interval (hours)', 'فترة تحليل مخاطر الصلاحية (ساعات)')}
            </label>
            <input
              id="mon-expiry-interval"
              type="number"
              min="1"
              max="168"
              required
              value={settings.expiry_interval_hours ?? ''}
              onChange={handleFieldChange('expiry_interval_hours')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-audit-interval" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Scheduled Full Audit Interval (days)', 'فترة التدقيق الشامل المجدول (أيام)')}
            </label>
            <input
              id="mon-audit-interval"
              type="number"
              min="1"
              max="90"
              required
              value={settings.full_audit_interval_days ?? ''}
              onChange={handleFieldChange('full_audit_interval_days')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-near-expiry" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Near-Expiry Alert Window (days)', 'نافذة تنبيه قرب الصلاحية (أيام)')}
            </label>
            <input
              id="mon-near-expiry"
              type="number"
              min="7"
              max="180"
              required
              value={settings.near_expiry_days ?? ''}
              onChange={handleFieldChange('near_expiry_days')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-shortage-ratio" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Shortage Threshold Ratio (vs minimum_stock)', 'معامل حد النقص (مقابل الحد الأدنى)')}
            </label>
            <input
              id="mon-shortage-ratio"
              type="number"
              step="0.1"
              min="0.2"
              max="3"
              required
              value={settings.shortage_threshold_ratio ?? ''}
              onChange={handleFieldChange('shortage_threshold_ratio')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-surplus-mult" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Surplus Detection Multiplier (vs minimum_stock)', 'مضاعف اكتشاف الفائض (مقابل الحد الأدنى)')}
            </label>
            <input
              id="mon-surplus-mult"
              type="number"
              step="0.1"
              min="1.2"
              max="10"
              required
              value={settings.surplus_multiplier ?? ''}
              onChange={handleFieldChange('surplus_multiplier')}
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
            <label htmlFor="mon-safety-days" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Safety Stock Buffer (days)', 'مخزون الأمان (أيام)')}
            </label>
            <input
              id="mon-safety-days"
              type="number"
              min="1"
              max="90"
              required
              value={settings.safety_stock_days ?? 7}
              onChange={handleFieldChange('safety_stock_days')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-cycle-days" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Target Cycle Cover (days)', 'تغطية دورة الطلب المستهدفة (أيام)')}
            </label>
            <input
              id="mon-cycle-days"
              type="number"
              min="1"
              max="180"
              required
              value={settings.cycle_cover_days ?? 14}
              onChange={handleFieldChange('cycle_cover_days')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-retention-days" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Source Branch Retention (days)', 'حد الاحتفاظ بالفرع المُرسِل (أيام)')}
            </label>
            <input
              id="mon-retention-days"
              type="number"
              min="0"
              max="180"
              required
              value={settings.retention_stock_days ?? 14}
              onChange={handleFieldChange('retention_stock_days')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-lead-days" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Default Lead Time (days)', 'زمن التوريد الافتراضي (أيام)')}
            </label>
            <input
              id="mon-lead-days"
              type="number"
              min="0"
              max="60"
              required
              value={settings.default_lead_time_days ?? 2}
              onChange={handleFieldChange('default_lead_time_days')}
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="mon-min-shelf" style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '5px' }}>
              {tr('Min Shelf Life on Arrival (days)', 'أقل صلاحية متبقية عند الوصول (أيام)')}
            </label>
            <input
              id="mon-min-shelf"
              type="number"
              min="1"
              max="365"
              required
              value={settings.min_remaining_shelf_life_on_arrival_days ?? 30}
              onChange={handleFieldChange('min_remaining_shelf_life_on_arrival_days')}
              className="field-input"
            />
          </div>

          <div style={{ gridColumn: '1 / -1' }}>
            <div style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '6px' }}>
              {tr('Included Branches (leave all unchecked to monitor ALL branches)', 'الفروع المشمولة بالمراقبة (اترك الكل غير محدد لمراقبة كل الفروع)')}
            </div>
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
              <Save size={14} /> {saving ? tr('Saving...', 'جاري الحفظ...') : tr('Save Monitoring Settings', 'حفظ إعدادات المراقبة')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
