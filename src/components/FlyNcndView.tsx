import React, { useMemo, useState } from 'react';
import { Banknote, Check, CheckCircle2, FileDown, Search, X } from 'lucide-react';
import {
  FIELD_LIMITS,
  isFlyNcndBill,
  type BillEntry,
  type CurrencyCode,
  type NcndSettlementEntry,
} from '../types/flybook';
import { formatMoney, formatNumber, getTodayKey } from '../lib/dateUtils';
import { saveNcndSettlement } from '../lib/flybookService';
import { exportNcndPdf } from '../lib/pdfExport';

interface Props {
  uid: string;
  accountName: string;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  bills: BillEntry[];
  settlements: NcndSettlementEntry[];
}

interface NcndRow {
  bill: BillEntry;
  settlement: NcndSettlementEntry | null;
  cashReceived: number;
  pending: number;
  status: 'pending' | 'partial' | 'received';
}

export const FlyNcndView: React.FC<Props> = ({
  uid,
  accountName,
  currency,
  dualDbEnabled,
  bills,
  settlements,
}) => {
  const [filter, setFilter] = useState<'pending' | 'received' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [activeBill, setActiveBill] = useState<NcndRow | null>(null);
  const [recvAmount, setRecvAmount] = useState('');
  const [recvDate, setRecvDate] = useState(getTodayKey());
  const [recvNote, setRecvNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const settlementMap = useMemo(() => {
    const map = new Map<string, NcndSettlementEntry>();
    for (const s of settlements) map.set(s.billId, s);
    return map;
  }, [settlements]);

  const rows = useMemo<NcndRow[]>(() => {
    return bills
      .filter((b) => isFlyNcndBill(b))
      .map((bill) => {
        const settlement = settlementMap.get(bill.id) ?? null;
        const cashReceived = settlement?.cashReceived ?? 0;
        const pending = Math.max(0, Math.round((bill.amount - cashReceived) * 100) / 100);
        const status: NcndRow['status'] =
          pending <= 0 ? 'received' : cashReceived > 0 ? 'partial' : 'pending';
        return { bill, settlement, cashReceived, pending, status };
      })
      .sort((a, b) => b.bill.date.localeCompare(a.bill.date) || b.bill.time.localeCompare(a.bill.time));
  }, [bills, settlementMap]);

  const totals = useMemo(() => {
    const totalBills = rows.reduce((s, r) => s + r.bill.amount, 0);
    const totalReceived = rows.reduce((s, r) => s + r.cashReceived, 0);
    const totalPending = rows.reduce((s, r) => s + r.pending, 0);
    const pendingCount = rows.filter((r) => r.pending > 0).length;
    const receivedCount = rows.filter((r) => r.pending <= 0).length;
    return { totalBills, totalReceived, totalPending, pendingCount, receivedCount };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'pending' && r.pending <= 0) return false;
      if (filter === 'received' && r.pending > 0) return false;
      if (!q) return true;
      return (
        r.bill.title.toLowerCase().includes(q) ||
        r.bill.reference.toLowerCase().includes(q) ||
        r.bill.date.includes(q) ||
        (r.settlement?.note ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, filter, search]);

  const openPayDialog = (row: NcndRow, markFull = false) => {
    setActiveBill(row);
    setRecvAmount(markFull ? String(row.bill.amount) : String(row.cashReceived > 0 ? row.cashReceived : row.bill.amount));
    setRecvDate(row.settlement?.receivedDate || getTodayKey());
    setRecvNote(row.settlement?.note || '');
    setError(null);
    setFeedback(null);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBill) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const amt = Math.max(0, Number(recvAmount) || 0);
      await saveNcndSettlement(
        uid,
        {
          billId: activeBill.bill.id,
          billAmount: activeBill.bill.amount,
          cashReceived: amt,
          receivedDate: recvDate,
          note: recvNote,
        },
        dualDbEnabled
      );
      setFeedback(`Payment updated for ${activeBill.bill.title}.`);
      setActiveBill(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save cash received.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickMarkReceived = async (row: NcndRow) => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await saveNcndSettlement(
        uid,
        {
          billId: row.bill.id,
          billAmount: row.bill.amount,
          cashReceived: row.bill.amount,
          receivedDate: getTodayKey(),
          note: row.settlement?.note || 'Marked full cash received',
        },
        dualDbEnabled
      );
      setFeedback(`Marked ${row.bill.title} as cash received.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark received.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Totals */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Fly NCND</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {formatMoney(totals.totalBills, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cash Received</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
            {formatMoney(totals.totalReceived, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Cash</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums">
            {formatMoney(totals.totalPending, currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending / Received</p>
          <p className="mt-1.5 font-mono text-lg sm:text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totals.pendingCount} / {totals.receivedCount}
          </p>
        </div>
      </section>

      {feedback && (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-emerald-400">
          <Check className="h-3.5 w-3.5" /> {feedback}
        </p>
      )}
      {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}

      {/* Bills List */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 self-start">
            <button
              type="button"
              onClick={() => setFilter('pending')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'pending'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Pending ({totals.pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('received')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'received'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Received ({totals.receivedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All ({rows.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Fly NCND..."
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                exportNcndPdf(
                  filtered.map((r) => ({ bill: r.bill, settlement: r.settlement })),
                  filter === 'pending' ? 'Pending List' : filter === 'received' ? 'Received List' : 'All Fly NCND',
                  accountName,
                  currency
                )
              }
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No {filter === 'all' ? '' : filter} Fly NCND bills found.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Any bill saved in Daily Bills with category &ldquo;Fly NCND&rdquo; (or containing &ldquo;NCND&rdquo; in its title) appears here automatically.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Bill Particulars</th>
                    <th className="py-3 px-4 text-right">Bill Amt ({currency})</th>
                    <th className="py-3 px-4 text-right">Cash Received</th>
                    <th className="py-3 px-4 text-right">Pending</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filtered.map((row) => (
                    <tr key={row.bill.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {row.bill.date}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{row.bill.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {row.bill.reference || row.bill.category}
                          {row.settlement?.note ? ` · ${row.settlement.note}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatNumber(row.bill.amount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#15803D] dark:text-emerald-400">
                        {formatNumber(row.cashReceived)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#B91C1C] dark:text-red-400">
                        {formatNumber(row.pending)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {row.status === 'received' ? (
                          <span className="font-semibold text-[#15803D] dark:text-emerald-400">
                            Received{row.settlement?.receivedDate ? ` · ${row.settlement.receivedDate}` : ''}
                          </span>
                        ) : row.status === 'partial' ? (
                          <span className="font-semibold text-amber-700 dark:text-amber-400">Partial</span>
                        ) : (
                          <span className="font-semibold text-[#B91C1C] dark:text-red-400">Pending</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openPayDialog(row, false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Pay Cash
                          </button>
                          {row.pending > 0 && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleQuickMarkReceived(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#15803D] hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Full
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((row) => (
                <div key={row.bill.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                        {row.bill.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {row.bill.date} · {row.status === 'received' ? 'Received' : row.status === 'partial' ? 'Partial' : 'Pending'}
                      </p>
                    </div>
                    <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                      {formatNumber(row.bill.amount)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#15803D] dark:text-emerald-400">
                      Recv: {formatNumber(row.cashReceived)}
                    </span>
                    <span className="text-[#B91C1C] dark:text-red-400">
                      Pend: {formatNumber(row.pending)}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openPayDialog(row, false)}
                      className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100"
                    >
                      Record Cash
                    </button>
                    {row.pending > 0 && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleQuickMarkReceived(row)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#15803D] text-white text-xs font-medium"
                      >
                        Mark Received
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Cash Received Modal */}
      {activeBill && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Record Fly NCND Cash Received"
          onClick={() => setActiveBill(null)}
        >
          <form
            onSubmit={handleSavePayment}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Cash Received — Fly NCND
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeBill.bill.title} · Bill {formatMoney(activeBill.bill.amount, currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveBill(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Cash Received Amount ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={recvAmount}
                onChange={(e) => setRecvAmount(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Remaining pending:{' '}
                <span className="font-mono font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums">
                  {formatMoney(Math.max(0, activeBill.bill.amount - (Number(recvAmount) || 0)), currency)}
                </span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Received Date
              </label>
              <input
                type="date"
                value={recvDate}
                onChange={(e) => setRecvDate(e.target.value)}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Payment Note (Optional)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.NCND_NOTE_MAX}
                value={recvNote}
                onChange={(e) => setRecvNote(e.target.value)}
                placeholder="e.g., Cash handed to cashier"
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveBill(null)}
                className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
