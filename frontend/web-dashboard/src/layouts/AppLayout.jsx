import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Activity, ArrowLeftRight, Building2, LayoutDashboard, MessageSquare, Pill, TrendingUp } from 'lucide-react';
import Sidebar from '../components/Sidebar';
import Navbar from '../components/Navbar';
import { canManageAdmin, getUser } from '../services/authStore';
import { startRealtimeStream } from '../services/realtimeStream';
import { usePreferences } from '../services/preferences';

export default function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const { t, tr } = usePreferences();
  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const canSeeSales = isAdmin || ['manager', 'branch_manager', 'pharmacist'].includes(user?.role);
  const canSeeOps = isAdmin || ['manager', 'branch_manager', 'inventory_staff'].includes(user?.role);

  const dockItems = [
    { to: '/', label: t('dashboard'), icon: LayoutDashboard, end: true },
    ...(isAdmin ? [{ to: '/branches', label: t('branches'), icon: Building2 }] : []),
    { to: '/inventory', label: t('inventory'), icon: Pill },
    ...(canSeeSales ? [{ to: '/sales', label: tr('Sales', 'المبيعات'), icon: TrendingUp }] : []),
    ...(canSeeOps ? [{ to: '/operations', label: tr('Operations', 'العمليات'), icon: ArrowLeftRight }] : []),
    ...(isAdmin ? [{ to: '/ai-monitoring', label: tr('AI Center', 'الذكاء'), icon: Activity }] : []),
    { to: '/chatbot', label: t('assistant'), icon: MessageSquare },
  ];

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);

  useEffect(() => startRealtimeStream(), []);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-to-main">
        {tr('Skip to main content', 'تخطي إلى المحتوى الرئيسي')}
      </a>
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      {sidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            zIndex: 30,
          }}
        />
      )}
      <div className="app-main-wrap">
        <Navbar onToggleMenu={() => setSidebarOpen((v) => !v)} />
        <main id="main-content" className="app-content">
          <div key={`${location.pathname}${location.search}`} className="page-transition">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Floating Bottom visionOS Glass Dock */}
      <nav aria-label="Quick dock" className="floating-dock">
        {dockItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `floating-dock-link ${isActive ? 'is-active' : ''}`}
          >
            <Icon size={15} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
