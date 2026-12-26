import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileDown, FileSpreadsheet, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  BRANCH_NAMES,
  FIELD_LIMITS,
  isFlyNcndBill,
  type BillEntry,
  type BillType,
  type CurrencyCode,
  type MemberEntry,
} from '../types/flybook';
import { formatDateHuman, formatMoney, formatNumber, getCurrentTimeHM } from '../lib/dateUtils';
import { exportBillsPdf } from '../lib/pdfExport';
import { exportBillsExcel } from '../lib/excelExport';
import { createBill, deleteBill, toggleBillChecked, updateBill } from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';
import { EntryModal } from './EntryModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface Props {
  uid: string;
  accountName: string;
  selectedDate: string;
  isDayOpen: boolean;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  bills: BillEntry[];
  members: MemberEntry[];
  onOpenDayPage: () => void;
}

export const BillsView: React.FC<Props> = ({
  uid,
  accountName,
  selectedDate,
  isDayOpen,
  currency,
  dualDbEnabled,
  bills,
  members,
  onOpenDayPage,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState(selectedDate);
  const [editingTime, setEditingTime] = useState(getCurrentTimeHM());
  const [editingReference, setEditingReference] = useState('');
  const [title, setTitle] = useState('');
  const [memberName, setMemberName] = useState('');
  const [branch, setBranch] = useState('');
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<BillType>('debit');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | BillType>('all');
  const [deleteTarget, setDeleteTarget] = useState<BillEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    if (!editingId) setEditingDate(selectedDate);
  }, [selectedDate, editingId]);

  const branchOptions = useMemo(() => {
    if (branch && !BRANCH_NAMES.includes(branch)) {
      return [...BRANCH_NAMES, branch];
    }
    return BRANCH_NAMES;
  }, [branch]);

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
        (b.memberName || '').toLowerCase().includes(q) ||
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

  const resetInputs = () => {
    setEditingId(null);
    setEditingDate(selectedDate);
    setEditingTime(getCurrentTimeHM());
    setEditingReference('');
    setTitle('');
    setMemberName('');
    setBranch('');
    setAmount('');
    setType('debit');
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

    const amt = Number(amount);
    const ncndBill = isFlyNcndBill({ title, category: branch });
    if (!title.trim()) {
      setError('Enter a bill name.');
      return;
    }
    if (ncndBill && !editingReference.trim()) {
      setError('Enter the AWB number for this Fly NCND bill.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid positive amount.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        date: editingId ? editingDate : selectedDate,
        time: editingId ? editingTime : getCurrentTimeHM(),
        type,
        title,
        memberName,
        category: branch,
        amount: amt,
        reference: ncndBill || editingId ? editingReference.trim() : '',
        note,
      };
      if (editingId) {
        await updateBill(uid, editingId, payload, dualDbEnabled);
        closeModal();
      } else {
        await createBill(uid, payload, dualDbEnabled);
        setFeedback(
          isFlyNcndBill({ title, category: branch })
            ? 'Bill saved — added to Fly NCND (Pending & All).'
            : 'Bill saved. Ready for the next entry.'
        );
        resetInputs();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save bill.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (b: BillEntry) => {
    if (!isDayOpen) return;
    setEditingId(b.id);
    setEditingDate(b.date);
    setEditingTime(b.time);
    setEditingReference(b.reference || '');
    setTitle(b.title);
    setMemberName(b.memberName || '');
    setBranch(b.category || '');
    setAmount(String(b.amount));
    setType(b.type);
    setNote(b.note || '');
    setError(null);
    setFeedback(null);
    setModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!isDayOpen || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteBill(uid, deleteTarget.id, dualDbEnabled);
      if (editingId === deleteTarget.id) closeModal();
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete bill.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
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

      {/* Bills Table / Mobile List */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 self-start">
            {(['all', 'debit', 'credit'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterType(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap capitalize cursor-pointer ${
                  filterType === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search bills..."
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                exportBillsPdf(
                  [...filteredBills].sort((a, b) => a.time.localeCompare(b.time)),
                  formatDateHuman(selectedDate),
                  selectedDate,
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
              onClick={() =>
                exportBillsExcel(
                  [...filteredBills].sort((a, b) => a.time.localeCompare(b.time)),
                  formatDateHuman(selectedDate),
                  selectedDate,
                  currency,
                  accountName
                )
              }
              className="fb-btn-excel inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-medium text-[#15803D] dark:text-emerald-300 whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
            </button>
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={openAddModal}
              className="fb-btn-add inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#1B2A4A] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Bill
            </button>
          </div>
        </div>

        {filteredBills.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No bill entries for this date yet.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {isDayOpen
                  ? 'Click "Add Bill" to record your first debit or credit transaction.'
                  : 'Open this day to add entries, or choose another date.'}
              </p>
            </div>
            {isDayOpen && (
              <button
                type="button"
                onClick={openAddModal}
                className="fb-btn-add inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#1B2A4A] text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Add Bill
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                    <th className="py-3 px-4 w-12 text-center" aria-label="Tick">
                      <Check className="h-3.5 w-3.5 mx-auto" />
                    </th>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Bill Name</th>
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4 text-right">Debit ({currency})</th>
                    <th className="py-3 px-4 text-right">Credit ({currency})</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredBills.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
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
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {b.time}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{b.title}</p>
                        {(b.reference || b.note) && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {[
                              b.reference ? (isFlyNcndBill(b) ? `AWB: ${b.reference}` : b.reference) : '',
                              b.note,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {b.memberName || '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {b.category || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums whitespace-nowrap">
                        {b.type === 'debit' ? formatNumber(b.amount) : ''}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums whitespace-nowrap">
                        {b.type === 'credit' ? formatNumber(b.amount) : ''}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={!isDayOpen}
                            onClick={() => startEdit(b)}
                            className="p-2 rounded-md text-slate-500 hover:text-[#1B2A4A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            aria-label="Edit bill"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={!isDayOpen}
                            onClick={() => setDeleteTarget(b)}
                            className="p-2 rounded-md text-slate-500 hover:text-[#B91C1C] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-30 cursor-pointer"
                            aria-label="Delete bill"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </span>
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
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        disabled={!isDayOpen || togglingId === b.id}
                        onClick={() => handleToggleChecked(b)}
                        aria-pressed={Boolean(b.checked)}
                        aria-label={b.checked ? 'Uncheck bill' : 'Mark bill checked'}
                        className={`mt-0.5 shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-md border transition-colors cursor-pointer disabled:opacity-40 ${
                          b.checked
                            ? 'bg-[#15803D] border-[#15803D] text-white'
                            : 'border-slate-300 dark:border-slate-600 text-transparent'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </button>
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                          {b.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {b.time} · {b.type === 'debit' ? 'Debit' : 'Credit'}
                          {b.memberName ? ` · ${b.memberName}` : ''}
                          {b.category ? ` · ${b.category}` : ''}
                        </p>
                      </div>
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
                      {[
                        b.reference ? (isFlyNcndBill(b) ? `AWB: ${b.reference}` : b.reference) : '',
                        b.note,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {isDayOpen && (
                    <div className="flex items-center justify-end gap-4 pt-1">
                      <button
                        type="button"
                        onClick={() => startEdit(b)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 min-h-[36px] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(b)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] dark:text-red-400 min-h-[36px] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Centered Add / Edit Bill Modal — matches uploaded example */}
      <EntryModal
        open={modalOpen}
        title={editingId ? 'Edit Bill Entry' : 'Add Daily Bill'}
        maxWidthClass="max-w-md"
        onClose={closeModal}
      >
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Bill name
            </label>
            <input
              type="text"
              autoFocus
              value={title}
              maxLength={FIELD_LIMITS.TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Grocery bill"
              required
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
            {isFlyNcndBill({ title, category: branch }) && (
              <p className="mt-1 text-[11px] font-medium text-[#1B2A4A] dark:text-sky-400">
                Tracked automatically in Fly NCND (Pending &amp; All). Moves to Received once cash is collected.
              </p>
            )}
          </div>

          {isFlyNcndBill({ title, category: branch }) && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                AWB Number <span className="text-[#B91C1C]">*</span>
              </label>
              <input
                type="text"
                value={editingReference}
                maxLength={FIELD_LIMITS.REFERENCE_MAX}
                onChange={(e) => setEditingReference(e.target.value)}
                placeholder="e.g. 5181116"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Member name
            </label>
            <input
              type="text"
              list="flybook-bill-members"
              value={memberName}
              maxLength={FIELD_LIMITS.MEMBER_NAME_MAX}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="Type member name..."
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
            <datalist id="flybook-bill-members">
              {members.map((m) => (
                <option key={m.id} value={m.name} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Branch name
            </label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="">Select branch...</option>
              {branchOptions.map((bName) => (
                <option key={bName} value={bName}>
                  {bName}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Amount
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Type
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as BillType)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
              >
                <option value="debit">Debit</option>
                <option value="credit">Credit</option>
              </select>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Working date:{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {formatDateHuman(editingId ? editingDate : selectedDate)}
            </span>{' '}
            · time saved automatically
          </p>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-0.5">
              Notes
            </label>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mb-1.5">(optional)</p>
            <textarea
              rows={3}
              value={note}
              maxLength={FIELD_LIMITS.BILL_NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Any extra details..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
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

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="submit"
              disabled={!isDayOpen || saving}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-50 text-white text-xs font-medium px-5 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? 'Saving...' : editingId ? 'Update Bill' : 'Save Bill'}</span>
            </button>
            <button
              type="button"
              onClick={closeModal}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Close
            </button>
          </div>
        </form>
      </EntryModal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Bill Entry"
        itemLabel={
          deleteTarget
            ? `${deleteTarget.title} (${formatMoney(deleteTarget.amount, currency)})`
            : undefined
        }
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
};
