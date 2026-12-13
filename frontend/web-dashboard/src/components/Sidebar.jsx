import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Bot,
  Building2,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  MessageSquare,
  Package,
  Pill,
  Plus,
  Settings,
  ShoppingCart,
  TrendingUp,
  Truck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { canManageAdmin, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';

export default function Sidebar({ isOpen, onClose }) {
  const { lang, t, tr } = usePreferences();
  const location = useLocation();
  const navRef = useRef(null);
  const itemRefs = useRef({});
  const [hovered, setHovered] = useState(false);
  const [indicator, setIndicator] = useState({
    top: 0,
    height: 44,
    accent: '#34d399',
    visible: false,
  });

  const expanded = isOpen || hovered;
  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const role = user?.role || '';

  const navGroups = isAdmin
    ? [
        {
          label: tr('Central Overview', 'الإدارة المركزية'),
          accent: '#34d399',
          contrast: '#06211c',
          items: [
            { to: '/', label: t('dashboard'), icon: LayoutDashboard, end: true },
            { to: '/branches', label: t('branches'), icon: Building2 },
            { to: '/users', label: t('users'), icon: Users },
            { to: '/inventory', label: t('inventory'), icon: Package },
            { to: '/medicines', label: t('medicines'), icon: Pill },
          ],
        },
        {
          label: tr('Operations & Sales', 'العمليات والمبيعات'),
          accent: '#fbbf24',
          contrast: '#271700',
          items: [
            { to: '/sales', label: tr('Sales', 'المبيعات'), icon: TrendingUp },
            { to: '/operations', label: t('transfersOrders'), icon: ArrowLeftRight },
            { to: '/suppliers', label: tr('Suppliers', 'الموردون'), icon: Truck },
            { to: '/recommendations', label: t('recommendations'), icon: Bot },
            { to: '/alerts', label: t('alerts'), icon: AlertTriangle },
          ],
        },
        {
          label: tr('AI & Governance', 'الذكاء الاصطناعي والتقارير'),
          accent: '#38bdf8',
          contrast: '#082f49',
          items: [
            { to: '/ai-monitoring', label: t('aiMonitoring'), icon: Activity },
            { to: '/ai-monitoring?tab=simulation', label: tr('Simulation Center', 'مركز المحاكاة'), icon: FlaskConical },
            { to: '/reports', label: t('reports'), icon: BarChart3 },
            { to: '/reports?tab=audit', label: tr('Audit Logs', 'سجل التدقيق'), icon: ClipboardList },
            { to: '/chatbot', label: t('assistant'), icon: MessageSquare },
            { to: '/ai-monitoring?tab=settings', label: tr('Settings', 'الإعدادات'), icon: Settings },
          ],
        },
      ]
    : role === 'manager' || role === 'branch_manager'
      ? [
          {
            label: tr('Branch Management', 'إدارة الفرع'),
            accent: '#34d399',
            contrast: '#06211c',
            items: [
              { to: '/', label: t('dashboard'), icon: LayoutDashboard, end: true },
              { to: '/inventory', label: t('inventory'), icon: Package },
              { to: '/medicines', label: t('medicines'), icon: Pill },
              { to: '/sales', label: tr('Sales', 'المبيعات'), icon: TrendingUp },
              { to: '/operations', label: t('transfersOrders'), icon: ArrowLeftRight },
              { to: '/suppliers', label: tr('Suppliers', 'الموردون'), icon: Truck },
            ],
          },
          {
            label: tr('AI & Insights', 'التوصيات والتقارير'),
            accent: '#fbbf24',
            contrast: '#271700',
            items: [
              { to: '/recommendations', label: t('recommendations'), icon: Bot },
              { to: '/reports', label: t('reports'), icon: BarChart3 },
              { to: '/chatbot', label: t('assistant'), icon: MessageSquare },
            ],
          },
          {
            label: tr('Account', 'الحساب'),
            accent: '#a78bfa',
            contrast: '#1a103c',
            items: [
              { to: '/notifications', label: tr('Notifications', 'الإشعارات'), icon: Bell },
              { to: '/profile', label: tr('Profile', 'الملف الشخصي'), icon: UserCircle },
            ],
          },
        ]
      : role === 'pharmacist'
        ? [
            {
              label: tr('Pharmacy Desk', 'مكتب الصيدلي'),
              accent: '#34d399',
              contrast: '#06211c',
              items: [
                { to: '/', label: t('dashboard'), icon: LayoutDashboard, end: true },
                { to: '/inventory', label: t('inventory'), icon: Package },
                { to: '/medicines', label: t('medicines'), icon: Pill },
                { to: '/sales', label: tr('Sales & Returns', 'المبيعات والمرتجعات'), icon: ShoppingCart },
              ],
            },
            {
              label: tr('Alerts & Assistance', 'التنبيهات والمساعد'),
              accent: '#fbbf24',
              contrast: '#271700',
              items: [
                { to: '/recommendations', label: t('recommendations'), icon: Bot },
                { to: '/reports', label: t('reports'), icon: BarChart3 },
                { to: '/chatbot', label: t('assistant'), icon: MessageSquare },
              ],
            },
            {
              label: tr('Account', 'الحساب'),
              accent: '#a78bfa',
              contrast: '#1a103c',
              items: [
                { to: '/notifications', label: tr('Notifications', 'الإشعارات'), icon: Bell },
                { to: '/profile', label: tr('Profile', 'الملف الشخصي'), icon: UserCircle },
              ],
            },
          ]
        : [
            {
              label: tr('Warehouse & Stock', 'المخزن والتشغيل'),
              accent: '#34d399',
              contrast: '#06211c',
              items: [
                { to: '/', label: t('dashboard'), icon: LayoutDashboard, end: true },
                { to: '/inventory', label: t('inventory'), icon: Package },
                { to: '/medicines', label: t('medicines'), icon: Pill },
                { to: '/operations', label: tr('Operations', 'العمليات'), icon: ClipboardList },
                { to: '/operations?tab=transfers', label: tr('Transfers', 'التحويلات'), icon: ArrowLeftRight },
                { to: '/operations?tab=purchases', label: tr('Purchases', 'المشتريات'), icon: ShoppingCart },
              ],
            },
            {
              label: tr('Requests & AI', 'الطلبات والمساعد'),
              accent: '#fbbf24',
              contrast: '#271700',
              items: [
                { to: '/recommendations', label: t('recommendations'), icon: Bot },
                { to: '/chatbot', label: t('assistant'), icon: MessageSquare },
              ],
            },
            {
              label: tr('Account', 'الحساب'),
              accent: '#a78bfa',
              contrast: '#1a103c',
              items: [
                { to: '/notifications', label: tr('Notifications', 'الإشعارات'), icon: Bell },
                { to: '/profile', label: tr('Profile', 'الملف الشخصي'), icon: UserCircle },
              ],
            },
          ];

  const isItemActive = (item) => {
    if (item.to.includes('?')) {
      return `${location.pathname}${location.search}` === item.to;
    }
    if (item.end) {
      return location.pathname === item.to;
    }
    const hasQueryVariant = navGroups.some((g) =>
      g.items.some((other) => other.to.startsWith(`${item.to}?`)),
    );
    if (hasQueryVariant && location.search) {
      return `${location.pathname}${location.search}` === item.to;
    }
    return location.pathname.startsWith(item.to);
  };

  useEffect(() => {
    const activeGroup = navGroups.find((g) => g.items.some(isItemActive));
    const activeItem = activeGroup?.items.find(isItemActive);
    const el = activeItem ? itemRefs.current[activeItem.to] : null;
    const navEl = navRef.current;
    if (el && navEl) {
      const top = el.getBoundingClientRect().top - navEl.getBoundingClientRect().top;
      setIndicator({
        top,
        height: el.offsetHeight,
        accent: activeGroup.accent,
        visible: true,
      });
    } else {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search, isAdmin, role, expanded, lang]);

  return (
    <aside
      aria-label="Primary navigation"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`app-sidebar ${isOpen ? 'is-open' : ''} ${expanded ? 'is-expanded' : 'is-collapsed'}`}
      style={{
        width: expanded ? '264px' : '76px',
        padding: '24px 12px',
        transition: 'width 0.48s cubic-bezier(0.22, 1, 0.36, 1), transform 0.24s ease',
        overflowX: 'hidden',
        willChange: 'width, transform',
      }}
    >
      <div className="sidebar-brand" style={{ justifyContent: 'space-between', paddingInline: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span className="sidebar-logo-mark" style={{ flexShrink: 0 }}>
            <Plus size={18} strokeWidth={2.8} />
          </span>
          <span
            className="sidebar-brand-name"
            style={{
              opacity: expanded ? 1 : 0,
              transform: expanded ? 'translateX(0)' : (lang === 'ar' ? 'translateX(8px)' : 'translateX(-8px)'),
              whiteSpace: 'nowrap',
              transition: 'opacity 0.32s ease, transform 0.38s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {t('brand')}
          </span>
        </div>

        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Close navigation menu"
          onClick={onClose}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            padding: '4px',
          }}
        >
          <X size={20} />
        </button>
      </div>

      <nav ref={navRef} style={{ flex: 1, position: 'relative' }}>
        {indicator.visible && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              height: `${indicator.height}px`,
              transform: `translateY(${indicator.top}px)`,
              borderRadius: '999px',
              backgroundColor: indicator.accent,
              boxShadow: `0 8px 22px ${indicator.accent}4d`,
              transition:
                'transform 0.52s cubic-bezier(0.34, 1.45, 0.64, 1), height 0.4s ease, background-color 0.42s ease, box-shadow 0.42s ease',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
        )}
        {navGroups.map((group) => (
          <div
            key={group.label}
            style={{
              position: 'relative',
              zIndex: 1,
              '--nav-accent': group.accent,
              '--nav-contrast': group.contrast,
            }}
          >
            <div
              className="sidebar-section-label"
              style={{
                color: group.accent,
                opacity: expanded ? 1 : 0,
                height: '28px',
                padding: '10px 12px 4px',
                overflow: 'hidden',
                whiteSpace: 'nowrap',
                transition: 'opacity 0.28s ease',
              }}
            >
              {group.label}
            </div>
            {group.items.map((item) => {
              const { to, label, icon: Icon, end } = item;
              const active = isItemActive(item);
              return (
              <NavLink
                key={to}
                ref={(node) => {
                  if (node) itemRefs.current[to] = node;
                }}
                to={to}
                end={end}
                title={!expanded ? label : undefined}
                onClick={onClose}
                className={() =>
                  `sidebar-link ${active ? 'is-active' : ''}`
                }
                style={{
                  justifyContent: 'flex-start',
                  padding: '8px 12px',
                }}
              >
                <span className="sidebar-icon-bubble">
                  <Icon size={15} strokeWidth={2} />
                </span>
                <span
                  style={{
                    opacity: expanded ? 1 : 0,
                    transform: expanded ? 'translateX(0)' : (lang === 'ar' ? 'translateX(8px)' : 'translateX(-8px)'),
                    whiteSpace: 'nowrap',
                    transition: 'opacity 0.28s ease, transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  {label}
                </span>
              </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      <div
        style={{
          marginTop: '20px',
          padding: '16px 14px',
          borderRadius: '18px',
          background: 'radial-gradient(circle at 50% 0%, rgba(139, 92, 246, 0.25), rgba(15, 23, 46, 0.85))',
          border: '1px solid rgba(139, 92, 246, 0.22)',
          textAlign: 'center',
          opacity: expanded ? 1 : 0,
          transform: expanded ? 'translateY(0)' : 'translateY(8px)',
          pointerEvents: expanded ? 'auto' : 'none',
          transition: 'opacity 0.3s ease, transform 0.35s ease',
          whiteSpace: 'nowrap',
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#c4b5fd', marginBottom: '2px' }}>
          ♥ Better Health.
        </div>
        <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
          Brighter Tomorrow.
        </div>
      </div>
    </aside>
  );
}
