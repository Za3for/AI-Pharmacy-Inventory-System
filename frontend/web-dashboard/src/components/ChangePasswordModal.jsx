import { useEffect, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { changePassword } from '../services/authApi';
import { usePreferences } from '../services/preferences';
import { Button, ModalPortal } from './ui';

export default function ChangePasswordModal({ open, onClose }) {
  const { t } = usePreferences();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      await changePassword(currentPassword, newPassword);
      setSuccess(t('passwordUpdated'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPortal>
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('changePassword')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        backgroundColor: 'rgba(10, 20, 18, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        style={{
          width: 'min(420px, 100%)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          borderRadius: '20px',
          padding: '24px',
          border: '1px solid var(--border-soft)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.25)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <KeyRound size={18} />
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>{t('changePassword')}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <p role="alert" style={{ color: '#ef4444', fontSize: '13px', marginBottom: '12px', fontWeight: 600 }}>
            {error}
          </p>
        )}
        {success && (
          <p role="status" style={{ color: '#10b981', fontSize: '13px', marginBottom: '12px', fontWeight: 600 }}>
            {success}
          </p>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <label htmlFor="cp-current" style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: 600 }}>{t('currentPassword')}</label>
            <input
              id="cp-current"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="field-input"
            />
          </div>
          <div>
            <label htmlFor="cp-new" style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: 600 }}>{t('newPassword')}</label>
            <input
              id="cp-new"
              type="password"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 8 chars, Aa1!"
              className="field-input"
            />
          </div>
          <div>
            <label htmlFor="cp-confirm" style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: 600 }}>{t('confirmPassword')}</label>
            <input
              id="cp-confirm"
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="field-input"
            />
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '6px' }}>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? '...' : t('savePassword')}
            </Button>
          </div>
        </form>
      </div>
    </div>
    </ModalPortal>
  );
}
