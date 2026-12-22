import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ShieldCheck,
} from 'lucide-react';
import { sendResetPasswordEmail, signInWithGoogle } from '../lib/firebase';
import { loginSchema, signUpSchema } from '../lib/schemas';
import {
  resolveIdentifierToEmail,
  signInWithIdentifier,
  signUpWithEmailAndProfile,
} from '../lib/hrService';

type AuthTab = 'login' | 'signup';

export function SignInView({
  error,
  onSignedIn,
}: {
  error?: string;
  onSignedIn: () => void;
}) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [notice, setNotice] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loginForm, setLoginForm] = useState({
    identifier: '',
    password: '',
  });

  const [signUpForm, setSignUpForm] = useState({
    fullName: '',
    username: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setLocalError('');
    setNotice('');
    setFieldErrors({});
  };

  const handleGoogleSignIn = async () => {
    setGoogleBusy(true);
    setLocalError('');
    setNotice('');
    try {
      await signInWithGoogle();
      onSignedIn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in right now.';
      if (!msg.includes('popup-closed-by-user')) {
        setLocalError(msg);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setNotice('');
    setFieldErrors({});

    const parsed = loginSchema.safeParse(loginForm);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] || '');
        if (key && !errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    setBusy(true);
    try {
      await signInWithIdentifier(parsed.data.identifier, parsed.data.password);
      onSignedIn();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Invalid credentials');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setLocalError('');
    setNotice('');
    const raw = loginForm.identifier.trim();
    if (!raw) {
      setLocalError('Enter your email, username, or phone number above first.');
      return;
    }
    setBusy(true);
    try {
      const email = await resolveIdentifierToEmail(raw);
      await sendResetPasswordEmail(email);
      setNotice('If an account exists for that identifier, a password reset link has been sent.');
    } catch {
      // Same generic confirmation message to prevent account enumeration
      setNotice('If an account exists for that identifier, a password reset link has been sent.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setNotice('');
    setFieldErrors({});

    const parsed = signUpSchema.safeParse(signUpForm);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] || '');
        if (key && !errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    setBusy(true);
    try {
      await signUpWithEmailAndProfile({
        fullName: parsed.data.fullName,
        username: parsed.data.username,
        phone: parsed.data.phone,
        email: parsed.data.email,
        password: parsed.data.password,
      });
      onSignedIn();
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Unable to create your account right now. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const inputBase =
    'w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F7657]/20 focus:border-[#0F7657] transition-colors';

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4 lg:p-10">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden items-stretch shadow-sm"
      >
        {/* Left: Calm editorial workspace sign-in */}
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4">
              <div className="text-lg font-bold tracking-tight text-slate-900 font-display">
                PayLedger HR
              </div>
              <span className="text-[11px] font-medium text-[#0C5E46] tracking-wide">
                PKT · Asia/Karachi
              </span>
            </div>

            <div className="mt-7 max-w-md">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 leading-[1.18]">
                Accurate shift hours and clean monthly payroll.
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mt-2">
                Sign in with email, username, phone, or Google. Admin &amp; HR open the console;
                employees open their personal check-in portal (
                <span className="font-mono text-xs text-slate-800">/me</span>).
              </p>

              {/* Login / Sign Up Tabs */}
              <div
                className="mt-6 inline-grid grid-cols-2 w-full p-1 rounded-lg bg-slate-100 border border-slate-200/80"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'login'}
                  onClick={() => switchTab('login')}
                  className={`h-9 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                    tab === 'login'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'signup'}
                  onClick={() => switchTab('signup')}
                  className={`h-9 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                    tab === 'signup'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Sign Up
                </button>
              </div>

              {(error || localError) && (
                <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
                  {localError || error}
                </div>
              )}

              {notice && (
                <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-[#EFF8F4] border border-[#0C5E46]/25 text-xs sm:text-sm text-[#0A4B38]">
                  {notice}
                </div>
              )}

              {tab === 'login' ? (
                <form onSubmit={handleLoginSubmit} className="mt-4 space-y-3.5" noValidate>
                  <div>
                    <label
                      htmlFor="login-identifier"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Email, Username, or Phone
                    </label>
                    <input
                      id="login-identifier"
                      type="text"
                      autoComplete="username"
                      value={loginForm.identifier}
                      onChange={(e) =>
                        setLoginForm({ ...loginForm, identifier: e.target.value })
                      }
                      placeholder="ali@company.com, ali_raza, or 03001234567"
                      className={inputBase}
                    />
                    {fieldErrors.identifier && (
                      <p className="text-[11px] text-red-600 mt-1">{fieldErrors.identifier}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        disabled={busy || googleBusy}
                        className="text-[11px] font-medium text-[#0C5E46] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={loginForm.password}
                        onChange={(e) =>
                          setLoginForm({ ...loginForm, password: e.target.value })
                        }
                        placeholder="Enter your password"
                        className={`${inputBase} pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p className="text-[11px] text-red-600 mt-1">{fieldErrors.password}</p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={busy || googleBusy}
                    className="w-full inline-flex items-center justify-center gap-2 h-11 px-5 bg-[#0C5E46] text-white text-sm font-medium rounded-lg hover:bg-[#0A4B38] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSignUpSubmit} className="mt-4 space-y-3" noValidate>
                  <div>
                    <label
                      htmlFor="signup-fullname"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Full Name
                    </label>
                    <input
                      id="signup-fullname"
                      type="text"
                      autoComplete="name"
                      value={signUpForm.fullName}
                      onChange={(e) =>
                        setSignUpForm({ ...signUpForm, fullName: e.target.value })
                      }
                      placeholder="Ali Raza"
                      className={inputBase}
                    />
                    {fieldErrors.fullName && (
                      <p className="text-[11px] text-red-600 mt-1">{fieldErrors.fullName}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="signup-username"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Username
                      </label>
                      <input
                        id="signup-username"
                        type="text"
                        autoComplete="username"
                        value={signUpForm.username}
                        onChange={(e) =>
                          setSignUpForm({
                            ...signUpForm,
                            username: e.target.value.toLowerCase(),
                          })
                        }
                        placeholder="ali_raza"
                        className={`${inputBase} font-mono text-xs`}
                      />
                      {fieldErrors.username && (
                        <p className="text-[11px] text-red-600 mt-1">{fieldErrors.username}</p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="signup-phone"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Phone Number
                      </label>
                      <input
                        id="signup-phone"
                        type="tel"
                        autoComplete="tel"
                        value={signUpForm.phone}
                        onChange={(e) =>
                          setSignUpForm({ ...signUpForm, phone: e.target.value })
                        }
                        placeholder="03001234567"
                        className={`${inputBase} font-mono text-xs`}
                      />
                      {fieldErrors.phone && (
                        <p className="text-[11px] text-red-600 mt-1">{fieldErrors.phone}</p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="signup-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Email Address
                    </label>
                    <input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      value={signUpForm.email}
                      onChange={(e) =>
                        setSignUpForm({ ...signUpForm, email: e.target.value })
                      }
                      placeholder="ali@company.com"
                      className={inputBase}
                    />
                    {fieldErrors.email && (
                      <p className="text-[11px] text-red-600 mt-1">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="signup-password"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="signup-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={signUpForm.password}
                          onChange={(e) =>
                            setSignUpForm({ ...signUpForm, password: e.target.value })
                          }
                          placeholder="Min 8, A-z & 0-9"
                          className={`${inputBase} pr-9`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p className="text-[11px] text-red-600 mt-1">{fieldErrors.password}</p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="signup-confirm"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Confirm Password
                      </label>
                      <div className="relative">
                        <input
                          id="signup-confirm"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={signUpForm.confirmPassword}
                          onChange={(e) =>
                            setSignUpForm({ ...signUpForm, confirmPassword: e.target.value })
                          }
                          placeholder="Repeat password"
                          className={`${inputBase} pr-9`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={
                            showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                          }
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.confirmPassword && (
                        <p className="text-[11px] text-red-600 mt-1">
                          {fieldErrors.confirmPassword}
                        </p>
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500">
                    New accounts default to <span className="font-mono">employee</span> access and
                    require administrator approval before entering the workspace.
                  </p>

                  <button
                    type="submit"
                    disabled={busy || googleBusy}
                    className="w-full inline-flex items-center justify-center gap-2 h-11 px-5 bg-[#0C5E46] text-white text-sm font-medium rounded-lg hover:bg-[#0A4B38] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <span>{busy ? 'Creating account...' : 'Create Account'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              )}

              {/* Divider + Existing Google Sign-In Flow */}
              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                  or
                </span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={busy || googleBusy}
                className="w-full inline-flex items-center justify-center gap-2.5 h-11 px-5 bg-white text-slate-800 border border-slate-300 text-sm font-medium rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{googleBusy ? 'Signing in...' : 'Continue with Google'}</span>
              </button>
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600">
            <div className="flex items-start gap-2">
              <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>Calendar-day hourly rate with HR-approved overtime</span>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>Dynamic RBAC &amp; isolated /me employee portal</span>
            </div>
            <div className="flex items-start gap-2">
              <FileSpreadsheet className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>Validated CSV imports &amp; print-ready PKR payslips</span>
            </div>
          </div>
        </div>

        {/* Right: Architectural daylight office panel */}
        <div className="lg:col-span-5 relative min-h-[240px] lg:min-h-[600px] bg-slate-900">
          {!imgFailed ? (
            <img
              src="/src/assets/images/office_signin_panel_1797711920349.jpg"
              alt="Minimal modern office interior"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#0A4B38] via-slate-800 to-slate-900" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
          <div className="relative z-10 h-full flex flex-col justify-end p-8 text-white">
            <p className="text-sm font-medium leading-relaxed text-white/95">
              Built for 10–20 person offices with flexible morning, afternoon, and night
              rotations.
            </p>
            <p className="text-xs text-white/70 mt-2">
              Admin &amp; HR console · Dynamic Roles · Isolated Employee Portal (/me)
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
