import { useEffect, useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { getAlerts } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Button, Card, PageHeader, StatCard, StatusBadge } from '../components/ui';

const ALERTS_PAGE_SIZE = 20;

export default function Alerts() {
  const { tr } = usePreferences();
  const [data, setData] = useState(null);
  const [lowPage, setLowPage] = useState(1);
  const [expPage, setExpPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadAlerts = () => {
      getAlerts()
        .then(setData)
        .catch((err) => setError(err.message))
        .finally(() => setLoading(false));
    };
    loadAlerts();
    window.addEventListener('realtime-event', loadAlerts);
    return () => window.removeEventListener('realtime-event', loadAlerts);
  }, []);

  const summary = data?.summary;
  const lowRows = data?.lowStock || [];
  const lowTotalPages = Math.max(1, Math.ceil(lowRows.length / ALERTS_PAGE_SIZE));
  const safeLowPage = Math.min(lowPage, lowTotalPages);
  const pagedLowRows = lowRows.slice((safeLowPage - 1) * ALERTS_PAGE_SIZE, safeLowPage * ALERTS_PAGE_SIZE);

  const expRows = data?.expiringBatches || [];
  const expTotalPages = Math.max(1, Math.ceil(expRows.length / ALERTS_PAGE_SIZE));
  const safeExpPage = Math.min(expPage, expTotalPages);
  const pagedExpRows = expRows.slice((safeExpPage - 1) * ALERTS_PAGE_SIZE, safeExpPage * ALERTS_PAGE_SIZE);

  return (
    <div>
      <PageHeader title={tr('Alerts', 'التنبيهات')} />

      <AsyncState loading={loading} error={error}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '18px' }}>
          <StatCard
            title={tr('Low Stock Lines', 'أصناف منخفضة المخزون')}
            value={summary?.lowStockCount ?? 0}
            subtitle={tr('Below safety threshold', 'أقل من الحد الآمن')}
            tone="rgba(248, 113, 113, 0.14)"
            accent="#f87171"
            icon={<AlertTriangle size={17} color="#f87171" />}
          />
          <StatCard
            title={tr('Expiring in 30 Days', 'تنتهي خلال 30 يوماً')}
            value={summary?.expiringCount ?? 0}
            subtitle={tr('Prioritize sale or transfer', 'أولوية للبيع أو التحويل')}
            tone="rgba(251, 191, 36, 0.14)"
            accent="#fbbf24"
            icon={<Clock size={17} color="#fbbf24" />}
          />
          <StatCard
            title={tr('Expired Batches', 'دفعات منتهية الصلاحية')}
            value={summary?.expiredCount ?? 0}
            subtitle={tr('Excluded from transfers', 'مستبعدة من التحويلات')}
            tone="rgba(129, 140, 248, 0.14)"
            accent="#818cf8"
            icon={<AlertTriangle size={17} color="#818cf8" />}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Low Stock', 'النواقص')}</h3>
            {lowRows.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{tr('No low stock alerts right now.', 'لا توجد تنبيهات نقص حالياً.')}</p>
            ) : (
              <>
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>{tr('Medicine', 'الدواء')}</th>
                      <th>{tr('Branch', 'الفرع')}</th>
                      <th>{tr('Batch', 'الدفعة')}</th>
                      <th>{tr('Current Qty', 'الكمية الحالية')}</th>
                      <th>{tr('Threshold', 'الحد الأدنى')}</th>
                      <th>{tr('Avg Daily Demand', 'معدل الطلب اليومي')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedLowRows.map((item) => (
                      <tr key={`low-${item.branchId}-${item.medicineId}-${item.batchNumber}`}>
                        <td style={{ fontWeight: 600 }}>{item.medicineName}</td>
                        <td>{item.branchName}</td>
                        <td>{item.batchNumber}</td>
                        <td style={{ color: '#fb7185', fontWeight: 700 }}>{item.quantity}</td>
                        <td>{item.minThreshold}</td>
                        <td>{item.avgDailyDemand}/{tr('day', 'يوم')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {lowRows.length > ALERTS_PAGE_SIZE && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {tr(`Page ${safeLowPage} of ${lowTotalPages} (${lowRows.length})`, `صفحة ${safeLowPage} من ${lowTotalPages} (${lowRows.length})`)}
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button variant="secondary" disabled={safeLowPage <= 1} onClick={() => setLowPage((p) => Math.max(1, p - 1))}>{tr('Previous', 'السابق')}</Button>
                    <Button variant="secondary" disabled={safeLowPage >= lowTotalPages} onClick={() => setLowPage((p) => Math.min(lowTotalPages, p + 1))}>{tr('Next', 'التالي')}</Button>
                  </div>
                </div>
              )}
            </>
            )}
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Expiring & Expired Batches', 'الدفعات المنتهية والقريبة من الانتهاء')}</h3>
            {expRows.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{tr('No expiring batches within 30 days.', 'لا توجد دفعات قريبة من الانتهاء خلال 30 يوماً.')}</p>
            ) : (
              <>
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>{tr('Medicine', 'الدواء')}</th>
                      <th>{tr('Branch', 'الفرع')}</th>
                      <th>{tr('Batch', 'الدفعة')}</th>
                      <th>{tr('Expiry Date', 'تاريخ الانتهاء')}</th>
                      <th>{tr('Qty', 'الكمية')}</th>
                      <th>{tr('Status', 'الحالة')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedExpRows.map((item) => (
                      <tr key={`exp-${item.branchId}-${item.medicineId}-${item.batchNumber}`}>
                        <td style={{ fontWeight: 600 }}>{item.medicineName}</td>
                        <td>{item.branchName}</td>
                        <td>{item.batchNumber}</td>
                        <td>{item.expiryDate}</td>
                        <td>{item.quantity}</td>
                        <td>
                          {item.daysToExpiry <= 0 ? (
                            <StatusBadge status="expired" label={tr('Expired', 'منتهي')} />
                          ) : (
                            <StatusBadge status="warning" label={tr(`${item.daysToExpiry} days left`, `باقي ${item.daysToExpiry} يوم`)} />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {expRows.length > ALERTS_PAGE_SIZE && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {tr(`Page ${safeExpPage} of ${expTotalPages} (${expRows.length})`, `صفحة ${safeExpPage} من ${expTotalPages} (${expRows.length})`)}
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button variant="secondary" disabled={safeExpPage <= 1} onClick={() => setExpPage((p) => Math.max(1, p - 1))}>{tr('Previous', 'السابق')}</Button>
                    <Button variant="secondary" disabled={safeExpPage >= expTotalPages} onClick={() => setExpPage((p) => Math.min(expTotalPages, p + 1))}>{tr('Next', 'التالي')}</Button>
                  </div>
                </div>
              )}
            </>
            )}
          </Card>
        </div>
      </AsyncState>
    </div>
  );
}
