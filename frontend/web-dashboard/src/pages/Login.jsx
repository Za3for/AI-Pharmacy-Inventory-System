import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { login } from '../services/authApi';
import { setSession } from '../services/authStore';

export default function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const validate = () => {
    const errors = {};
    if (!email.trim()) errors.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(email)) errors.email = 'Enter a valid email';
    if (!password) errors.password = 'Password is required';
    return errors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const data = await login(email.trim(), password);
      setSession(data.accessToken, data.user);
      navigate('/');
    } catch (err) {
      setError(err.status === 401 ? 'Invalid email or password' : err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    width: '100%',
    padding: '10px 12px',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    color: '#0f172a',
    backgroundColor: '#fff',
    boxSizing: 'border-box',
  };
  const labelStyle = { display: 'block', marginBottom: '6px', color: '#334155', fontWeight: 600 };
  const errorStyle = { color: '#dc2626', fontSize: '14px', margin: '4px 0 0' };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#0f172a',
        padding: '16px',
      }}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        style={{
          width: '100%',
          maxWidth: '380px',
          backgroundColor: '#fff',
          padding: '28px',
          borderRadius: '12px',
        }}
      >
        <h1 style={{ margin: '0 0 4px', color: '#0f172a', fontSize: '24px' }}>AI Pharmacy</h1>
        <p style={{ margin: '0 0 20px', color: '#64748b' }}>Sign in to your account</p>

        {error && (
          <p role="alert" style={{ ...errorStyle, marginBottom: '12px', fontSize: '15px' }}>
            {error}
          </p>
        )}

        <div style={{ marginBottom: '16px' }}>
          <label htmlFor="email" style={labelStyle}>Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={inputStyle}
            autoComplete="username"
          />
          {fieldErrors.email && <p style={errorStyle}>{fieldErrors.email}</p>}
        </div>

        <div style={{ marginBottom: '20px' }}>
          <label htmlFor="password" style={labelStyle}>Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={inputStyle}
            autoComplete="current-password"
          />
          {fieldErrors.password && <p style={errorStyle}>{fieldErrors.password}</p>}
        </div>

        <button
          type="submit"
          disabled={submitting}
          style={{
            width: '100%',
            padding: '11px',
            border: 'none',
            borderRadius: '8px',
            backgroundColor: submitting ? '#7dd3fc' : '#0ea5e9',
            color: '#fff',
            fontWeight: 700,
            cursor: submitting ? 'not-allowed' : 'pointer',
          }}
        >
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>

        <p style={{ margin: '16px 0 0', textAlign: 'center', color: '#64748b' }}>
          No account? <Link to="/register" style={{ color: '#0ea5e9' }}>Create one</Link>
        </p>
      </form>
    </div>
  );
}