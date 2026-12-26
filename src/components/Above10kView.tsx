import React, { useMemo, useState } from 'react';
import { Check, FileDown, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  FIELD_LIMITS,
  type Above10kEntry,
  type CurrencyCode,
  type MemberEntry,
} from '../types/flybook';
import { formatMoney, formatNumber } from '../lib/dateUtils';
import {
  createAbove10kEntry,
  deleteAbove10kEntry,
  updateAbove10kEntry,
} from '../lib/flybookService';
import { exportAbove10kPdf } from '../lib/pdfExport';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { DayLockBanner } from './DayLockBanner';
import { EntryModal } from './EntryModal';

interface Props {
  uid: string;
  accountName: string;
  selectedDate: string;
  isDayOpen: boolean;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  entries: Above10kEntry[];
  members: MemberEntry[];
  onOpenDayPage: () => void;
}

export const Above10kView: React.FC<Props> = ({
  uid,
  accountName,
  selectedDate,
  isDayOpen,
  currency,
  dualDbEnabled,
  entries,
  members,
  onOpenDayPage,
}) => {
  const [scope, setScope] = useState<'all' | 'date'>('all');
  const [search, setSearch] = useState('');

  // Add / Edit modal state matching the user's exact form layout
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<Above10kEntry | null>(null);
  const [date, setDate] = useState(selectedDate);
  const [memberName, setMemberName] = useState('');
  const [pvNo, setPvNo] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<Above10kEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const memberOptions = useMemo(() => {
    const names = new Set<string>();
    members.forEach((m) => {
      if (m.name.trim()) names.add(m.name.trim());
    });
    entries.forEach((e) => {
      if (e.memberName.trim()) names.add(e.memberName.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [members, entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries
      .filter((e) => (scope === 'date' ? e.date === selectedDate : true))
      .filter((e) => {
        if (!q) return true;
        return (
          e.memberName.toLowerCase().includes(q) ||
          e.pvNo.toLowerCase().includes(q) ||
          e.customerName.toLowerCase().includes(q) ||
          (e.note || '').toLowerCase().includes(q) ||
          e.date.includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
  }, [entries, scope, selectedDate, search]);

  const totals = useMemo(() => {
    const totalAmount = filteredEntries.reduce((s, e) => s + e.amount, 0);
    const selectedDayEntries = entries.filter((e) => e.date === selectedDate);
    const selectedDayAmount = selectedDayEntries.reduce((s, e) => s + e.amount, 0);
    const avg = filteredEntries.length > 0 ? totalAmount / filteredEntries.length : 0;
    return {
      count: filteredEntries.length,
      totalAmount,
      selectedDayCount: selectedDayEntries.length,
      selectedDayAmount,
      avg,
    };
  }, [filteredEntries, entries, selectedDate]);

  const openAddModal = () => {
    setEditingEntry(null);
    setDate(selectedDate);
    setMemberName('');
    setPvNo('');
    setCustomerName('');
    setAmount('');
    setNote('');
    setError(null);
    setFeedback(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: Above10kEntry) => {
    setEditingEntry(entry);
    setDate(entry.date);
    setMemberName(entry.memberName);
    setPvNo(entry.pvNo);
    setCustomerName(entry.customerName);
    setAmount(String(entry.amount));
    setNote(entry.note || '');
    setError(null);
    setFeedback(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDayOpen) return;
    setError(null);
    setFeedback(null);

    const amt = Number(amount);
    if (!memberName.trim()) {
      setError('Enter member name.');
      return;
    }
    if (!pvNo.trim()) {
      setError('Enter PV No.');
      return;
    }
    if (!customerName.trim()) {
      setError('Enter customer name.');
      return;
    }
    if (!Number.isFinite(amt) || amt < 10000) {
      setError(`Amount must be at least 10,000 ${currency}.`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        date,
        memberName: memberName.trim(),
        pvNo: pvNo.trim(),
        customerName: customerName.trim(),
        amount: amt,
        note: note.trim(),
      };
      if (editingEntry) {
        await updateAbove10kEntry(uid, editingEntry.id, payload, dualDbEnabled);
        setFeedback('Payment updated.');
        setModalOpen(false);
        setEditingEntry(null);
      } else {
        await createAbove10kEntry(uid, payload, dualDbEnabled);
        setFeedback('Above 10k payment saved.');
        setMemberName('');
        setPvNo('');
        setCustomerName('');
        setAmount('');
        setNote('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isDayOpen) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteAbove10kEntry(uid, deleteTarget.id, dualDbEnabled);
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete payment.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {!isDayOpen && <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total ({scope === 'date' ? selectedDate : 'All'})
          </p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {formatMoney(totals.totalAmount, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Payments</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totals.count}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {selectedDate} ({totals.selectedDayCount})
          </p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums">
            {formatMoney(totals.selectedDayAmount, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Average</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
            {formatMoney(totals.avg, currency)}
          </p>
        </div>
      </section>

      {/* Main Ledger Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  scope === 'all'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All Dates ({entries.length})
              </button>
              <button
                type="button"
                onClick={() => setScope('date')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  scope === 'date'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {selectedDate} ({totals.selectedDayCount})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search member, PV, customer..."
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                exportAbove10kPdf(
                  filteredEntries,
                  scope === 'date' ? selectedDate : 'All Dates',
                  accountName,
                  currency
                )
              }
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
              Add Payment
            </button>
          </div>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No above 10k payments recorded{scope === 'date' ? ` for ${selectedDate}` : ''}.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Add Payment&rdquo; to record a 10,000+ {currency} payment.
              </p>
            </div>
            {isDayOpen && (
              <button
                type="button"
                onClick={openAddModal}
                className="fb-btn-add inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#1B2A4A] text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Add Payment
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                  <th className="py-3 px-4 w-12">#</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Member Name</th>
                  <th className="py-3 px-4">PV No</th>
                  <th className="py-3 px-4">Customer Name</th>
                  <th className="py-3 px-4 text-right">Amount ({currency})</th>
                  <th className="py-3 px-4">Notes</th>
                  <th className="py-3 px-4 text-right w-24">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredEntries.map((entry, idx) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {entry.date}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {entry.memberName}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {entry.pvNo}
                    </td>
                    <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                      {entry.customerName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#B91C1C] dark:text-red-400 whitespace-nowrap">
                      {formatNumber(entry.amount)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 max-w-[220px] truncate" title={entry.note || undefined}>
                      {entry.note || '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={!isDayOpen}
                          onClick={() => openEditModal(entry)}
                          title="Edit payment"
                          aria-label="Edit payment"
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-[#1B2A4A] hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!isDayOpen}
                          onClick={() => setDeleteTarget(entry)}
                          title="Delete payment"
                          aria-label="Delete payment"
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-[#B91C1C] hover:bg-red-50 dark:text-slate-400 dark:hover:text-red-400 dark:hover:bg-red-950/30 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit Above 10k Payment Modal — matches user's example form */}
      <EntryModal
        open={modalOpen}
        title={editingEntry ? 'Edit Above 10k Payment' : 'Add Above 10k Payment'}
        subtitle={`Minimum 10,000 ${currency}`}
        maxWidthClass="max-w-lg"
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
      >
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Member name
              </label>
              <input
                type="text"
                autoFocus
                list="above10k-members-list"
                value={memberName}
                maxLength={FIELD_LIMITS.MEMBER_NAME_MAX}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Type member name..."
                required
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
              <datalist id="above10k-members-list">
                {memberOptions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                PV No
              </label>
              <input
                type="text"
                value={pvNo}
                maxLength={FIELD_LIMITS.PV_NO_MAX}
                onChange={(e) => setPvNo(e.target.value)}
                placeholder="e.g. PV-12345"
                required
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Customer name
              </label>
              <input
                type="text"
                value={customerName}
                maxLength={FIELD_LIMITS.CUSTOMER_NAME_MAX}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer name..."
                required
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Amount
              </label>
              <input
                type="number"
                step="0.01"
                min={10000}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Notes <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <textarea
                rows={3}
                value={note}
                maxLength={FIELD_LIMITS.BILL_NOTE_MAX}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Any extra details..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] resize-y"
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
              className="fb-btn-add inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-lg bg-[#1B2A4A] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {saving ? 'Saving...' : editingEntry ? 'Save Changes' : 'Save Payment'}
            </button>
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingEntry(null);
              }}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Close
            </button>
          </div>
        </form>
      </EntryModal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Above 10k Payment"
        description={
          deleteTarget
            ? `Delete payment PV ${deleteTarget.pvNo} for ${deleteTarget.customerName} (${formatMoney(deleteTarget.amount, currency)})?`
            : ''
        }
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
