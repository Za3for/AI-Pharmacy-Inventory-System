import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplets, Eye, EyeOff, Heart, Languages, Moon, ShieldCheck, Sparkles } from 'lucide-react';
import HygeiaIntro from '../components/HygeiaIntro';
import { forgotPassword, getSetupStatus, login, resetPassword, setupAdmin } from '../services/authApi';
import { setSession } from '../services/authStore';
import { usePreferences } from '../services/preferences';

export default function AuthPage() {
  const navigate = useNavigate();
  const { lang, toggleLang, uiTheme, setUiTheme, t, tr } = usePreferences();

  const [introDone, setIntroDone] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [mode, setMode] = useState('login'); // 'setup' | 'login' | 'forgot' | 'reset'
  const [statusLoaded, setStatusLoaded] = useState(false);

  const [setupSecret, setSetupSecret] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIntroDone(true), 4500);
    getSetupStatus()
      .then((res) => {
        const req = Boolean(res?.setupRequired ?? res?.setup_required);
        setSetupRequired(req);
        setMode(req ? 'setup' : 'login');
      })
      .catch(() => {
        setSetupRequired(false);
        setMode('login');
      })
      .finally(() => setStatusLoaded(true));
    return () => clearTimeout(timer);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setSubmitting(true);
    try {
      if (mode === 'setup') {
        const data = await setupAdmin({
          setup_secret: setupSecret.trim(),
          full_name: fullName.trim(),
          email: email.trim(),
          password,
        });
        setSession(data.accessToken, data.user);
        navigate('/', { replace: true });
      } else if (mode === 'forgot') {
        const res = await forgotPassword(email.trim());
        const devToken = res?.reset_token || res?.data?.reset_token || '';
        if (devToken) setResetToken(devToken);
        setInfoMessage(
          lang === 'ar'
            ? 'إذا كان الحساب نشطاً، تم إنشاء رمز إعادة التعيين. أدخل الرمز وكلمة المرور الجديدة.'
            : 'If an active account exists for this email, a reset token has been generated. Enter the token and your new password.',
        );
        setPassword('');
        setMode('reset');
      } else if (mode === 'reset') {
        await resetPassword(resetToken.trim(), password);
        setInfoMessage(
          lang === 'ar'
            ? 'تم تحديث كلمة المرور بنجاح. يمكنك تسجيل الدخول الآن.'
            : 'Password reset successfully. You can now sign in with your new password.',
        );
        setResetToken('');
        setPassword('');
        setMode('login');
      } else {
        const data = await login(email.trim(), password);
        setSession(data.accessToken, data.user);
        navigate('/', { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const showForm = introDone && statusLoaded;

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'transparent',
        color: 'var(--text-primary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Top Bar Controls: Theme Switcher + Language */}
      <div
        className={showForm ? 'auth-card-grid' : undefined}
        style={{
          position: 'fixed',
          top: '18px',
          insetInlineEnd: '22px',
          zIndex: 30,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div
          role="group"
          aria-label={tr('Theme mode', 'وضع المظهر')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '2px',
            padding: '3px',
            borderRadius: '999px',
            backgroundColor: 'var(--bg-surface)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            border: '1px solid var(--border-soft)',
          }}
        >
          {[
            { id: 'glass', label: tr('Glass', 'زجاجي'), icon: Sparkles },
            { id: 'blue', label: tr('Blue Glass', 'أزرق'), icon: Droplets },
            { id: 'pink', label: tr('Pink Glass', 'بينك'), icon: Heart },
            { id: 'dark', label: tr('Dark', 'أسود'), icon: Moon },
          ].map(({ id, label, icon: Icon }) => {
            const active = uiTheme === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setUiTheme(id)}
                title={label}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 9px',
                  borderRadius: '999px',
                  border: 'none',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  backgroundColor: active ? 'var(--forest)' : 'transparent',
                  color: active ? '#ffffff' : 'var(--text-secondary)',
                  transition: 'background-color 0.15s ease, color 0.15s ease',
                }}
              >
                <Icon size={12} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="topbar-pill"
          onClick={toggleLang}
          aria-label="Toggle language"
          style={{ cursor: 'pointer' }}
        >
          <Languages size={15} />
          <span>{lang === 'ar' ? t('english') : t('arabic')}</span>
        </button>
      </div>

      {/* Unified Expanding visionOS Glass Auth Card */}
      <div
        className={showForm ? 'surface-card auth-card-grid' : 'surface-card'}
        style={{
          width: '100%',
          maxWidth: showForm ? '860px' : '430px',
          borderRadius: '28px',
          padding: showForm ? '40px 44px' : '38px 32px',
          display: 'grid',
          gridTemplateColumns: showForm ? 'minmax(240px, 0.92fr) minmax(280px, 1.08fr)' : '1fr 0fr',
          alignItems: 'center',
          gap: showForm ? '36px' : '0px',
          transition:
            'max-width 0.75s cubic-bezier(0.22, 1, 0.36, 1), padding 0.75s cubic-bezier(0.22, 1, 0.36, 1), grid-template-columns 0.75s cubic-bezier(0.22, 1, 0.36, 1), gap 0.75s cubic-bezier(0.22, 1, 0.36, 1)',
          overflow: 'hidden',
          willChange: 'max-width, grid-template-columns',
        }}
      >
        {/* Left / Center Brand + Animated Intro Column */}
        <div
          style={{
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              transform: showForm ? 'scale(0.88)' : 'scale(1)',
              transformOrigin: 'center center',
              transition: 'transform 0.75s cubic-bezier(0.22, 1, 0.36, 1)',
              willChange: 'transform',
            }}
          >
            <HygeiaIntro
              width="270px"
              height="215px"
              onEnded={() => setIntroDone(true)}
            />
          </div>

          <h1
            style={{
              margin: '6px 0 4px',
              fontSize: '27px',
              fontWeight: 800,
              color: '#f8fafc',
              letterSpacing: '-0.4px',
            }}
          >
            {t('brand')}
          </h1>
          <p style={{ margin: 0, fontSize: '13.5px', color: '#94a3b8', fontWeight: 500 }}>
            {t('brandSubtitle')}
          </p>

          <div
            style={{
              maxHeight: introDone ? '0px' : '64px',
              opacity: introDone ? 0 : 1,
              overflow: 'hidden',
              transform: introDone ? 'translateY(-6px) scale(0.96)' : 'translateY(0) scale(1)',
              transition:
                'max-height 0.45s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.35s ease, transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)',
              pointerEvents: introDone ? 'none' : 'auto',
            }}
          >
            <button
              type="button"
              onClick={() => setIntroDone(true)}
              style={{
                marginTop: '18px',
                padding: '9px 22px',
                borderRadius: '999px',
                border: 'none',
                backgroundColor: 'var(--forest)',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              {t('skipIntro')}
            </button>
          </div>
        </div>

        {/* Right Column: First-Time Admin Setup or Sign In (Smoothly expands inside the same card) */}
        <div
          aria-hidden={!showForm}
          style={{
            minWidth: 0,
            opacity: showForm ? 1 : 0,
            transform: showForm ? 'translateX(0)' : 'translateX(18px)',
            overflow: 'hidden',
            pointerEvents: showForm ? 'auto' : 'none',
            transition:
              'opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.16s, transform 0.7s cubic-bezier(0.22, 1, 0.36, 1) 0.12s',
            willChange: 'opacity, transform',
          }}
        >
          <form
            onSubmit={handleSubmit}
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
              {mode === 'setup' && <ShieldCheck size={22} color="#3b5bff" />}
              <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800, color: 'var(--text-primary)' }}>
                {mode === 'setup'
                  ? t('setupTitle')
                  : mode === 'forgot'
                    ? tr('Reset Password', 'إعادة تعيين كلمة المرور')
                    : mode === 'reset'
                      ? tr('Set New Password', 'تعيين كلمة مرور جديدة')
                      : t('signInTitle')}
              </h2>
            </div>
            <p style={{ margin: '0 0 20px', fontSize: '13px', color: 'var(--text-muted)' }}>
              {mode === 'setup'
                ? t('setupSubtitle')
                : mode === 'forgot'
                  ? tr('Enter your account email to request a password reset token.', 'أدخل بريدك الإلكتروني لطلب رمز إعادة تعيين كلمة المرور.')
                  : mode === 'reset'
                    ? tr('Enter your reset token and choose a strong new password.', 'أدخل رمز إعادة التعيين واختر كلمة مرور جديدة قوية.')
                    : t('signInSubtitle')}
            </p>

            {error && (
              <div
                role="alert"
                style={{
                  marginBottom: '14px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(220, 38, 38, 0.16)',
                  border: '1px solid rgba(248, 113, 113, 0.45)',
                  color: '#fecaca',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                {error}
              </div>
            )}

            {mode === 'setup' && (
              <>
                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="setup-secret" style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#cbd5e1' }}>
                    {t('setupSecret')}
                  </label>
                  <input
                    id="setup-secret"
                    type="password"
                    required
                    value={setupSecret}
                    onChange={(e) => setSetupSecret(e.target.value)}
                    className="field-input"
                    style={{ backgroundColor: 'var(--bg-soft)', borderColor: 'var(--border-soft)' }}
                  />
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="full-name" style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {t('fullName')}
                  </label>
                  <input
                    id="full-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="field-input"
                    style={{ backgroundColor: 'var(--bg-soft)', borderColor: 'var(--border-soft)' }}
                  />
                </div>
              </>
            )}

            {infoMessage && (
              <div
                role="status"
                style={{
                  marginBottom: '14px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: 'rgba(16, 185, 129, 0.14)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#6ee7b7',
                  fontSize: '12.5px',
                  fontWeight: 600,
                }}
              >
                {infoMessage}
              </div>
            )}

            {mode !== 'reset' && (
              <div style={{ marginBottom: '14px' }}>
                <label htmlFor="email" style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#cbd5e1' }}>
                  {t('email')}
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="field-input"
                  style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', borderColor: 'rgba(148, 163, 184, 0.2)' }}
                />
              </div>
            )}

            {mode === 'reset' && (
              <div style={{ marginBottom: '14px' }}>
                <label htmlFor="reset-token" style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#cbd5e1' }}>
                  {lang === 'ar' ? 'رمز إعادة التعيين *' : 'Reset Token *'}
                </label>
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder={lang === 'ar' ? 'أدخل رمز إعادة التعيين' : 'Paste reset token'}
                  className="field-input"
                  style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', borderColor: 'rgba(148, 163, 184, 0.2)' }}
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div style={{ marginBottom: '20px' }}>
                <label htmlFor="password" style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#cbd5e1' }}>
                  {mode === 'reset' ? (lang === 'ar' ? 'كلمة المرور الجديدة *' : 'New Password *') : t('password')}
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'setup' || mode === 'reset' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'reset' ? 'Min 8 chars, Aa1!' : undefined}
                    className="field-input"
                    style={{
                      paddingInlineEnd: '42px',
                      backgroundColor: 'rgba(15, 23, 42, 0.65)',
                      borderColor: 'rgba(148, 163, 184, 0.2)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    style={{
                      position: 'absolute',
                      top: '50%',
                      insetInlineEnd: '10px',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                    }}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-pill btn-pill-dark"
              style={{
                width: '100%',
                justifyContent: 'center',
                padding: '12px 16px',
                fontSize: '14.5px',
                fontWeight: 700,
                backgroundColor: 'var(--forest)',
                color: '#ffffff',
                border: 'none',
              }}
            >
              {submitting
                ? mode === 'setup'
                  ? t('settingUp')
                  : mode === 'forgot'
                    ? (lang === 'ar' ? 'جاري الإرسال...' : 'Requesting...')
                    : mode === 'reset'
                      ? (lang === 'ar' ? 'جاري التحديث...' : 'Updating...')
                      : t('signingIn')
                : mode === 'setup'
                  ? t('createAdminBtn')
                  : mode === 'forgot'
                    ? (lang === 'ar' ? 'إرسال رمز الاستعادة' : 'Send Reset Token')
                    : mode === 'reset'
                      ? (lang === 'ar' ? 'تحديث كلمة المرور' : 'Update Password')
                      : t('signInBtn')}
            </button>

            <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'center', gap: '14px', flexWrap: 'wrap' }}>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfoMessage('');
                    setMode('forgot');
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#7dd3fc',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {lang === 'ar' ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                </button>
              )}
              {(mode === 'forgot' || mode === 'reset') && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfoMessage('');
                    setMode('login');
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#94a3b8',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {lang === 'ar' ? 'العودة لتسجيل الدخول' : 'Back to Sign In'}
                </button>
              )}
              {setupRequired && (mode === 'setup' || mode === 'login') && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfoMessage('');
                    setMode((m) => (m === 'setup' ? 'login' : 'setup'));
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {mode === 'setup' ? t('switchToLogin') : t('switchToSetup')}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
