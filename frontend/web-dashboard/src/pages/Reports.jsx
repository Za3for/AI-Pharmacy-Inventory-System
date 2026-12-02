import { useEffect, useState } from 'react';
import { getReportsOverview } from '../services/pharmacyApi';
import { AsyncState, Card, PageHeader } from '../components/ui';
import { CapsuleBarChart, DonutChart } from '../components/Charts';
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

  const totalUnits = (data?.branchStock || []).reduce((s, b) => s + b.units, 0);
  const segments = (data?.branchStock || []).map((b) => ({
    label: b.branchName.split(' ')[0],
    value: b.units,
  }));

  return (
    <div>
      <PageHeader title="Reports" />

      <AsyncState loading={loading} error={error}>
        <div className="dashboard-charts-grid" style={{ marginTop: 0, marginBottom: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 10px', fontSize: '16px', fontWeight: 700 }}>Stock by Branch</h3>
            <DonutChart segments={segments} centerLabel="Total" centerValue={totalUnits.toLocaleString()} />
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 10px', fontSize: '16px', fontWeight: 700 }}>Monthly Sales Volume</h3>
            <CapsuleBarChart items={data?.monthlyTrend || []} />
          </Card>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Top Daily Demand</h3>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Medicine</th>
                    <th>Avg Demand</th>
                    <th>Current Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.demandByMedicine?.map((m) => (
                    <tr key={m.medicineId}>
                      <td style={{ fontWeight: 600 }}>{m.name}</td>
                      <td>{m.dailyDemand} / day</td>
                      <td>{m.currentStock} units</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Activity Log</h3>
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Details</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.auditLogs?.map((log) => (
                    <tr key={log.id}>
                      <td style={{ fontWeight: 600, fontSize: '12px' }}>{log.action}</td>
                      <td>{log.actor}</td>
                      <td>{log.target}</td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(log.timestamp)}</td>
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
