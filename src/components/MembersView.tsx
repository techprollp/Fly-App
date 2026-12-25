import React, { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import { FIELD_LIMITS, type CoinEntry, type CurrencyCode, type MemberEntry } from '../types/flybook';
import { formatMoney, formatNumber } from '../lib/dateUtils';
import { createMemberUnique, deleteMember, updateMemberDetails } from '../lib/flybookService';
import { EntryModal } from './EntryModal';

interface Props {
  uid: string;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  members: MemberEntry[];
  coins: CoinEntry[];
}

export const MembersView: React.FC<Props> = ({
  uid,
  currency,
  dualDbEnabled,
  members,
  coins,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [editingMember, setEditingMember] = useState<MemberEntry | null>(null);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const coinStatsByMember = useMemo(() => {
    const map = new Map<string, { coins: number; amount: number; entries: number }>();
    for (const c of coins) {
      const key = c.memberName.trim().toLowerCase().replace(/\s+/g, ' ');
      const cur = map.get(key) ?? { coins: 0, amount: 0, entries: 0 };
      cur.coins += c.coins;
      cur.amount += c.totalAmount;
      cur.entries += 1;
      map.set(key, cur);
    }
    return map;
  }, [coins]);

  const sortedMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...members]
      .filter((m) => {
        if (!q) return true;
        return (
          m.nameLower.includes(q) ||
          m.phone.toLowerCase().includes(q) ||
          m.note.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [members, search]);

  const resetInputs = () => {
    setEditingMember(null);
    setName('');
    setPhone('');
    setNote('');
  };

  const openAddModal = () => {
    resetInputs();
    setError(null);
    setFeedback(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingMember(null);
    setError(null);
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      setError('Enter a member name.');
      return;
    }

    setSaving(true);
    try {
      if (editingMember) {
        await updateMemberDetails(uid, editingMember.id, { name: cleanName, phone, note }, dualDbEnabled);
        closeModal();
      } else {
        const existsLocal = members.some((m) => m.nameLower === cleanName.toLowerCase());
        if (existsLocal) {
          setError(`"${cleanName}" is already saved. Duplicate member names cannot be saved.`);
          return;
        }
        const res = await createMemberUnique(uid, { name: cleanName, phone, note }, dualDbEnabled);
        if (res.duplicate) {
          setError(`"${cleanName}" is already saved. Duplicate member names cannot be saved.`);
          return;
        }
        setFeedback(`Saved "${cleanName}" to Members.`);
        resetInputs();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save member.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (m: MemberEntry) => {
    setEditingMember(m);
    setName(m.name);
    setPhone(m.phone || '');
    setNote(m.note || '');
    setError(null);
    setFeedback(null);
    setModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMember(uid, id, dualDbEnabled);
      setConfirmDeleteId(null);
      if (editingMember?.id === id) closeModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete member.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Members Directory */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold font-display text-slate-900 dark:text-slate-100">
            <Users className="h-4 w-4 text-[#1B2A4A] dark:text-slate-300" />
            <span>Saved Members ({members.length})</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search members..."
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Member
            </button>
          </div>
        </div>

        {sortedMembers.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No members saved yet.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Add Member&rdquo; or log a Daily Coins entry — unique names save automatically once.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Member
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                  <th className="py-3 px-4">Member Name</th>
                  <th className="py-3 px-4">Phone</th>
                  <th className="py-3 px-4 text-right">Coin Entries</th>
                  <th className="py-3 px-4 text-right">Total Coins</th>
                  <th className="py-3 px-4 text-right">Total Value ({currency})</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {sortedMembers.map((m) => {
                  const st = coinStatsByMember.get(m.nameLower) ?? { coins: 0, amount: 0, entries: 0 };
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{m.name}</p>
                        {m.note && <p className="text-xs text-slate-500 dark:text-slate-400">{m.note}</p>}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {m.phone || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {st.entries}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {st.coins.toLocaleString('en-US')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#15803D] dark:text-emerald-400">
                        {formatNumber(st.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === m.id ? (
                          <span className="inline-flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => handleDelete(m.id)}
                              className="font-medium text-[#B91C1C] dark:text-red-400"
                            >
                              Delete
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
                              onClick={() => startEdit(m)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#1B2A4A] dark:hover:text-white cursor-pointer"
                              aria-label="Edit member"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(m.id)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#B91C1C] dark:hover:text-red-400 cursor-pointer"
                              aria-label="Delete member"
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

      {members.length > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Combined member coins value: {formatMoney(coins.reduce((s, c) => s + c.totalAmount, 0), currency)}
        </p>
      )}

      {/* Centered Add / Edit Member Modal */}
      <EntryModal
        open={modalOpen}
        title={editingMember ? 'Edit Member' : 'Add Member'}
        subtitle="Type a name and press Enter to auto-save uniquely (duplicates blocked)."
        maxWidthClass="max-w-md"
        onClose={closeModal}
      >
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Member Name
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              maxLength={FIELD_LIMITS.MEMBER_NAME_MAX}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="Type name & press Enter"
              required
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Phone (Optional)
            </label>
            <input
              type="text"
              value={phone}
              maxLength={FIELD_LIMITS.MEMBER_PHONE_MAX}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+971 50 ..."
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              maxLength={FIELD_LIMITS.COIN_NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Department or remark"
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
            />
          </div>

          {error && (
            <p className="text-xs font-medium text-[#B91C1C] dark:text-red-400" role="alert">
              {error}
            </p>
          )}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {feedback}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={closeModal}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? 'Saving...' : editingMember ? 'Update Member' : 'Save Member'}</span>
            </button>
          </div>
        </form>
      </EntryModal>
    </div>
  );
};
