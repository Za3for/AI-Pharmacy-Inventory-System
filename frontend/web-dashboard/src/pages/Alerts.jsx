import { useEffect, useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { getAlerts } from '../services/pharmacyApi';
import { AsyncState, Card, PageHeader, StatCard, StatusBadge } from '../components/ui';

export default function Alerts() {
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
      <PageHeader title="Alerts" />

      <AsyncState loading={loading} error={error}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '18px' }}>
          <StatCard
            title="Low Stock Lines"
            value={summary?.lowStockCount ?? 0}
            subtitle="Below safety threshold"
            tone="rgba(248, 113, 113, 0.14)"
            bars={[34, 42, 28, 22, 14]}
            icon={<AlertTriangle size={17} color="#f87171" />}
          />
          <StatCard
            title="Expiring in 30 Days"
            value={summary?.expiringCount ?? 0}
            subtitle="Prioritize sale or transfer"
            tone="rgba(251, 191, 36, 0.14)"
            bars={[20, 32, 40, 26, 18]}
            icon={<Clock size={17} color="#fbbf24" />}
          />
          <StatCard
            title="Expired Batches"
            value={summary?.expiredCount ?? 0}
            subtitle="Excluded from transfers"
            tone="rgba(129, 140, 248, 0.14)"
            bars={[14, 24, 34, 18, 12]}
            icon={<AlertTriangle size={17} color="#818cf8" />}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Low Stock</h3>
            {data?.lowStock?.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No low stock alerts right now.</p>
            ) : (
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Branch</th>
                      <th>Batch</th>
                      <th>Current Qty</th>
                      <th>Threshold</th>
                      <th>Avg Daily Demand</th>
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
                        <td>{item.avgDailyDemand}/day</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Expiring &amp; Expired Batches</h3>
            {data?.expiringBatches?.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>No expiring batches within 30 days.</p>
            ) : (
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Branch</th>
                      <th>Batch</th>
                      <th>Expiry Date</th>
                      <th>Qty</th>
                      <th>Status</th>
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
                            <StatusBadge status="expired" label="Expired" />
                          ) : (
                            <StatusBadge status="warning" label={`${item.daysToExpiry} days left`} />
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
