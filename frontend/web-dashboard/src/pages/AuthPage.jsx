import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getSetupStatus, login, register, setupAdmin } from '../services/authApi';
import { setSession } from '../services/authStore';
import ThemeSwitcher from '../components/ThemeSwitcher';

export default function AuthPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const isSignUp = location.pathname === '/register';

  const [setupRequired, setSetupRequired] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginFieldErrors, setLoginFieldErrors] = useState({});
  const [loginError, setLoginError] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  const [regForm, setRegForm] = useState({ name: '', email: '', password: '', confirm: '', setupSecret: '' });
  const [regFieldErrors, setRegFieldErrors] = useState({});
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);

  useEffect(() => {
    getSetupStatus()
      .then((res) => setSetupRequired(Boolean(res?.setup_required)))
      .catch(() => {});
  }, []);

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
    else if (regForm.password.length < 8) errors.password = 'Password must be at least 8 characters';
    if (regForm.confirm !== regForm.password) errors.confirm = 'Passwords do not match';
    if (setupRequired && !regForm.setupSecret.trim()) errors.setupSecret = 'Setup secret is required';
    setRegFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setRegSubmitting(true);
    try {
      if (setupRequired) {
        const data = await setupAdmin({
          setup_secret: regForm.setupSecret.trim(),
          full_name: regForm.name.trim(),
          email: regForm.email.trim(),
          password: regForm.password,
        });
        setSession(data.accessToken, data.user);
        navigate('/', { replace: true });
        return;
      }

      await register(regForm.name.trim(), regForm.email.trim(), regForm.password);
      setRegSuccess('Account created. You can sign in now.');
      setLoginEmail(regForm.email.trim());
      setRegForm({ name: '', email: '', password: '', confirm: '', setupSecret: '' });
      setTimeout(() => navigate('/login', { replace: true }), 700);
    } catch (err) {
      if (err.status === 404) {
        setRegError('Public sign-up is disabled. Ask your System Admin to create your account.');
      } else {
        setRegError(err.status === 409 ? 'This email is already registered' : err.message);
      }
    } finally {
      setRegSubmitting(false);
    }
  };

  return (
    <div className="auth-backdrop">
      <ThemeSwitcher />
      <div className={`auth-card ${isSignUp ? 'right-panel-active' : ''}`}>
        <div className="auth-form-container auth-sign-up-container">
          <form onSubmit={handleRegisterSubmit} noValidate className="auth-form">
            <h1 className="auth-title">{setupRequired ? 'Setup Admin' : 'Create Account'}</h1>
            <p className="auth-subtitle">
              {setupRequired ? 'One-time initial administrator setup' : 'AI Pharmacy Inventory System'}
            </p>

            {regError && <p role="alert" className="auth-alert auth-alert-error">{regError}</p>}
            {regSuccess && <p role="status" className="auth-alert auth-alert-success">{regSuccess}</p>}

            {setupRequired && (
              <div className="auth-field">
                <input
                  type="password"
                  placeholder="Admin Setup Secret"
                  value={regForm.setupSecret}
                  onChange={(e) => setRegForm({ ...regForm, setupSecret: e.target.value })}
                  className="auth-input"
                />
                {regFieldErrors.setupSecret && <span className="auth-error">{regFieldErrors.setupSecret}</span>}
              </div>
            )}

            <div className="auth-field">
              <input
                type="text"
                placeholder="Name"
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
                placeholder="Email"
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
                placeholder="Password"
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
                placeholder="Confirm password"
                value={regForm.confirm}
                onChange={(e) => setRegForm({ ...regForm, confirm: e.target.value })}
                autoComplete="new-password"
                className="auth-input"
              />
              {regFieldErrors.confirm && <span className="auth-error">{regFieldErrors.confirm}</span>}
            </div>

            <button type="submit" disabled={regSubmitting} className="auth-btn-primary">
              {regSubmitting ? 'Saving...' : setupRequired ? 'Create Admin' : 'Sign Up'}
            </button>

            <button
              type="button"
              className="auth-mobile-switch"
              onClick={() => switchMode(false)}
            >
              Already have an account? Sign in
            </button>
          </form>
        </div>

        <div className="auth-form-container auth-sign-in-container">
          <form onSubmit={handleLoginSubmit} noValidate className="auth-form">
            <h1 className="auth-title">Sign In</h1>
            <p className="auth-subtitle">Sign in to your account</p>

            {loginError && <p role="alert" className="auth-alert auth-alert-error">{loginError}</p>}

            <div className="auth-field">
              <input
                id="email"
                type="email"
                placeholder="Email"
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
                placeholder="Password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                autoComplete="current-password"
                className="auth-input"
              />
              {loginFieldErrors.password && <span className="auth-error">{loginFieldErrors.password}</span>}
            </div>

            <button type="submit" disabled={loginSubmitting} className="auth-btn-primary">
              {loginSubmitting ? 'Signing in...' : 'Sign In'}
            </button>

            {import.meta.env.VITE_USE_MOCK === 'true' && (
              <button
                type="button"
                className="auth-demo-link"
                onClick={() => {
                  setLoginEmail('admin@test.com');
                  setLoginPassword('123456');
                  setLoginFieldErrors({});
                  setLoginError('');
                }}
              >
                Use demo account (admin@test.com / 123456)
              </button>
            )}

            <button
              type="button"
              className="auth-mobile-switch"
              onClick={() => switchMode(true)}
            >
              {setupRequired ? 'Initial Admin Setup' : 'No account? Create one'}
            </button>
          </form>
        </div>

        <div className="auth-overlay-container">
          <div className="auth-overlay">
            <div className="auth-overlay-panel auth-overlay-left">
              <h2 className="auth-overlay-title">Welcome Back</h2>
              <p className="auth-overlay-text">
                Already have an account? Sign in with your branch email and password.
              </p>
              <button
                type="button"
                className="auth-btn-ghost"
                onClick={() => switchMode(false)}
              >
                Sign In
              </button>
            </div>

            <div className="auth-overlay-panel auth-overlay-right">
              <h2 className="auth-overlay-title">AI Pharmacy</h2>
              <p className="auth-overlay-text">
                Manage branch stock, expiry alerts, transfers, and purchases in one place.
              </p>
              <button
                type="button"
                className="auth-btn-ghost"
                onClick={() => switchMode(true)}
              >
                {setupRequired ? 'Setup Admin' : 'Sign Up'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
