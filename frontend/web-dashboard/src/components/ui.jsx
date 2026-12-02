const STATUS_VARIANTS = {
  pending: { bg: '#fef3c7', color: '#b45309', label: 'Pending' },
  approved: { bg: '#dcfce7', color: '#15803d', label: 'Approved' },
  completed: { bg: '#dcfce7', color: '#15803d', label: 'Completed' },
  active: { bg: '#dcfce7', color: '#15803d', label: 'Active' },
  rejected: { bg: '#fee2e2', color: '#b91c1c', label: 'Rejected' },
  expired: { bg: '#fee2e2', color: '#b91c1c', label: 'Expired' },
  warning: { bg: '#fef3c7', color: '#b45309', label: 'Expiring Soon' },
  transfer: { bg: '#e0f2fe', color: '#0369a1', label: 'Transfer' },
  purchase: { bg: '#f3e8ff', color: '#7e22ce', label: 'Purchase' },
};

export function StatusBadge({ status, label }) {
  const key = String(status || '').toLowerCase();
  const variant = STATUS_VARIANTS[key] || { bg: '#f1f5f9', color: '#334155', label: status };
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '4px 10px',
        borderRadius: '999px',
        fontSize: '12px',
        fontWeight: 700,
        backgroundColor: variant.bg,
        color: variant.color,
        whiteSpace: 'nowrap',
      }}
    >
      {label || variant.label}
    </span>
  );
}

export function PageHeader({ title, subtitle, action }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '16px',
        flexWrap: 'wrap',
        marginBottom: '20px',
      }}
    >
      <div>
        <h2 style={{ margin: 0, color: '#0f172a', fontSize: '22px' }}>{title}</h2>
        {subtitle && (
          <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '14px' }}>{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function Card({ children, style = {} }) {
  return (
    <div
      style={{
        backgroundColor: '#ffffff',
        padding: '20px',
        borderRadius: '12px',
        border: '1px solid #e2e8f0',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function StatCard({ title, value, subtitle, icon }) {
  return (
    <Card
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
      }}
    >
      <div>
        <p style={{ margin: 0, color: '#64748b', fontSize: '14px' }}>{title}</p>
        <h3 style={{ margin: '6px 0 0', fontSize: '24px', color: '#0f172a' }}>{value}</h3>
        {subtitle && (
          <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '12px' }}>{subtitle}</p>
        )}
      </div>
      {icon}
    </Card>
  );
}

export function Button({ children, variant = 'primary', style = {}, ...props }) {
  const variants = {
    primary: { backgroundColor: '#0ea5e9', color: '#ffffff', border: '1px solid #0ea5e9' },
    secondary: { backgroundColor: '#ffffff', color: '#0f172a', border: '1px solid #cbd5e1' },
    success: { backgroundColor: '#16a34a', color: '#ffffff', border: '1px solid #16a34a' },
    danger: { backgroundColor: '#dc2626', color: '#ffffff', border: '1px solid #dc2626' },
  };
  return (
    <button
      type="button"
      {...props}
      style={{
        padding: '8px 14px',
        borderRadius: '8px',
        fontWeight: 600,
        fontSize: '14px',
        cursor: props.disabled ? 'not-allowed' : 'pointer',
        opacity: props.disabled ? 0.6 : 1,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        ...variants[variant],
        ...style,
      }}
    >
      {children}
    </button>
  );
}

export function AsyncState({ loading, error, empty, emptyMessage, children }) {
  if (loading) return <p style={{ color: '#64748b', margin: 0 }}>Loading...</p>;
  if (error) return <p role="alert" style={{ color: '#dc2626', margin: 0 }}>{error}</p>;
  if (empty) return <p style={{ color: '#64748b', margin: 0 }}>{emptyMessage || 'No records found.'}</p>;
  return children;
}
