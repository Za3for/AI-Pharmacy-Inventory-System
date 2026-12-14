import { useId } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { usePreferences } from '../services/preferences';

export function ModalPortal({ children }) {
  if (typeof document === 'undefined') return children;
  return createPortal(children, document.body);
}

const STATUS_VARIANTS = {
  pending: { bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.28)', color: '#fbbf24', label: 'Pending', ar: 'قيد الانتظار' },
  approved: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.28)', color: '#34d399', label: 'Approved', ar: 'موافق عليه' },
  completed: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.28)', color: '#34d399', label: 'Completed', ar: 'مكتمل' },
  received: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.28)', color: '#34d399', label: 'Received', ar: 'تم الاستلام' },
  cancelled: { bg: 'rgba(113, 113, 122, 0.14)', border: 'rgba(113, 113, 122, 0.28)', color: '#a1a1aa', label: 'Cancelled', ar: 'ملغي' },
  active: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.28)', color: '#34d399', label: 'Active', ar: 'نشط' },
  inactive: { bg: 'rgba(113, 113, 122, 0.14)', border: 'rgba(113, 113, 122, 0.28)', color: '#a1a1aa', label: 'Inactive', ar: 'غير نشط' },
  rejected: { bg: 'rgba(244, 63, 94, 0.12)', border: 'rgba(244, 63, 94, 0.28)', color: '#fb7185', label: 'Rejected', ar: 'مرفوض' },
  expired: { bg: 'rgba(244, 63, 94, 0.12)', border: 'rgba(244, 63, 94, 0.28)', color: '#fb7185', label: 'Expired', ar: 'منتهي الصلاحية' },
  warning: { bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.28)', color: '#fbbf24', label: 'Expiring Soon', ar: 'قرب الانتهاء' },
  transfer: { bg: 'rgba(56, 189, 248, 0.12)', border: 'rgba(56, 189, 248, 0.28)', color: '#38bdf8', label: 'Transfer', ar: 'تحويل' },
  purchase: { bg: 'rgba(167, 139, 250, 0.12)', border: 'rgba(167, 139, 250, 0.28)', color: '#a78bfa', label: 'Purchase', ar: 'شراء' },
  executed: { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.28)', color: '#34d399', label: 'Executed', ar: 'تم التنفيذ' },
};

export function StatusBadge({ status, label }) {
  const { isRtl } = usePreferences();
  const key = String(status || '').toLowerCase();
  const variant = STATUS_VARIANTS[key] || {
    bg: 'rgba(113, 113, 122, 0.14)',
    border: 'rgba(113, 113, 122, 0.28)',
    color: '#d4d4d8',
    label: status,
    ar: status,
  };
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '3px 9px',
        borderRadius: '6px',
        fontSize: '11.5px',
        fontWeight: 600,
        backgroundColor: variant.bg,
        border: `1px solid ${variant.border}`,
        color: variant.color,
        whiteSpace: 'nowrap',
      }}
    >
      {label || (isRtl ? variant.ar || variant.label : variant.label)}
    </span>
  );
}

export function PageHeader({ title, subtitle, action }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '16px',
        flexWrap: 'wrap',
        marginBottom: '18px',
      }}
    >
      <div>
        <h1 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '26px', fontWeight: 700, letterSpacing: '-0.4px' }}>
          {title}
        </h1>
        {subtitle && (
          <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: '13.5px' }}>{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function Card({ children, style = {}, ...props }) {
  return (
    <div className="surface-card" style={style} {...props}>
      {children}
    </div>
  );
}

export function StatCard({ title, value, subtitle, icon, accent = '#3b5bff', to }) {
  const content = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
        <div className="pastel-kpi-label" style={{ marginTop: 0 }}>{title}</div>
        <span
          className="pastel-kpi-icon"
          style={{
            width: '32px',
            height: '32px',
            borderRadius: '8px',
            backgroundColor: 'var(--bg-soft)',
            border: '1px solid var(--border-soft)',
            color: accent,
          }}
        >
          {icon}
        </span>
      </div>

      <div style={{ marginTop: '10px' }}>
        <div className="pastel-kpi-value" style={{ fontSize: '23px' }}>{value}</div>
        {subtitle && (
          <div className="pastel-kpi-sub" style={{ color: 'var(--text-muted)', fontWeight: 500, marginTop: '4px' }}>
            {subtitle}
          </div>
        )}
      </div>
    </>
  );

  const cardStyle = {
    backgroundColor: 'var(--bg-surface)',
    borderColor: 'var(--border-soft)',
  };

  if (to) {
    return (
      <Link
        to={to}
        className="pastel-kpi"
        style={{ ...cardStyle, textDecoration: 'none', cursor: 'pointer' }}
      >
        {content}
      </Link>
    );
  }

  return (
    <div className="pastel-kpi" style={cardStyle}>
      {content}
    </div>
  );
}

export function Button({ children, variant = 'primary', className = '', style = {}, ...props }) {
  const variantClass = {
    primary: 'btn-pill-dark',
    secondary: 'btn-pill-soft',
    success: 'btn-pill-success',
    danger: 'btn-pill-danger',
  }[variant] || 'btn-pill-dark';

  return (
    <button
      type="button"
      {...props}
      className={`btn-pill ${variantClass} ${className}`}
      style={style}
    >
      {children}
    </button>
  );
}

export function SkeletonBlock({ rows = 5 }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '6px 0' }}>
      <div className="skeleton-shimmer" style={{ height: '14px', width: '38%', borderRadius: '8px' }} />
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          style={{
            display: 'grid',
            gridTemplateColumns: '2fr 1.2fr 1fr 0.9fr',
            gap: '12px',
            alignItems: 'center',
            padding: '10px 0',
            borderBottom: '1px solid var(--border-soft)',
          }}
        >
          <div className="skeleton-shimmer" style={{ height: '13px', width: `${72 + (idx % 3) * 8}%`, borderRadius: '6px' }} />
          <div className="skeleton-shimmer" style={{ height: '12px', width: '68%', borderRadius: '6px' }} />
          <div className="skeleton-shimmer" style={{ height: '12px', width: '54%', borderRadius: '6px' }} />
          <div className="skeleton-shimmer" style={{ height: '24px', width: '78%', borderRadius: '999px' }} />
        </div>
      ))}
    </div>
  );
}

export function AsyncState({ loading, error, empty, emptyMessage, skeletonRows = 5, children }) {
  const { tr } = usePreferences();
  if (loading) {
    return (
      <div role="status" aria-busy="true" aria-label={tr('Loading...', 'جاري التحميل...')}>
        <SkeletonBlock rows={skeletonRows} />
      </div>
    );
  }
  if (error) return <p role="alert" style={{ color: '#fb7185', margin: 0 }}>{error}</p>;
  if (empty) return <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{emptyMessage || tr('No records found.', 'لا توجد سجلات.')}</p>;
  return children;
}
