import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Bot, Calendar, Pill, Search, TrendingUp } from 'lucide-react';
import { getNetworkInventory } from '../services/inventoryApi';
import { getBranches, getDashboardStats, getRecommendations, getSalesSummary, getTransfers } from '../services/pharmacyApi';
import { getUser } from '../services/authStore';
import { AsyncState, Card, PageHeader, StatCard, StatusBadge } from '../components/ui';
import { CapsuleBarChart, DonutChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [salesSummary, setSalesSummary] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [pendingRecs, setPendingRecs] = useState(0);
  const [tableSearch, setTableSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const user = getUser();

  useEffect(() => {
    Promise.all([
      getDashboardStats(),
      getBranches().then((br) => getNetworkInventory(br.items || [])),
      getSalesSummary(30),
      getTransfers(),
      getRecommendations(),
    ])
      .then(([dash, inv, sales, tr, recs]) => {
        setStats(dash);
        setInventoryItems(inv.items || []);
        setSalesSummary(sales || []);
        setTransfers(tr.items || []);
        const openRecs = (recs.items || []).filter((r) => ['pending', 'needs_approval'].includes(r.status)).length;
        setPendingRecs(openRecs);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const branchMap = inventoryItems.reduce((acc, item) => {
    const label = (item.branchName || `Branch #${item.branchId}`).split(' ')[0];
    acc[label] = (acc[label] || 0) + item.quantity;
    return acc;
  }, {});

  const donutSegments = Object.entries(branchMap).map(([label, value]) => ({ label, value }));
  const totalBranchUnits = donutSegments.reduce((sum, s) => sum + s.value, 0);

  const salesChartItems = salesSummary.slice(0, 6).map((s) => ({
    label: s.name.split(' ')[0],
    units: s.totalUnitsSold,
  }));

  const filteredTransfers = transfers.filter((t) =>
    t.fromBranchName.toLowerCase().includes(tableSearch.trim().toLowerCase()) ||
    t.toBranchName.toLowerCase().includes(tableSearch.trim().toLowerCase()) ||
    String(t.id).includes(tableSearch.trim())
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
        {stats && (
          <div className="surface-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Pharmacy Inventory Results
              </h2>
              <span className="topbar-pill">
                <Calendar size={14} /> Last 30 Days
              </span>
            </div>

            <div className="kpi-grid">
              <StatCard
                title="Today's Sales"
                value={`EGP ${stats.todaySalesEgp.toLocaleString()}`}
                subtitle={`${stats.unitsSoldToday} units sold today`}
                tone="var(--pastel-lime)"
                bars={[18, 28, 42, 34, 22]}
                icon={<TrendingUp size={17} />}
              />
              <StatCard
                title="Available Stock"
                value={`${stats.availableUnits} Units`}
                subtitle={`${stats.trackedMedicines} Medicines`}
                tone="var(--pastel-mint)"
                bars={[24, 38, 46, 30, 18]}
                icon={<Pill size={17} />}
              />
              <StatCard
                title="Expiry Alerts"
                value={stats.expiringSoonCount + stats.expiredBatchesCount}
                subtitle={`${stats.expiringSoonCount} soon • ${stats.expiredBatchesCount} expired`}
                tone="var(--pastel-coral)"
                bars={[34, 44, 26, 20, 14]}
                icon={<AlertTriangle size={17} />}
              />
              <StatCard
                title="Pending Suggestions"
                value={pendingRecs}
                subtitle={`${stats.pendingTransfers + stats.pendingPurchases} open orders`}
                tone="var(--pastel-lavender)"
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
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Top Consumed Medicines</h3>
              <Link to="/reports" className="topbar-pill" style={{ textDecoration: 'none' }}>
                Full Report
              </Link>
            </div>
            <CapsuleBarChart
              items={salesChartItems}
              valueKey="units"
              labelKey="label"
              unitSuffix="sold"
            />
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
                  <th>ID</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Requested By</th>
                  <th>Date</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransfers.map((tr) => (
                  <tr key={tr.id}>
                    <td style={{ fontWeight: 600 }}>#{tr.id}</td>
                    <td>{tr.fromBranchName}</td>
                    <td>{tr.toBranchName}</td>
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
