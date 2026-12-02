import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Bot, Calendar, Pill, Search, TrendingUp } from 'lucide-react';
import { getDashboardSummary, getReportsOverview, getTransfers } from '../services/pharmacyApi';
import { getUser } from '../services/authStore';
import { AsyncState, Card, PageHeader, StatCard, StatusBadge } from '../components/ui';
import { CapsuleBarChart, DonutChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [reports, setReports] = useState(null);
  const [transfers, setTransfers] = useState([]);
  const [tableSearch, setTableSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const user = getUser();

  useEffect(() => {
    Promise.all([getDashboardSummary(), getReportsOverview(), getTransfers()])
      .then(([sum, rep, tr]) => {
        setSummary(sum);
        setReports(rep);
        setTransfers(tr.items || []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const kpis = summary?.kpis;
  const totalBranchUnits = (reports?.branchStock || []).reduce((s, b) => s + b.units, 0);
  const donutSegments = (reports?.branchStock || []).map((b) => ({
    label: b.branchName.split(' ')[0],
    value: b.units,
  }));

  const filteredTransfers = transfers.filter((t) =>
    t.medicineName.toLowerCase().includes(tableSearch.trim().toLowerCase()) ||
    t.fromBranchName.toLowerCase().includes(tableSearch.trim().toLowerCase()) ||
    t.toBranchName.toLowerCase().includes(tableSearch.trim().toLowerCase())
  );

  return (
    <div>
      <PageHeader
        title={`Welcome ${user?.name || 'Salah'}!`}
        action={
          <Link to="/operations" className="btn-pill btn-pill-dark">
            <ArrowLeftRight size={15} /> New Transfer
          </Link>
        }
      />

      <AsyncState loading={loading} error={error}>
        {kpis && (
          <div className="surface-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Pharmacy Inventory Results
              </h2>
              <span className="topbar-pill">
                <Calendar size={14} /> This Month
              </span>
            </div>

            <div className="kpi-grid">
              <StatCard
                title="Today's Sales"
                value={`EGP ${kpis.todaySalesEgp.toLocaleString()}`}
                subtitle="+4.2% This Month"
                tone="#d8ef9f"
                bars={[18, 28, 42, 34, 22]}
                icon={<TrendingUp size={17} />}
              />
              <StatCard
                title="Available Stock"
                value={`${kpis.totalUnits} Units`}
                subtitle={`${kpis.totalMedicines} Medicines`}
                tone="#9fe0d3"
                bars={[24, 38, 46, 30, 18]}
                icon={<Pill size={17} />}
              />
              <StatCard
                title="Low Stock & Expiry"
                value={kpis.lowStockAlerts + kpis.expiringSoon}
                subtitle={`${kpis.lowStockAlerts} low • ${kpis.expiringSoon} expiring`}
                tone="#f5b7b9"
                bars={[34, 44, 26, 20, 14]}
                icon={<AlertTriangle size={17} />}
              />
              <StatCard
                title="Pending Suggestions"
                value={kpis.pendingRecommendations}
                subtitle={`${kpis.pendingOperations} open orders`}
                tone="#c5caf8"
                bars={[16, 30, 40, 36, 24]}
                icon={<Bot size={17} />}
              />
            </div>
          </div>
        )}

        <div className="dashboard-charts-grid">
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Stock Distribution</h3>
              <Link to="/branches" style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)', textDecoration: 'none' }}>
                Branches
              </Link>
            </div>
            <DonutChart
              segments={donutSegments}
              centerLabel="Total"
              centerValue={totalBranchUnits.toLocaleString()}
            />
          </Card>

          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Monthly Sales Overview</h3>
              <Link to="/reports" className="topbar-pill" style={{ textDecoration: 'none' }}>
                Full Report
              </Link>
            </div>
            <CapsuleBarChart items={reports?.monthlyTrend || []} />
          </Card>
        </div>

        <Card style={{ marginTop: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Recent Transfers List</h3>
            <div className="topbar-search" style={{ maxWidth: '240px', padding: '6px 14px' }}>
              <Search size={14} color="#5c706d" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Search transfers..."
              />
            </div>
          </div>

          <div className="table-scroll">
            <table className="clean-table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Qty</th>
                  <th>Requested By</th>
                  <th>Date</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransfers.map((tr) => (
                  <tr key={tr.id}>
                    <td style={{ fontWeight: 600 }}>{tr.medicineName}</td>
                    <td>{tr.fromBranchName}</td>
                    <td>{tr.toBranchName}</td>
                    <td>{tr.quantity}</td>
                    <td>{tr.requestedBy}</td>
                    <td style={{ color: 'var(--text-secondary)', fontSize: '12.5px' }}>{formatDateTime(tr.createdAt)}</td>
                    <td><StatusBadge status={tr.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </AsyncState>
    </div>
  );
}
