import React, { useEffect, useState } from 'react';
import { Check, Database, Download, LogOut, Moon, RefreshCw, Sun, Trash2 } from 'lucide-react';
import {
  CURRENCIES,
  FIELD_LIMITS,
  type BillEntry,
  type CoinEntry,
  type CurrencyCode,
  type DayStateEntry,
  type DenominationEntry,
  type MemberEntry,
  type NcndSettlementEntry,
  type NoteTaskEntry,
  type UserProfile,
} from '../types/flybook';
import { updateUserSettings } from '../lib/flybookService';
import {
  clearMirror,
  exportMirrorJson,
  getMirrorStats,
  mirrorBulkReplace,
  type MirrorStats,
} from '../lib/secondaryMirror';
import { downloadTextFile } from '../lib/markdownIO';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  uid: string;
  isAdmin: boolean;
  profile: UserProfile | null;
  darkMode: boolean;
  onToggleDark: () => void;
  onSignOut: () => Promise<void>;
  bills: BillEntry[];
  coins: CoinEntry[];
  notes: NoteTaskEntry[];
  denominations: DenominationEntry[];
  dayStates: DayStateEntry[];
  ncndSettlements: NcndSettlementEntry[];
  members: MemberEntry[];
}

export const SettingsView: React.FC<Props> = ({
  uid,
  isAdmin,
  profile,
  darkMode,
  onToggleDark,
  onSignOut,
  bills,
  coins,
  notes,
  denominations,
  dayStates,
  ncndSettlements,
  members,
}) => {
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(profile?.currency ?? 'AED');
  const [dualDbEnabled, setDualDbEnabled] = useState<boolean>(profile?.dualDbEnabled ?? true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [mirrorStats, setMirrorStats] = useState<MirrorStats | null>(null);
  const [syncingMirror, setSyncingMirror] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setCurrency(profile.currency);
      setDualDbEnabled(profile.dualDbEnabled);
    }
  }, [profile]);

  const refreshStats = async () => {
    setMirrorStats(await getMirrorStats());
  };

  useEffect(() => {
    void refreshStats();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      await updateUserSettings(uid, { displayName, currency, dualDbEnabled }, isAdmin);
      setFeedback('Settings saved and synced across your devices.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleMirrorSync = async () => {
    setSyncingMirror(true);
    try {
      await mirrorBulkReplace('bills', bills as unknown as Array<{ id: string } & Record<string, unknown>>);
      await mirrorBulkReplace('coins', coins as unknown as Array<{ id: string } & Record<string, unknown>>);
      await mirrorBulkReplace('notes', notes as unknown as Array<{ id: string } & Record<string, unknown>>);
      await mirrorBulkReplace('denominations', denominations as unknown as Array<{ id: string } & Record<string, unknown>>);
      await mirrorBulkReplace('dayStates', dayStates as unknown as Array<{ id: string } & Record<string, unknown>>);
      await mirrorBulkReplace('ncndSettlements', ncndSettlements as unknown as Array<{ id: string } & Record<string, unknown>>);
      await mirrorBulkReplace('members', members as unknown as Array<{ id: string } & Record<string, unknown>>);
      await refreshStats();
      setFeedback('Secondary backup mirror refreshed.');
    } finally {
      setSyncingMirror(false);
    }
  };

  const handleExportBackup = async () => {
    const json = await exportMirrorJson();
    downloadTextFile(`FlyBook_Backup_${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json;charset=utf-8;');
  };

  const handleClearMirror = async () => {
    await clearMirror();
    await refreshStats();
    setFeedback('Local mirror cleared. Cloud records remain untouched.');
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Account & Preferences */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Account &amp; Preferences
        </h2>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Default Currency
              </label>
              <select
                value={currency}
                disabled={!isAdmin}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400">
            Account: <span className="font-mono font-medium text-slate-700 dark:text-slate-200">{profile?.email || '—'}</span>
          </div>

          <div className="flex items-center justify-between py-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Dual-Database Mirroring
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mirror every write from Cloud Firestore to your device&apos;s secondary local backup store.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={dualDbEnabled}
              disabled={!isAdmin}
              onClick={() => setDualDbEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors disabled:opacity-50 cursor-pointer ${
                dualDbEnabled ? 'bg-[#15803D]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
                  dualDbEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {feedback}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center min-h-[42px] px-5 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </form>
      </section>

      {/* Dual Database Mirror Management */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Database className="h-5 w-5 text-[#1B2A4A] dark:text-slate-300 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Cloud Storage &amp; Secondary Mirror
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Reads always come from Firebase Cloud Firestore with real-time cross-device sync and offline caching. Works on Vercel, desktop, Android, and iOS.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-3 border-y border-slate-100 dark:border-slate-800 text-sm">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Primary Database</p>
            <p className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
              Cloud Firestore (Real-Time)
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Secondary Mirror Records</p>
            <p className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
              {mirrorStats ? `${mirrorStats.count} mirrored` : 'Checking...'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingMirror}
            onClick={handleMirrorSync}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingMirror ? 'animate-spin' : ''}`} />
            Sync All to Mirror
          </button>
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON Backup
          </button>
          <button
            type="button"
            onClick={handleClearMirror}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Local Mirror
          </button>
        </div>
      </section>

      {/* Appearance, App Install & Sign Out */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">Appearance</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Switch between light and dark ledger themes.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {darkMode ? 'Light Mode' : 'Dark Mode'}
          </button>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="w-full sm:w-auto">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-[#B91C1C] dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </section>
    </div>
  );
};
