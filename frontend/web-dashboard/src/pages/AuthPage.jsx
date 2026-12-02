import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Activity, ShieldCheck } from 'lucide-react';
import { login, register } from '../services/authApi';
import { setSession } from '../services/authStore';

const DEMO_ACCOUNTS = [
  { label: 'Manager', email: 'admin@test.com' },
  { label: 'Employee', email: 'staff@test.com' },
  { label: 'Central', email: 'central@test.com' },
  { label: 'Admin', email: 'sysadmin@test.com' },
];

export default function AuthPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const isSignUp = location.pathname === '/register';

  // Sign In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginFieldErrors, setLoginFieldErrors] = useState({});
  const [loginError, setLoginError] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  // Sign Up state
  const [regForm, setRegForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [regFieldErrors, setRegFieldErrors] = useState({});
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);

  const switchMode = (signUpMode) => {
    setLoginError('');
    setRegError('');
    setRegSuccess('');
    navigate(signUpMode ? '/register' : '/login', { replace: true });
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoginError('');
    const errors = {};
    if (!loginEmail.trim()) errors.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(loginEmail)) errors.email = 'Enter a valid email';
    if (!loginPassword) errors.password = 'Password is required';
    setLoginFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setLoginSubmitting(true);
    try {
      const data = await login(loginEmail.trim(), loginPassword);
      setSession(data.accessToken, data.user);
      navigate('/', { replace: true });
    } catch (err) {
      setLoginError(err.status === 401 ? 'Invalid email or password' : err.message);
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setRegError('');
    setRegSuccess('');
    const errors = {};
    if (!regForm.name.trim()) errors.name = 'Name is required';
    if (!regForm.email.trim()) errors.email = 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(regForm.email)) errors.email = 'Enter a valid email';
    if (!regForm.password) errors.password = 'Password is required';
    else if (regForm.password.length < 8) errors.password = 'At least 8 characters';
    if (regForm.confirm !== regForm.password) errors.confirm = 'Passwords do not match';
    setRegFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setRegSubmitting(true);
    try {
      await register(regForm.name.trim(), regForm.email.trim(), regForm.password);
      setRegSuccess('Account created! You can sign in now.');
      setLoginEmail(regForm.email.trim());
      setRegForm({ name: '', email: '', password: '', confirm: '' });
      setTimeout(() => navigate('/login', { replace: true }), 700);
    } catch (err) {
      setRegError(err.status === 409 ? 'This email is already registered' : err.message);
    } finally {
      setRegSubmitting(false);
    }
  };

  const fillDemo = (email) => {
    setLoginEmail(email);
    setLoginPassword('123456');
    setLoginFieldErrors({});
    setLoginError('');
  };

  return (
    <div className="auth-backdrop">
      <div className={`auth-card ${isSignUp ? 'right-panel-active' : ''}`}>
        {/* Create Account Form */}
        <div className="auth-form-container auth-sign-up-container">
          <form onSubmit={handleRegisterSubmit} noValidate className="auth-form">
            <h1 className="auth-title">Create Account</h1>
            <p className="auth-subtitle">Register staff access for AI Pharmacy</p>

            {regError && <p role="alert" className="auth-alert auth-alert-error">{regError}</p>}
            {regSuccess && <p role="status" className="auth-alert auth-alert-success">{regSuccess}</p>}

            <div className="auth-field">
              <input
                type="text"
                placeholder="Full Name"
                value={regForm.name}
                onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                autoComplete="name"
                className="auth-input"
              />
              {regFieldErrors.name && <span className="auth-error">{regFieldErrors.name}</span>}
            </div>

            <div className="auth-field">
              <input
                type="email"
                placeholder="Work Email"
                value={regForm.email}
                onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                autoComplete="username"
                className="auth-input"
              />
              {regFieldErrors.email && <span className="auth-error">{regFieldErrors.email}</span>}
            </div>

            <div className="auth-field">
              <input
                type="password"
                placeholder="Password (8+ chars)"
                value={regForm.password}
                onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                autoComplete="new-password"
                className="auth-input"
              />
              {regFieldErrors.password && <span className="auth-error">{regFieldErrors.password}</span>}
            </div>

            <div className="auth-field">
              <input
                type="password"
                placeholder="Confirm Password"
                value={regForm.confirm}
                onChange={(e) => setRegForm({ ...regForm, confirm: e.target.value })}
                autoComplete="new-password"
                className="auth-input"
              />
              {regFieldErrors.confirm && <span className="auth-error">{regFieldErrors.confirm}</span>}
            </div>

            <button type="submit" disabled={regSubmitting} className="auth-btn-primary">
              {regSubmitting ? 'CREATING...' : 'SIGN UP'}
            </button>

            <button
              type="button"
              className="auth-mobile-switch"
              onClick={() => switchMode(false)}
            >
              Already have an account? Sign In
            </button>
          </form>
        </div>

        {/* Sign In Form */}
        <div className="auth-form-container auth-sign-in-container">
          <form onSubmit={handleLoginSubmit} noValidate className="auth-form">
            <h1 className="auth-title">Sign In</h1>
            <p className="auth-subtitle">Sign in with your branch email &amp; password</p>

            {loginError && <p role="alert" className="auth-alert auth-alert-error">{loginError}</p>}

            <div className="auth-field">
              <input
                id="email"
                type="email"
                placeholder="Enter E-mail"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                autoComplete="username"
                className="auth-input"
              />
              {loginFieldErrors.email && <span className="auth-error">{loginFieldErrors.email}</span>}
            </div>

            <div className="auth-field">
              <input
                id="password"
                type="password"
                placeholder="Enter Password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                autoComplete="current-password"
                className="auth-input"
              />
              {loginFieldErrors.password && <span className="auth-error">{loginFieldErrors.password}</span>}
            </div>

            <button type="submit" disabled={loginSubmitting} className="auth-btn-primary">
              {loginSubmitting ? 'SIGNING IN...' : 'SIGN IN'}
            </button>

            <div className="auth-demo-box">
              <span className="auth-demo-label">Quick Demo Role:</span>
              <div className="auth-demo-pills">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    className="auth-demo-pill"
                    onClick={() => fillDemo(acc.email)}
                  >
                    {acc.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="auth-mobile-switch"
              onClick={() => switchMode(true)}
            >
              Need an account? Sign Up
            </button>
          </form>
        </div>

        {/* Sliding Overlay */}
        <div className="auth-overlay-container">
          <div className="auth-overlay">
            <div className="auth-overlay-panel auth-overlay-left">
              <div className="auth-brand-badge">
                <Activity size={20} />
                <span>AI Pharmacy</span>
              </div>
              <h2 className="auth-overlay-title">Welcome Back!</h2>
              <p className="auth-overlay-text">
                Sign in to monitor branch inventory, expiry alerts, and AI transfer recommendations.
              </p>
              <button
                type="button"
                className="auth-btn-ghost"
                onClick={() => switchMode(false)}
              >
                SIGN IN
              </button>
            </div>

            <div className="auth-overlay-panel auth-overlay-right">
              <div className="auth-brand-badge">
                <ShieldCheck size={20} />
                <span>Multi-Branch System</span>
              </div>
              <h2 className="auth-overlay-title">Hello, Pharmacist!</h2>
              <p className="auth-overlay-text">
                Connect your branch to centralized stock monitoring and human-approved AI decisions.
              </p>
              <button
                type="button"
                className="auth-btn-ghost"
                onClick={() => switchMode(true)}
              >
                SIGN UP
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
