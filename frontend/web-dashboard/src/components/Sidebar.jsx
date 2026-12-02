import { NavLink } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bot,
  Building2,
  LayoutDashboard,
  MessageSquare,
  Package,
  Pill,
  Plus,
  X,
} from 'lucide-react';

const NAV_GROUPS = [
  {
    label: 'MAIN MENU',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/inventory', label: 'Inventory', icon: Pill },
      { to: '/medicines', label: 'Medicines', icon: Package },
      { to: '/branches', label: 'Branches', icon: Building2 },
    ],
  },
  {
    label: 'OPERATIONS',
    items: [
      { to: '/alerts', label: 'Alerts', icon: AlertTriangle },
      { to: '/operations', label: 'Transfers & Orders', icon: ArrowLeftRight },
      { to: '/recommendations', label: 'Recommendations', icon: Bot },
    ],
  },
  {
    label: 'INSIGHTS',
    items: [
      { to: '/reports', label: 'Reports', icon: BarChart3 },
      { to: '/chatbot', label: 'Assistant', icon: MessageSquare },
    ],
  },
];

export default function Sidebar({ isOpen, onClose }) {
  return (
    <aside
      aria-label="Primary navigation"
      className={`app-sidebar ${isOpen ? 'is-open' : ''}`}
    >
      <div className="sidebar-brand" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span className="sidebar-logo-mark">
            <Plus size={18} strokeWidth={2.8} />
          </span>
          <span className="sidebar-brand-name">Pharmacy</span>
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

      <nav>
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="sidebar-section-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `sidebar-link ${isActive ? 'is-active' : ''}`
                  }
                >
                  <span className="sidebar-icon-bubble">
                    <Icon size={15} />
                  </span>
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}
