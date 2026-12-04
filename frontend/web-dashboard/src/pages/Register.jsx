import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { register } from '../services/authApi';

export default function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const validate = () => {
    const errors = {};
    if (!form.name.trim()) errors.name = 'Name is required';
    if (!form.email.trim()) errors.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(form.email)) errors.email = 'Enter a valid email';
    if (!form.password) errors.password = 'Password is required';
    else if (form.password.length < 8) errors.password = 'Password must be at least 8 characters';
    if (form.confirm !== form.password) errors.confirm = 'Passwords do not match';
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
      await register(form.name.trim(), form.email.trim(), form.password);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.status === 409 ? 'This email is already registered' : err.message);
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

  const field = (id, label, type, autoComplete) => (
    <div style={{ marginBottom: '16px' }}>
      <label htmlFor={id} style={labelStyle}>{label}</label>
      <input
        id={id}
        type={type}
        value={form[id]}
        onChange={update(id)}
        style={inputStyle}
        autoComplete={autoComplete}
      />
      {fieldErrors[id] && <p style={errorStyle}>{fieldErrors[id]}</p>}
    </div>
  );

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
        <h1 style={{ margin: '0 0 4px', color: '#0f172a', fontSize: '24px' }}>Create account</h1>
        <p style={{ margin: '0 0 20px', color: '#64748b' }}>AI Pharmacy Inventory System</p>

        {error && (
          <p role="alert" style={{ ...errorStyle, marginBottom: '12px', fontSize: '15px' }}>
            {error}
          </p>
        )}

        {field('name', 'Full name', 'text', 'name')}
        {field('email', 'Email', 'email', 'username')}
        {field('password', 'Password', 'password', 'new-password')}
        {field('confirm', 'Confirm password', 'password', 'new-password')}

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
          {submitting ? 'Creating account...' : 'Create account'}
        </button>

        <p style={{ margin: '16px 0 0', textAlign: 'center', color: '#64748b' }}>
          Already have an account? <Link to="/login" style={{ color: '#0ea5e9' }}>Sign in</Link>
        </p>
      </form>
    </div>
  );
}