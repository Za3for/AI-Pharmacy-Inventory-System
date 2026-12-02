import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, LogOut, Menu, Search } from 'lucide-react';
import { ROLE_LABELS, clearSession, getUser } from '../services/authStore';

export default function Navbar({ onToggleMenu }) {
  const navigate = useNavigate();
  const [quickQuery, setQuickQuery] = useState('');
  const user = getUser();

  const initials = (user?.name || 'S')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleLogout = () => {
    clearSession();
    navigate('/login', { replace: true });
  };

  const handleSearch = (e) => {
    e.preventDefault();
    if (!quickQuery.trim()) return;
    navigate(`/inventory?q=${encodeURIComponent(quickQuery.trim())}`);
  };

  return (
    <header className="topbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
        <button
          type="button"
          className="mobile-menu-btn btn-pill btn-pill-soft"
          aria-label="Open navigation menu"
          onClick={onToggleMenu}
          style={{ padding: '8px' }}
        >
          <Menu size={18} />
        </button>

        <form className="topbar-search" onSubmit={handleSearch}>
          <Search size={16} color="#5c706d" />
          <input
            type="text"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="Search medicines or batches..."
            aria-label="Global search"
          />
        </form>
      </div>

      <div className="topbar-actions">
        <Link
          to="/alerts"
          className="topbar-pill"
          style={{ textDecoration: 'none' }}
          title="View stock and expiry alerts"
        >
          <Bell size={15} />
          <span>{user?.role ? ROLE_LABELS[user.role] || user.role : 'Manager'}</span>
        </Link>

        <div className="topbar-user">
          <span className="topbar-avatar">{initials}</span>
          <div>
            <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {user ? user.name : 'Salah'}
            </div>
            <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
              {user?.email || 'admin@test.com'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="btn-pill btn-pill-soft"
          style={{ padding: '7px 12px' }}
          title="Logout"
        >
          <LogOut size={15} />
          <span>Logout</span>
        </button>
      </div>
    </header>
  );
}
