import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error.',
    };
  }

  componentDidCatch() {
    // Error is rendered in fallback UI; avoid noisy console dumps in production.
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          minHeight: '60vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <div
          style={{
            maxWidth: '440px',
            width: '100%',
            padding: '24px',
            borderRadius: '16px',
            border: '1px solid rgba(244, 63, 94, 0.35)',
            background: 'rgba(15, 23, 42, 0.9)',
            color: '#f8fafc',
            textAlign: 'center',
          }}
        >
          <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700 }}>
            Something went wrong
          </h2>
          <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#94a3b8' }}>
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: '9px 18px',
              borderRadius: '10px',
              border: 'none',
              background: '#10b981',
              color: '#06211c',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Reload Page
          </button>
        </div>
      </div>
    );
  }
}
