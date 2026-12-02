import { useEffect, useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { getAlerts } from '../services/pharmacyApi';
import {
  AsyncState,
  Card,
  PageHeader,
  StatCard,
  StatusBadge,
} from '../components/ui';
import { tableCellStyle, tableHeaderStyle } from '../components/uiStyles';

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
      <PageHeader
        title="Low Stock & Expiring Batches"
        subtitle="Real-time inventory risks flagged by Agent 1 (Monitoring)"
      />

      <AsyncState loading={loading} error={error}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '20px' }}>
          <StatCard
            title="Low Stock Lines"
            value={summary?.lowStockCount ?? 0}
            subtitle="Below branch safety threshold"
            icon={<AlertTriangle color="#dc2626" size={26} />}
          />
          <StatCard
            title="Expiring Within 30 Days"
            value={summary?.expiringCount ?? 0}
            subtitle="Prioritize sale or transfer"
            icon={<Clock color="#d97706" size={26} />}
          />
          <StatCard
            title="Expired Batches"
            value={summary?.expiredCount ?? 0}
            subtitle="Excluded from transferable stock"
            icon={<AlertTriangle color="#991b1b" size={26} />}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', color: '#0f172a' }}>Low Stock Screen</h3>
            {data?.lowStock?.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>No low stock alerts right now.</p>
            ) : (
              <div className="table-scroll">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={tableHeaderStyle}>Medicine</th>
                      <th style={tableHeaderStyle}>Branch</th>
                      <th style={tableHeaderStyle}>Batch</th>
                      <th style={tableHeaderStyle}>Current Qty</th>
                      <th style={tableHeaderStyle}>Threshold</th>
                      <th style={tableHeaderStyle}>Avg Daily Demand</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.lowStock?.map((item) => (
                      <tr key={`low-${item.branchId}-${item.medicineId}-${item.batchNumber}`}>
                        <td style={{ ...tableCellStyle, fontWeight: 600 }}>{item.medicineName}</td>
                        <td style={tableCellStyle}>{item.branchName}</td>
                        <td style={tableCellStyle}>{item.batchNumber}</td>
                        <td style={{ ...tableCellStyle, color: '#dc2626', fontWeight: 700 }}>{item.quantity}</td>
                        <td style={tableCellStyle}>{item.minThreshold}</td>
                        <td style={tableCellStyle}>{item.avgDailyDemand}/day</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', color: '#0f172a' }}>Expiring & Expired Batches</h3>
            {data?.expiringBatches?.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>No expiring batches within 30 days.</p>
            ) : (
              <div className="table-scroll">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={tableHeaderStyle}>Medicine</th>
                      <th style={tableHeaderStyle}>Branch</th>
                      <th style={tableHeaderStyle}>Batch</th>
                      <th style={tableHeaderStyle}>Expiry Date</th>
                      <th style={tableHeaderStyle}>Qty</th>
                      <th style={tableHeaderStyle}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.expiringBatches?.map((item) => (
                      <tr key={`exp-${item.branchId}-${item.medicineId}-${item.batchNumber}`}>
                        <td style={{ ...tableCellStyle, fontWeight: 600 }}>{item.medicineName}</td>
                        <td style={tableCellStyle}>{item.branchName}</td>
                        <td style={tableCellStyle}>{item.batchNumber}</td>
                        <td style={tableCellStyle}>{item.expiryDate}</td>
                        <td style={tableCellStyle}>{item.quantity}</td>
                        <td style={tableCellStyle}>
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
