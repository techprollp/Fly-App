import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Banknote,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  Coins,
  FileBarChart,
  Lock,
  LogOut,
  Menu,
  Moon,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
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
  type Above10kEntry,
  type DayStateEntry,
  type DenominationEntry,
  type MemberEntry,
  type NcndSettlementEntry,
  type NoteTaskEntry,
  type UserProfile,
  type WorkspaceUser,
} from './types/flybook';
import {
  auth,
  db,
  normalizeUsername,
  testConnection,
  USERNAME_RE,
  usernameToEmail,
} from './lib/firebase';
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
import {
  loadMysqlConfigMeta,
  pushDataToMysql,
  type MysqlConnectionConfig,
} from './lib/mysqlSync';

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

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return 'Enable Email/Password sign-in in Firebase Console (Authentication → Sign-in method) for project halogen-essence-kc43l.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid username or password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'That admin username already exists in Firebase Auth. Sign in with its password instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many failed attempts. Please wait a minute and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error. Check your internet connection and try again.';
  }
  return err instanceof Error ? err.message : 'Unable to sign in.';
}

async function claimFirstAdmin(uid: string, username: string, displayName: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaceUsers', uid), {
    uid,
    username,
    displayName: displayName.trim().slice(0, 100) || 'Administrator',
    role: 'admin',
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaceMeta', 'bootstrap'), {
    initialized: true,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaceSettings', 'main'), {
    currency: 'AED',
    dualDbEnabled: true,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

function FlyBookApp() {
  const [authReady, setAuthReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [user, setUser] = useState<WorkspaceUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('bills');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayKey());
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('flybook_sidebar') !== 'closed';
    } catch {
      return true;
    }
  });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('flybook_theme') === 'dark';
    } catch {
      return false;
    }
  });

  // Live synced workspace state (Cloud Firestore onSnapshot)
  const [currency, setCurrency] = useState<CurrencyCode>('AED');
  const [dualDbEnabled, setDualDbEnabled] = useState<boolean>(true);
  const [bills, setBills] = useState<BillEntry[]>([]);
  const [coins, setCoins] = useState<CoinEntry[]>([]);
  const [notes, setNotes] = useState<NoteTaskEntry[]>([]);
  const [denominations, setDenominations] = useState<DenominationEntry[]>([]);
  const [dayStates, setDayStates] = useState<DayStateEntry[]>([]);
  const [ncndSettlements, setNcndSettlements] = useState<NcndSettlementEntry[]>([]);
  const [members, setMembers] = useState<MemberEntry[]>([]);
  const [above10k, setAbove10k] = useState<Above10kEntry[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [mysqlConfig, setMysqlConfig] = useState<MysqlConnectionConfig>(() => loadMysqlConfigMeta());
  const [mysqlConnected, setMysqlConnected] = useState(false);
  const [lastMysqlSyncAt, setLastMysqlSyncAt] = useState<string | null>(null);
  const [mysqlAutoSyncError, setMysqlAutoSyncError] = useState<string | null>(null);
  const [mysqlAutoSyncing, setMysqlAutoSyncing] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('flybook_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('flybook_sidebar', sidebarOpen ? 'open' : 'closed');
    } catch {
      // ignore storage errors
    }
  }, [sidebarOpen]);

  useEffect(() => {
    void testConnection();
  }, []);

  const clearWorkspaceState = useCallback(() => {
    setBills([]);
    setCoins([]);
    setNotes([]);
    setDenominations([]);
    setDayStates([]);
    setNcndSettlements([]);
    setMembers([]);
    setAbove10k([]);
    setMysqlConnected(false);
    setMysqlAutoSyncError(null);
    setUser(null);
    setDataLoading(false);
  }, []);

  // Auth readiness & bootstrap detection
  useEffect(() => {
    const checkBootstrap = async () => {
      try {
        const snap = await getDoc(doc(db, 'workspaceMeta', 'bootstrap'));
        setNeedsSetup(!snap.exists());
      } catch {
        setNeedsSetup(false);
      }
    };

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setFirebaseUid(null);
        clearWorkspaceState();
        await checkBootstrap();
        setAuthReady(true);
        return;
      }

      setFirebaseUid(fbUser.uid);
      setAuthReady(true);
    });

    return unsub;
  }, [clearWorkspaceState]);

  // Listen to current user's workspace RBAC record (locks out immediately if disabled/deleted)
  useEffect(() => {
    if (!firebaseUid) return;
    setDataLoading(true);
    const unsub = onSnapshot(
      doc(db, 'workspaceUsers', firebaseUid),
      async (snap) => {
        if (!snap.exists()) {
          // Check if workspace has not been bootstrapped yet — if so, allow auto-claim for existing Auth admin
          try {
            const bootSnap = await getDoc(doc(db, 'workspaceMeta', 'bootstrap'));
            if (!bootSnap.exists()) {
              setNeedsSetup(true);
              setUser(null);
              setDataLoading(false);
              return;
            }
          } catch {
            // fall through to sign-out message
          }
          setAuthError('Your account does not have workspace access. Contact an administrator.');
          await signOut(auth).catch(() => {});
          clearWorkspaceState();
          return;
        }
        const profile = snap.data() as WorkspaceUser;
        if (!profile.active) {
          setAuthError('This account has been disabled by an administrator.');
          await signOut(auth).catch(() => {});
          clearWorkspaceState();
          return;
        }
        setAuthError(null);
        setNeedsSetup(false);
        setUser(profile);
      },
      (err) => {
        setAuthError(err.message || 'Unable to verify workspace access.');
        setDataLoading(false);
      }
    );
    return unsub;
  }, [firebaseUid, clearWorkspaceState]);

  // Real-time Firestore listeners once signed in & active
  useEffect(() => {
    if (!user) return;
    setDataLoading(false);

    const unsubs = [
      onSnapshot(doc(db, 'workspaceSettings', 'main'), (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data.currency) setCurrency(data.currency as CurrencyCode);
          if (typeof data.dualDbEnabled === 'boolean') setDualDbEnabled(data.dualDbEnabled);
        }
      }),
      onSnapshot(query(collection(db, 'wsBills'), limit(1000)), (snap) => {
        setBills(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BillEntry, 'id'>) })));
      }),
      onSnapshot(query(collection(db, 'wsCoins'), limit(1000)), (snap) => {
        setCoins(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CoinEntry, 'id'>) })));
      }),
      onSnapshot(query(collection(db, 'wsNotes'), limit(1000)), (snap) => {
        setNotes(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NoteTaskEntry, 'id'>) })));
      }),
      onSnapshot(query(collection(db, 'wsDenominations'), limit(365)), (snap) => {
        setDenominations(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DenominationEntry, 'id'>) }))
        );
      }),
      onSnapshot(query(collection(db, 'wsDayStates'), limit(365)), (snap) => {
        setDayStates(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DayStateEntry, 'id'>) }))
        );
      }),
      onSnapshot(query(collection(db, 'wsNcndSettlements'), limit(1000)), (snap) => {
        setNcndSettlements(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NcndSettlementEntry, 'id'>) }))
        );
      }),
      onSnapshot(query(collection(db, 'wsMembers'), limit(1000)), (snap) => {
        setMembers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemberEntry, 'id'>) })));
      }),
      onSnapshot(query(collection(db, 'wsAbove10k'), limit(1000)), (snap) => {
        setAbove10k(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Above10kEntry, 'id'>) }))
        );
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user]);

  // Debounced live Auto-Sync to MySQL when enabled and connected in this session
  useEffect(() => {
    if (!user || !mysqlConfig.autoSync || !mysqlConnected) return;
    const timer = window.setTimeout(async () => {
      setMysqlAutoSyncing(true);
      setMysqlAutoSyncError(null);
      try {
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
        if (res.ok && res.syncedAt) {
          setLastMysqlSyncAt(res.syncedAt);
        } else if (!res.ok) {
          setMysqlAutoSyncError(res.error || 'MySQL auto-sync failed.');
        }
      } catch (err) {
        setMysqlAutoSyncError(err instanceof Error ? err.message : 'MySQL auto-sync failed.');
      } finally {
        setMysqlAutoSyncing(false);
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [
    user,
    mysqlConfig,
    mysqlConnected,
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
  ]);

  const handleSignOut = useCallback(async () => {
    setMoreSheetOpen(false);
    setActiveTab('bills');
    await signOut(auth).catch(() => {});
    clearWorkspaceState();
  }, [clearWorkspaceState]);

  const handleLogin = async (rawUsername: string, password: string, remember = true) => {
    setAuthError(null);
    const username = normalizeUsername(rawUsername);
    if (!USERNAME_RE.test(username)) {
      setAuthError('Enter a valid username (3–32 characters).');
      return;
    }
    try {
      await setPersistence(
        auth,
        remember ? browserLocalPersistence : browserSessionPersistence
      );
      const cred = await signInWithEmailAndPassword(auth, usernameToEmail(username), password);
      // If first-run setup wasn't finished yet and user signed in to pre-created admin Auth account, claim bootstrap
      const bootSnap = await getDoc(doc(db, 'workspaceMeta', 'bootstrap'));
      if (!bootSnap.exists()) {
        await claimFirstAdmin(cred.user.uid, username, 'Administrator');
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const handleSetupAdmin = async (displayName: string, password: string) => {
    setAuthError(null);
    try {
      let uid = auth.currentUser?.uid;
      if (!uid) {
        const cred = await createUserWithEmailAndPassword(
          auth,
          usernameToEmail('admin'),
          password
        );
        uid = cred.user.uid;
      }
      await claimFirstAdmin(uid, 'admin', displayName);
      setNeedsSetup(false);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        try {
          const cred = await signInWithEmailAndPassword(auth, usernameToEmail('admin'), password);
          await claimFirstAdmin(cred.user.uid, 'admin', displayName);
          setNeedsSetup(false);
          return;
        } catch (loginErr) {
          setAuthError(mapFirebaseAuthError(loginErr));
          return;
        }
      }
      setAuthError(mapFirebaseAuthError(err));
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
        ownerId: user.uid,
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

  const uid = user.uid;
  const accountName = user.displayName || user.username;
  const navigate = (tab: AppTab) => {
    setActiveTab(tab);
    setMoreSheetOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0C111B] text-[#111827] dark:text-[#F1F5F9] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside
        aria-hidden={!sidebarOpen}
        className={`hidden lg:flex lg:flex-col lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white dark:bg-[#131A26] overflow-hidden transition-[width,opacity,border-color] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarOpen
            ? 'lg:w-64 opacity-100 border-r border-slate-200 dark:border-slate-800'
            : 'lg:w-0 opacity-0 border-r-0 pointer-events-none'
        }`}
      >
        <div className="w-64 px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('bills')}
            className="font-display text-xl font-bold tracking-tight text-[#1B2A4A] dark:text-white whitespace-nowrap hover:opacity-80"
          >
            FlyBook
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-[#1B2A4A] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            aria-label="Close side panel"
            title="Close side panel"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        <nav className="w-64 flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap ${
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

        <div className="w-64 p-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <PWAInstallButton />
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                {accountName}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-slate-500 dark:text-slate-400 truncate">
                {user.role === 'admin' ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    Admin
                  </span>
                ) : (
                  <span className="font-medium text-slate-600 dark:text-slate-300">User</span>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono">{currency}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              aria-label="Toggle theme"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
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
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="fb-btn-logout min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 text-[#B91C1C] dark:text-rose-400 cursor-pointer"
              aria-label="Logout"
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Workspace Toolbar */}
        <div className="bg-white dark:bg-[#131A26] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-4">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="hidden lg:inline-flex mt-0.5 min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                  aria-label="Open side panel"
                  title="Open side panel"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              )}
              <div className="min-w-0">
                <h1 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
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
                  {user.role === 'admin' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                        <ShieldCheck className="h-3.5 w-3.5" /> Admin
                      </span>
                    </>
                  )}
                </p>
              </div>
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
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Today
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="fb-btn-logout hidden lg:inline-flex items-center gap-1.5 min-h-[38px] px-3.5 ml-1 rounded-lg border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 text-xs font-medium text-[#B91C1C] dark:text-rose-400 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Logout
              </button>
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
              <div key={activeTab} className="fb-page-enter">
                {activeTab === 'bills' && (
                  <BillsView
                    uid={uid}
                    accountName={accountName}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    bills={bills}
                    members={members}
                    onOpenDayPage={() => navigate('day-open')}
                  />
                )}
                {activeTab === 'fly-ncnd' && (
                  <FlyNcndView
                    uid={uid}
                    accountName={accountName}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    bills={bills}
                    settlements={ncndSettlements}
                    onOpenDayPage={() => navigate('day-open')}
                  />
                )}
                {activeTab === 'above-10k' && (
                  <Above10kView
                    uid={uid}
                    accountName={accountName}
                    selectedDate={selectedDate}
                    isDayOpen={isDayOpen}
                    currency={currency}
                    dualDbEnabled={dualDbEnabled}
                    entries={above10k}
                    members={members}
                    onOpenDayPage={() => navigate('day-open')}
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
                    isAdmin={user.role === 'admin'}
                    profile={profileObj}
                    darkMode={darkMode}
                    onToggleDark={() => setDarkMode((v) => !v)}
                    bills={bills}
                    coins={coins}
                    notes={notes}
                    denominations={denominations}
                    dayStates={dayStates}
                    ncndSettlements={ncndSettlements}
                    members={members}
                    above10k={above10k}
                    mysqlConfig={mysqlConfig}
                    onChangeMysqlConfig={setMysqlConfig}
                    mysqlConnected={mysqlConnected}
                    onChangeMysqlConnected={setMysqlConnected}
                    lastMysqlSyncAt={lastMysqlSyncAt}
                    onChangeLastMysqlSyncAt={setLastMysqlSyncAt}
                    mysqlAutoSyncing={mysqlAutoSyncing}
                    mysqlAutoSyncError={mysqlAutoSyncError}
                  />
                )}
              </div>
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
          className="fb-backdrop-in lg:hidden fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-sm"
          onClick={() => setMoreSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More options"
        >
          <div
            className="fb-sheet-in w-full max-h-[82vh] overflow-y-auto rounded-t-3xl bg-white dark:bg-[#131A26] border-t border-slate-200 dark:border-slate-800 p-5 pb-8 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />
            <div className="flex items-center justify-between pb-2">
              <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                <span>{accountName}</span>
                <span aria-hidden="true">·</span>
                {user.role === 'admin' ? (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                    <ShieldCheck className="h-3.5 w-3.5" /> Admin
                  </span>
                ) : (
                  <span className="text-slate-600 dark:text-slate-300">User</span>
                )}
              </p>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800"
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
              className="fb-btn-logout w-full mt-2 py-3 rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 text-sm font-medium text-[#B91C1C] dark:text-rose-400 flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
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
