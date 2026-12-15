import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Uncaught UI error:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    window.location.assign('/');
  };

  render() {
    if (this.state.hasError) {
      const isAr = typeof document !== 'undefined' && document.documentElement.lang === 'ar';
      return (
        <div
          role="alert"
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--bg-body, #0b1120)',
            color: 'var(--text-primary, #f8fafc)',
            padding: '24px',
          }}
        >
          <div
            className="surface-card"
            style={{
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              borderRadius: '18px',
              border: '1px solid var(--border-soft, rgba(148,163,184,0.2))',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div>
              <h1 style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: 700, color: '#fb7185' }}>
                {isAr ? 'حدث خطأ غير متوقع' : 'Something went wrong'}
              </h1>
              <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary, #cbd5e1)', lineHeight: 1.5 }}>
                {isAr
                  ? 'حدث خطأ غير متوقع في الواجهة. يمكنك إعادة تحميل الصفحة أو العودة للوحة التحكم.'
                  : 'An unexpected interface error occurred. You can reload the page or return to the dashboard.'}
              </p>
            </div>
            {this.state.error?.message ? (
              <pre
                style={{
                  margin: 0,
                  fontSize: '12px',
                  color: 'var(--text-muted, #94a3b8)',
                  background: 'rgba(15,23,42,0.7)',
                  border: '1px solid var(--border-soft, rgba(148,163,184,0.2))',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  overflowX: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {this.state.error.message}
              </pre>
            ) : null}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingTop: '4px' }}>
              <button type="button" onClick={this.handleReload} className="btn-pill btn-primary">
                Reload Page
              </button>
              <button type="button" onClick={this.handleGoHome} className="btn-pill btn-secondary">
                Back to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
