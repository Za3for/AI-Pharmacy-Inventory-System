import { Link } from 'react-router-dom';
import { usePreferences } from '../services/preferences';

const STATUS_VARIANTS = {
  pending: { bg: '#f2cf9b', color: '#4d3206', label: 'Pending', ar: 'قيد الانتظار' },
  approved: { bg: '#d8ef9f', color: '#1b380b', label: 'Approved', ar: 'موافق عليه' },
  completed: { bg: '#9fe0d3', color: '#0a2d28', label: 'Completed', ar: 'مكتمل' },
  active: { bg: '#9fe0d3', color: '#0a2d28', label: 'Active', ar: 'نشط' },
  inactive: { bg: '#cbd5e1', color: '#1e293b', label: 'Inactive', ar: 'غير نشط' },
  rejected: { bg: '#f5b7b9', color: '#5c1419', label: 'Rejected', ar: 'مرفوض' },
  expired: { bg: '#f5b7b9', color: '#5c1419', label: 'Expired', ar: 'منتهي الصلاحية' },
  warning: { bg: '#f2cf9b', color: '#4d3206', label: 'Expiring Soon', ar: 'قرب الانتهاء' },
  transfer: { bg: '#9fe0d3', color: '#0a2d28', label: 'Transfer', ar: 'تحويل' },
  purchase: { bg: '#c5caf8', color: '#1e2257', label: 'Purchase', ar: 'شراء' },
  executed: { bg: '#9fe0d3', color: '#0a2d28', label: 'Executed', ar: 'تم التنفيذ' },
};

export function StatusBadge({ status, label }) {
  const { isRtl } = usePreferences();
  const key = String(status || '').toLowerCase();
  const variant = STATUS_VARIANTS[key] || { bg: '#e6f0ee', color: '#0f2421', label: status, ar: status };
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '4px 11px',
        borderRadius: '999px',
        fontSize: '11.5px',
        fontWeight: 700,
        backgroundColor: variant.bg,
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

export function StatCard({ title, value, subtitle, icon, tone = 'rgba(22, 34, 64, 0.8)', accent = '#38bdf8', to }) {
  const sparkId = `spark-${String(title || '').replace(/[^a-z0-9]/gi, '')}`;
  const content = (
    <>
      <div className="pastel-kpi-top">
        <span
          className="pastel-kpi-icon"
          style={{
            backgroundColor: `${accent}24`,
            border: `1px solid ${accent}4d`,
            color: accent,
          }}
        >
          {icon}
        </span>
      </div>

      <div className="pastel-kpi-label">{title}</div>

      <div className="pastel-kpi-bottom">
        <div>
          <div className="pastel-kpi-value">{value}</div>
          {subtitle && (
            <div className="pastel-kpi-sub" style={{ color: accent, fontWeight: 600 }}>
              {subtitle}
            </div>
          )}
        </div>
        <svg viewBox="0 0 88 38" width="82" height="36" aria-hidden="true" style={{ flexShrink: 0 }}>
          <defs>
            <linearGradient id={sparkId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity="0.4" />
              <stop offset="100%" stopColor={accent} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M2 30 C16 28, 22 18, 34 21 C46 24, 54 11, 66 15 C76 18, 81 7, 86 5 L86 38 L2 38 Z"
            fill={`url(#${sparkId})`}
          />
          <path
            d="M2 30 C16 28, 22 18, 34 21 C46 24, 54 11, 66 15 C76 18, 81 7, 86 5"
            fill="none"
            stroke={accent}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </>
  );

  const cardStyle = {
    background: `linear-gradient(145deg, ${tone} 0%, rgba(15, 23, 46, 0.92) 100%)`,
    borderColor: `${accent}33`,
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

export function AsyncState({ loading, error, empty, emptyMessage, children }) {
  if (loading) return <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Loading...</p>;
  if (error) return <p role="alert" style={{ color: '#dc2626', margin: 0 }}>{error}</p>;
  if (empty) return <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{emptyMessage || 'No records found.'}</p>;
  return children;
}
