import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Building2, KeyRound, Languages, LogOut, Menu, Search, ShieldCheck, UserCircle } from 'lucide-react';
import { ROLE_LABELS, canManageAdmin, clearSession, getUser } from '../services/authStore';
import { getNotifications } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import ChangePasswordModal from './ChangePasswordModal';

export default function Navbar({ onToggleMenu }) {
  const navigate = useNavigate();
  const { lang, toggleLang, t, tr } = usePreferences();
  const [quickQuery, setQuickQuery] = useState('');
  const [pwdOpen, setPwdOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const user = getUser();
  const isAdmin = canManageAdmin(user);
  const branchLabel =
    user?.branchName ||
    user?.branch_name ||
    (isAdmin ? tr('All Branches', 'جميع الفروع') : user?.branchId ? `${tr('Branch', 'فرع')} #${user.branchId}` : '');

  useEffect(() => {
    let active = true;
    const refreshUnread = () => {
      getNotifications()
        .then((res) => {
          if (!active) return;
          const items = Array.isArray(res) ? res : res?.items || [];
          setUnreadCount(items.filter((n) => !n.isRead && !n.is_read).length);
        })
        .catch(() => {});
    };
    refreshUnread();
    window.addEventListener('notifications-updated', refreshUnread);
    return () => {
      active = false;
      window.removeEventListener('notifications-updated', refreshUnread);
    };
  }, []);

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
            to="/notifications"
            className="topbar-pill"
            style={{ textDecoration: 'none', position: 'relative' }}
            title={tr('Notifications Center', 'مركز الإشعارات')}
            aria-label={tr('Notifications', 'الإشعارات')}
          >
            <Bell size={15} />
            <span>{tr('Notifications', 'الإشعارات')}</span>
            {unreadCount > 0 && (
              <span
                style={{
                  minWidth: '18px',
                  height: '18px',
                  padding: '0 5px',
                  borderRadius: '999px',
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: '10.5px',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {unreadCount}
              </span>
            )}
          </Link>

          <span
            className="topbar-pill"
            style={{
              background: 'rgba(56, 189, 248, 0.14)',
              borderColor: 'rgba(56, 189, 248, 0.3)',
              color: '#7dd3fc',
              fontWeight: 700,
            }}
            title={tr('Assigned Role', 'الدور الوظيفي')}
          >
            <ShieldCheck size={14} />
            <span>{user?.role ? ROLE_LABELS[user.role] || user.role : 'Staff'}</span>
          </span>

          {branchLabel && (
            <span className="topbar-pill" title={tr('Branch Scope', 'نطاق الفرع')}>
              <Building2 size={14} />
              <span>{branchLabel}</span>
            </span>
          )}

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

          <Link
            to="/profile"
            className="topbar-user"
            style={{ textDecoration: 'none' }}
            title={tr('View Profile', 'الملف الشخصي')}
          >
            <span className="topbar-avatar">{initials}</span>
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span>{user?.name || 'User'}</span>
                <UserCircle size={13} color="var(--text-muted)" />
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                {branchLabel || user?.email || ''}
              </div>
            </div>
          </Link>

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
