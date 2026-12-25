import React, { useMemo, useState } from 'react';
import { FileDown, Search } from 'lucide-react';
import { isFlyNcndBill, type BillEntry, type BillType, type CurrencyCode } from '../types/flybook';
import { formatMoney, formatNumber } from '../lib/dateUtils';
import { exportAbove10kPdf } from '../lib/pdfExport';

interface Props {
  accountName: string;
  currency: CurrencyCode;
  bills: BillEntry[];
  onOpenNcndPage: () => void;
}

export const Above10kView: React.FC<Props> = ({
  accountName,
  currency,
  bills,
  onOpenNcndPage,
}) => {
  const [inclusive, setInclusive] = useState(true);
  const [filterType, setFilterType] = useState<'all' | BillType>('all');
  const [search, setSearch] = useState('');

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

  return (
    <div className="space-y-6">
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
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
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
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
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
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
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
            <div className="relative w-full sm:w-56">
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
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" /> PDF
            </button>
          </div>
        </div>

        {highValueBills.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No bills {thresholdLabel} {currency} recorded yet.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              High-value bills added in Daily Bills appear here automatically across all dates.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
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
                            className="font-medium text-[#1B2A4A] dark:text-sky-400 hover:underline"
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
    </div>
  );
};
