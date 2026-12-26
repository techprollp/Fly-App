import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Database, Download, Eye, EyeOff, Moon, RefreshCw, Server, Sun, Trash2, Upload } from 'lucide-react';
import {
  CURRENCIES,
  FIELD_LIMITS,
  type Above10kEntry,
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
import { buildSqlDump, parseSqlDump, restoreSqlDump, type ParsedSqlDump } from '../lib/sqlBackup';
import {
  DEFAULT_MYSQL_CONFIG,
  fetchMysqlStatus,
  mysqlPullToParsedSql,
  pullDataFromMysql,
  pushDataToMysql,
  saveMysqlConfigMeta,
  testMysqlConnection,
  type MysqlConnectionConfig,
} from '../lib/mysqlSync';
import { PWAInstallButton } from './PWAInstallButton';

function escapePhpSingleQuote(val: string): string {
  return String(val ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

interface Props {
  uid: string;
  isAdmin: boolean;
  profile: UserProfile | null;
  darkMode: boolean;
  onToggleDark: () => void;
  bills: BillEntry[];
  coins: CoinEntry[];
  notes: NoteTaskEntry[];
  denominations: DenominationEntry[];
  dayStates: DayStateEntry[];
  ncndSettlements: NcndSettlementEntry[];
  members: MemberEntry[];
  above10k: Above10kEntry[];
  mysqlConfig: MysqlConnectionConfig;
  onChangeMysqlConfig: React.Dispatch<React.SetStateAction<MysqlConnectionConfig>>;
  mysqlConnected: boolean;
  onChangeMysqlConnected: (connected: boolean) => void;
  lastMysqlSyncAt: string | null;
  onChangeLastMysqlSyncAt: (ts: string | null) => void;
  mysqlAutoSyncing: boolean;
  mysqlAutoSyncError: string | null;
}

export const SettingsView: React.FC<Props> = ({
  uid,
  isAdmin,
  profile,
  darkMode,
  onToggleDark,
  bills,
  coins,
  notes,
  denominations,
  dayStates,
  ncndSettlements,
  members,
  above10k,
  mysqlConfig,
  onChangeMysqlConfig,
  mysqlConnected,
  onChangeMysqlConnected,
  lastMysqlSyncAt,
  onChangeLastMysqlSyncAt,
  mysqlAutoSyncing,
  mysqlAutoSyncError,
}) => {
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(profile?.currency ?? 'AED');
  const [dualDbEnabled, setDualDbEnabled] = useState<boolean>(profile?.dualDbEnabled ?? true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [mirrorStats, setMirrorStats] = useState<MirrorStats | null>(null);
  const [syncingMirror, setSyncingMirror] = useState(false);

  // Second Database (MySQL) live sync UI state
  const [showMysqlPass, setShowMysqlPass] = useState(false);
  const [mysqlFeedback, setMysqlFeedback] = useState<string | null>(null);
  const [mysqlError, setMysqlError] = useState<string | null>(null);
  const [mysqlCopied, setMysqlCopied] = useState(false);
  const [mysqlServerEnv, setMysqlServerEnv] = useState(false);
  const [testingMysql, setTestingMysql] = useState(false);
  const [pushingMysql, setPushingMysql] = useState(false);
  const [pullingMysql, setPullingMysql] = useState(false);

  // SQL Database Download / Upload state
  const sqlInputRef = useRef<HTMLInputElement | null>(null);
  const [sqlFileName, setSqlFileName] = useState<string | null>(null);
  const [parsedSql, setParsedSql] = useState<ParsedSqlDump | null>(null);
  const [restoringSql, setRestoringSql] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [sqlFeedback, setSqlFeedback] = useState<string | null>(null);
  const [sqlError, setSqlError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setCurrency(profile.currency);
      setDualDbEnabled(profile.dualDbEnabled);
    }
  }, [profile]);

  useEffect(() => {
    fetchMysqlStatus()
      .then((status) => {
        if (status.ok) {
          if (status.serverEnvConfigured) {
            setMysqlServerEnv(true);
            onChangeMysqlConnected(true);
          }
          setMysqlError(null);
        } else if (status.apiAvailable === false && status.error) {
          setMysqlError(status.error);
        }
      })
      .catch(() => {
        // ignore if server status unavailable
      });
  }, [onChangeMysqlConnected]);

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
      await mirrorBulkReplace('above10k', above10k as unknown as Array<{ id: string } & Record<string, unknown>>);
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

  const handleSaveMysqlConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setMysqlError(null);
    const cleaned: MysqlConnectionConfig = {
      enabled: mysqlConfig.enabled,
      autoSync: mysqlConfig.autoSync,
      host: mysqlConfig.host.trim() || 'localhost',
      port: Number.isInteger(Number(mysqlConfig.port)) && Number(mysqlConfig.port) > 0 ? Number(mysqlConfig.port) : 3306,
      dbName: mysqlConfig.dbName.trim() || 'flybook_db',
      user: mysqlConfig.user.trim(),
      pass: mysqlConfig.pass,
      ssl: mysqlConfig.ssl,
    };
    onChangeMysqlConfig(cleaned);
    saveMysqlConfigMeta(cleaned);
    setMysqlFeedback('MySQL connection settings saved (password kept in memory only).');
  };

  const handleResetMysqlConfig = () => {
    onChangeMysqlConfig(DEFAULT_MYSQL_CONFIG);
    onChangeMysqlConnected(false);
    saveMysqlConfigMeta(DEFAULT_MYSQL_CONFIG);
    setMysqlError(null);
    setMysqlFeedback('Reset to default MySQL settings (localhost:3306 / flybook_db / root).');
  };

  const handleTestMysql = async () => {
    setTestingMysql(true);
    setMysqlError(null);
    setMysqlFeedback(null);
    try {
      saveMysqlConfigMeta(mysqlConfig);
      const res = await testMysqlConnection(mysqlConfig);
      if (!res.ok) {
        onChangeMysqlConnected(false);
        setMysqlError(res.error || 'Connection failed.');
      } else {
        onChangeMysqlConnected(true);
        const total = Object.values(res.tableCounts || {}).reduce((s, v) => s + v, 0);
        setMysqlFeedback(
          `Connected to MySQL ${res.serverVersion || ''} (${res.database}). Tables ready · ${total} existing row(s).`
        );
      }
    } catch (err) {
      onChangeMysqlConnected(false);
      setMysqlError(err instanceof Error ? err.message : 'Unable to test MySQL connection.');
    } finally {
      setTestingMysql(false);
    }
  };

  const handlePushToMysql = async () => {
    setPushingMysql(true);
    setMysqlError(null);
    setMysqlFeedback(null);
    try {
      saveMysqlConfigMeta(mysqlConfig);
      const res = await pushDataToMysql(mysqlConfig, {
        bills,
        coins,
        members,
        notes,
        denominations,
        dayStates,
        ncndSettlements,
        above10k,
        currency,
        dualDbEnabled,
      });
      if (!res.ok) {
        setMysqlError(res.error || 'Sync to MySQL failed.');
      } else {
        onChangeMysqlConnected(true);
        if (res.syncedAt) onChangeLastMysqlSyncAt(res.syncedAt);
        setMysqlFeedback(
          `Synced ${res.totalSynced ?? 0} record(s) directly into MySQL (${res.database}).`
        );
      }
    } catch (err) {
      setMysqlError(err instanceof Error ? err.message : 'Sync to MySQL failed.');
    } finally {
      setPushingMysql(false);
    }
  };

  const handlePullFromMysql = async () => {
    setPullingMysql(true);
    setMysqlError(null);
    setMysqlFeedback(null);
    setSqlError(null);
    try {
      saveMysqlConfigMeta(mysqlConfig);
      const res = await pullDataFromMysql(mysqlConfig);
      if (!res.ok) {
        setMysqlError(res.error || 'Pull from MySQL failed.');
        return;
      }
      onChangeMysqlConnected(true);
      const parsed = mysqlPullToParsedSql(res);
      if (!parsed || parsed.totalRows === 0) {
        setMysqlFeedback(`Connected to ${res.database}, no rows found to pull yet.`);
        return;
      }
      setParsedSql(parsed);
      setSqlFileName(`MySQL: ${res.database || mysqlConfig.dbName}`);
      setMysqlFeedback(
        `Loaded ${parsed.totalRows} row(s) from MySQL. Review and click "Restore Database" below to sync into Cloud Firestore.`
      );
    } catch (err) {
      setMysqlError(err instanceof Error ? err.message : 'Pull from MySQL failed.');
    } finally {
      setPullingMysql(false);
    }
  };

  const handleCopyMysqlSnippet = async () => {
    const snippet = [
      '<?php',
      `define('DB_HOST', '${escapePhpSingleQuote(mysqlConfig.host.trim() || 'localhost')}');`,
      `define('DB_PORT', '${mysqlConfig.port || 3306}');`,
      `define('DB_NAME', '${escapePhpSingleQuote(mysqlConfig.dbName.trim() || 'flybook_db')}');`,
      `define('DB_USER', '${escapePhpSingleQuote(mysqlConfig.user.trim())}');`,
      `define('DB_PASS', '${escapePhpSingleQuote(mysqlConfig.pass)}');`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(snippet);
      setMysqlCopied(true);
      window.setTimeout(() => setMysqlCopied(false), 2000);
    } catch {
      setMysqlFeedback('Clipboard unavailable. Select and copy the values manually.');
    }
  };

  const handleDownloadSql = () => {
    setSqlError(null);
    const sql = buildSqlDump(
      {
        bills,
        coins,
        members,
        notes,
        denominations,
        dayStates,
        ncndSettlements,
        above10k,
        currency,
        dualDbEnabled,
      },
      {
        enabled: mysqlConfig.enabled,
        dbName: mysqlConfig.dbName,
        host: mysqlConfig.host,
        user: mysqlConfig.user,
      }
    );
    const prefix = mysqlConfig.enabled && mysqlConfig.dbName.trim()
      ? mysqlConfig.dbName.trim().replace(/[^a-zA-Z0-9_\-]/g, '_')
      : 'FlyBook_Database';
    downloadTextFile(
      `${prefix}_${new Date().toISOString().slice(0, 10)}.sql`,
      sql,
      'application/sql;charset=utf-8;'
    );
    setSqlFeedback(
      mysqlConfig.enabled
        ? `SQL database file downloaded for ${mysqlConfig.dbName || 'flybook_db'}.`
        : 'SQL database file downloaded.'
    );
  };

  const handleSqlFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSqlError(null);
    setSqlFeedback(null);
    setRestoreProgress(null);
    try {
      const text = await file.text();
      const parsed = parseSqlDump(text);
      if (parsed.totalRows === 0) {
        setParsedSql(null);
        setSqlFileName(null);
        setSqlError('No valid INSERT statements found in this .sql file.');
      } else {
        setParsedSql(parsed);
        setSqlFileName(file.name);
      }
    } catch (err) {
      setParsedSql(null);
      setSqlFileName(null);
      setSqlError(err instanceof Error ? err.message : 'Unable to read SQL file.');
    } finally {
      if (sqlInputRef.current) sqlInputRef.current.value = '';
    }
  };

  const handleRestoreSql = async () => {
    if (!parsedSql) return;
    setRestoringSql(true);
    setSqlError(null);
    setSqlFeedback(null);
    setRestoreProgress({ done: 0, total: parsedSql.totalRows, label: 'Preparing...' });
    try {
      const count = await restoreSqlDump(
        uid,
        parsedSql,
        isAdmin,
        dualDbEnabled,
        (done, total, label) => {
          setRestoreProgress({ done, total, label });
        }
      );
      await refreshStats();
      setSqlFeedback(`Restored ${count} record(s) from ${sqlFileName || 'SQL file'} into Cloud Firestore.`);
      setParsedSql(null);
      setSqlFileName(null);
      setRestoreProgress(null);
    } catch (err) {
      setSqlError(err instanceof Error ? err.message : 'SQL restore failed.');
    } finally {
      setRestoringSql(false);
    }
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

      {/* Second Database Configuration (MySQL Live Sync) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Server className="h-5 w-5 text-[#1B2A4A] dark:text-slate-300 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Second Database Configuration (MySQL Sync)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Connect your MySQL database to save, push, pull, and auto-sync all FlyBook tables through the server API.
                {mysqlServerEnv ? ' Server environment credentials detected.' : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyMysqlSnippet}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            {mysqlCopied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
            {mysqlCopied ? 'Copied' : 'Copy PHP Config'}
          </button>
        </div>

        <form onSubmit={handleSaveMysqlConfig} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                DB_HOST
              </label>
              <input
                type="text"
                value={mysqlConfig.host}
                onChange={(e) => onChangeMysqlConfig((prev) => ({ ...prev, host: e.target.value }))}
                placeholder="localhost or db.yourdomain.com"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                DB_PORT
              </label>
              <input
                type="number"
                min={1}
                max={65535}
                value={mysqlConfig.port}
                onChange={(e) =>
                  onChangeMysqlConfig((prev) => ({ ...prev, port: Number(e.target.value) || 3306 }))
                }
                placeholder="3306"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                DB_NAME
              </label>
              <input
                type="text"
                value={mysqlConfig.dbName}
                onChange={(e) => onChangeMysqlConfig((prev) => ({ ...prev, dbName: e.target.value }))}
                placeholder="flybook_db"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                DB_USER
              </label>
              <input
                type="text"
                value={mysqlConfig.user}
                onChange={(e) => onChangeMysqlConfig((prev) => ({ ...prev, user: e.target.value }))}
                placeholder="root"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                DB_PASS
              </label>
              <div className="relative">
                <input
                  type={showMysqlPass ? 'text' : 'password'}
                  value={mysqlConfig.pass}
                  onChange={(e) => onChangeMysqlConfig((prev) => ({ ...prev, pass: e.target.value }))}
                  placeholder={mysqlServerEnv ? '(using server env)' : '(empty)'}
                  autoComplete="off"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-3 pr-10 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
                />
                <button
                  type="button"
                  onClick={() => setShowMysqlPass((v) => !v)}
                  aria-label={showMysqlPass ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showMysqlPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-3 py-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Auto-sync changes to MySQL
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Automatically push updates to MySQL after a successful connection test.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={mysqlConfig.autoSync}
                onClick={() =>
                  onChangeMysqlConfig((prev) => {
                    const next = { ...prev, autoSync: !prev.autoSync };
                    saveMysqlConfigMeta(next);
                    return next;
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                  mysqlConfig.autoSync ? 'bg-[#15803D]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
                    mysqlConfig.autoSync ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Use SSL (for cloud MySQL)
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enable TLS verification for remote cloud MySQL providers.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={mysqlConfig.ssl}
                onClick={() => onChangeMysqlConfig((prev) => ({ ...prev, ssl: !prev.ssl }))}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                  mysqlConfig.ssl ? 'bg-[#15803D]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
                    mysqlConfig.ssl ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Use target DB name in SQL exports
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tag downloaded <span className="font-mono">.sql</span> files with{' '}
                  <span className="font-mono">{mysqlConfig.dbName.trim() || 'flybook_db'}</span>.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={mysqlConfig.enabled}
                onClick={() => onChangeMysqlConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                  mysqlConfig.enabled ? 'bg-[#15803D]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${
                    mysqlConfig.enabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={testingMysql || pushingMysql || pullingMysql}
              onClick={handleTestMysql}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testingMysql ? 'animate-spin' : ''}`} />
              {testingMysql ? 'Testing...' : 'Test Connection'}
            </button>
            <button
              type="button"
              disabled={pushingMysql || testingMysql || pullingMysql}
              onClick={handlePushToMysql}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#15803D] hover:bg-emerald-700 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              {pushingMysql ? 'Syncing...' : 'Sync Data to MySQL'}
            </button>
            <button
              type="button"
              disabled={pullingMysql || testingMysql || pushingMysql}
              onClick={handlePullFromMysql}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {pullingMysql ? 'Pulling...' : 'Pull from MySQL'}
            </button>
          </div>

          <div className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3 py-2 space-y-1">
            <p>
              For security, passwords stay in memory only during your session (or set <span className="font-mono">MYSQL_HOST</span>, <span className="font-mono">MYSQL_DATABASE</span>, <span className="font-mono">MYSQL_USER</span>, and <span className="font-mono">MYSQL_PASSWORD</span> in your server environment).
            </p>
            <p>
              Session state:{' '}
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {mysqlConnected ? 'Connected' : 'Not tested'}
              </span>
              {mysqlAutoSyncing ? ' · Auto-syncing...' : ''}
              {lastMysqlSyncAt ? ` · Last synced ${new Date(lastMysqlSyncAt).toLocaleString()}` : ''}
            </p>
          </div>

          {(mysqlError || mysqlAutoSyncError) && (
            <p className="text-xs text-[#B91C1C] dark:text-red-400">{mysqlError || mysqlAutoSyncError}</p>
          )}
          {mysqlFeedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5 shrink-0" /> {mysqlFeedback}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="submit"
              className="inline-flex items-center justify-center min-h-[42px] px-5 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-sm font-medium cursor-pointer"
            >
              Save DB Config
            </button>
            <button
              type="button"
              onClick={handleResetMysqlConfig}
              className="min-h-[42px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Reset Defaults
            </button>
          </div>
        </form>
      </section>

      {/* SQL Database Download & Upload */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Database className="h-5 w-5 text-[#1B2A4A] dark:text-slate-300 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              SQL Database Download &amp; Upload
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Download all FlyBook tables as a <span className="font-mono">.sql</span> file, or upload a FlyBook / MySQL backup (<span className="font-mono">.sql</span>) to restore records into Cloud Firestore.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadSql}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Download SQL (.sql)
          </button>

          <input
            ref={sqlInputRef}
            type="file"
            accept=".sql,.txt"
            onChange={handleSqlFileSelected}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => sqlInputRef.current?.click()}
            disabled={restoringSql}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload SQL (.sql)
          </button>
        </div>

        {parsedSql && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Ready to restore from <span className="font-mono">{sqlFileName}</span> ({parsedSql.totalRows} total row{parsedSql.totalRows === 1 ? '' : 's'})
              </p>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                {parsedSql.sourceFormat === 'mysql'
                  ? 'MySQL Backup'
                  : parsedSql.sourceFormat === 'mixed'
                    ? 'Mixed SQL'
                    : 'FlyBook SQL'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-600 dark:text-slate-300 font-mono">
              <span>Bills: {parsedSql.bills.length}</span>
              <span>Coins: {parsedSql.coins.length}</span>
              <span>Members: {parsedSql.members.length}</span>
              <span>Notes: {parsedSql.notes.length}</span>
              <span>Denom: {parsedSql.denominations.length}</span>
              <span>Days: {parsedSql.dayStates.length}</span>
              <span>
                NCND: {parsedSql.ncndSettlements.length}
                {parsedSql.rawFlyNcndEntries > 0 ? `/${parsedSql.rawFlyNcndEntries}` : ''}
              </span>
              <span>10k+: {parsedSql.above10k.length}</span>
              <span>Settings: {parsedSql.settings ? 1 : 0}</span>
            </div>

            {(parsedSql.skippedDeleted > 0 || Object.keys(parsedSql.ignoredTables).length > 0) && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                {parsedSql.skippedDeleted > 0 && (
                  <p>Skipped {parsedSql.skippedDeleted} deleted bill row(s).</p>
                )}
                {Object.keys(parsedSql.ignoredTables).length > 0 && (
                  <p>
                    Other tables skipped:{' '}
                    {Object.entries(parsedSql.ignoredTables)
                      .map(([k, v]) => `${k} (${v})`)
                      .join(', ')}
                  </p>
                )}
              </div>
            )}

            {restoringSql && restoreProgress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                  <span>Restoring {restoreProgress.label}...</span>
                  <span>
                    {restoreProgress.done} / {restoreProgress.total}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#1B2A4A] dark:bg-emerald-500 transition-all duration-200"
                    style={{
                      width: `${
                        restoreProgress.total > 0
                          ? Math.min(100, Math.round((restoreProgress.done / restoreProgress.total) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <button
                type="button"
                disabled={restoringSql}
                onClick={handleRestoreSql}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {restoringSql ? 'Restoring...' : 'Restore Database'}
              </button>
              <button
                type="button"
                disabled={restoringSql}
                onClick={() => {
                  setParsedSql(null);
                  setSqlFileName(null);
                  setRestoreProgress(null);
                }}
                className="min-h-[38px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {sqlError && <p className="text-xs text-[#B91C1C] dark:text-red-400">{sqlError}</p>}
        {sqlFeedback && (
          <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" /> {sqlFeedback}
          </p>
        )}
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

      {/* Appearance & App Install (Sign Out moved to page header) */}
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

        <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
          <PWAInstallButton />
        </div>
      </section>
    </div>
  );
};
