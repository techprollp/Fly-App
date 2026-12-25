import React, { useEffect, useState } from 'react';
import { createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Check, Plus, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import type { WorkspaceUser } from '../types/flybook';
import {
  db,
  getSecondaryAuth,
  normalizeUsername,
  USERNAME_RE,
  usernameToEmail,
} from '../lib/firebase';

interface Props {
  currentUser: WorkspaceUser;
}

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return 'Enable Email/Password sign-in in Firebase Console (Authentication → Sign-in method) to create accounts.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'That username already exists.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/invalid-email') {
    return 'Username contains unsupported characters.';
  }
  return err instanceof Error ? err.message : 'Unable to update user.';
}

export const UsersAdminView: React.FC<Props> = ({ currentUser }) => {
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'workspaceUsers'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as WorkspaceUser);
        list.sort((a, b) => a.username.localeCompare(b.username));
        setUsers(list);
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Unable to load users.');
        setLoading(false);
      }
    );
    return unsub;
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const cleanUsername = normalizeUsername(username);
    const cleanDisplay = displayName.trim();
    if (!USERNAME_RE.test(cleanUsername)) {
      setError('Username must be 3–32 characters (letters, numbers, dot, underscore, hyphen).');
      return;
    }
    if (!cleanDisplay) {
      setError('Display name is required.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (users.some((u) => u.username === cleanUsername)) {
      setError(`Username "${cleanUsername}" already exists.`);
      return;
    }

    setSaving(true);
    try {
      const helperAuth = getSecondaryAuth();
      const cred = await createUserWithEmailAndPassword(
        helperAuth,
        usernameToEmail(cleanUsername),
        password
      );
      const newUid = cred.user.uid;
      try {
        await setDoc(doc(db, 'workspaceUsers', newUid), {
          uid: newUid,
          username: cleanUsername,
          displayName: cleanDisplay.slice(0, 100),
          role,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } finally {
        await signOut(helperAuth).catch(() => {});
      }

      setUsername('');
      setDisplayName('');
      setPassword('');
      setRole('user');
      setFeedback(`Created user "${cleanUsername}".`);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: WorkspaceUser) => {
    setError(null);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'workspaceUsers', u.uid), {
        active: !u.active,
        updatedAt: serverTimestamp(),
      });
      setFeedback(`${u.username} is now ${!u.active ? 'active' : 'disabled'}.`);
    } catch (err) {
      setError(mapAuthError(err));
    }
  };

  const handleToggleRole = async (u: WorkspaceUser) => {
    setError(null);
    setFeedback(null);
    if (u.uid === currentUser.uid) {
      setError('You cannot change your own admin role.');
      return;
    }
    const nextRole = u.role === 'admin' ? 'user' : 'admin';
    try {
      await updateDoc(doc(db, 'workspaceUsers', u.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      setFeedback(`${u.username} role changed to ${nextRole}.`);
    } catch (err) {
      setError(mapAuthError(err));
    }
  };

  const handleDeleteUser = async (uid: string) => {
    setError(null);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'workspaceUsers', uid));
      setConfirmDeleteId(null);
      setFeedback('User workspace access removed.');
    } catch (err) {
      setError(mapAuthError(err));
    }
  };

  return (
    <div className="space-y-6">
      {/* Create User Form */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26]">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#1B2A4A] dark:text-slate-300" />
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Create User Account
          </h2>
        </div>

        <form onSubmit={handleCreateUser} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g., ahmed"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g., Ahmed Hassan"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                minLength={6}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Role
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'user' | 'admin')}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              >
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>

          {error && <p className="text-xs font-medium text-[#B91C1C] dark:text-red-400">{error}</p>}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {feedback}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {saving ? 'Creating...' : 'Create User'}
          </button>
        </form>
      </section>

      {/* Users Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Managed Accounts ({users.length})
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Disabled or removed users lose access immediately across all devices.
          </p>
        </div>

        {loading ? (
          <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">Loading users...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                  <th className="py-3 px-4">Username</th>
                  <th className="py-3 px-4">Display Name</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {users.map((u) => {
                  const isSelf = u.uid === currentUser.uid;
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {u.username}
                        {isSelf && <span className="ml-1.5 text-slate-400 font-sans">(you)</span>}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {u.displayName}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => handleToggleRole(u)}
                          className="text-xs font-medium text-[#1B2A4A] dark:text-sky-400 hover:underline capitalize disabled:opacity-50 disabled:no-underline"
                          title={isSelf ? 'Current admin account' : 'Switch role'}
                        >
                          {u.role}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {u.active ? (
                          <span className="font-semibold text-[#15803D] dark:text-emerald-400">Active</span>
                        ) : (
                          <span className="font-semibold text-[#B91C1C] dark:text-red-400">Disabled</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === u.uid ? (
                          <span className="inline-flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u.uid)}
                              className="font-medium text-[#B91C1C] dark:text-red-400"
                            >
                              Remove Access
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-500"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => handleToggleActive(u)}
                              className="p-2 rounded-md text-slate-500 hover:text-amber-700 disabled:opacity-30"
                              title={u.active ? 'Disable account' : 'Enable account'}
                              aria-label={u.active ? 'Disable account' : 'Enable account'}
                            >
                              {u.active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => setConfirmDeleteId(u.uid)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#B91C1C] dark:hover:text-red-400 disabled:opacity-30"
                              title="Remove access"
                              aria-label="Remove access"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
