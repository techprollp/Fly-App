import React, { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { FIELD_LIMITS, type CoinEntry, type CurrencyCode, type MemberEntry } from '../types/flybook';
import { formatMoney, formatNumber } from '../lib/dateUtils';
import { createCoin, deleteCoin, updateCoin } from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';
import { EntryModal } from './EntryModal';

interface Props {
  uid: string;
  selectedDate: string;
  isDayOpen: boolean;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  coins: CoinEntry[];
  members: MemberEntry[];
  onOpenDayPage: () => void;
}

export const CoinsView: React.FC<Props> = ({
  uid,
  selectedDate,
  isDayOpen,
  currency,
  dualDbEnabled,
  coins,
  members,
  onOpenDayPage,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [memberName, setMemberName] = useState('');
  const [coinCount, setCoinCount] = useState('');
  const [valuePerCoin, setValuePerCoin] = useState('1');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const dayCoins = useMemo(
    () => coins.filter((c) => c.date === selectedDate),
    [coins, selectedDate]
  );

  const totals = useMemo(() => {
    const totalCoins = dayCoins.reduce((s, c) => s + c.coins, 0);
    const totalAmount = dayCoins.reduce((s, c) => s + c.totalAmount, 0);
    const byMember = new Map<string, { member: string; coins: number; amount: number }>();
    for (const c of dayCoins) {
      const key = c.memberName.trim().toLowerCase();
      const existing = byMember.get(key) ?? { member: c.memberName, coins: 0, amount: 0 };
      existing.coins += c.coins;
      existing.amount += c.totalAmount;
      byMember.set(key, existing);
    }
    return {
      totalCoins,
      totalAmount,
      members: Array.from(byMember.values()).sort((a, b) => b.amount - a.amount),
    };
  }, [dayCoins]);

  const liveTotal = (Number(coinCount) || 0) * (Number(valuePerCoin) || 0);

  const resetInputs = () => {
    setEditingId(null);
    setMemberName('');
    setCoinCount('');
    setValuePerCoin('1');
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
    setEditingId(null);
    setError(null);
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDayOpen) return;
    setError(null);
    setFeedback(null);
    if (!memberName.trim()) {
      setError('Enter a member name.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        date: selectedDate,
        memberName,
        coins: Number(coinCount) || 0,
        valuePerCoin: Number(valuePerCoin) || 0,
        note,
      };
      if (editingId) {
        await updateCoin(uid, editingId, payload, dualDbEnabled);
        closeModal();
      } else {
        await createCoin(uid, payload, dualDbEnabled);
        setFeedback('Coin entry saved. Member name auto-saved.');
        resetInputs();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save coin entry.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (c: CoinEntry) => {
    if (!isDayOpen) return;
    setEditingId(c.id);
    setMemberName(c.memberName);
    setCoinCount(String(c.coins));
    setValuePerCoin(String(c.valuePerCoin));
    setNote(c.note || '');
    setFeedback(null);
    setError(null);
    setModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!isDayOpen) return;
    try {
      await deleteCoin(uid, id, dualDbEnabled);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete entry.');
    }
  };

  return (
    <div className="space-y-6">
      {!isDayOpen && <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />}

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Coins</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totals.totalCoins.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Value</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
            {formatMoney(totals.totalAmount, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Members</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totals.members.length}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Coin Entries
            </h2>
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Coins
            </button>
          </div>
          {dayCoins.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No coin entries logged for this date.
              </p>
              {isDayOpen && (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Add Coins
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4 text-right">Coins</th>
                    <th className="py-3 px-4 text-right">Unit</th>
                    <th className="py-3 px-4 text-right">Total ({currency})</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {dayCoins.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{c.memberName}</p>
                        {c.note && <p className="text-xs text-slate-500 dark:text-slate-400">{c.note}</p>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {c.coins.toLocaleString('en-US')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatNumber(c.valuePerCoin)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#15803D] dark:text-emerald-400">
                        {formatNumber(c.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === c.id ? (
                          <span className="inline-flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => handleDelete(c.id)}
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
                              disabled={!isDayOpen}
                              onClick={() => startEdit(c)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#1B2A4A] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                              aria-label="Edit coin entry"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={!isDayOpen}
                              onClick={() => setConfirmDeleteId(c.id)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#B91C1C] dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                              aria-label="Delete coin entry"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Member Totals
            </h2>
          </div>
          {totals.members.length === 0 ? (
            <p className="px-5 py-8 text-xs text-slate-500 dark:text-slate-400">
              Member summaries appear here once entries are added.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {totals.members.map((m) => (
                <div key={m.member} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{m.member}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {m.coins.toLocaleString('en-US')} coins
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums shrink-0">
                    {formatNumber(m.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Centered Add / Edit Coins Modal */}
      <EntryModal
        open={modalOpen}
        title={editingId ? 'Edit Member Coins' : 'Log Member Coins'}
        subtitle="New member names are automatically saved once (duplicates blocked)."
        maxWidthClass="max-w-lg"
        onClose={closeModal}
      >
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Member Name
              </label>
              <input
                type="text"
                autoFocus
                list="flybook-saved-members"
                value={memberName}
                maxLength={FIELD_LIMITS.MEMBER_NAME_MAX}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="e.g., Ahmed (auto-saved)"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
              <datalist id="flybook-saved-members">
                {members.map((m) => (
                  <option key={m.id} value={m.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Coins Count
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={coinCount}
                onChange={(e) => setCoinCount(e.target.value)}
                placeholder="0"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Value per Coin ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={valuePerCoin}
                onChange={(e) => setValuePerCoin(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Note (Optional)
              </label>
              <input
                type="text"
                value={note}
                maxLength={FIELD_LIMITS.COIN_NOTE_MAX}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Shift or reason"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Calculated total:{' '}
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatMoney(liveTotal, currency)}
            </span>
          </p>

          {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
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
              disabled={!isDayOpen || saving}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-50 text-white text-xs font-medium px-5 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? 'Saving...' : editingId ? 'Update Entry' : 'Save Coins'}</span>
            </button>
          </div>
        </form>
      </EntryModal>
    </div>
  );
};
