const STATUS_VARIANTS = {
  pending: { bg: '#f2cf9b', color: '#4d3206', label: 'Pending' },
  needs_approval: { bg: '#f2cf9b', color: '#4d3206', label: 'Needs Approval' },
  approved: { bg: '#d8ef9f', color: '#1b380b', label: 'Approved' },
  in_transit: { bg: '#c5caf8', color: '#1e2257', label: 'In Transit' },
  executed: { bg: '#9fe0d3', color: '#0a2d28', label: 'Executed' },
  completed: { bg: '#9fe0d3', color: '#0a2d28', label: 'Completed' },
  received: { bg: '#9fe0d3', color: '#0a2d28', label: 'Received' },
  active: { bg: '#9fe0d3', color: '#0a2d28', label: 'Active' },
  inactive: { bg: '#f5b7b9', color: '#5c1419', label: 'Inactive' },
  cancelled: { bg: '#e6f0ee', color: '#5c706d', label: 'Cancelled' },
  rejected: { bg: '#f5b7b9', color: '#5c1419', label: 'Rejected' },
  expired: { bg: '#f5b7b9', color: '#5c1419', label: 'Expired' },
  warning: { bg: '#f2cf9b', color: '#4d3206', label: 'Expiring Soon' },
  transfer: { bg: '#9fe0d3', color: '#0a2d28', label: 'Transfer' },
  purchase: { bg: '#c5caf8', color: '#1e2257', label: 'Purchase' },
};

export function StatusBadge({ status, label }) {
  const key = String(status || '').toLowerCase();
  const variant = STATUS_VARIANTS[key] || { bg: '#e6f0ee', color: '#0f2421', label: status };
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

export function Card({ children, style = {} }) {
  return (
    <div className="surface-card" style={style}>
      {children}
    </div>
  );
}

export function StatCard({ title, value, subtitle, icon, tone = '#d8ef9f', bars = [20, 34, 44, 28, 16] }) {
  return (
    <div className="pastel-kpi" style={{ backgroundColor: tone }}>
      <div className="pastel-kpi-top">
        <span className="pastel-kpi-icon">{icon}</span>
        <span className="pastel-kpi-dots">•••</span>
      </div>

      <div className="pastel-kpi-label">{title}</div>

      <div className="pastel-kpi-bottom">
        <div>
          <div className="pastel-kpi-value">{value}</div>
          {subtitle && <div className="pastel-kpi-sub">{subtitle}</div>}
        </div>
        <div className="mini-bars" aria-hidden="true">
          {bars.map((height, idx) => (
            <span key={idx} className="mini-bar" style={{ height: `${height}px` }} />
          ))}
        </div>
      </div>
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
