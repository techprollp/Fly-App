import React, { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  BILL_CATEGORIES,
  FIELD_LIMITS,
  type BillEntry,
  type BillType,
  type CurrencyCode,
} from '../types/flybook';
import { formatMoney, formatNumber, getCurrentTimeHM } from '../lib/dateUtils';
import { createBill, deleteBill, updateBill } from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';

interface Props {
  uid: string;
  selectedDate: string;
  isDayOpen: boolean;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  bills: BillEntry[];
  onOpenDayPage: () => void;
}

export const BillsView: React.FC<Props> = ({
  uid,
  selectedDate,
  isDayOpen,
  currency,
  dualDbEnabled,
  bills,
  onOpenDayPage,
}) => {
  const [formOpen, setFormOpen] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<BillType>('debit');
  const [date, setDate] = useState(selectedDate);
  const [time, setTime] = useState(getCurrentTimeHM());
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Expense');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | BillType>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!editingId) setDate(selectedDate);
  }, [selectedDate, editingId]);

  const dayBills = useMemo(
    () =>
      bills
        .filter((b) => b.date === selectedDate)
        .sort((a, b) => b.time.localeCompare(a.time)),
    [bills, selectedDate]
  );

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dayBills.filter((b) => {
      if (filterType !== 'all' && b.type !== filterType) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q) ||
        b.reference.toLowerCase().includes(q) ||
        b.note.toLowerCase().includes(q)
      );
    });
  }, [dayBills, search, filterType]);

  const totals = useMemo(() => {
    const debit = dayBills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
    const credit = dayBills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
    return { debit, credit, net: credit - debit, count: dayBills.length };
  }, [dayBills]);

  const resetInputsKeepOpen = () => {
    setEditingId(null);
    setTitle('');
    setAmount('');
    setReference('');
    setNote('');
    setDate(selectedDate);
    setTime(getCurrentTimeHM());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDayOpen) return;
    setError(null);
    setFeedback(null);

    const amt = Number(amount);
    if (!title.trim()) {
      setError('Enter particulars / title for this bill.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid positive amount.');
      return;
    }

    setSaving(true);
    try {
      const payload = { date, time, type, title, category, amount: amt, reference, note };
      if (editingId) {
        await updateBill(uid, editingId, payload, dualDbEnabled);
        setFeedback('Bill updated.');
      } else {
        await createBill(uid, payload, dualDbEnabled);
        setFeedback('Bill saved. Form stays open for the next entry.');
      }
      // README rule: Form stays open after save
      resetInputsKeepOpen();
      setFormOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save bill.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (b: BillEntry) => {
    if (!isDayOpen) return;
    setEditingId(b.id);
    setType(b.type);
    setDate(b.date);
    setTime(b.time);
    setTitle(b.title);
    setCategory(b.category || 'Expense');
    setAmount(String(b.amount));
    setReference(b.reference || '');
    setNote(b.note || '');
    setFormOpen(true);
    setError(null);
    setFeedback(null);
  };

  const handleDelete = async (id: string) => {
    if (!isDayOpen) return;
    try {
      await deleteBill(uid, id, dualDbEnabled);
      setConfirmDeleteId(null);
      if (editingId === id) resetInputsKeepOpen();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete bill.');
    }
  };

  return (
    <div className="space-y-6">
      {!isDayOpen && <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />}

      {/* Summary KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Debit</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums">
            {formatMoney(totals.debit, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Credit</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
            {formatMoney(totals.credit, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Net Balance</p>
          <p
            className={`mt-1.5 font-mono text-lg sm:text-xl font-semibold tabular-nums ${
              totals.net >= 0
                ? 'text-[#15803D] dark:text-emerald-400'
                : 'text-[#B91C1C] dark:text-red-400'
            }`}
          >
            {formatMoney(totals.net, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Bill Entries</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totals.count}
          </p>
        </div>
      </section>

      {/* Entry Form — stays open after save */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26]">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {editingId ? 'Edit Bill Entry' : 'Add Daily Bill'}
          </h2>
          <button
            type="button"
            onClick={() => setFormOpen((v) => !v)}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-2.5 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {formOpen ? 'Hide Form' : 'Show Form'}
          </button>
        </div>

        {formOpen && (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
                <button
                  type="button"
                  disabled={!isDayOpen}
                  onClick={() => setType('debit')}
                  className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    type === 'debit'
                      ? 'bg-[#B91C1C] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Debit (Out)
                </button>
                <button
                  type="button"
                  disabled={!isDayOpen}
                  onClick={() => setType('credit')}
                  className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    type === 'credit'
                      ? 'bg-[#15803D] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Credit (In)
                </button>
              </div>

              {editingId && (
                <button
                  type="button"
                  onClick={resetInputsKeepOpen}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Date
                </label>
                <input
                  type="date"
                  value={date}
                  disabled={!isDayOpen}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Time
                </label>
                <input
                  type="time"
                  value={time}
                  disabled={!isDayOpen}
                  onChange={(e) => setTime(e.target.value)}
                  required
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Particulars / Title
                </label>
                <input
                  type="text"
                  value={title}
                  disabled={!isDayOpen}
                  maxLength={FIELD_LIMITS.TITLE_MAX}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Supplier payment, Cash sale"
                  required
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  inputMode="decimal"
                  value={amount}
                  disabled={!isDayOpen}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Category
                </label>
                <select
                  value={category}
                  disabled={!isDayOpen}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                >
                  {BILL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                {category === 'Fly NCND' && (
                  <p className="mt-1 text-[11px] text-[#1B2A4A] dark:text-sky-400">
                    Also tracked on Fly NCND page for cash received &amp; pending.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Reference (Optional)
                </label>
                <input
                  type="text"
                  value={reference}
                  disabled={!isDayOpen}
                  maxLength={FIELD_LIMITS.REFERENCE_MAX}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="INV-1042"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={note}
                  disabled={!isDayOpen}
                  maxLength={FIELD_LIMITS.BILL_NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Additional details"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                />
              </div>
            </div>

            {error && (
              <p className="text-xs text-[#B91C1C] dark:text-red-400" role="alert">
                {error}
              </p>
            )}
            {feedback && (
              <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
                <Check className="h-3.5 w-3.5" />
                {feedback}
              </p>
            )}

            <div className="flex items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={!isDayOpen || saving}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-50 text-white text-sm font-medium px-5 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{saving ? 'Saving...' : editingId ? 'Update Bill' : 'Save Bill'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Bills Table / Mobile List */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 self-start">
            {(['all', 'debit', 'credit'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterType(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap capitalize ${
                  filterType === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bills..."
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
            />
          </div>
        </div>

        {filteredBills.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No bill entries for this date yet.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isDayOpen
                ? 'Use the form above to record your first debit or credit transaction.'
                : 'Open this day to add entries, or choose another date.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Particulars</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4 text-right">Debit ({currency})</th>
                    <th className="py-3 px-4 text-right">Credit ({currency})</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredBills.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {b.time}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{b.title}</p>
                        {b.note && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{b.note}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {b.category || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {b.reference || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums whitespace-nowrap">
                        {b.type === 'debit' ? formatNumber(b.amount) : ''}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums whitespace-nowrap">
                        {b.type === 'credit' ? formatNumber(b.amount) : ''}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === b.id ? (
                          <span className="inline-flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => handleDelete(b.id)}
                              className="font-medium text-[#B91C1C] dark:text-red-400 hover:underline"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-slate-500 hover:text-slate-700"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!isDayOpen}
                              onClick={() => startEdit(b)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#1B2A4A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                              aria-label="Edit bill"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={!isDayOpen}
                              onClick={() => setConfirmDeleteId(b.id)}
                              className="p-2 rounded-md text-slate-500 hover:text-[#B91C1C] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-30"
                              aria-label="Delete bill"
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

            {/* Mobile List */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredBills.map((b) => (
                <div key={b.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                        {b.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {b.time} · {b.type === 'debit' ? 'Debit' : 'Credit'}
                        {b.category ? ` · ${b.category}` : ''}
                      </p>
                    </div>
                    <p
                      className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                        b.type === 'debit'
                          ? 'text-[#B91C1C] dark:text-red-400'
                          : 'text-[#15803D] dark:text-emerald-400'
                      }`}
                    >
                      {b.type === 'debit' ? '-' : '+'}
                      {formatNumber(b.amount)}
                    </p>
                  </div>
                  {(b.reference || b.note) && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[b.reference, b.note].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  {isDayOpen && (
                    <div className="flex items-center justify-end gap-4 pt-1">
                      <button
                        type="button"
                        onClick={() => startEdit(b)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 min-h-[36px]"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      {confirmDeleteId === b.id ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(b.id)}
                          className="text-xs font-semibold text-[#B91C1C] dark:text-red-400 min-h-[36px]"
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(b.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] dark:text-red-400 min-h-[36px]"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
