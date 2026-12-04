import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, KeyRound, Languages, LogOut, Menu, Search } from 'lucide-react';
import { ROLE_LABELS, clearSession, getUser } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import ChangePasswordModal from './ChangePasswordModal';

export default function Navbar({ onToggleMenu }) {
  const navigate = useNavigate();
  const { lang, toggleLang, t } = usePreferences();
  const [quickQuery, setQuickQuery] = useState('');
  const [pwdOpen, setPwdOpen] = useState(false);
  const user = getUser();

  const initials = (user?.name || 'U')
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
    <>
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
            <Search size={16} color="var(--text-secondary)" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              aria-label="Global search"
            />
          </form>
        </div>

        <div className="topbar-actions" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="topbar-pill"
            onClick={toggleLang}
            aria-label="Toggle language"
            style={{ cursor: 'pointer' }}
          >
            <Languages size={15} />
            <span>{lang === 'ar' ? t('english') : t('arabic')}</span>
          </button>

          <Link
            to="/alerts"
            className="topbar-pill"
            style={{ textDecoration: 'none' }}
            title="View stock and expiry alerts"
          >
            <Bell size={15} />
            <span>{user?.role ? ROLE_LABELS[user.role] || user.role : 'Staff'}</span>
          </Link>

          <button
            type="button"
            className="topbar-pill"
            onClick={() => setPwdOpen(true)}
            title={t('changePassword')}
            style={{ cursor: 'pointer' }}
          >
            <KeyRound size={15} />
            <span>{t('changePassword')}</span>
          </button>

          <div className="topbar-user">
            <span className="topbar-avatar">{initials}</span>
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {user?.name || 'User'}
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                {user?.email || ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn-pill btn-pill-soft"
            onClick={handleLogout}
            aria-label={t('logout')}
            title={t('logout')}
            style={{ padding: '8px 12px' }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} />
    </>
  );
}
