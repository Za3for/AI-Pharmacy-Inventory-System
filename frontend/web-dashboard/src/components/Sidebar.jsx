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
  Pin,
  PinOff,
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
  const [pinned, setPinned] = useState(false);
  const [indicator, setIndicator] = useState({
    top: 0,
    height: 40,
    accent: '#f43f5e',
    visible: false,
  });

  const expanded = isOpen || pinned || hovered;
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
              { to: '/alerts', label: tr('Alerts', 'التنبيهات'), icon: AlertTriangle },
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
                { to: '/alerts', label: tr('Alerts', 'التنبيهات'), icon: AlertTriangle },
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
                { to: '/suppliers', label: tr('Suppliers', 'الموردون'), icon: Truck },
              ],
            },
            {
              label: tr('Requests & AI', 'الطلبات والمساعد'),
              accent: '#fbbf24',
              contrast: '#271700',
              items: [
                { to: '/recommendations', label: t('recommendations'), icon: Bot },
                { to: '/alerts', label: tr('Alerts', 'التنبيهات'), icon: AlertTriangle },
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
        width: expanded ? '232px' : '68px',
        padding: '18px 12px',
        overflowX: 'hidden',
        transition: 'width 0.38s cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'width',
      }}
    >
      <div className="sidebar-brand" style={{ justifyContent: 'space-between', paddingInline: '6px', paddingBottom: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <span className="sidebar-logo-mark" style={{ flexShrink: 0 }}>
            <Plus size={17} strokeWidth={2.8} />
          </span>
          <div
            style={{
              opacity: expanded ? 1 : 0,
              transform: expanded ? 'translateX(0)' : (lang === 'ar' ? 'translateX(8px)' : 'translateX(-8px)'),
              whiteSpace: 'nowrap',
              transition: 'opacity 0.24s ease, transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <div className="sidebar-brand-name" style={{ fontSize: '15.5px', lineHeight: 1.15 }}>
              {t('brand')}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '1px' }}>
              {tr('Inventory System', 'نظام إدارة المخزون')}
            </div>
          </div>
        </div>

        {expanded && (
          <button
            type="button"
            onClick={() => setPinned((p) => !p)}
            title={pinned ? tr('Auto-collapse rail', 'إغلاق تلقائي') : tr('Pin sidebar open', 'تثبيت القائمة')}
            aria-label={pinned ? 'Unpin sidebar' : 'Pin sidebar'}
            style={{
              background: pinned ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '999px',
              color: pinned ? 'var(--forest)' : 'var(--text-secondary)',
              cursor: 'pointer',
              width: '26px',
              height: '26px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {pinned ? <PinOff size={13} /> : <Pin size={13} />}
          </button>
        )}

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
              borderRadius: '14px',
              backgroundColor: 'var(--accent-soft)',
              border: '1px solid var(--accent-border)',
              boxShadow: 'none',
              transition:
                'transform 0.38s cubic-bezier(0.34, 1.4, 0.64, 1), height 0.25s ease',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          />
        )}
        {navGroups.map((group, groupIdx) => (
          <div
            key={group.label}
            style={{
              position: 'relative',
              zIndex: 1,
              marginTop: groupIdx > 0 ? '10px' : 0,
              paddingTop: groupIdx > 0 ? '10px' : 0,
              borderTop: groupIdx > 0 ? '1px solid var(--border-soft)' : 'none',
            }}
          >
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
          marginTop: '16px',
          padding: '12px',
          borderRadius: '10px',
          backgroundColor: 'var(--bg-soft)',
          border: '1px solid var(--border-soft)',
          textAlign: 'start',
          opacity: expanded ? 1 : 0,
          transform: expanded ? 'translateY(0)' : 'translateY(8px)',
          pointerEvents: expanded ? 'auto' : 'none',
          transition: 'opacity 0.3s ease, transform 0.35s ease',
          whiteSpace: 'nowrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '999px', backgroundColor: '#22c55e', flexShrink: 0 }} />
          {tr('System Sync Active', 'المزامنة المباشرة نشطة')}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', paddingInlineStart: '14px' }}>
          {tr('Multi-Branch Operations', 'إدارة الفروع المتعددة')}
        </div>
      </div>
    </aside>
  );
}
