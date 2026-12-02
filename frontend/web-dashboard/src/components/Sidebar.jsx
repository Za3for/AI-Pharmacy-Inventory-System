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
  X,
} from 'lucide-react';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/branches', label: 'Branches', icon: Building2 },
  { to: '/medicines', label: 'Medicines', icon: Package },
  { to: '/inventory', label: 'Inventory', icon: Pill },
  { to: '/alerts', label: 'Low Stock & Expiry', icon: AlertTriangle },
  { to: '/operations', label: 'Transfers & Purchases', icon: ArrowLeftRight },
  { to: '/recommendations', label: 'AI Recommendations', icon: Bot },
  { to: '/reports', label: 'Reports & Charts', icon: BarChart3 },
  { to: '/chatbot', label: 'AI Assistant', icon: MessageSquare },
];

export default function Sidebar({ isOpen, onClose }) {
  const linkStyle = ({ isActive }) => ({
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 14px',
    borderRadius: '8px',
    textDecoration: 'none',
    color: isActive ? '#ffffff' : '#cbd5e1',
    backgroundColor: isActive ? '#0ea5e9' : 'transparent',
    marginBottom: '6px',
    fontWeight: 500,
    fontSize: '14px',
  });

  return (
    <aside
      aria-label="Primary navigation"
      className={`app-sidebar ${isOpen ? 'is-open' : ''}`}
      style={{
        width: '250px',
        backgroundColor: '#0f172a',
        color: '#ffffff',
        padding: '24px 16px',
        minHeight: '100vh',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', paddingLeft: '8px' }}>
        <h2 style={{ fontSize: '20px', margin: 0 }}>AI Pharmacy</h2>
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Close navigation menu"
          onClick={onClose}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#cbd5e1',
            cursor: 'pointer',
            padding: '4px',
          }}
        >
          <X size={20} />
        </button>
      </div>

      <nav>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              style={linkStyle}
              onClick={onClose}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </aside>
  );
}
