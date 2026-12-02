import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pill, AlertTriangle, TrendingUp, Bot, ArrowLeftRight, Building2 } from 'lucide-react';
import { getDashboardSummary } from '../services/pharmacyApi';
import { Card, PageHeader, StatCard, StatusBadge, AsyncState } from '../components/ui';
import { formatDateTime } from '../utils/dateUtils';

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getDashboardSummary()
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const kpis = data?.kpis;

  const stats = kpis
    ? [
        {
          title: 'Total Medicines',
          value: kpis.totalMedicines,
          subtitle: `${kpis.totalUnits} total units across ${kpis.activeBranches} branches`,
          icon: <Pill color="#0ea5e9" size={26} />,
        },
        {
          title: 'Low Stock & Expiry Alerts',
          value: kpis.lowStockAlerts + kpis.expiringSoon,
          subtitle: `${kpis.lowStockAlerts} low stock, ${kpis.expiringSoon} expiring/expired`,
          icon: <AlertTriangle color="#f59e0b" size={26} />,
        },
        {
          title: 'Pending AI Recommendations',
          value: kpis.pendingRecommendations,
          subtitle: `${kpis.pendingOperations} pending transfers/purchases`,
          icon: <Bot color="#8b5cf6" size={26} />,
        },
        {
          title: "Today's Sales",
          value: `EGP ${kpis.todaySalesEgp.toLocaleString()}`,
          subtitle: `${kpis.activeBranches} connected branches`,
          icon: <TrendingUp color="#10b981" size={26} />,
        },
      ]
    : [];

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Centralized multi-branch inventory status and AI agent alerts"
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link
              to="/recommendations"
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                backgroundColor: '#0ea5e9',
                color: '#fff',
                textDecoration: 'none',
                fontWeight: 600,
                fontSize: '14px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Bot size={16} /> Review AI Queue
            </Link>
            <Link
              to="/operations"
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                backgroundColor: '#fff',
                color: '#0f172a',
                border: '1px solid #cbd5e1',
                textDecoration: 'none',
                fontWeight: 600,
                fontSize: '14px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <ArrowLeftRight size={16} /> Transfers & Purchases
            </Link>
          </div>
        }
      />

      <AsyncState loading={loading} error={error}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '16px',
            marginBottom: '20px',
          }}
        >
          {stats.map((item) => (
            <StatCard key={item.title} {...item} />
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '16px',
          }}
        >
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', color: '#0f172a' }}>Urgent Low Stock</h3>
              <Link to="/alerts" style={{ color: '#0ea5e9', fontSize: '13px', fontWeight: 600 }}>
                View all alerts
              </Link>
            </div>
            {data?.recentAlerts?.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>All branches are above minimum threshold.</p>
            ) : (
              <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {data?.recentAlerts?.map((item) => (
                  <li
                    key={`${item.branchId}-${item.medicineId}-${item.batchNumber}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>{item.medicineName}</div>
                      <div style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Building2 size={12} /> {item.branchName} • Batch {item.batchNumber}
                      </div>
                    </div>
                    <StatusBadge status="rejected" label={`${item.quantity} / ${item.minThreshold} min`} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', color: '#0f172a' }}>Recent Audit Trail</h3>
              <Link to="/reports" style={{ color: '#0ea5e9', fontSize: '13px', fontWeight: 600 }}>
                Full reports
              </Link>
            </div>
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {data?.recentAudit?.map((log) => (
                <li
                  key={log.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <strong style={{ fontSize: '13px', color: '#0f172a' }}>{log.action}</strong>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>{formatDateTime(log.timestamp)}</span>
                  </div>
                  <div style={{ fontSize: '13px', color: '#475569', marginTop: '4px' }}>
                    {log.actor} — {log.target}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </AsyncState>
    </div>
  );
}
