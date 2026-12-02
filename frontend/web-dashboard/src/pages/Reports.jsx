import { useEffect, useState } from 'react';
import { getReportsOverview } from '../services/pharmacyApi';
import {
  AsyncState,
  Card,
  PageHeader,
} from '../components/ui';
import { tableCellStyle, tableHeaderStyle } from '../components/uiStyles';
import { formatDateTime } from '../utils/dateUtils';

export default function Reports() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getReportsOverview()
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const maxBranchUnits = Math.max(1, ...(data?.branchStock?.map((b) => b.units) || [1]));
  const maxSales = Math.max(1, ...(data?.monthlyTrend?.map((m) => m.salesUnits) || [1]));

  return (
    <div>
      <PageHeader
        title="Reports & Charts"
        subtitle="Stock distribution, demand analytics, and approval audit trail"
      />

      <AsyncState loading={loading} error={error}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px', marginBottom: '20px' }}>
          <Card>
            <h3 style={{ margin: '0 0 16px', fontSize: '16px', color: '#0f172a' }}>Stock Distribution by Branch</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {data?.branchStock?.map((b) => (
                <div key={b.branchId}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                    <span style={{ fontWeight: 600 }}>{b.branchName}</span>
                    <span style={{ color: '#475569' }}>{b.units} units</span>
                  </div>
                  <div style={{ height: '10px', backgroundColor: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.round((b.units / maxBranchUnits) * 100)}%`,
                        backgroundColor: '#0ea5e9',
                        borderRadius: '999px',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 16px', fontSize: '16px', color: '#0f172a' }}>Monthly Sales Volume (Units)</h3>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: '160px', paddingTop: '12px' }}>
              {data?.monthlyTrend?.map((m) => (
                <div key={m.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                  <span style={{ fontSize: '11px', color: '#475569', marginBottom: '4px' }}>{m.salesUnits}</span>
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '38px',
                      height: `${Math.round((m.salesUnits / maxSales) * 110)}px`,
                      backgroundColor: '#10b981',
                      borderRadius: '6px 6px 0 0',
                    }}
                  />
                  <span style={{ fontSize: '12px', color: '#0f172a', fontWeight: 600, marginTop: '6px' }}>{m.month}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', color: '#0f172a' }}>Top Average Daily Demand</h3>
            <div className="table-scroll">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={tableHeaderStyle}>Medicine</th>
                    <th style={tableHeaderStyle}>Avg Demand</th>
                    <th style={tableHeaderStyle}>Current Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.demandByMedicine?.map((m) => (
                    <tr key={m.medicineId}>
                      <td style={{ ...tableCellStyle, fontWeight: 600 }}>{m.name}</td>
                      <td style={tableCellStyle}>{m.dailyDemand} / day</td>
                      <td style={tableCellStyle}>{m.currentStock} units</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', color: '#0f172a' }}>System Audit Trail</h3>
            <div className="table-scroll">
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={tableHeaderStyle}>Event</th>
                    <th style={tableHeaderStyle}>Actor</th>
                    <th style={tableHeaderStyle}>Details</th>
                    <th style={tableHeaderStyle}>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.auditLogs?.map((log) => (
                    <tr key={log.id}>
                      <td style={{ ...tableCellStyle, fontWeight: 600, fontSize: '12px' }}>{log.action}</td>
                      <td style={tableCellStyle}>{log.actor}</td>
                      <td style={tableCellStyle}>{log.target}</td>
                      <td style={{ ...tableCellStyle, fontSize: '12px', color: '#64748b' }}>{formatDateTime(log.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </AsyncState>
    </div>
  );
}
