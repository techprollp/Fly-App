import React, { useMemo, useState } from 'react';
import { Check, FileDown, Plus, Search } from 'lucide-react';
import {
  BILL_CATEGORIES,
  FIELD_LIMITS,
  isFlyNcndBill,
  type BillEntry,
  type BillType,
  type CurrencyCode,
} from '../types/flybook';
import { formatMoney, formatNumber, getCurrentTimeHM } from '../lib/dateUtils';
import { createBill, toggleBillChecked } from '../lib/flybookService';
import { exportAbove10kPdf } from '../lib/pdfExport';
import { DayLockBanner } from './DayLockBanner';
import { EntryModal } from './EntryModal';

interface Props {
  uid: string;
  accountName: string;
  selectedDate: string;
  isDayOpen: boolean;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  bills: BillEntry[];
  onOpenNcndPage: () => void;
  onOpenDayPage: () => void;
}

export const Above10kView: React.FC<Props> = ({
  uid,
  accountName,
  selectedDate,
  isDayOpen,
  currency,
  dualDbEnabled,
  bills,
  onOpenNcndPage,
  onOpenDayPage,
}) => {
  const [inclusive, setInclusive] = useState(true);
  const [filterType, setFilterType] = useState<'all' | BillType>('all');
  const [search, setSearch] = useState('');

  // Add 10k+ Bill modal state
  const [addOpen, setAddOpen] = useState(false);
  const [type, setType] = useState<BillType>('debit');
  const [date, setDate] = useState(selectedDate);
  const [time, setTime] = useState(getCurrentTimeHM());
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Supplier');
  const [amount, setAmount] = useState('10000');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const thresholdLabel = inclusive ? '≥ 10,000' : '> 10,000';

  const highValueBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills
      .filter((b) => (inclusive ? b.amount >= 10000 : b.amount > 10000))
      .filter((b) => (filterType === 'all' ? true : b.type === filterType))
      .filter((b) => {
        if (!q) return true;
        return (
          b.title.toLowerCase().includes(q) ||
          b.category.toLowerCase().includes(q) ||
          b.reference.toLowerCase().includes(q) ||
          b.date.includes(q)
        );
      })
      .sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date));
  }, [bills, inclusive, filterType, search]);

  const totals = useMemo(() => {
    const debit = highValueBills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
    const credit = highValueBills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
    return { debit, credit, net: credit - debit, count: highValueBills.length };
  }, [highValueBills]);

  const openAddModal = () => {
    setType('debit');
    setDate(selectedDate);
    setTime(getCurrentTimeHM());
    setTitle('');
    setCategory('Supplier');
    setAmount(inclusive ? '10000' : '10001');
    setReference('');
    setNote('');
    setError(null);
    setFeedback(null);
    setAddOpen(true);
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
    if (!Number.isFinite(amt) || (inclusive ? amt < 10000 : amt <= 10000)) {
      setError(`Amount must be ${thresholdLabel} ${currency} for this ledger.`);
      return;
    }
    setSaving(true);
    try {
      await createBill(
        uid,
        { date, time, type, title, category, amount: amt, reference, note },
        dualDbEnabled
      );
      setFeedback('High-value bill saved and synced to Daily Bills.');
      setTitle('');
      setAmount(inclusive ? '10000' : '10001');
      setReference('');
      setNote('');
      setTime(getCurrentTimeHM());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save bill.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleChecked = async (b: BillEntry) => {
    if (!isDayOpen || togglingId === b.id) return;
    setTogglingId(b.id);
    setError(null);
    try {
      await toggleBillChecked(uid, b.id, !b.checked, dualDbEnabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update bill tick.');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {!isDayOpen && <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />}

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Debit ({thresholdLabel})</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums">
            {formatMoney(totals.debit, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Credit ({thresholdLabel})</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
            {formatMoney(totals.credit, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Net Total</p>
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
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Bills Found</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totals.count}
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              {(['all', 'debit', 'credit'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterType(tab)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                    filterType === tab
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setInclusive(true)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  inclusive
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ≥ 10,000
              </button>
              <button
                type="button"
                onClick={() => setInclusive(false)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !inclusive
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                &gt; 10,000
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-52">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search 10k+ bills..."
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <button
              type="button"
              onClick={() => exportAbove10kPdf(highValueBills, thresholdLabel, accountName, currency)}
              className="fb-btn-pdf inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={openAddModal}
              className="fb-btn-add inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#1B2A4A] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add 10k+ Bill
            </button>
          </div>
        </div>

        {highValueBills.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No bills {thresholdLabel} {currency} recorded yet.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Add 10k+ Bill&rdquo; here or record a high-value bill in Daily Bills.
              </p>
            </div>
            {isDayOpen && (
              <button
                type="button"
                onClick={openAddModal}
                className="fb-btn-add inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#1B2A4A] text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Add 10k+ Bill
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                  <th className="py-3 px-4 w-12 text-center" aria-label="Tick">
                    <Check className="h-3.5 w-3.5 mx-auto" />
                  </th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Particulars</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Debit ({currency})</th>
                  <th className="py-3 px-4 text-right">Credit ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {highValueBills.map((b) => {
                  const ncnd = isFlyNcndBill(b);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          disabled={!isDayOpen || togglingId === b.id}
                          onClick={() => handleToggleChecked(b)}
                          aria-pressed={Boolean(b.checked)}
                          aria-label={b.checked ? 'Uncheck bill' : 'Mark bill checked'}
                          title={b.checked ? 'Checked (shown in PDF & Excel)' : 'Click to tick'}
                          className={`inline-flex items-center justify-center h-6 w-6 rounded-md border transition-colors cursor-pointer disabled:opacity-40 ${
                            b.checked
                              ? 'bg-[#15803D] border-[#15803D] text-white'
                              : 'border-slate-300 dark:border-slate-600 text-transparent hover:border-[#15803D]'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </button>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {b.date} · {b.time}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{b.title}</p>
                        {b.reference && (
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{b.reference}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {ncnd ? (
                          <button
                            type="button"
                            onClick={onOpenNcndPage}
                            className="font-medium text-[#1B2A4A] dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            Fly NCND
                          </button>
                        ) : (
                          b.category || '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#B91C1C] dark:text-red-400">
                        {b.type === 'debit' ? formatNumber(b.amount) : ''}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#15803D] dark:text-emerald-400">
                        {b.type === 'credit' ? formatNumber(b.amount) : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Centered Add Above 10k Bill Modal */}
      <EntryModal
        open={addOpen}
        title="Add High-Value Bill (10k+)"
        subtitle={`Minimum ${thresholdLabel} ${currency} · Also saved in Daily Bills`}
        maxWidthClass="max-w-lg"
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setType('debit')}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                type === 'debit' ? 'bg-[#B91C1C] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Debit (Out)
            </button>
            <button
              type="button"
              onClick={() => setType('credit')}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                type === 'credit' ? 'bg-[#15803D] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Credit (In)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Time
              </label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Particulars / Title
              </label>
              <input
                type="text"
                autoFocus
                value={title}
                maxLength={FIELD_LIMITS.TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Bulk supplier settlement"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Amount ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min={inclusive ? 10000 : 10000.01}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                {BILL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Reference (Optional)
              </label>
              <input
                type="text"
                value={reference}
                maxLength={FIELD_LIMITS.REFERENCE_MAX}
                onChange={(e) => setReference(e.target.value)}
                placeholder="INV-10K-01"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Note (Optional)
              </label>
              <input
                type="text"
                value={note}
                maxLength={FIELD_LIMITS.BILL_NOTE_MAX}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Additional details"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {feedback}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="submit"
              disabled={!isDayOpen || saving}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save 10k+ Bill'}
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Close
            </button>
          </div>
        </form>
      </EntryModal>
    </div>
  );
};
