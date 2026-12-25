import React, { useState } from 'react';
import { BookOpen, CheckCircle2, Eye, EyeOff, FileDown, Lock, ShieldCheck, Smartphone, UserCheck } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  needsSetup: boolean;
  onLogin: (username: string, password: string) => Promise<void>;
  onSetupAdmin: (displayName: string, password: string) => Promise<void>;
  error: string | null;
}

export const AuthScreen: React.FC<Props> = ({
  needsSetup,
  onLogin,
  onSetupAdmin,
  error,
}) => {
  const [username, setUsername] = useState('admin');
  const [displayName, setDisplayName] = useState('Administrator');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (needsSetup) {
      if (password.length < 6) {
        setLocalError('Choose an admin password of at least 6 characters.');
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
      if (!username.trim() || !password) {
        setLocalError('Enter both username and password.');
        return;
      }
      setLoading(true);
      try {
        await onLogin(username.trim(), password);
      } finally {
        setLoading(false);
      }
    }
  };

  const activeError = localError || error;

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0C111B] flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <div className="font-display text-xl font-bold tracking-tight text-[#1B2A4A] dark:text-white whitespace-nowrap shrink-0">
          FlyBook
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-auto">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-8 lg:py-14 grid lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            Daily Tasks · Money Book · Real-Time Cloud Sync
          </p>
          <h1
            className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#111827] dark:text-white leading-[1.1]"
            style={{ textWrap: 'balance' }}
          >
            {needsSetup ? 'Set up your admin account.' : 'Sign in to FlyBook.'}
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
            {needsSetup
              ? 'First-time setup: create the administrator password for the "admin" account. Once saved, the admin can create and manage all user accounts.'
              : 'Access your daily bills, Fly NCND settlements, Above 10k ledger, coins, members, notes, and AED denomination synced across Android, iOS, and desktop.'}
          </p>

          <form
            onSubmit={handleSubmit}
            className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold font-display text-[#1B2A4A] dark:text-slate-100">
              {needsSetup ? <UserCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              <span>{needsSetup ? 'First-Run Admin Setup' : 'Account Login'}</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Username
              </label>
              <input
                type="text"
                value={needsSetup ? 'admin' : username}
                readOnly={needsSetup}
                autoComplete="username"
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 read-only:bg-slate-50 dark:read-only:bg-slate-800/60 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>

            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Admin Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {needsSetup ? 'Choose Admin Password' : 'Password'}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder={needsSetup ? 'Minimum 6 characters' : 'Enter your password'}
                  required
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-3 pr-10 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Confirm Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  autoComplete="new-password"
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="Re-enter password"
                  required
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
                />
              </div>
            )}

            {activeError && (
              <p className="text-xs font-medium text-[#B91C1C] dark:text-red-400" role="alert">
                {activeError}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-60 text-white font-medium text-sm transition-colors cursor-pointer"
            >
              {loading
                ? needsSetup
                  ? 'Creating Admin...'
                  : 'Signing in...'
                : needsSetup
                  ? 'Save Admin Password & Enter'
                  : 'Sign In'}
            </button>

            {!needsSetup && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                New user accounts are created and managed by an administrator.
              </p>
            )}
          </form>

          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-4 w-4 shrink-0 text-[#1B2A4A] dark:text-slate-300" />
              <span>Installable PWA for iOS &amp; Android</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#1B2A4A] dark:text-slate-300" />
              <span>Admin-managed user access</span>
            </div>
            <div className="flex items-center gap-2.5">
              <BookOpen className="h-4 w-4 shrink-0 text-[#1B2A4A] dark:text-slate-300" />
              <span>Day Open / Close date locking</span>
            </div>
            <div className="flex items-center gap-2.5">
              <FileDown className="h-4 w-4 shrink-0 text-[#1B2A4A] dark:text-slate-300" />
              <span>PDF, Excel &amp; Markdown import/export</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 hidden lg:block">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
            <div className="bg-[#1B2A4A] px-6 py-4 flex items-center justify-between text-white">
              <div>
                <p className="font-display font-semibold text-base">Daily Report</p>
                <p className="text-xs text-slate-300">Real-time shared workspace · AED</p>
              </div>
              <span className="text-xs font-mono text-slate-200">Bills · NCND · 10k+</span>
            </div>
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-3 gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Debit</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums">
                    420.00
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Credit</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
                    1,850.00
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Net</p>
                  <p className="mt-1 font-mono text-base font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
                    1,430.00
                  </p>
                </div>
              </div>
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">Client invoice settlement</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">09:30 · Credit · Fly NCND</p>
                  </div>
                  <span className="font-mono font-medium text-[#15803D] dark:text-emerald-400 tabular-nums">
                    +1,850.00
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">Stationery &amp; delivery</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">11:15 · Debit · Expense</p>
                  </div>
                  <span className="font-mono font-medium text-[#B91C1C] dark:text-red-400 tabular-nums">
                    -420.00
                  </span>
                </div>
              </div>
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D] dark:text-emerald-400 shrink-0" />
                  <span>Confirm AED cash drawer denomination count</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span>Export Daily Report PDF and close day</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
