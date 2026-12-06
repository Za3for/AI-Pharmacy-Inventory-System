import { useState } from 'react';
import { Building2, KeyRound, Mail, ShieldCheck, User as UserIcon } from 'lucide-react';
import { getUser, ROLE_LABELS } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import ChangePasswordModal from '../components/ChangePasswordModal';
import { Button, Card, PageHeader, StatusBadge } from '../components/ui';

export default function Profile() {
  const { tr } = usePreferences();
  const user = getUser();
  const [pwdOpen, setPwdOpen] = useState(false);

  return (
    <div>
      <PageHeader title={tr('My Profile', 'الملف الشخصي')} />

      <Card style={{ maxWidth: '640px', padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', marginBottom: '20px' }}>
          <div
            style={{
              width: '60px',
              height: '60px',
              borderRadius: '18px',
              background: 'linear-gradient(135deg, #38bdf8, #6366f1)',
              color: '#ffffff',
              fontSize: '22px',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {(user?.name || 'U').slice(0, 2).toUpperCase()}
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#f8fafc' }}>
              {user?.name || tr('User', 'مستخدم')}
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', flexWrap: 'wrap' }}>
              <StatusBadge status="active" label={ROLE_LABELS[user?.role] || user?.role || 'Staff'} />
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '20px' }}>
          <div style={{ padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
              <Mail size={13} /> {tr('Email Address', 'البريد الإلكتروني')}
            </div>
            <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>
              {user?.email || '—'}
            </div>
          </div>

          <div style={{ padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
              <ShieldCheck size={13} /> {tr('Role', 'الدور الوظيفي')}
            </div>
            <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>
              {ROLE_LABELS[user?.role] || user?.role || '—'}
            </div>
          </div>

          <div style={{ padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
              <Building2 size={13} /> {tr('Assigned Branch', 'الفرع التابع له')}
            </div>
            <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>
              {user?.branchName || (user?.branchId ? `Branch #${user.branchId}` : tr('All Branches (Central)', 'جميع الفروع (مركزي)'))}
            </div>
          </div>

          <div style={{ padding: '12px 14px', borderRadius: '12px', background: 'var(--bg-muted)', border: '1px solid var(--border-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
              <UserIcon size={13} /> {tr('User ID', 'رقم المستخدم')}
            </div>
            <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>
              #{user?.id || '—'}
            </div>
          </div>
        </div>

        <Button onClick={() => setPwdOpen(true)}>
          <KeyRound size={15} /> {tr('Change Password', 'تغيير كلمة المرور')}
        </Button>
      </Card>

      <ChangePasswordModal isOpen={pwdOpen} onClose={() => setPwdOpen(false)} />
    </div>
  );
}
