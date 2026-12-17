import { useEffect, useState } from 'react';
import { Activity, BookmarkPlus, RefreshCw } from 'lucide-react';
import { getPilotBaselines, getPilotKpis, savePilotBaseline } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, StatusBadge } from './ui';

export default function PilotKpisPanel() {
  const { tr } = usePreferences();
  const [days, setDays] = useState(30);
  const [kpis, setKpis] = useState(null);
  const [baselines, setBaselines] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [snapLabel, setSnapLabel] = useState('');
  const [snapMode, setSnapMode] = useState('baseline');

  useEffect(() => {
    let active = true;
    Promise.all([getPilotKpis({ days }), getPilotBaselines()])
      .then(([kpiRes, baseRes]) => {
        if (!active) return;
        setKpis(kpiRes?.data || kpiRes || null);
        setBaselines(baseRes?.items || baseRes?.data || []);
        setComparison(baseRes?.comparison || null);
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || tr('Failed to load Pilot KPIs.', 'فشل تحميل مؤشرات الـ Pilot.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [days, tr]);

  const reload = async () => {
    setLoading(true);
    setError('');
    try {
      const [kpiRes, baseRes] = await Promise.all([getPilotKpis({ days }), getPilotBaselines()]);
      setKpis(kpiRes?.data || kpiRes || null);
      setBaselines(baseRes?.items || baseRes?.data || []);
      setComparison(baseRes?.comparison || null);
    } catch (err) {
      setError(err?.message || tr('Failed to load Pilot KPIs.', 'فشل تحميل مؤشرات الـ Pilot.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSnapshot = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await savePilotBaseline({
        label: snapLabel.trim() || `${snapMode.toUpperCase()} (${new Date().toISOString().slice(0, 10)})`,
        mode: snapMode,
        days,
      });
      setSnapLabel('');
      setNotice(tr('Pilot snapshot saved successfully.', 'تم حفظ لقطة الـ Pilot بنجاح.'));
      await reload();
    } catch (err) {
      setError(err?.message || tr('Failed to save snapshot.', 'فشل حفظ اللقطة.'));
    } finally {
      setSaving(false);
    }
  };

  const activeAcc = kpis?.forecast_accuracy?.active_demand || {};
  const zeroAcc = kpis?.forecast_accuracy?.intermittent_zero_demand || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <Card style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Activity size={17} color="var(--forest)" />
            <strong style={{ fontSize: '15px', color: 'var(--text-primary)' }}>
              {tr('Pilot Baseline & AI KPIs (Shadow / Assisted Mode)', 'مؤشرات الـ Pilot وخط الأساس (Shadow / Assisted Mode)')}
            </strong>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <select
              className="field-input"
              style={{ width: 'auto' }}
              value={days}
              onChange={(e) => {
                setLoading(true);
                setDays(Number(e.target.value));
              }}
            >
              <option value={7}>{tr('Last 7 days', 'آخر 7 أيام')}</option>
              <option value={30}>{tr('Last 30 days', 'آخر 30 يوم')}</option>
              <option value={90}>{tr('Last 90 days', 'آخر 90 يوم')}</option>
            </select>
            <Button variant="secondary" onClick={reload} disabled={loading}>
              <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
            </Button>
          </div>
        </div>
      </Card>

      {notice && (
        <Card style={{ borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.08)' }}>
          <div role="status" style={{ color: '#6ee7b7', fontSize: '13px', fontWeight: 600 }}>{notice}</div>
        </Card>
      )}

      <AsyncState loading={loading} error={error} empty={!loading && !kpis} emptyMessage={tr('No KPI data yet.', 'لا توجد بيانات بعد.')}>
        {kpis && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {tr('Active-Demand WAPE / MAE', 'دقة التنبؤ (أصناف نشطة) WAPE / MAE')}
                </div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: 'var(--text-primary)' }}>
                  {activeAcc.wape_pct != null ? `${activeAcc.wape_pct}%` : 'N/A'} / {activeAcc.mae ?? 'N/A'}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {tr(`${activeAcc.item_count || 0} active SKUs`, `${activeAcc.item_count || 0} صنف نشط`)}
                </div>
              </Card>

              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {tr('Intermittent / Zero-Demand MAE', 'الأصناف بطيئة/صفرية الحركة (MAE)')}
                </div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: '#38bdf8' }}>
                  {zeroAcc.mae != null ? zeroAcc.mae : '0'} <span style={{ fontSize: '12px', fontWeight: 600 }}>(WAPE: N/A)</span>
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {tr(`${zeroAcc.item_count || 0} zero-demand SKUs (isolated)`, `${zeroAcc.item_count || 0} صنف بدون مبيعات (معزول)`)}
                </div>
              </Card>

              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{tr('Stockout Rate', 'معدل النفاد (Stockout)')}</div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: kpis.stockout?.stockout_rate_pct > 5 ? '#fb7185' : '#34d399' }}>
                  {kpis.stockout?.stockout_rate_pct ?? 0}%
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {kpis.stockout?.stockout_skus ?? 0} / {kpis.stockout?.total_tracked_skus ?? 0} SKUs
                </div>
              </Card>

              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {tr('Expiry Loss / 90d Exposure', 'خسارة الهالك / المعرض خلال 90 يوم')}
                </div>
                <div style={{ fontSize: '18px', fontWeight: 800, marginTop: '4px', color: '#fbbf24' }}>
                  EGP {Number(kpis.expiry?.expiry_loss_value || 0).toLocaleString()} / {Number(kpis.expiry?.near_expiry_exposure_value || 0).toLocaleString()}
                </div>
              </Card>

              <Card>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {tr('AI Acceptance / False Alert Rate', 'قبول التوصيات / التنبيهات الخاطئة')}
                </div>
                <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px', color: '#a78bfa' }}>
                  {kpis.ai_governance?.recommendation_acceptance_rate_pct != null ? `${kpis.ai_governance.recommendation_acceptance_rate_pct}%` : 'N/A'}
                  {' / '}
                  {kpis.ai_governance?.false_alert_rate_pct != null ? `${kpis.ai_governance.false_alert_rate_pct}%` : 'N/A'}
                </div>
              </Card>
            </div>

            {comparison && (
              <Card style={{ borderColor: 'rgba(139,92,246,0.45)', background: 'rgba(139,92,246,0.08)' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
                  {tr(
                    `Baseline vs. ${comparison.current_mode.toUpperCase()} (${comparison.baseline_label} → ${comparison.current_label})`,
                    `مقارنة خط الأساس مع ${comparison.current_mode.toUpperCase()} (${comparison.baseline_label} → ${comparison.current_label})`,
                  )}
                </div>
                <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                  <span>{tr('Stockout Δ:', 'فرق النفاد:')} <strong>{comparison.stockout_rate_delta_pct}%</strong></span>
                  <span>{tr('Expiry Loss Δ:', 'فرق الهالك:')} <strong>EGP {comparison.expiry_loss_delta_egp}</strong></span>
                  <span>{tr('Near-Expiry Exposure Δ:', 'فرق التعرض للصلاحية:')} <strong>EGP {comparison.near_expiry_exposure_delta_egp}</strong></span>
                </div>
              </Card>
            )}

            <Card>
              <form onSubmit={handleSaveSnapshot} style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '14px' }}>
                <input
                  className="field-input"
                  style={{ flex: 1, minWidth: '200px' }}
                  placeholder={tr('Snapshot label (e.g., Week 1 Baseline)', 'اسم اللقطة (مثال: خط أساس الأسبوع 1)')}
                  value={snapLabel}
                  onChange={(e) => setSnapLabel(e.target.value)}
                />
                <select className="field-input" style={{ width: 'auto' }} value={snapMode} onChange={(e) => setSnapMode(e.target.value)}>
                  <option value="baseline">{tr('Baseline (Week 1)', 'خط أساس (أسبوع 1)')}</option>
                  <option value="shadow">{tr('Shadow Mode', 'وضع المراقبة Shadow')}</option>
                  <option value="assisted">{tr('Assisted Mode', 'التشغيل المساعد Assisted')}</option>
                </select>
                <Button variant="primary" type="submit" disabled={saving}>
                  <BookmarkPlus size={14} /> {saving ? tr('Saving...', 'جاري الحفظ...') : tr('Save Snapshot', 'حفظ لقطة قياس')}
                </Button>
              </form>

              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>{tr('Label', 'الاسم')}</th>
                      <th>{tr('Mode', 'الوضع')}</th>
                      <th>{tr('Window', 'الفترة')}</th>
                      <th>{tr('Stockout %', 'النفاد %')}</th>
                      <th>{tr('Expiry Loss', 'خسارة الهالك')}</th>
                      <th>{tr('WAPE (Active)', 'WAPE نشط')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {baselines.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                          {tr('No saved pilot snapshots yet. Save a Week 1 Baseline to start tracking deltas.', 'لا توجد لقطات محفوظة بعد. احفظ لقطة خط الأساس لبدء المقارنة.')}
                        </td>
                      </tr>
                    ) : (
                      baselines.map((b) => (
                        <tr key={b.baseline_id}>
                          <td style={{ fontWeight: 700 }}>{b.label}</td>
                          <td><StatusBadge status={b.mode === 'baseline' ? 'pending' : 'active'} label={b.mode} /></td>
                          <td>{b.period_days}d</td>
                          <td>{b.metrics?.stockout?.stockout_rate_pct ?? 0}%</td>
                          <td>EGP {Number(b.metrics?.expiry?.expiry_loss_value || 0).toLocaleString()}</td>
                          <td>{b.metrics?.forecast_accuracy?.active_demand?.wape_pct != null ? `${b.metrics.forecast_accuracy.active_demand.wape_pct}%` : 'N/A'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </AsyncState>
    </div>
  );
}
