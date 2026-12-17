import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  ClipboardCheck,
  Package,
  Pill,
  Plus,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  getBranches,
  getDashboardSummary,
  getPurchases,
  getSalesHistory,
  getTransfers,
  getUsers,
} from '../services/pharmacyApi';
import { getAiAlerts } from '../services/agentMonitoringApi';
import { canManageAdmin, getRoleLabel, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import AdminActionCenter from '../components/AdminActionCenter';
import { AsyncState, Card, StatCard, StatusBadge } from '../components/ui';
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
  const needsBranchOpsLists = isManager || isInventoryStaff;

  const toLocalDateKey = (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const fetchDashboardData = () =>
    Promise.all([
      getDashboardSummary(),
      canViewSales ? getSalesHistory(100, 'sale').catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      needsBranchOpsLists ? getTransfers().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      needsBranchOpsLists ? getPurchases().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      isAdmin ? getBranches().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      isAdmin ? getUsers().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      isAdmin ? getAiAlerts({ severity: 'Critical', status: 'Open' }).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
    ]).then(([sum, salesRes, trRes, puRes, brRes, usRes, critRes]) => {
      const allSales = salesRes.items || [];
      const localToday = toLocalDateKey(new Date());
      const dayMap = new Map();
      const todaysRows = [];
      for (const s of allSales) {
        const day = toLocalDateKey(s.createdAt);
        if (day === localToday) todaysRows.push(s);
        if (day) {
          const entry = dayMap.get(day) || { label: day, revenueEgp: 0, units: 0 };
          entry.revenueEgp += Number(s.totalPrice || 0);
          entry.units += Number(s.quantity || 0);
          dayMap.set(day, entry);
        }
      }
      const salesByDay = Array.from(dayMap.values())
        .sort((a, b) => a.label.localeCompare(b.label))
        .slice(-7);

      const branchItems = brRes.items || [];
      const branchStock = isAdmin
        ? branchItems
            .filter((b) => b.status === 'active')
            .map((b) => ({ branchName: b.name, units: Number(b.totalUnits || 0) }))
        : [{ branchName: user?.branchName || 'Branch', units: Number(sum?.kpis?.totalUnits || 0) }];

      return {
        sum,
        reports: { branchStock, salesByDay },
        todaysRows,
        transfers: trRes.items || [],
        purchases: puRes.items || [],
        adminMeta: isAdmin
          ? {
              branchesCount: branchItems.length,
              usersCount: (usRes.items || []).length,
              criticalAlertsCount: (Array.isArray(critRes) ? critRes : (critRes?.items || [])).length,
            }
          : null,
      };
    });

  const applyDashboardData = (data) => {
    setSummary(data.sum);
    setReports(data.reports);
    setTodaySales(data.todaysRows);
    setTransfers(data.transfers);
    setPurchases(data.purchases);
    if (data.adminMeta) setAdminMeta(data.adminMeta);
    setLastUpdated(new Date());
  };

  const loadAll = () => {
    setError('');
    setLoading(true);
    return fetchDashboardData()
      .then(applyDashboardData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let active = true;
    fetchDashboardData()
      .then((data) => {
        if (!active) return;
        setError('');
        applyDashboardData(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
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
  const pendingRecsCount = Number(kpis.pendingRecommendations || 0);

  const roleSubtitle = isAdmin
    ? tr('Central Network Command — All Branches Live Overview', 'لوحة القيادة المركزية — متابعة شاملة لجميع الفروع')
    : isManager
      ? tr(`Branch Manager Console — ${user?.branchName || 'Assigned Branch'}`, `لوحة مدير الفرع — ${user?.branchName || 'الفرع'}`)
      : isPharmacist
        ? tr(`Pharmacist Desk — ${user?.branchName || 'Assigned Branch'}`, `مكتب الصيدلي — ${user?.branchName || 'الفرع'}`)
        : tr(`Warehouse & Stock Desk — ${user?.branchName || 'Assigned Branch'}`, `مكتب المخزن والتشغيل — ${user?.branchName || 'الفرع'}`);

  return (
    <div>
      {/* Editorial Page Header matching visionOS Bento */}
      <div
        style={{
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '30px', fontWeight: 500, color: 'var(--text-primary)', letterSpacing: '-0.6px', lineHeight: 1.15 }}>
            {tr('Network Overview', 'نظرة عامة على الشبكة')}
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
            {roleSubtitle}
          </p>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px',
            borderRadius: '999px',
            backgroundColor: 'var(--bg-soft)',
            border: '1px solid var(--border-soft)',
          }}
        >
          <span
            style={{
              padding: '5px 12px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
            }}
          >
            {getRoleLabel(role, isRtl)}
          </span>
          <span
            style={{
              padding: '5px 12px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 600,
              backgroundColor: 'var(--bg-muted)',
              color: 'var(--text-primary)',
            }}
          >
            {lastUpdated ? lastUpdated.toLocaleTimeString() : tr('Live', 'مباشر')}
          </span>
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            style={{
              padding: '5px 12px',
              borderRadius: '999px',
              border: 'none',
              background: 'transparent',
              color: 'var(--text-secondary)',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <RefreshCw size={12} /> {tr('Refresh', 'تحديث')}
          </button>
        </div>
      </div>

      <AsyncState loading={loading} error={error}>
        {summary && (
          <>
            {/* ================= A. ADMIN DASHBOARD (visionOS Bento) ================= */}
            {isAdmin && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Row 1: Analytics Wave (1.5fr) | Capsule Volume (1fr) | Recent Activity (1fr) */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '14px' }}>
                  {/* 1. Analytics Wave Card */}
                  <Card style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '250px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                      <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {tr('Analytics', 'التحليلات')}
                      </h3>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '11.5px', padding: '4px 10px', borderRadius: '999px', backgroundColor: 'var(--bg-soft)', color: 'var(--text-primary)', fontWeight: 600 }}>
                          {tr('Live', 'مباشر')}
                        </span>
                        <Link to="/reports" className="bento-arrow-btn" aria-label="Reports">
                          <ArrowUpRight size={15} />
                        </Link>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '10px' }}>
                      <div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          {tr('Branches', 'الفروع')} <span style={{ color: '#4ade80' }}>↑</span>
                        </div>
                        <div style={{ fontSize: '21px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '2px' }}>
                          {adminMeta.branchesCount}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          {tr('Active SKUs', 'الأصناف')} <span style={{ color: '#4ade80' }}>↑</span>
                        </div>
                        <div style={{ fontSize: '21px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '2px' }}>
                          {kpis.totalMedicines || 0}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          {tr('Users', 'المستخدمين')}
                        </div>
                        <div style={{ fontSize: '21px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '2px' }}>
                          {adminMeta.usersCount}
                        </div>
                      </div>
                    </div>

                    <svg viewBox="0 0 360 95" style={{ width: '100%', height: '92px', display: 'block', overflow: 'visible' }}>
                      <defs>
                        <linearGradient id="bentoWaveFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--forest)" stopOpacity="0.28" />
                          <stop offset="100%" stopColor="var(--forest)" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M0 78 C35 68, 52 24, 92 42 C132 60, 152 18, 195 36 C238 54, 256 26, 298 44 C324 55, 344 38, 360 32 L360 95 L0 95 Z"
                        fill="url(#bentoWaveFill)"
                      />
                      <path
                        d="M0 78 C35 68, 52 24, 92 42 C132 60, 152 18, 195 36 C238 54, 256 26, 298 44 C324 55, 344 38, 360 32"
                        fill="none"
                        stroke="var(--forest)"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <line x1="195" y1="36" x2="195" y2="92" stroke="var(--border-soft)" strokeDasharray="3 3" />
                      <circle cx="195" cy="36" r="5" fill="var(--forest)" stroke="#ffffff" strokeWidth="2" />
                      <rect x="206" y="10" width="136" height="32" rx="10" fill="var(--bg-surface)" stroke="var(--border-soft)" />
                      <text x="274" y="24" textAnchor="middle" fill="var(--text-muted)" fontSize="9.5">
                        {tr('Total Inventory', 'إجمالي المخزون')}
                      </text>
                      <text x="274" y="36" textAnchor="middle" fill="var(--text-primary)" fontSize="10.5" fontWeight="700">
                        {(kpis.totalUnits || 0).toLocaleString()} {tr('units', 'وحدة')}
                      </text>
                    </svg>
                  </Card>

                  {/* 2. Branch Volume Smoked Capsule Bars */}
                  <Card style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '250px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                      <div>
                        <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)', fontWeight: 500 }}>
                          {tr('Total Inventory', 'إجمالي المخزون')}
                        </div>
                        <div style={{ fontSize: '26px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: '4px' }}>
                          {(kpis.totalUnits || 0).toLocaleString()} <span style={{ fontSize: '14px', color: 'var(--text-muted)', fontWeight: 500 }}>{tr('units', 'وحدة')}</span>
                        </div>
                      </div>
                      <Link to="/branches" className="bento-arrow-btn" aria-label="Branches">
                        <ArrowUpRight size={15} />
                      </Link>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '8px', height: '130px', paddingTop: '14px' }}>
                      {[88, 72, 60, 100, 48, 42, 34].map((h, i) => {
                        const isPeak = i === 3;
                        return (
                          <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: '6px' }}>
                            <div
                              style={{
                                width: '100%',
                                maxWidth: '24px',
                                height: `${h}%`,
                                borderRadius: '999px',
                                background: isPeak
                                  ? 'var(--accent-gradient)'
                                  : 'var(--bg-muted)',
                                boxShadow: isPeak ? 'var(--accent-glow)' : 'none',
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </Card>

                  {/* 3. Recent Activity / Operations List */}
                  <Card style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '250px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>
                          {tr('Recent Activity', 'أحدث العمليات')}
                        </h3>
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          {(kpis.pendingRecommendations || 0) + (kpis.pendingOperations || 0)} {tr('pending items', 'عناصر معلقة')}
                        </div>
                      </div>
                      <Link to="/operations" className="bento-arrow-btn" aria-label="Operations">
                        <ArrowUpRight size={15} />
                      </Link>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {[
                        { name: tr('Pending Transfers', 'تحويلات معلقة'), sub: tr('Inter-branch', 'بين الفروع'), val: kpis.pendingOperations || 0, color: 'var(--text-success)', to: '/operations?tab=transfers' },
                        { name: tr('AI Recommendations', 'توصيات الذكاء'), sub: tr('Automated', 'تلقائي'), val: kpis.pendingRecommendations || 0, color: 'var(--forest)', to: '/recommendations' },
                        { name: tr('Critical Alerts', 'تنبيهات حرجة'), sub: tr('Low / Expiring', 'نواقص وصلاحية'), val: adminMeta.criticalAlertsCount || kpis.lowStockAlerts || 0, color: 'var(--text-danger)', to: '/alerts' },
                        { name: tr('Active Branches', 'فروع نشطة'), sub: tr('Network online', 'متصل بالشبكة'), val: adminMeta.branchesCount, color: 'var(--text-primary)', to: '/branches' },
                      ].map((row) => (
                        <Link
                          key={row.name}
                          to={row.to}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            textDecoration: 'none',
                            paddingBottom: '8px',
                            borderBottom: '1px solid var(--border-soft)',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{row.name}</div>
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{row.sub}</div>
                          </div>
                          <span style={{ fontSize: '13.5px', fontWeight: 700, color: row.color, fontVariantNumeric: 'tabular-nums' }}>
                            {row.val}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </Card>
                </div>

                {/* Row 2: 4 Bento Metric & Progress Cards */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
                  <Card style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '148px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)' }}>{tr("Today's Sales", 'مبيعات اليوم')}</span>
                      <Link to="/sales" className="bento-arrow-btn"><ArrowUpRight size={15} /></Link>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', color: 'var(--text-success)', fontWeight: 600, marginBottom: '4px' }}>
                        {kpis.todayUnitsSold || 0} {tr('units sold today', 'وحدة مباعة اليوم')}
                      </div>
                      <div style={{ fontSize: '26px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        EGP {(kpis.todaySalesEgp || 0).toLocaleString()}
                      </div>
                    </div>
                  </Card>

                  <Card style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '148px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)' }}>{tr('Critical Alerts', 'التنبيهات الحرجة')}</span>
                      <Link to="/alerts" className="bento-arrow-btn"><ArrowUpRight size={15} /></Link>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', color: '#f43f5e', fontWeight: 600, marginBottom: '4px' }}>
                        {kpis.expiringSoon || 0} {tr('expiring soon', 'قريبة الانتهاء')}
                      </div>
                      <div style={{ fontSize: '26px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {adminMeta.criticalAlertsCount || kpis.lowStockAlerts || 0}
                      </div>
                    </div>
                  </Card>

                  <Card style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '148px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)' }}>{tr('Stock Health', 'صحة المخزون')}</span>
                      <Link to="/branches" className="bento-arrow-btn"><Plus size={15} /></Link>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', marginBottom: '4px' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>{tr('Network Coverage', 'تغطية الفروع')}</span>
                          <span style={{ color: '#4ade80', fontWeight: 700 }}>92%</span>
                        </div>
                        <div style={{ height: '6px', borderRadius: '999px', backgroundColor: 'var(--bg-soft)', overflow: 'hidden' }}>
                          <div style={{ width: '92%', height: '100%', borderRadius: '999px', background: 'var(--accent-bar-gradient)' }} />
                        </div>
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', marginBottom: '4px' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>{tr('Queue Clearance', 'إنجاز الموافقات')}</span>
                          <span style={{ color: '#4ade80', fontWeight: 700 }}>78%</span>
                        </div>
                        <div style={{ height: '6px', borderRadius: '999px', backgroundColor: 'var(--bg-soft)', overflow: 'hidden' }}>
                          <div style={{ width: '78%', height: '100%', borderRadius: '999px', background: 'var(--accent-bar-gradient)' }} />
                        </div>
                      </div>
                    </div>
                  </Card>

                  {/* Stacked Coral Card matching My Accounts */}
                  <Card style={{ padding: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: '148px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)' }}>{tr('Command Deck', 'مركز القيادة')}</span>
                      <Link to="/ai-monitoring" className="bento-arrow-btn"><Plus size={15} /></Link>
                    </div>
                    <Link
                      to="/branches"
                      style={{
                        display: 'block',
                        textDecoration: 'none',
                        borderRadius: '16px',
                        padding: '14px 16px',
                        background: 'var(--accent-card-gradient)',
                        boxShadow: 'var(--accent-glow)',
                        color: '#ffffff',
                      }}
                    >
                      <div style={{ fontSize: '11.5px', opacity: 0.9 }}>{tr('Multi-Branch Sync', 'مزامنة الفروع')}</div>
                      <div style={{ fontSize: '20px', fontWeight: 700, marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>
                        {adminMeta.branchesCount} {tr('Branches Active', 'فروع نشطة')}
                      </div>
                    </Link>
                  </Card>
                </div>

                {/* Centralized Admin Action Center */}
                <AdminActionCenter onActionCompleted={loadAll} />
              </div>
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
                  <StatCard title={tr('Pending Recs & POs', 'توصيات وطلبات شراء')} value={pendingRecsCount + pendingPurchases.length} subtitle={tr('Branch queue', 'قائمة الفرع')} accent="#38bdf8" icon={<Bot size={18} />} />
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
                      { title: tr('AI Recommendations', 'توصيات الذكاء الاصطناعي'), count: pendingRecsCount, to: '/recommendations', color: '#a78bfa', action: tr('Review', 'مراجعة') },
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
