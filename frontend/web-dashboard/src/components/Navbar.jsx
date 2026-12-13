import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Droplets, Heart, KeyRound, Languages, LogOut, Menu, Moon, Sparkles } from 'lucide-react';
import { ROLE_LABELS, canManageAdmin, clearSession, getUser } from '../services/authStore';
import { getNotifications } from '../services/pharmacyApi';
import { usePreferences } from '../services/preferences';
import ChangePasswordModal from './ChangePasswordModal';

export default function Navbar({ onToggleMenu }) {
  const navigate = useNavigate();
  const { lang, toggleLang, uiTheme, setUiTheme, t, tr } = usePreferences();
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
        </div>

        <div className="topbar-actions">
          {/* 3-Mode Theme Switcher: Glass / Dark / Light */}
          <div
            role="group"
            aria-label={tr('Theme mode', 'وضع المظهر')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
              padding: '3px',
              borderRadius: '999px',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-soft)',
            }}
          >
            {[
              { id: 'glass', label: tr('Glass', 'زجاجي'), icon: Sparkles },
              { id: 'blue', label: tr('Blue Glass', 'أزرق'), icon: Droplets },
              { id: 'pink', label: tr('Pink Glass', 'بينك'), icon: Heart },
              { id: 'dark', label: tr('Dark', 'أسود'), icon: Moon },
            ].map(({ id, label, icon: Icon }) => {
              const active = uiTheme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setUiTheme(id)}
                  title={label}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 9px',
                    borderRadius: '999px',
                    border: 'none',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    backgroundColor: active ? 'var(--forest)' : 'transparent',
                    color: active ? '#ffffff' : 'var(--text-secondary)',
                    transition: 'background-color 0.15s ease, color 0.15s ease',
                  }}
                >
                  <Icon size={12} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="topbar-pill"
            onClick={toggleLang}
            aria-label="Toggle language"
            style={{ cursor: 'pointer', padding: '5px 10px', fontSize: '12px' }}
          >
            <Languages size={14} />
            <span>{lang === 'ar' ? t('english') : t('arabic')}</span>
          </button>

          <Link
            to="/notifications"
            className="topbar-pill"
            style={{ textDecoration: 'none', position: 'relative', padding: '6px 9px' }}
            title={tr('Notifications Center', 'مركز الإشعارات')}
            aria-label={tr('Notifications', 'الإشعارات')}
          >
            <Bell size={15} />
            {unreadCount > 0 && (
              <span
                style={{
                  minWidth: '16px',
                  height: '16px',
                  padding: '0 4px',
                  borderRadius: '999px',
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: '10px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {unreadCount}
              </span>
            )}
          </Link>

          <button
            type="button"
            className="topbar-pill"
            onClick={() => setPwdOpen(true)}
            title={t('changePassword')}
            aria-label={t('changePassword')}
            style={{ cursor: 'pointer', padding: '6px 9px' }}
          >
            <KeyRound size={15} />
          </button>

          <Link
            to="/profile"
            className="topbar-pill"
            style={{ textDecoration: 'none', padding: '4px 10px 4px 5px', gap: '8px' }}
            title={`${user?.name || 'User'} · ${user?.role ? ROLE_LABELS[user.role] || user.role : 'Staff'} (${branchLabel})`}
          >
            <span className="topbar-avatar" style={{ width: '26px', height: '26px', fontSize: '11px' }}>{initials}</span>
            <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {user?.name?.split(' ')[0] || 'User'}
            </span>
          </Link>

          <button
            type="button"
            className="topbar-pill"
            onClick={handleLogout}
            aria-label={t('logout')}
            title={t('logout')}
            style={{ cursor: 'pointer', padding: '6px 9px' }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      <ChangePasswordModal open={pwdOpen} onClose={() => setPwdOpen(false)} />
    </>
  );
}
