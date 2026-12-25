import React, { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  BRANCH_NAMES,
  FIELD_LIMITS,
  type CoinEntry,
  type CurrencyCode,
  type MemberEntry,
} from '../types/flybook';
import { formatMoney, formatNumber } from '../lib/dateUtils';
import { createCoin, deleteCoin, updateCoin } from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';
import { EntryModal } from './EntryModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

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
  const [branch, setBranch] = useState('');
  const [todayCount, setTodayCount] = useState('');
  const [oldCount, setOldCount] = useState('');
  const [coinCash, setCoinCash] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CoinEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  const parsedToday = Math.max(0, Number(todayCount) || 0);
  const parsedOld = Math.max(0, Number(oldCount) || 0);
  const autoTotalCount = parsedToday + parsedOld;
  const hasCountInput = todayCount !== '' || oldCount !== '';

  const resetInputs = () => {
    setEditingId(null);
    setMemberName('');
    setBranch('');
    setTodayCount('');
    setOldCount('');
    setCoinCash('');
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

    const cashAmt = Math.max(0, Number(coinCash) || 0);
    const unitVal = autoTotalCount > 0 ? Math.round((cashAmt / autoTotalCount) * 10000) / 10000 : cashAmt;

    setSaving(true);
    try {
      const payload = {
        date: selectedDate,
        memberName,
        branch,
        todayCount: parsedToday,
        oldCount: parsedOld,
        coins: autoTotalCount,
        valuePerCoin: unitVal,
        totalAmountOverride: cashAmt,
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
    setBranch(c.branch || '');
    const t = c.todayCount ?? c.coins;
    const o = c.oldCount ?? 0;
    setTodayCount(String(t));
    setOldCount(String(o));
    setCoinCash(String(c.totalAmount));
    setNote(c.note || '');
    setFeedback(null);
    setError(null);
    setModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!isDayOpen || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteCoin(uid, deleteTarget.id, dualDbEnabled);
      if (editingId === deleteTarget.id) closeModal();
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete entry.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {!isDayOpen && <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />}

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Payment Count</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totals.totalCoins.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Coin Cash</p>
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
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4 text-right">Today</th>
                    <th className="py-3 px-4 text-right">Old</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Cash ({currency})</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {dayCoins.map((c) => {
                    const tCount = c.todayCount ?? c.coins;
                    const oCount = c.oldCount ?? 0;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{c.memberName}</p>
                          {c.note && <p className="text-xs text-slate-500 dark:text-slate-400">{c.note}</p>}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {c.branch || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {tCount.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {oCount.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#1B2A4A] dark:text-slate-100">
                          {c.coins.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#15803D] dark:text-emerald-400">
                          {formatNumber(c.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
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
                              onClick={() => setDeleteTarget(c)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#B91C1C] dark:hover:text-red-400 disabled:opacity-30 cursor-pointer"
                              aria-label="Delete coin entry"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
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
                      {m.coins.toLocaleString('en-US')} count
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

      {/* Centered Add / Edit Coins Modal — matches uploaded example */}
      <EntryModal
        open={modalOpen}
        title={editingId ? 'Edit Coin Entry' : 'Add Coin Count'}
        maxWidthClass="max-w-md"
        onClose={closeModal}
      >
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Member name
            </label>
            <input
              type="text"
              autoFocus
              list="flybook-saved-members"
              value={memberName}
              maxLength={FIELD_LIMITS.MEMBER_NAME_MAX}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="Type member name..."
              required
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
            <datalist id="flybook-saved-members">
              {members.map((m) => (
                <option key={m.id} value={m.name} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Branch
            </label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="">Select branch...</option>
              {BRANCH_NAMES.map((bName) => (
                <option key={bName} value={bName}>
                  {bName}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-0.5">
                Today payment count
              </label>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mb-1.5">(number, not cash)</p>
              <input
                type="number"
                step="1"
                min="0"
                inputMode="numeric"
                value={todayCount}
                onChange={(e) => setTodayCount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-0.5">
                Old payment count
              </label>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mb-1.5">(number, not cash)</p>
              <input
                type="number"
                step="1"
                min="0"
                inputMode="numeric"
                value={oldCount}
                onChange={(e) => setOldCount(e.target.value)}
                placeholder="0"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-0.5">
                Total payment count
              </label>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mb-1.5">(auto)</p>
              <input
                type="text"
                readOnly
                value={hasCountInput ? String(autoTotalCount) : 'Auto'}
                className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 text-sm font-mono tabular-nums text-slate-600 dark:text-slate-300 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-0.5">
                Coin cash
              </label>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mb-1.5 truncate">
                ({currency} — any amount, e.g. 0.25 ... 100)
              </p>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={coinCash}
                onChange={(e) => setCoinCash(e.target.value)}
                placeholder="0.25"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-0.5">
              Notes
            </label>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mb-1.5">(optional)</p>
            <textarea
              rows={3}
              value={note}
              maxLength={FIELD_LIMITS.COIN_NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Any notes..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>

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

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Coin Entry"
        itemLabel={
          deleteTarget
            ? `${deleteTarget.memberName} (${formatMoney(deleteTarget.totalAmount, currency)})`
            : undefined
        }
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
};
