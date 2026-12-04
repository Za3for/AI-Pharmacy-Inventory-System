import { useEffect, useState } from 'react';
import { getReportsOverview } from '../services/pharmacyApi';
import { AsyncState, Button, Card, PageHeader } from '../components/ui';
import { DonutChart, SalesChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

export default function Reports() {
  const [data, setData] = useState(null);
  const [chartMode, setChartMode] = useState('daily'); // 'daily' | 'medicine'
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

  const chartItems = chartMode === 'daily' ? data?.salesByDay || [] : data?.salesByMedicine || [];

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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Sales Revenue &amp; Volume</h3>
              <div style={{ display: 'flex', gap: '6px' }}>
                <Button
                  variant={chartMode === 'daily' ? 'primary' : 'secondary'}
                  style={{ padding: '5px 11px', fontSize: '12px' }}
                  onClick={() => setChartMode('daily')}
                >
                  Daily
                </Button>
                <Button
                  variant={chartMode === 'medicine' ? 'primary' : 'secondary'}
                  style={{ padding: '5px 11px', fontSize: '12px' }}
                  onClick={() => setChartMode('medicine')}
                >
                  By Medicine
                </Button>
              </div>
            </div>
            <SalesChart items={chartItems} emptyMessage="No sales recorded yet." />
          </Card>
        </div>

        <Card style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Sales Details</h3>
          {!data?.recentSales?.length ? (
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13.5px' }}>No sales recorded yet.</p>
          ) : (
            <div className="table-scroll">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Medicine</th>
                    <th>Branch</th>
                    <th>Batch</th>
                    <th>Qty</th>
                    <th>Unit Price</th>
                    <th>Total Price</th>
                    <th>Sold By</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentSales.slice(0, 15).map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 600 }}>{s.medicineName}</td>
                      <td>{s.branchName}</td>
                      <td>{s.batchNumber}</td>
                      <td>{s.quantity}</td>
                      <td>EGP {s.unitPrice.toLocaleString()}</td>
                      <td style={{ color: 'var(--forest)', fontWeight: 700 }}>EGP {s.totalPrice.toLocaleString()}</td>
                      <td>{s.soldBy}</td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDateTime(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Top Current Stock</h3>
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
