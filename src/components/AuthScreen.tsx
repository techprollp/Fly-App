import React, { useState } from 'react';
import { BookOpen, Check, CheckCircle2, Copy, FileDown, ShieldCheck, Smartphone } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  onSignIn: () => Promise<void>;
  error: string | null;
}

export const AuthScreen: React.FC<Props> = ({ onSignIn, error }) => {
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const unauthorizedDomain = error?.startsWith('UNAUTHORIZED_DOMAIN:')
    ? error.replace('UNAUTHORIZED_DOMAIN:', '')
    : null;

  const handleCopyDomain = async () => {
    if (!unauthorizedDomain) return;
    try {
      await navigator.clipboard.writeText(unauthorizedDomain);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  const handleClick = async () => {
    setLoading(true);
    try {
      await onSignIn();
    } finally {
      setLoading(false);
    }
  };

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

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            Daily Tasks · Money Book · Real-Time Cloud Sync
          </p>
          <h1
            className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#111827] dark:text-white leading-[1.1]"
            style={{ textWrap: 'balance' }}
          >
            Your daily ledger, synced across every device.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
            Manage daily debit and credit bills, member coins, tasks, notes, and AED cash denominations on Android, iOS, and desktop with real-time cloud storage and instant PDF, Excel, and Markdown reports.
          </p>

          <div className="pt-2 space-y-3 max-w-sm">
            <button
              type="button"
              onClick={handleClick}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-3 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-60 text-white font-medium text-sm px-5 py-3.5 transition-colors cursor-pointer"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#ffffff"
                  d="M21.8 12.23c0-.7-.06-1.37-.18-2.02H12v3.83h5.5a4.7 4.7 0 0 1-2.04 3.09v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.46Z"
                />
                <path
                  fill="#e2e8f0"
                  d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22Z"
                />
                <path
                  fill="#cbd5e1"
                  d="M6.3 13.74A6 6 0 0 1 6 12c0-.61.1-1.2.3-1.74V7.62H2.89A10 10 0 0 0 2 12c0 1.61.39 3.14 1.08 4.48l3.22-2.74Z"
                />
                <path
                  fill="#ffffff"
                  d="M12 6.06c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 2.99 14.74 2 12 2A10 10 0 0 0 2.89 7.62l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2Z"
                />
              </svg>
              <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
            </button>
            {unauthorizedDomain ? (
              <div
                className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3.5 text-xs text-slate-700 dark:text-slate-200 space-y-2"
                role="alert"
              >
                <p className="font-semibold text-[#B91C1C] dark:text-red-400">
                  Domain not yet authorized for Google Sign-In
                </p>
                <p className="leading-relaxed">
                  Add this domain in Firebase Console under <strong>Authentication → Settings → Authorized domains</strong>, then try again:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-1.5 font-mono text-[11px] text-slate-900 dark:text-slate-100">
                    {unauthorizedDomain}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyDomain}
                    className="inline-flex items-center gap-1 shrink-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            ) : (
              error && (
                <p className="text-xs text-[#B91C1C] dark:text-red-400" role="alert">
                  {error}
                </p>
              )
            )}
          </div>

          <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-4 w-4 shrink-0 text-[#1B2A4A] dark:text-slate-300" />
              <span>Installable PWA for iOS &amp; Android</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#1B2A4A] dark:text-slate-300" />
              <span>Private cloud + local backup mirror</span>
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

        <div className="lg:col-span-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
            <div className="bg-[#1B2A4A] px-6 py-4 flex items-center justify-between text-white">
              <div>
                <p className="font-display font-semibold text-base">Daily Report</p>
                <p className="text-xs text-slate-300">Sample ledger layout · AED</p>
              </div>
              <span className="text-xs font-mono text-slate-200">Bills · Coins · Notes</span>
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
                <div className="flex items-center justify-between py-1">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">Client invoice settlement</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">09:30 · Credit · Collection</p>
                  </div>
                  <span className="font-mono font-medium text-[#15803D] dark:text-emerald-400 tabular-nums">
                    +1,850.00
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800 pt-3">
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
