import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bot,
  Calendar,
  Package,
  Pill,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { getDashboardSummary, getReportsOverview, getTodaySales } from '../services/pharmacyApi';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { AsyncState, Card, StatCard } from '../components/ui';
import GlassFolder from '../components/ui/GlassFolder';
import { DonutChart, SalesChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

export default function Dashboard() {
  const { tr } = usePreferences();
  const [summary, setSummary] = useState(null);
  const [reports, setReports] = useState(null);
  const [todaySales, setTodaySales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const canViewSales = ['admin', 'manager', 'pharmacist'].includes(user?.role);

  useEffect(() => {
    Promise.all([
      getDashboardSummary(),
      getReportsOverview(),
      canViewSales ? getTodaySales() : Promise.resolve({ items: [] }),
    ])
      .then(([sum, rep, salesRes]) => {
        setSummary(sum);
        setReports(rep);
        setTodaySales(salesRes.items || []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [canViewSales]);

  const kpis = summary?.kpis;
  const totalBranchUnits = (reports?.branchStock || []).reduce((s, b) => s + b.units, 0);
  const donutSegments = (reports?.branchStock || []).map((b) => ({
    label: b.branchName.split(' ')[0],
    value: b.units,
  }));

  return (
    <div>
      {/* Hero Welcome Banner */}
      <div
        style={{
          position: 'relative',
          borderRadius: '22px',
          padding: '24px 28px',
          marginBottom: '18px',
          background:
            'radial-gradient(circle at 82% 30%, rgba(56, 189, 248, 0.22) 0%, rgba(139, 92, 246, 0.14) 38%, rgba(18, 27, 54, 0.88) 100%)',
          border: '1px solid rgba(125, 165, 255, 0.18)',
          boxShadow: '0 16px 38px rgba(3, 8, 24, 0.35)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          overflow: 'hidden',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 800, color: '#f8fafc', letterSpacing: '-0.4px' }}>
              {tr(`Welcome back, ${user?.name || 'User'}!`, `مرحباً بعودتك، ${user?.name || 'المستخدم'}!`)}
            </h1>
            <Sparkles size={20} color="#fbbf24" />
          </div>
          <p style={{ margin: '6px 0 0', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
            {tr("Here's what's happening at your pharmacy today.", 'إليك ملخص أداء صيدلياتك اليوم.')}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
          {/* Decorative Pharmacy Pill Bottle SVG */}
          <svg viewBox="0 0 110 70" width="98" height="62" aria-hidden="true" style={{ opacity: 0.9 }}>
            <defs>
              <linearGradient id="bottleGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#a5b4fc" />
                <stop offset="100%" stopColor="#6366f1" />
              </linearGradient>
              <linearGradient id="pillCyan" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#67e8f9" />
                <stop offset="100%" stopColor="#3b82f6" />
              </linearGradient>
            </defs>
            <g transform="rotate(-10 55 35)">
              <rect x="42" y="6" width="26" height="9" rx="3" fill="#475569" />
              <rect x="37" y="14" width="36" height="44" rx="9" fill="url(#bottleGrad)" />
              <rect x="48" y="29" width="14" height="4" rx="2" fill="#e0e7ff" />
              <rect x="53" y="24" width="4" height="14" rx="2" fill="#e0e7ff" />
            </g>
            <rect x="14" y="46" width="20" height="10" rx="5" transform="rotate(-24 24 51)" fill="#c084fc" />
            <rect x="78" y="42" width="22" height="10" rx="5" transform="rotate(28 89 47)" fill="url(#pillCyan)" />
          </svg>

          {isAdmin && (
            <Link
              to="/operations"
              className="btn-pill btn-pill-dark"
              style={{
                background: 'linear-gradient(135deg, #67e8f9, #38bdf8)',
                color: '#06182c',
                boxShadow: '0 8px 22px rgba(56, 189, 248, 0.35)',
                fontWeight: 700,
              }}
            >
              <ArrowLeftRight size={15} /> {tr('New Transfer', 'تحويل جديد')}
            </Link>
          )}
        </div>
      </div>

      <AsyncState loading={loading} error={error}>
        {kpis && (
          <div className="kpi-grid">
            <StatCard
              title={tr("Today's Sales", 'مبيعات اليوم')}
              value={`EGP ${kpis.todaySalesEgp.toLocaleString()}`}
              subtitle={tr(`↑ ${kpis.todayUnitsSold ?? 0} units today`, `↑ ${kpis.todayUnitsSold ?? 0} وحدة اليوم`)}
              tone="rgba(16, 185, 129, 0.16)"
              accent="#34d399"
              icon={<TrendingUp size={17} />}
              to={isAdmin ? '/reports' : undefined}
            />
            <StatCard
              title={tr('Available Stock', 'المخزون المتاح')}
              value={tr(`${kpis.totalUnits} Units`, `${kpis.totalUnits} وحدة`)}
              subtitle={tr(`↑ ${kpis.totalMedicines} Medicines`, `↑ ${kpis.totalMedicines} دواء`)}
              tone="rgba(56, 189, 248, 0.16)"
              accent="#38bdf8"
              icon={<Pill size={17} />}
              to={isAdmin ? '/inventory' : undefined}
            />
            <StatCard
              title={tr('Low Stock & Expiry', 'النواقص والصلاحية')}
              value={kpis.lowStockAlerts + kpis.expiringSoon}
              subtitle={tr(`${kpis.lowStockAlerts} low • ${kpis.expiringSoon} expiring`, `${kpis.lowStockAlerts} نقص • ${kpis.expiringSoon} قرب انتهاء`)}
              tone="rgba(251, 146, 60, 0.16)"
              accent="#fb923c"
              icon={<AlertTriangle size={17} />}
              to={isAdmin ? '/alerts' : undefined}
            />
            <StatCard
              title={tr('Pending Suggestions', 'التوصيات المعلقة')}
              value={kpis.pendingRecommendations}
              subtitle={tr('↑ Review Soon', '↑ بانتظار المراجعة')}
              tone="rgba(139, 92, 246, 0.18)"
              accent="#a78bfa"
              icon={<Bot size={17} />}
              to={isAdmin ? '/recommendations' : undefined}
            />
          </div>
        )}

        <div className="dashboard-charts-grid">
          <Card style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <BarChart3 size={17} color="#38bdf8" /> {tr('Stock Distribution', 'توزيع المخزون')}
              </h3>
              {isAdmin && (
                <Link to="/branches" className="topbar-pill" style={{ textDecoration: 'none', padding: '5px 12px' }}>
                  {tr('Branches', 'الفروع')}
                </Link>
              )}
            </div>
            <DonutChart
              segments={donutSegments}
              centerLabel={tr('Total', 'الإجمالي')}
              centerValue={totalBranchUnits.toLocaleString()}
            />
          </Card>

          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Calendar size={17} color="#a78bfa" /> {tr('Monthly Sales Overview', 'ملخص المبيعات الشهري')}
              </h3>
              <Link to="/reports" className="topbar-pill" style={{ textDecoration: 'none', padding: '5px 12px' }}>
                {tr('Full Report →', 'التقرير الكامل ←')}
              </Link>
            </div>
            <SalesChart items={reports?.salesByDay || []} emptyMessage={tr('No sales recorded yet.', 'لا توجد مبيعات مسجلة بعد.')} />
          </Card>
        </div>

        {/* Bottom Row: Today's Sales Details + Quick Actions */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isAdmin ? 'minmax(320px, 1.8fr) minmax(250px, 1fr)' : '1fr',
            alignItems: 'start',
            gap: '16px',
            marginTop: '16px',
          }}
        >
          {canViewSales && (
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ShoppingCart size={17} color="#38bdf8" /> {tr("Today's Sales Details", 'تفاصيل مبيعات اليوم')}
                </h3>
                <Link to="/reports" className="topbar-pill" style={{ textDecoration: 'none', padding: '5px 12px' }}>
                  {tr('View All →', 'عرض الكل ←')}
                </Link>
              </div>

              {todaySales.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13.5px' }}>
                  {tr('No sales recorded today yet.', 'لا توجد مبيعات مسجلة اليوم بعد.')}
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>{tr('Medicine', 'الدواء')}</th>
                        <th>{tr('Branch', 'الفرع')}</th>
                        <th>{tr('Batch', 'التشغيلة')}</th>
                        <th>{tr('Qty', 'الكمية')}</th>
                        <th>{tr('Unit Price', 'سعر الوحدة')}</th>
                        <th>{tr('Total Price', 'الإجمالي')}</th>
                        <th>{tr('Sold By', 'البائع')}</th>
                        <th>{tr('Time', 'الوقت')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {todaySales.map((sale) => (
                        <tr key={sale.id}>
                          <td style={{ fontWeight: 600 }}>{sale.medicineName}</td>
                          <td>{sale.branchName}</td>
                          <td>{sale.batchNumber}</td>
                          <td style={{ fontWeight: 600 }}>{sale.quantity} {sale.unit}</td>
                          <td>EGP {sale.unitPrice.toLocaleString()}</td>
                          <td style={{ color: '#34d399', fontWeight: 700 }}>EGP {sale.totalPrice.toLocaleString()}</td>
                          <td>{sale.soldBy}</td>
                          <td style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>{formatDateTime(sale.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {isAdmin && (
            <GlassFolder
              label={tr('Quick Actions', 'إجراءات سريعة')}
              meta={tr('4 shortcuts', '4 اختصارات')}
              files={[
                { href: '/medicines', name: tr('Add Medicine', 'إضافة دواء'), icon: Package, color: '#38bdf8' },
                { href: '/operations', name: tr('Transfer Stock', 'تحويل مخزون'), icon: ArrowLeftRight, color: '#34d399' },
                { href: '/reports', name: tr('View Reports', 'عرض التقارير'), icon: BarChart3, color: '#a78bfa' },
                { href: '/users', name: tr('Users & Roles', 'المستخدمون'), icon: Users, color: '#fbbf24' },
              ]}
            />
          )}
        </div>
      </AsyncState>
    </div>
  );
}
