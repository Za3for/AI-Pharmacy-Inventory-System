import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bot,
  Building2,
  Calendar,
  ClipboardCheck,
  Package,
  Pill,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import {
  getBranches,
  getDashboardSummary,
  getPurchases,
  getRecommendations,
  getReportsOverview,
  getTodaySales,
  getTransfers,
  getUsers,
} from '../services/pharmacyApi';
import { getAiAlerts } from '../services/agentMonitoringApi';
import { canManageAdmin, getRoleLabel, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import AdminActionCenter from '../components/AdminActionCenter';
import { AsyncState, Button, Card, StatCard, StatusBadge } from '../components/ui';
import GlassFolder from '../components/ui/GlassFolder';
import { DonutChart, SalesChart } from '../components/Charts';
import { formatDateTime } from '../utils/dateUtils';

export default function Dashboard() {
  const { tr, isRtl } = usePreferences();
  const [summary, setSummary] = useState(null);
  const [reports, setReports] = useState(null);
  const [todaySales, setTodaySales] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [recs, setRecs] = useState([]);
  const [adminMeta, setAdminMeta] = useState({ branchesCount: 0, usersCount: 0, criticalAlertsCount: 0 });
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const user = getUser();
  const role = user?.role || '';
  const isAdmin = canManageAdmin(user);
  const isManager = role === 'manager' || role === 'branch_manager';
  const isPharmacist = role === 'pharmacist';
  const isInventoryStaff = !isAdmin && !isManager && !isPharmacist;
  const canViewSales = isAdmin || isManager || isPharmacist;
  const canViewOps = isAdmin || isManager || isInventoryStaff;

  const loadAll = () => {
    setError('');
    setLoading(true);
    return Promise.all([
      getDashboardSummary(),
      getReportsOverview(),
      canViewSales ? getTodaySales().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      canViewOps ? getTransfers().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      canViewOps ? getPurchases().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      getRecommendations().catch(() => ({ items: [] })),
      isAdmin ? getBranches().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      isAdmin ? getUsers().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      isAdmin ? getAiAlerts({ severity: 'Critical', status: 'Open' }).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
    ])
      .then(([sum, rep, salesRes, trRes, puRes, recRes, brRes, usRes, critRes]) => {
        setSummary(sum);
        setReports(rep);
        setTodaySales(salesRes.items || []);
        setTransfers(trRes.items || []);
        setPurchases(puRes.items || []);
        setRecs(recRes.items || []);
        if (isAdmin) {
          const criticalItems = Array.isArray(critRes) ? critRes : (critRes?.items || []);
          setAdminMeta({
            branchesCount: (brRes.items || []).length,
            usersCount: (usRes.items || []).length,
            criticalAlertsCount: criticalItems.length,
          });
        }
        setLastUpdated(new Date());
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const rawKpis = summary?.kpis || {};
  const todayLocalKey = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const todayChartRow = (reports?.salesByDay || []).find((row) => row.label === todayLocalKey);
  const kpis = {
    ...rawKpis,
    todaySalesEgp: todayChartRow ? todayChartRow.revenueEgp : (rawKpis.todaySalesEgp || 0),
    todayUnitsSold: todayChartRow ? todayChartRow.units : (rawKpis.todayUnitsSold || 0),
  };
  const totalBranchUnits = (reports?.branchStock || []).reduce((s, b) => s + b.units, 0);
  const donutSegments = (reports?.branchStock || []).map((b) => ({
    label: b.branchName.split(' ')[0],
    value: b.units,
  }));

  const pendingTransfers = transfers.filter((t) => t.status === 'pending');
  const incomingShipments = transfers.filter(
    (t) => ['approved', 'in_transit'].includes(t.status) && (!user?.branchId || Number(t.toBranchId) === Number(user.branchId)),
  );
  const pendingPurchases = purchases.filter((p) => p.status === 'pending');
  const receivingTasks = purchases.filter((p) => ['approved', 'ordered', 'partially_received'].includes(p.status));
  const pendingRecs = recs.filter((r) => r.status === 'pending');

  const roleSubtitle = isAdmin
    ? tr('Central Network Command — All Branches Live Overview', 'لوحة القيادة المركزية — متابعة شاملة لجميع الفروع')
    : isManager
      ? tr(`Branch Manager Console — ${user?.branchName || 'Assigned Branch'}`, `لوحة مدير الفرع — ${user?.branchName || 'الفرع'}`)
      : isPharmacist
        ? tr(`Pharmacist Desk — ${user?.branchName || 'Assigned Branch'}`, `مكتب الصيدلي — ${user?.branchName || 'الفرع'}`)
        : tr(`Warehouse & Stock Desk — ${user?.branchName || 'Assigned Branch'}`, `مكتب المخزن والتشغيل — ${user?.branchName || 'الفرع'}`);

  return (
    <div>
      {/* Hero Welcome Banner */}
      <div
        style={{
          position: 'relative',
          borderRadius: '22px',
          padding: '22px 26px',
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
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '25px', fontWeight: 800, color: '#f8fafc', letterSpacing: '-0.4px' }}>
              {tr(`Welcome back, ${user?.name || 'User'}!`, `مرحباً بعودتك، ${user?.name || 'المستخدم'}!`)}
            </h1>
            <Sparkles size={19} color="#fbbf24" />
            <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.35)', color: '#7dd3fc' }}>
              {getRoleLabel(role, isRtl)}
            </span>
          </div>
          <p style={{ margin: '6px 0 0', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
            {roleSubtitle}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {lastUpdated && (
            <span className="topbar-pill">
              <Calendar size={14} color="#38bdf8" />
              <span>{tr('Updated:', 'آخر تحديث:')} {lastUpdated.toLocaleTimeString()}</span>
            </span>
          )}
          <Button variant="secondary" onClick={loadAll} disabled={loading}>
            <RefreshCw size={14} /> {tr('Refresh', 'تحديث')}
          </Button>
        </div>
      </div>

      <AsyncState loading={loading} error={error}>
        {summary && (
          <>
            {/* ================= A. ADMIN DASHBOARD ================= */}
            {isAdmin && (
              <>
                <div className="kpi-grid" style={{ marginBottom: '18px' }}>
                  <StatCard title={tr('Total Branches', 'إجمالي الفروع')} value={adminMeta.branchesCount} subtitle={tr('Active chain', 'سلسلة الفروع')} accent="#34d399" icon={<Building2 size={18} />} />
                  <StatCard title={tr('Total Users', 'إجمالي المستخدمين')} value={adminMeta.usersCount} subtitle={tr('All roles', 'كل الأدوار')} accent="#a78bfa" icon={<Users size={18} />} />
                  <StatCard title={tr('Total Inventory', 'إجمالي المخزون')} value={`${(kpis.totalUnits || 0).toLocaleString()} ${tr('Units', 'وحدة')}`} subtitle={`${kpis.totalMedicines || 0} ${tr('Medicines', 'دواء')}`} accent="#10b981" icon={<Package size={18} />} />
                  <StatCard title={tr('Today Sales', 'مبيعات اليوم')} value={`EGP ${(kpis.todaySalesEgp || 0).toLocaleString()}`} subtitle={`${kpis.todayUnitsSold || 0} ${tr('units today', 'وحدة اليوم')}`} accent="#38bdf8" icon={<ShoppingCart size={18} />} />
                  <StatCard title={tr('Critical Alerts', 'تنبيهات حرجة')} value={adminMeta.criticalAlertsCount ?? 0} subtitle={`${kpis.expiringSoon || 0} ${tr('expiring', 'قريب الانتهاء')}`} accent="#fb7185" icon={<AlertTriangle size={18} />} />
                  <StatCard title={tr('Pending Approvals', 'موافقات معلقة')} value={(kpis.pendingRecommendations || 0) + (kpis.pendingOperations || 0)} subtitle={tr('Recs + Transfers + POs', 'توصيات وتحويلات وشراء')} accent="#fbbf24" icon={<Bot size={18} />} />
                </div>

                {/* Centralized Admin Action Center */}
                <AdminActionCenter onActionCompleted={loadAll} />
              </>
            )}

            {/* ================= B. BRANCH MANAGER DASHBOARD ================= */}
            {isManager && (
              <>
                <div className="kpi-grid" style={{ marginBottom: '18px' }}>
                  <StatCard title={tr('Branch Stock', 'مخزون الفرع')} value={`${(kpis.totalUnits || 0).toLocaleString()} ${tr('Units', 'وحدة')}`} subtitle={`${kpis.totalMedicines || 0} ${tr('Medicines', 'دواء')}`} accent="#34d399" icon={<Package size={18} />} />
                  <StatCard title={tr('Low Stock', 'نواقص الفرع')} value={kpis.lowStockAlerts || 0} subtitle={tr('Below min level', 'أقل من الحد الأدنى')} accent="#fb7185" icon={<AlertTriangle size={18} />} />
                  <StatCard title={tr('Expiring Soon', 'قريب الانتهاء')} value={kpis.expiringSoon || 0} subtitle={tr('Within 30 days', 'خلال 30 يوم')} accent="#fbbf24" icon={<Pill size={18} />} />
                  <StatCard title={tr("Today's Sales", 'مبيعات اليوم')} value={`EGP ${(kpis.todaySalesEgp || 0).toLocaleString()}`} subtitle={`${kpis.todayUnitsSold || 0} ${tr('units', 'وحدة')}`} accent="#10b981" icon={<ShoppingCart size={18} />} />
                  <StatCard title={tr('Pending Transfers', 'تحويلات معلقة')} value={pendingTransfers.length} subtitle={tr('Awaiting review', 'بانتظار المراجعة')} accent="#a78bfa" icon={<ArrowLeftRight size={18} />} />
                  <StatCard title={tr('Pending Recs & POs', 'توصيات وطلبات شراء')} value={pendingRecs.length + pendingPurchases.length} subtitle={tr('Branch queue', 'قائمة الفرع')} accent="#38bdf8" icon={<Bot size={18} />} />
                </div>

                <Card style={{ marginBottom: '18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>{tr('Branch Operations Center', 'مركز عمليات الفرع')}</h3>
                      <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                        {tr('Review pending branch transfers, purchase orders, AI recommendations, and stock alerts.', 'مراجعة طلبات التحويل والشراء وتوصيات الذكاء الاصطناعي وتنبيهات الفرع.')}
                      </p>
                    </div>
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: '999px',
                        background: (kpis.lowStockAlerts || 0) > 0 ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.16)',
                        color: (kpis.lowStockAlerts || 0) > 0 ? '#fbbf24' : '#34d399',
                        border: `1px solid ${(kpis.lowStockAlerts || 0) > 0 ? 'rgba(245, 158, 11, 0.35)' : 'rgba(16, 185, 129, 0.35)'}`,
                      }}
                    >
                      {(kpis.lowStockAlerts || 0) > 0
                        ? tr(`${kpis.lowStockAlerts} alerts need attention`, `${kpis.lowStockAlerts} تنبيهات تحتاج متابعة`)
                        : tr('Branch Status: All systems running well', 'حالة الفرع: كل الأنظمة تعمل بكفاءة')}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                    {[
                      { title: tr('Pending Transfers', 'تحويلات معلقة'), count: pendingTransfers.length, to: '/operations?tab=transfers', color: '#f59e0b', action: tr('Review', 'مراجعة') },
                      { title: tr('Pending Purchases', 'طلبات شراء معلقة'), count: pendingPurchases.length, to: '/operations?tab=purchases', color: '#10b981', action: tr('Review', 'مراجعة') },
                      { title: tr('AI Recommendations', 'توصيات الذكاء الاصطناعي'), count: pendingRecs.length, to: '/recommendations', color: '#a78bfa', action: tr('Review', 'مراجعة') },
                      { title: tr('Branch Alerts', 'تنبيهات الفرع'), count: (kpis.lowStockAlerts || 0) + (kpis.expiringSoon || 0), to: '/alerts', color: '#fb7185', action: tr('View', 'عرض') },
                    ].map((row) => (
                      <div
                        key={row.to}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '12px 14px',
                          borderRadius: '12px',
                          background: 'var(--bg-muted)',
                          border: `1px solid ${row.color}33`,
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>{row.title}</div>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {row.count} {tr('items', 'عناصر')}
                          </div>
                        </div>
                        <Link to={row.to} className="btn-pill btn-pill-soft" style={{ textDecoration: 'none', padding: '6px 12px', fontSize: '12px' }}>
                          {row.action} →
                        </Link>
                      </div>
                    ))}
                  </div>
                </Card>
              </>
            )}

            {/* ================= C. PHARMACIST DASHBOARD ================= */}
            {isPharmacist && (
              <>
                <div className="kpi-grid" style={{ marginBottom: '18px' }}>
                  <StatCard title={tr("Today's Sales", 'مبيعات اليوم')} value={`EGP ${(kpis.todaySalesEgp || 0).toLocaleString()}`} subtitle={`${kpis.todayUnitsSold || 0} ${tr('units today', 'وحدة اليوم')}`} accent="#34d399" icon={<ShoppingCart size={18} />} />
                  <StatCard title={tr('Available Stock', 'المخزون المتاح')} value={`${(kpis.totalUnits || 0).toLocaleString()}`} subtitle={`${kpis.totalMedicines || 0} ${tr('Medicines', 'دواء')}`} accent="#10b981" icon={<Package size={18} />} />
                  <StatCard title={tr('Low Stock Alerts', 'تنبيهات النواقص')} value={kpis.lowStockAlerts || 0} subtitle={tr('Report to Admin', 'إبلاغ الأدمن')} accent="#fb7185" icon={<AlertTriangle size={18} />} />
                  <StatCard title={tr('Expiring Medicines', 'أدوية قريبة الانتهاء')} value={kpis.expiringSoon || 0} subtitle={tr('FEFO priority', 'أولوية الصرف')} accent="#fbbf24" icon={<Pill size={18} />} />
                </div>

                <Card style={{ marginBottom: '18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>{tr('Pharmacist Quick Actions', 'إجراءات الصيدلي السريعة')}</h3>
                      <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                        {tr('Register POS sales & returns or escalate branch shortages directly to Admin.', 'تسجيل المبيعات والمرتجعات أو إرسال بلاغ نواقص للأدمن.')}
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <Link to="/sales" className="btn-pill btn-pill-dark" style={{ textDecoration: 'none' }}>
                        <ShoppingCart size={15} /> {tr('Open Sales & Returns POS', 'فتح نقطة البيع والمرتجعات')}
                      </Link>
                      <Link to="/inventory" className="btn-pill btn-pill-soft" style={{ textDecoration: 'none' }}>
                        <Pill size={15} /> {tr('Check Stock', 'فحص المخزون')}
                      </Link>
                      <Link to="/recommendations" className="btn-pill btn-pill-soft" style={{ textDecoration: 'none' }}>
                        <Bot size={15} /> {tr('Report Shortage', 'إبلاغ بنواقص')}
                      </Link>
                      <Link to="/reports" className="btn-pill btn-pill-soft" style={{ textDecoration: 'none' }}>
                        <BarChart3 size={15} /> {tr('View Reports', 'عرض التقارير')}
                      </Link>
                    </div>
                  </div>
                </Card>
              </>
            )}

            {/* ================= D. INVENTORY STAFF DASHBOARD ================= */}
            {isInventoryStaff && (
              <>
                <div className="kpi-grid" style={{ marginBottom: '18px' }}>
                  <StatCard title={tr('Current Stock', 'الرصيد الحالي')} value={`${(kpis.totalUnits || 0).toLocaleString()} ${tr('Units', 'وحدة')}`} subtitle={`${kpis.totalMedicines || 0} ${tr('Medicines', 'دواء')}`} accent="#34d399" icon={<Package size={18} />} />
                  <StatCard title={tr('Low Stock Items', 'أصناف منخفضة')} value={kpis.lowStockAlerts || 0} subtitle={`${kpis.expiringSoon || 0} ${tr('expiring', 'قريب الانتهاء')}`} accent="#fb7185" icon={<AlertTriangle size={18} />} />
                  <StatCard title={tr('Pending Transfers', 'تحويلات معلقة')} value={pendingTransfers.length} subtitle={tr('Requested', 'قيد الانتظار')} accent="#fbbf24" icon={<ArrowLeftRight size={18} />} />
                  <StatCard title={tr('Pending Purchases', 'طلبات شراء معلقة')} value={pendingPurchases.length} subtitle={tr('Awaiting approval', 'بانتظار الاعتماد')} accent="#a78bfa" icon={<ShoppingCart size={18} />} />
                  <StatCard title={tr('Incoming Shipments', 'شحنات واردة')} value={incomingShipments.length} subtitle={tr('In transit / approved', 'في الطريق / معتمدة')} accent="#10b981" icon={<Truck size={18} />} />
                  <StatCard title={tr('Receiving Tasks', 'مهام الاستلام')} value={receivingTasks.length} subtitle={tr('Purchase deliveries', 'توريدات قيد الاستلام')} accent="#38bdf8" icon={<ClipboardCheck size={18} />} />
                </div>

                <Card style={{ marginBottom: '18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>{tr('Warehouse Quick Workflows', 'إجراءات المخزن السريعة')}</h3>
                      <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                        {tr('Create transfer or purchase requests, track shipment status, and confirm incoming stock.', 'إنشاء طلبات التحويل والشراء، متابعة حالة الشحنات، وتأكيد الاستلام.')}
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <Link to="/operations?tab=transfers" className="btn-pill btn-pill-dark" style={{ textDecoration: 'none' }}>
                        <ArrowLeftRight size={15} /> {tr('Create Transfer Request', 'طلب تحويل')}
                      </Link>
                      <Link to="/operations?tab=purchases" className="btn-pill btn-pill-soft" style={{ textDecoration: 'none' }}>
                        <ShoppingCart size={15} /> {tr('Create Purchase Request', 'طلب شراء')}
                      </Link>
                      <Link to="/operations?tab=receiving" className="btn-pill btn-pill-soft" style={{ textDecoration: 'none' }}>
                        <ClipboardCheck size={15} /> {tr('Receiving Tasks', 'مهام الاستلام')}
                      </Link>
                    </div>
                  </div>
                </Card>
              </>
            )}

            {/* Shared Analytics / Stock Visuals */}
            <div className="dashboard-charts-grid" style={{ marginBottom: '18px' }}>
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>
                    {isAdmin ? tr('Branch Performance & Stock Share', 'أداء الفروع وتوزيع المخزون') : tr('Branch Stock Distribution', 'توزيع مخزون الفرع')}
                  </h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {totalBranchUnits.toLocaleString()} {tr('units', 'وحدة')}
                  </span>
                </div>
                <DonutChart segments={donutSegments} centerLabel={tr('Total', 'الإجمالي')} centerValue={totalBranchUnits.toLocaleString()} />
              </Card>

              {canViewSales ? (
                <Card>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>{tr('Monthly Sales Overview', 'نظرة عامة على المبيعات')}</h3>
                    <Link to="/reports" style={{ fontSize: '12.5px', color: 'var(--forest)', fontWeight: 600, textDecoration: 'none' }}>
                      {tr('View reports →', 'عرض التقارير ←')}
                    </Link>
                  </div>
                  <SalesChart items={reports?.salesByDay || []} />
                </Card>
              ) : (
                <Card>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>{tr('Incoming & Pending Operations', 'العمليات الواردة والمعلقة')}</h3>
                    <Link to="/operations" style={{ fontSize: '12.5px', color: 'var(--forest)', fontWeight: 600, textDecoration: 'none' }}>
                      {tr('Open Operations →', 'فتح العمليات ←')}
                    </Link>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {[...incomingShipments, ...pendingTransfers].slice(0, 5).map((t) => (
                      <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-muted)' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '13px' }}>{t.medicineName} ({t.quantity} {tr('units', 'وحدة')})</div>
                          <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{t.fromBranchName} → {t.toBranchName}</div>
                        </div>
                        <StatusBadge status={t.status} />
                      </div>
                    ))}
                    {incomingShipments.length === 0 && pendingTransfers.length === 0 && (
                      <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '13px' }}>{tr('No active transfers for this branch.', 'لا توجد تحويلات نشطة لهذا الفرع.')}</p>
                    )}
                  </div>
                </Card>
              )}
            </div>

            {/* Recent Sales Transactions (Admin, Manager, Pharmacist) */}
            {canViewSales && (
              <Card style={{ marginBottom: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                  <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>{tr("Recent Sales Transactions", 'أحدث عمليات البيع')}</h3>
                  <Link to="/sales" style={{ fontSize: '12.5px', color: 'var(--forest)', fontWeight: 600, textDecoration: 'none' }}>
                    {tr('Go to Sales & Returns →', 'الذهاب للمبيعات والمرتجعات ←')}
                  </Link>
                </div>
                {todaySales.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '13px' }}>{tr('No sales recorded today yet.', 'لم يتم تسجيل مبيعات اليوم بعد.')}</p>
                ) : (
                  <div className="table-scroll">
                    <table className="clean-table">
                      <thead>
                        <tr>
                          <th>{tr('Time', 'الوقت')}</th>
                          <th>{tr('Medicine', 'الدواء')}</th>
                          <th>{tr('Branch', 'الفرع')}</th>
                          <th>{tr('Qty', 'الكمية')}</th>
                          <th>{tr('Total', 'الإجمالي')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {todaySales.slice(0, 6).map((s) => (
                          <tr key={s.id}>
                            <td style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>{formatDateTime(s.createdAt)}</td>
                            <td style={{ fontWeight: 600 }}>{s.medicineName}</td>
                            <td>{s.branchName}</td>
                            <td>{s.quantity}</td>
                            <td style={{ fontWeight: 700 }}>EGP {s.totalPrice.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            )}

            {/* Quick Navigation Folder Shortcuts */}
            <Card>
              <div style={{ marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700 }}>{tr('Quick Workspace Shortcuts', 'اختصارات سريعة')}</h3>
              </div>
              {(() => {
                const shortcutFiles = [
                  { href: '/inventory', name: tr('Inventory', 'المخزون'), color: '#38bdf8', icon: Pill },
                  ...(canViewOps ? [{ href: '/recommendations', name: tr('AI Recommendations', 'التوصيات'), color: '#a78bfa', icon: Bot }] : []),
                  ...(canViewOps ? [{ href: '/operations', name: tr('Operations', 'العمليات'), color: '#f59e0b', icon: ArrowLeftRight }] : []),
                  ...(canViewSales ? [{ href: '/sales', name: tr('Sales & Returns', 'المبيعات'), color: '#10b981', icon: TrendingUp }] : []),
                  ...(isAdmin ? [{ href: '/ai-monitoring', name: tr('AI Monitoring', 'مراقبة الـ AI'), color: '#ec4899', icon: Activity }] : []),
                  ...(canViewOps && canViewSales ? [{ href: '/reports', name: tr('Reports', 'التقارير'), color: '#6366f1', icon: BarChart3 }] : []),
                ];
                return (
                  <div style={{ maxWidth: '560px' }}>
                    <GlassFolder
                      label={tr('Quick Actions', 'إجراءات سريعة')}
                      meta={`${shortcutFiles.length} ${tr('shortcuts', 'اختصارات')}`}
                      files={shortcutFiles}
                    />
                  </div>
                );
              })()}
            </Card>
          </>
        )}
      </AsyncState>
    </div>
  );
}
