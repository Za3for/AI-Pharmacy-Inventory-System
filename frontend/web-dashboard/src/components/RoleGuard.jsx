import { Link } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { getUser, ROLE_LABELS } from '../services/authStore';
import { usePreferences } from '../services/preferences';
import { Button, Card } from './ui';

export default function RoleGuard({ allowedRoles = [], children }) {
  const { tr } = usePreferences();
  const user = getUser();
  const role = user?.role || '';

  if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    return (
      <div style={{ padding: '24px 0' }}>
        <Card
          style={{
            maxWidth: '560px',
            margin: '32px auto',
            textAlign: 'center',
            padding: '32px 26px',
            borderColor: 'rgba(244, 63, 94, 0.35)',
            background: 'rgba(244, 63, 94, 0.06)',
          }}
        >
          <div
            style={{
              width: '54px',
              height: '54px',
              margin: '0 auto 14px',
              borderRadius: '16px',
              background: 'rgba(244, 63, 94, 0.16)',
              border: '1px solid rgba(244, 63, 94, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fb7185',
            }}
          >
            <ShieldAlert size={26} />
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: '20px', fontWeight: 800, color: '#f8fafc' }}>
            {tr('Access Denied', 'تم رفض الوصول')}
          </h2>
          <p style={{ margin: '0 0 14px', fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            {tr(
              `Your current role (${ROLE_LABELS[role] || role || 'Unknown'}) does not have permission to view this page. Backend authorization enforces this restriction.`,
              `دورك الحالي (${ROLE_LABELS[role] || role || 'غير معروف'}) لا يملك صلاحية الوصول إلى هذه الصفحة. يتم فرض هذه الصلاحية من الخادم.`,
            )}
          </p>
          <Link to="/" style={{ textDecoration: 'none' }}>
            <Button>
              <ArrowLeft size={15} /> {tr('Back to Dashboard', 'العودة للوحة التحكم')}
            </Button>
          </Link>
        </Card>
      </div>
    );
  }

  return children;
}
