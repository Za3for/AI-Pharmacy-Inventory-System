import { useNavigate } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { ROLE_LABELS, clearSession, getUser } from '../services/authStore';

export default function Navbar({ onToggleMenu }) {
  const navigate = useNavigate();
  const user = getUser();

  const handleLogout = () => {
    clearSession();
    navigate('/login', { replace: true });
  };

  return (
    <header
      style={{
        height: '64px',
        backgroundColor: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 24px',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Open navigation menu"
          onClick={onToggleMenu}
          style={{
            padding: '6px',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            cursor: 'pointer',
          }}
        >
          <Menu size={20} />
        </button>
        <h3 style={{ margin: 0, color: '#1e293b', fontSize: '16px' }}>Pharmacy Inventory System</h3>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a' }}>
            {user ? user.name : 'Admin Panel'}
          </div>
          {user?.role && (
            <div style={{ fontSize: '11px', color: '#64748b' }}>
              {ROLE_LABELS[user.role] || user.role}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={handleLogout}
          style={{
            padding: '6px 14px',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Logout
        </button>
      </div>
    </header>
  );
}
