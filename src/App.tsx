import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Coins,
  FileBarChart,
  Lock,
  Menu,
  Moon,
  NotebookPen,
  PlaneTakeoff,
  ReceiptText,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  type AppTab,
  type BillEntry,
  type CoinEntry,
  type CurrencyCode,
  type DayStateEntry,
  type DenominationEntry,
  type MemberEntry,
  type NcndSettlementEntry,
  type NoteTaskEntry,
  type UserProfile,
} from './types/flybook';
import {
  api,
  setSessionToken,
  subscribeSyncEvents,
  type AuthStatusResponse,
  type AuthUser,
} from './lib/apiClient';
import { formatDateHuman, formatDateShort, getTodayKey, shiftDateKey } from './lib/dateUtils';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { OfflineBanner } from './components/OfflineBanner';
import { PWAInstallButton } from './components/PWAInstallButton';
import { BillsView } from './components/BillsView';
import { CoinsView } from './components/CoinsView';
import { NotesTasksView } from './components/NotesTasksView';
import { DenominationView } from './components/DenominationView';
import { DayOpenView } from './components/DayOpenView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { FlyNcndView } from './components/FlyNcndView';
import { Above10kView } from './components/Above10kView';
import { MembersView } from './components/MembersView';
import { UsersAdminView } from './components/UsersAdminView';

interface NavItem {
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'bills', label: 'Daily Bills', shortLabel: 'Bills', icon: ReceiptText },
  { id: 'fly-ncnd', label: 'Fly NCND', shortLabel: 'NCND', icon: PlaneTakeoff },
  { id: 'above-10k', label: 'Above 10k', shortLabel: '10k+', icon: TrendingUp },
  { id: 'coins', label: 'Daily Coins', shortLabel: 'Coins', icon: Coins },
  { id: 'members', label: 'Members', shortLabel: 'Members', icon: Users },
  { id: 'notes', label: 'Notes & Tasks', shortLabel: 'Notes', icon: NotebookPen },
  { id: 'denomination', label: 'Denomination', shortLabel: 'Cash', icon: Banknote },
  { id: 'day-open', label: 'Day Open / Close', shortLabel: 'Day Open', icon: CalendarCheck2 },
  { id: 'reports', label: 'Reports & Exports', shortLabel: 'Reports', icon: FileBarChart },
  { id: 'users', label: 'User Management', shortLabel: 'Users', icon: ShieldCheck, adminOnly: true },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

interface BootstrapPayload {
  settings: { currency: CurrencyCode; dualDbEnabled: boolean; updatedAt: string };
  bills: BillEntry[];
  coins: CoinEntry[];
  notes: NoteTaskEntry[];
  denominations: DenominationEntry[];
  dayStates: DayStateEntry[];
  ncndSettlements: NcndSettlementEntry[];
  members: MemberEntry[];
}

function FlyBookApp() {
  const [authReady, setAuthReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('bills');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayKey());
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('flybook_theme') === 'dark';
    } catch {
      return false;
    }
  });

  // Live synced workspace state
  const [currency, setCurrency] = useState<CurrencyCode>('AED');
  const [dualDbEnabled, setDualDbEnabled] = useState<boolean>(true);
  const [bills, setBills] = useState<BillEntry[]>([]);
  const [coins, setCoins] = useState<CoinEntry[]>([]);
  const [notes, setNotes] = useState<NoteTaskEntry[]>([]);
  const [denominations, setDenominations] = useState<DenominationEntry[]>([]);
  const [dayStates, setDayStates] = useState<DayStateEntry[]>([]);
  const [ncndSettlements, setNcndSettlements] = useState<NcndSettlementEntry[]>([]);
  const [members, setMembers] = useState<MemberEntry[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('flybook_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const checkAuthStatus = useCallback(async () => {
    try {
      const status = await api.get<AuthStatusResponse>('/api/auth/status');
      setNeedsSetup(status.needsSetup);
    } catch {
      setNeedsSetup(false);
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  const loadWorkspace = useCallback(async (silent = false) => {
    if (!silent) setDataLoading(true);
    try {
      const data = await api.get<BootstrapPayload>('/api/bootstrap');
      setCurrency(data.settings.currency || 'AED');
      setDualDbEnabled(Boolean(data.settings.dualDbEnabled));
      setBills(data.bills || []);
      setCoins(data.coins || []);
      setNotes(data.notes || []);
      setDenominations(data.denominations || []);
      setDayStates(data.dayStates || []);
      setNcndSettlements(data.ncndSettlements || []);
      setMembers(data.members || []);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setSessionToken(null);
        setUser(null);
      }
    } finally {
      if (!silent) setDataLoading(false);
    }
  }, []);

  const handleSignOut = useCallback(() => {
    setMoreSheetOpen(false);
    setSessionToken(null);
    setUser(null);
    setBills([]);
    setCoins([]);
    setNotes([]);
    setDenominations([]);
    setDayStates([]);
    setNcndSettlements([]);
    setMembers([]);
    setActiveTab('bills');
    void checkAuthStatus();
  }, [checkAuthStatus]);

  // Real-time cross-device sync via Bearer-authenticated SSE stream
  useEffect(() => {
    if (!user) return;
    void loadWorkspace(false);
    const unsub = subscribeSyncEvents(
      (collectionName) => {
        if (collectionName === 'users') {
          void api
            .get<{ user: AuthUser }>('/api/auth/me')
            .then((r) => setUser(r.user))
            .catch(() => handleSignOut());
          return;
        }
        void loadWorkspace(true);
      },
      () => handleSignOut()
    );
    return unsub;
  }, [user, loadWorkspace, handleSignOut]);

  const handleLogin = async (username: string, password: string) => {
    setAuthError(null);
    try {
      const res = await api.post<{ token: string; user: AuthUser }>('/api/auth/login', {
        username,
        password,
      });
      setSessionToken(res.token);
      setUser(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  };

  const handleSetupAdmin = async (displayName: string, password: string) => {
    setAuthError(null);
    try {
      const res = await api.post<{ token: string; user: AuthUser }>('/api/auth/setup-admin', {
        username: 'admin',
        displayName,
        password,
      });
      setSessionToken(res.token);
      setUser(res.user);
      setNeedsSetup(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to create admin account.');
    }
  };

  const today = getTodayKey();
  const isDayOpen = useMemo(() => {
    const state = dayStates.find((d) => d.date === selectedDate);
    if (state) return state.status === 'open';
    // README rule: Today is open by default; other dates are closed until opened.
    return selectedDate === today;
  }, [dayStates, selectedDate, today]);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin'),
    [user?.role]
  );

  const activeNavMeta = visibleNavItems.find((i) => i.id === activeTab) ?? visibleNavItems[0];

  const profileObj: UserProfile | null = user
    ? {
        ownerId: user.id,
        displayName: user.displayName,
        email: `${user.username} (${user.role})`,
        currency,
        dualDbEnabled,
      }
    : null;

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] dark:bg-[#0C111B]">
        <p className="font-display text-sm font-medium text-slate-500 dark:text-slate-400">
          Loading FlyBook...
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <OfflineBanner />
        <AuthScreen
          needsSetup={needsSetup}
          onLogin={handleLogin}
          onSetupAdmin={handleSetupAdmin}
          error={authError}
        />
      </>
    );
  }

  const uid = user.id;
  const accountName = user.displayName || user.username;
  const navigate = (tab: AppTab) => {
    setActiveTab(tab);
    setMoreSheetOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0C111B] text-[#111827] dark:text-[#F1F5F9] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26]">
        <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => navigate('bills')}
            className="font-display text-xl font-bold tracking-tight text-[#1B2A4A] dark:text-white whitespace-nowrap"
          >
            FlyBook
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#1B2A4A] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <PWAInstallButton />
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <p className="font-medium text-slate-800 dark:text-slate-200 truncate">{accountName}</p>
              <p className="text-slate-500 dark:text-slate-400 truncate">
                {user.role === 'admin' ? 'Admin' : 'User'} · {currency}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <OfflineBanner />

        {/* Mobile Sticky Top Bar (compact 52px) */}
        <header className="lg:hidden sticky top-0 z-30 h-[52px] pt-safe px-4 bg-white/95 dark:bg-[#131A26]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <span className="font-display text-base font-bold text-[#1B2A4A] dark:text-white whitespace-nowrap shrink-0">
            FlyBook
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
              {formatDateShort(selectedDate)}
            </span>
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Workspace Toolbar */}
        <div className="bg-white dark:bg-[#131A26] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-4">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                {activeNavMeta.label}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                <span>{formatDateHuman(selectedDate)}</span>
                <span aria-hidden="true">·</span>
                {isDayOpen ? (
                  <span className="text-[#15803D] dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                    <Unlock className="h-3 w-3" /> Open
                  </span>
                ) : (
                  <span className="text-[#B91C1C] dark:text-red-400 font-medium inline-flex items-center gap-1">
                    <Lock className="h-3 w-3" /> Closed
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span>{dualDbEnabled ? 'Dual backup on' : 'Cloud sync on'}</span>
              </p>
            </div>

            <div className="flex items-center gap-1.5 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftDateKey(d, -1))}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label="Previous day"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label="Select active date"
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono text-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setSelectedDate((d) => shiftDateKey(d, 1))}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label="Next day"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              {selectedDate !== today && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(today)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Today
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Scrollable Content Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
          <div className="max-w-6xl mx-auto">
            {dataLoading ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[0, 1, 2, 3].map((k) => (
                    <div
                      key={k}
                      className="h-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] animate-pulse"
                    />
                  ))}
                </div>
                <div className="h-56 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] animate-pulse" />
              </div>
            ) : (
              <>
                {activeTab === 'bills' && (
                  <BillsView
                    uid={uid}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    bills={bills}
                    onOpenDayPage={() => navigate('day-open')}
                  />
                )}
                {activeTab === 'fly-ncnd' && (
                  <FlyNcndView
                    uid={uid}
                    accountName={accountName}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    bills={bills}
                    settlements={ncndSettlements}
                  />
                )}
                {activeTab === 'above-10k' && (
                  <Above10kView
                    accountName={accountName}
                    currency={currency}
                    bills={bills}
                    onOpenNcndPage={() => navigate('fly-ncnd')}
                  />
                )}
                {activeTab === 'coins' && (
                  <CoinsView
                    uid={uid}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    coins={coins}
                    members={members}
                    onOpenDayPage={() => navigate('day-open')}
                  />
                )}
                {activeTab === 'members' && (
                  <MembersView
                    uid={uid}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    members={members}
                    coins={coins}
                  />
                )}
                {activeTab === 'notes' && (
                  <NotesTasksView
                    uid={uid}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    dualDbEnabled={dualDbEnabled}
                    notes={notes}
                    onOpenDayPage={() => navigate('day-open')}
                  />
                )}
                {activeTab === 'denomination' && (
                  <DenominationView
                    uid={uid}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    dualDbEnabled={dualDbEnabled}
                    denominations={denominations}
                    onOpenDayPage={() => navigate('day-open')}
                  />
                )}
                {activeTab === 'day-open' && (
                  <DayOpenView
                    uid={uid}
                    userName={accountName}
                    selectedDate={selectedDate}
                    onSelectDate={setSelectedDate}
                    dualDbEnabled={dualDbEnabled}
                    dayStates={dayStates}
                  />
                )}
                {activeTab === 'reports' && (
                  <ReportsView
                    uid={uid}
                    accountName={accountName}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    bills={bills}
                    coins={coins}
                    notes={notes}
                    denominations={denominations}
                    onOpenDayPage={() => navigate('day-open')}
                  />
                )}
                {activeTab === 'users' && user.role === 'admin' && (
                  <UsersAdminView currentUser={user} />
                )}
                {activeTab === 'settings' && (
                  <SettingsView
                    uid={uid}
                    profile={profileObj}
                    darkMode={darkMode}
                    onToggleDark={() => setDarkMode((v) => !v)}
                    onSignOut={async () => handleSignOut()}
                    bills={bills}
                    coins={coins}
                    notes={notes}
                    denominations={denominations}
                    dayStates={dayStates}
                    ncndSettlements={ncndSettlements}
                    members={members}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#131A26]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-5 h-[60px]">
          {visibleNavItems
            .filter((i) => ['bills', 'fly-ncnd', 'above-10k', 'coins'].includes(i.id))
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] ${
                    active
                      ? 'text-[#1B2A4A] dark:text-sky-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 font-medium'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span className="text-[10px] leading-tight whitespace-nowrap">{item.shortLabel}</span>
                </button>
              );
            })}
          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] ${
              ['members', 'notes', 'denomination', 'day-open', 'reports', 'users', 'settings'].includes(activeTab)
                ? 'text-[#1B2A4A] dark:text-sky-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 font-medium'
            }`}
          >
            <Menu className="h-5 w-5" />
            <span className="text-[10px] leading-tight whitespace-nowrap">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-sm"
          onClick={() => setMoreSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More options"
        >
          <div
            className="w-full max-h-[82vh] overflow-y-auto rounded-t-3xl bg-white dark:bg-[#131A26] border-t border-slate-200 dark:border-slate-800 p-5 pb-8 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />
            <div className="flex items-center justify-between pb-2">
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {accountName} · {user.role === 'admin' ? 'Admin' : 'User'}
              </p>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {visibleNavItems
              .filter((i) => !['bills', 'fly-ncnd', 'above-10k', 'coins'].includes(i.id))
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium ${
                      active
                        ? 'bg-[#1B2A4A] text-white'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full mt-2 py-3 text-sm font-medium text-[#B91C1C] dark:text-red-400"
            >
              Sign Out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FlyBookApp />
    </ErrorBoundary>
  );
}
