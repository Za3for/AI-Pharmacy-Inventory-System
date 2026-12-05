import { useEffect, useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { getAlerts } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import { AsyncState, Card, PageHeader, StatCard, StatusBadge } from '../components/ui';

export default function Alerts() {
  const { tr } = usePreferences();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getAlerts()
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const summary = data?.summary;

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
            bars={[34, 42, 28, 22, 14]}
            icon={<AlertTriangle size={17} color="#f87171" />}
          />
          <StatCard
            title={tr('Expiring in 30 Days', 'تنتهي خلال 30 يوماً')}
            value={summary?.expiringCount ?? 0}
            subtitle={tr('Prioritize sale or transfer', 'أولوية للبيع أو التحويل')}
            tone="rgba(251, 191, 36, 0.14)"
            bars={[20, 32, 40, 26, 18]}
            icon={<Clock size={17} color="#fbbf24" />}
          />
          <StatCard
            title={tr('Expired Batches', 'تشغيلات منتهية الصلاحية')}
            value={summary?.expiredCount ?? 0}
            subtitle={tr('Excluded from transfers', 'مستبعدة من التحويلات')}
            tone="rgba(129, 140, 248, 0.14)"
            bars={[14, 24, 34, 18, 12]}
            icon={<AlertTriangle size={17} color="#818cf8" />}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Low Stock', 'النواقص')}</h3>
            {data?.lowStock?.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{tr('No low stock alerts right now.', 'لا توجد تنبيهات نقص حالياً.')}</p>
            ) : (
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>{tr('Medicine', 'الدواء')}</th>
                      <th>{tr('Branch', 'الفرع')}</th>
                      <th>{tr('Batch', 'التشغيلة')}</th>
                      <th>{tr('Current Qty', 'الكمية الحالية')}</th>
                      <th>{tr('Threshold', 'الحد الأدنى')}</th>
                      <th>{tr('Avg Daily Demand', 'معدل الطلب اليومي')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.lowStock?.map((item) => (
                      <tr key={`low-${item.branchId}-${item.medicineId}-${item.batchNumber}`}>
                        <td style={{ fontWeight: 600 }}>{item.medicineName}</td>
                        <td>{item.branchName}</td>
                        <td>{item.batchNumber}</td>
                        <td style={{ color: '#b91c1c', fontWeight: 700 }}>{item.quantity}</td>
                        <td>{item.minThreshold}</td>
                        <td>{item.avgDailyDemand}/{tr('day', 'يوم')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>{tr('Expiring & Expired Batches', 'التشغيلات المنتهية والقريبة من الانتهاء')}</h3>
            {data?.expiringBatches?.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{tr('No expiring batches within 30 days.', 'لا توجد تشغيلات قريبة من الانتهاء خلال 30 يوماً.')}</p>
            ) : (
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>{tr('Medicine', 'الدواء')}</th>
                      <th>{tr('Branch', 'الفرع')}</th>
                      <th>{tr('Batch', 'التشغيلة')}</th>
                      <th>{tr('Expiry Date', 'تاريخ الانتهاء')}</th>
                      <th>{tr('Qty', 'الكمية')}</th>
                      <th>{tr('Status', 'الحالة')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.expiringBatches?.map((item) => (
                      <tr key={`exp-${item.branchId}-${item.medicineId}-${item.batchNumber}`}>
                        <td style={{ fontWeight: 600 }}>{item.medicineName}</td>
                        <td>{item.branchName}</td>
                        <td>{item.batchNumber}</td>
                        <td>{item.expiryDate}</td>
                        <td>{item.quantity}</td>
                        <td>
                          {item.daysToExpiry < 0 ? (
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
            )}
          </Card>
        </div>
      </AsyncState>
    </div>
  );
}
