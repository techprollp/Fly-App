import React, { useState } from 'react';
import { Check, Eye, EyeOff, Lock, User } from 'lucide-react';
import loginBg from '../assets/images/login_bg_1798309317650.jpg';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  needsSetup: boolean;
  onLogin: (username: string, password: string, remember: boolean) => Promise<void>;
  onSetupAdmin: (displayName: string, password: string) => Promise<void>;
  error: string | null;
}

const REMEMBER_FLAG_KEY = 'flybook_remember_login';
const REMEMBER_USER_KEY = 'flybook_remembered_user';

function loadRemembered(): { remember: boolean; username: string } {
  try {
    const flag = localStorage.getItem(REMEMBER_FLAG_KEY);
    const remember = flag === null ? true : flag === 'true';
    const savedUser = remember ? localStorage.getItem(REMEMBER_USER_KEY) || '' : '';
    return { remember, username: savedUser };
  } catch {
    return { remember: true, username: '' };
  }
}

export const AuthScreen: React.FC<Props> = ({
  needsSetup,
  onLogin,
  onSetupAdmin,
  error,
}) => {
  const initial = loadRemembered();
  const [username, setUsername] = useState(initial.username);
  const [displayName, setDisplayName] = useState('Administrator');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [remember, setRemember] = useState(initial.remember);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [bgFailed, setBgFailed] = useState(false);

  const handleRememberToggle = (checked: boolean) => {
    setRemember(checked);
    try {
      localStorage.setItem(REMEMBER_FLAG_KEY, String(checked));
      if (!checked) {
        localStorage.removeItem(REMEMBER_USER_KEY);
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (needsSetup) {
      if (password.length < 6) {
        setLocalError('Minimum 6 characters required.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      setLoading(true);
      try {
        await onSetupAdmin(displayName, password);
      } finally {
        setLoading(false);
      }
    } else {
      const cleanedUser = username.trim();
      if (!cleanedUser || !password) {
        setLocalError('Enter username and password.');
        return;
      }
      try {
        localStorage.setItem(REMEMBER_FLAG_KEY, String(remember));
        if (remember) {
          localStorage.setItem(REMEMBER_USER_KEY, cleanedUser);
        } else {
          localStorage.removeItem(REMEMBER_USER_KEY);
        }
      } catch {
        // ignore storage errors
      }
      setLoading(true);
      try {
        await onLogin(cleanedUser, password, remember);
      } finally {
        setLoading(false);
      }
    }
  };

  const activeError = localError || error;

  return (
    <div className="relative min-h-screen w-full overflow-hidden flex flex-col justify-between bg-gradient-to-br from-[#08101E] via-[#12203A] to-[#1E314F]">
      {/* Full-bleed scenic background */}
      {!bgFailed && (
        <img
          src={loginBg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setBgFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
        />
      )}

      {/* Measured atmospheric scrim for crisp contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/50 via-slate-950/20 to-slate-950/60"
      />

      {/* Minimal top bar */}
      <header className="relative z-10 w-full px-6 py-5 flex items-center justify-between">
        <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          FlyBook
        </span>
        <div className="shrink-0">
          <PWAInstallButton compact />
        </div>
      </header>

      {/* Centered frosted glass login card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-5 pb-12">
        <form
          onSubmit={handleSubmit}
          className="fb-modal-in w-full max-w-[384px] rounded-2xl border border-white/35 dark:border-white/15 bg-white/86 dark:bg-[#0D1524]/82 backdrop-blur-xl shadow-[0_24px_64px_-16px_rgba(2,6,23,0.65)] p-7 sm:p-8 space-y-5"
        >
          <div className="text-center space-y-1">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] dark:text-white">
              {needsSetup ? 'Admin Setup' : 'Sign in'}
            </h1>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="fb-login-username"
                className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Username
              </label>
              <div className="relative">
                <User
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-400"
                />
                <input
                  id="fb-login-username"
                  name="username"
                  type="text"
                  value={needsSetup ? 'admin' : username}
                  readOnly={needsSetup}
                  autoComplete="username"
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="admin"
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300/90 dark:border-white/15 bg-white/90 dark:bg-slate-950/65 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] dark:focus:ring-sky-400/70 focus:border-transparent transition-shadow"
                />
              </div>
            </div>

            {needsSetup && (
              <div>
                <label
                  htmlFor="fb-login-displayname"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  Display Name
                </label>
                <input
                  id="fb-login-displayname"
                  name="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300/90 dark:border-white/15 bg-white/90 dark:bg-slate-950/65 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] dark:focus:ring-sky-400/70 focus:border-transparent transition-shadow"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="fb-login-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-400"
                />
                <input
                  id="fb-login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="••••••••"
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300/90 dark:border-white/15 bg-white/90 dark:bg-slate-950/65 pl-10 pr-11 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] dark:focus:ring-sky-400/70 focus:border-transparent transition-shadow"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div>
                <label
                  htmlFor="fb-login-confirm"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-400"
                  />
                  <input
                    id="fb-login-confirm"
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    autoComplete="new-password"
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setLocalError(null);
                    }}
                    placeholder="••••••••"
                    required
                    className="w-full min-h-[44px] rounded-xl border border-slate-300/90 dark:border-white/15 bg-white/90 dark:bg-slate-950/65 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] dark:focus:ring-sky-400/70 focus:border-transparent transition-shadow"
                  />
                </div>
              </div>
            )}

            {!needsSetup && (
              <label
                htmlFor="fb-remember-password"
                className="inline-flex items-center gap-2.5 select-none cursor-pointer group py-0.5"
              >
                <span className="relative flex h-4.5 w-4.5 shrink-0 items-center justify-center">
                  <input
                    id="fb-remember-password"
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => handleRememberToggle(e.target.checked)}
                    className="peer sr-only"
                  />
                  <span
                    className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-all duration-150 ${
                      remember
                        ? 'border-[#1B2A4A] bg-[#1B2A4A] dark:border-sky-400 dark:bg-sky-400 text-white dark:text-slate-950 shadow-sm'
                        : 'border-slate-400/80 dark:border-slate-500 bg-white/70 dark:bg-slate-900/50 group-hover:border-[#1B2A4A] dark:group-hover:border-sky-400'
                    } peer-focus-visible:ring-2 peer-focus-visible:ring-[#1B2A4A]/40 dark:peer-focus-visible:ring-sky-400/50 peer-focus-visible:ring-offset-1`}
                  >
                    <Check
                      className={`h-3 w-3 stroke-[3] transition-transform duration-150 ${
                        remember ? 'scale-100 opacity-100' : 'scale-50 opacity-0'
                      }`}
                    />
                  </span>
                </span>
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Remember password
                </span>
              </label>
            )}
          </div>

          {activeError && (
            <p className="text-xs font-medium text-[#B91C1C] dark:text-rose-400 text-center" role="alert">
              {activeError}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[46px] rounded-xl bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-60 text-white font-semibold text-sm tracking-[0.01em] cursor-pointer"
          >
            {loading
              ? needsSetup
                ? 'Creating...'
                : 'Signing in...'
              : needsSetup
                ? 'Create Admin'
                : 'Sign In'}
          </button>
        </form>
      </main>
    </div>
  );
};
