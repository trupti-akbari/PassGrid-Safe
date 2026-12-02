import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/useAuth';
import { calculatePasswordStrength, checkBackendRules } from '../utils/crypto';
import { apiUrl } from '../utils/api';

const AuthPage = () => {
  const { login, signup } = useAuth();

  // Mode: 'signin' | 'signup' | 'forgot' | 'reset'
  const [mode, setMode] = useState('signin');

  // Form Inputs
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Status & Error
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [devResetInfo, setDevResetInfo] = useState(null);

  // Detect ?resetToken= in URL on mount
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tokenParam = params.get('resetToken');
      if (tokenParam && /^[a-f0-9]{64}$/i.test(tokenParam.trim())) {
        setResetToken(tokenParam.trim());
        setMode('reset');
      }
    } catch {
      // ignore URL parsing errors
    }
  }, []);

  // Password Strength calculation for signup & reset modes
  const strength = calculatePasswordStrength(password);

  // Real-time rule checkers for signup & reset modes
  const rules = [
    { label: 'At least 8 characters', valid: password.length >= 8 },
    { label: 'One uppercase letter (A-Z)', valid: /[A-Z]/.test(password) },
    { label: 'One lowercase letter (a-z)', valid: /[a-z]/.test(password) },
    { label: 'One number (0-9)', valid: /[0-9]/.test(password) },
    { label: 'One special symbol (!@#$...)', valid: /[^A-Za-z0-9\s]/.test(password) },
    { label: 'No whitespace characters', valid: password.length > 0 && !/\s/.test(password) },
  ];

  const handleTabChange = (newMode) => {
    setMode(newMode);
    setErrorMessage('');
    setInfoMessage('');
    setDevResetInfo(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setInfoMessage('');

    if (mode === 'forgot') {
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setErrorMessage('Please enter a valid email address.');
        return;
      }

      setIsSubmitting(true);
      setDevResetInfo(null);
      try {
        const res = await fetch(apiUrl('/api/auth/forgot-password'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: trimmedEmail }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Could not process password reset request.');
        }

        setInfoMessage(data.message);
        if (data.delivery === 'dev' && data.devResetToken) {
          setDevResetInfo({
            token: data.devResetToken,
            url: data.devResetUrl,
            notice: data.zeroKnowledgeNotice,
          });
        }
      } catch (err) {
        setErrorMessage(err.message || 'Failed to request password reset.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'reset') {
      const cleanToken = resetToken.trim();
      if (!/^[a-f0-9]{64}$/i.test(cleanToken)) {
        setErrorMessage('Please enter a valid 64-character hexadecimal reset token.');
        return;
      }
      const ruleErr = checkBackendRules(password);
      if (ruleErr) {
        setErrorMessage(ruleErr);
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match. Please verify your confirm password.');
        return;
      }

      setIsSubmitting(true);
      try {
        const res = await fetch(apiUrl('/api/auth/reset-password'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: cleanToken, newPassword: password }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Password reset failed.');
        }

        if (window.location.search.includes('resetToken')) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }

        setMode('signin');
        setPassword('');
        setConfirmPassword('');
        setResetToken('');
        setDevResetInfo(null);
        setInfoMessage(data.message || 'Account password reset successfully. Sign in below.');
      } catch (err) {
        setErrorMessage(err.message || 'Failed to reset password.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Sign In / Sign Up
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    if (mode === 'signup') {
      const ruleErr = checkBackendRules(password);
      if (ruleErr) {
        setErrorMessage(ruleErr);
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match. Please verify your confirm password.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (mode === 'signin') {
        await login(trimmedEmail, password);
      } else {
        await signup(trimmedEmail, password);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Authentication failed. Please verify your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isPasswordRuleMode = mode === 'signup' || mode === 'reset';

  const getHeading = () => {
    if (mode === 'signin') return 'Welcome Back to PassGrid Safe';
    if (mode === 'signup') return 'Create Your Secure Safe';
    if (mode === 'forgot') return 'Reset Account Login Password';
    return 'Set New Login Password';
  };

  const getSubheading = () => {
    if (mode === 'signin') return 'Sign in with your account credentials, then unlock with your Master Key.';
    if (mode === 'signup') return 'Create an isolated account with bcrypt-protected login authentication.';
    if (mode === 'forgot') return 'Enter your account email to generate a 15-minute password reset token.';
    return 'Enter your reset token and choose a new strong login password.';
  };

  return (
    <div className="min-h-screen bg-grid-pattern flex flex-col justify-center items-center p-3.5 sm:p-6 overflow-x-hidden selection:bg-emerald-500/20 selection:text-emerald-900">
      <div className="w-full max-w-md my-auto">
        {/* Brand Header */}
        <div className="text-center mb-4 sm:mb-6">
          <div className="inline-flex items-center gap-2 mb-1.5 sm:mb-2">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shadow-xs shrink-0">
              <svg className="w-4 h-4 sm:w-5 sm:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.2}
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                />
              </svg>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight font-display">
                PassGrid
              </span>
              <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md leading-none">
                Safe
              </span>
            </div>
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500">
            Zero-Knowledge &bull; AES-256-GCM + PBKDF2 Encrypted Safe
          </p>
        </div>

        {/* Card Container */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 sm:p-8 relative">
          {/* Dual-Mode Segmented Tabs (or Back to Sign In during forgot/reset) */}
          {mode === 'signin' || mode === 'signup' ? (
            <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 mb-5 sm:mb-6">
              <button
                type="button"
                onClick={() => handleTabChange('signin')}
                className={`py-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  mode === 'signin'
                    ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('signup')}
                className={`py-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white text-slate-900 font-semibold shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>
          ) : (
            <div className="mb-4 sm:mb-5">
              <button
                type="button"
                onClick={() => handleTabChange('signin')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 12H5M12 19l-7-7 7-7" />
                </svg>
                <span>Back to Sign In</span>
              </button>
            </div>
          )}

          {/* Tab Header Titles */}
          <div className="mb-4 sm:mb-5 text-left">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
              {getHeading()}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {getSubheading()}
            </p>
          </div>

          {/* Zero-Knowledge Notice during Forgot / Reset Password */}
          {(mode === 'forgot' || mode === 'reset') && (
            <div className="mb-4 text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5">
              <svg className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
              <span>
                Resetting your account login password does NOT reset your Zero-Knowledge Master Key. You will still need your Master Key to decrypt your vault.
              </span>
            </div>
          )}

          {/* Inline Info Banner */}
          {infoMessage && (
            <div className="mb-4 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-start gap-2.5">
              <svg className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>{infoMessage}</span>
            </div>
          )}

          {/* Local Dev Reset Link Card (when SMTP is not configured in dev) */}
          {mode === 'forgot' && devResetInfo && (
            <div className="mb-4 bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="text-[11px] font-semibold text-slate-700">
                Local Development Reset Link (15 min expiry)
              </div>
              <div className="text-[11px] font-mono text-slate-600 bg-white border border-slate-200 rounded-lg p-2 break-all select-all">
                {devResetInfo.url}
              </div>
              <button
                type="button"
                onClick={() => {
                  setResetToken(devResetInfo.token);
                  setMode('reset');
                  setErrorMessage('');
                  setInfoMessage('');
                }}
                className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Continue to Reset Password →
              </button>
            </div>
          )}

          {/* Inline Alert / Error Banner */}
          {errorMessage && (
            <div className="mb-4 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-start gap-2.5 animate-fadeIn">
              <svg className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Auth Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
            {/* Email Address (signin, signup, forgot) */}
            {mode !== 'reset' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    required
                    autoFocus
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 transition-all"
                  />
                  <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.8}
                        d="M16 12a4 4 0 10-8 0 4 4 0 008 0zm0 0v1.5a2.5 2.5 0 005 0V12a9 9 0 10-9 9m4.5-1.206a8.959 8.959 0 01-4.5 1.207"
                      />
                    </svg>
                  </div>
                </div>
              </div>
            )}

            {/* Reset Token Input (reset mode) */}
            {mode === 'reset' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Reset Token
                </label>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="64-character hex reset token"
                  required
                  autoFocus
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono transition-all"
                />
              </div>
            )}

            {/* Account Password (signin, signup, reset) */}
            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    {mode === 'reset' ? 'New Login Password' : 'Account Password'}
                  </label>
                  {mode === 'signin' && (
                    <span className="hidden sm:inline text-[11px] text-slate-400 font-mono">
                      AES-256-GCM + PBKDF2
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    className="w-full pl-9 pr-9 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono transition-all"
                  />
                  <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.8}
                        d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                      />
                    </svg>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs cursor-pointer p-1"
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? '🙈' : '👁️'}
                  </button>
                </div>

                {mode === 'signin' && (
                  <div className="flex justify-end mt-1.5">
                    <button
                      type="button"
                      onClick={() => handleTabChange('forgot')}
                      className="text-[11px] font-medium text-emerald-700 hover:text-emerald-600 transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Confirm Password (signup or reset mode) */}
            {isPasswordRuleMode && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {mode === 'reset' ? 'Confirm New Login Password' : 'Confirm Account Password'}
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    required
                    className="w-full pl-9 pr-9 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 font-mono transition-all"
                  />
                  <div className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.8}
                        d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                      />
                    </svg>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs cursor-pointer p-1"
                    title={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? '🙈' : '👁️'}
                  </button>
                </div>
              </div>
            )}

            {/* Real-Time Password Strength Meter (signup & reset modes) */}
            {isPasswordRuleMode && password.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Password Strength:</span>
                    <span className={`font-mono font-medium ${strength.color}`}>
                      {strength.label}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${strength.barColor}`}
                      style={{ width: `${strength.score}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px]">
                  {rules.map((rule, idx) => (
                    <div
                      key={idx}
                      className={`flex items-center gap-1.5 ${
                        rule.valid ? 'text-emerald-700 font-medium' : 'text-slate-400'
                      }`}
                    >
                      <span>{rule.valid ? '✓' : '○'}</span>
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Submit Action Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>
                      {mode === 'signin'
                        ? 'Authenticating...'
                        : mode === 'signup'
                        ? 'Initializing Safe...'
                        : mode === 'forgot'
                        ? 'Issuing Reset Token...'
                        : 'Updating Password...'}
                    </span>
                  </>
                ) : (
                  <span>
                    {mode === 'signin'
                      ? 'Sign In to Safe'
                      : mode === 'signup'
                      ? 'Create Account'
                      : mode === 'forgot'
                      ? 'Send Reset Link'
                      : 'Reset Account Password'}
                  </span>
                )}
              </button>
            </div>
          </form>

          {/* Privacy Note */}
          <div className="mt-4 sm:mt-5 pt-3.5 sm:pt-4 border-t border-slate-200 text-center">
            <p className="text-[11px] text-slate-500">
              Fresh browser tabs require authentication. Encryption keys live only in memory.
            </p>
          </div>
        </div>

        {/* Security Reassurance Footer */}
        <div className="mt-4 sm:mt-6 flex items-center justify-center gap-2 text-[11px] sm:text-xs text-slate-400 text-center">
          <svg className="w-3.5 h-3.5 text-emerald-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
          <span>Strict Tenant Isolation &bull; Rate-Limited Auth</span>
        </div>
      </div>
    </div>
  );
};

export default AuthPage;