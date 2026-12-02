import { useEffect, useState } from 'react';
import { getNetworkInventory } from '../services/inventoryApi';
import { getAuditLogs, getBranches, getSalesSummary } from '../services/pharmacyApi';
import { AsyncState, Card, PageHeader } from '../components/ui';
import { CapsuleBarChart, DonutChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

export default function Reports() {
  const [inventoryItems, setInventoryItems] = useState([]);
  const [salesSummary, setSalesSummary] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditRestricted, setAuditRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      getBranches().then((br) => getNetworkInventory(br.items || [])),
      getSalesSummary(30),
      getAuditLogs(30).catch((err) => {
        if (err.status === 403) setAuditRestricted(true);
        return [];
      }),
    ])
      .then(([inv, sales, logs]) => {
        setInventoryItems(inv.items || []);
        setSalesSummary(sales || []);
        setAuditLogs(logs || []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const branchTotals = inventoryItems.reduce((acc, item) => {
    const label = (item.branchName || `Branch #${item.branchId}`).split(' ')[0];
    acc[label] = (acc[label] || 0) + item.quantity;
    return acc;
  }, {});

  const segments = Object.entries(branchTotals).map(([label, value]) => ({ label, value }));
  const totalUnits = segments.reduce((s, b) => s + b.value, 0);

  const chartItems = salesSummary.slice(0, 6).map((s) => ({
    label: s.name.split(' ')[0],
    units: s.totalUnitsSold,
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
            <h3 style={{ margin: '0 0 10px', fontSize: '16px', fontWeight: 700 }}>30-Day Sales Volume</h3>
            <CapsuleBarChart items={chartItems} valueKey="units" labelKey="label" unitSuffix="sold" />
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
                    <th>Branch</th>
                    <th>Avg Demand</th>
                    <th>30d Sold</th>
                  </tr>
                </thead>
                <tbody>
                  {salesSummary.map((m) => (
                    <tr key={`${m.branchId}-${m.medicineId}`}>
                      <td style={{ fontWeight: 600 }}>{m.name}</td>
                      <td>{m.branchName}</td>
                      <td>{m.dailyDemand} / day</td>
                      <td>{m.totalUnitsSold} units</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 700 }}>Activity Log</h3>
            {auditRestricted ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0, fontSize: '13.5px' }}>
                Audit logs are restricted to System Admin accounts.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Actor</th>
                      <th>Target</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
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
            )}
          </Card>
        </div>
      </AsyncState>
    </div>
  );
}
