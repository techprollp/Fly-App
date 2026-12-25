import React, { useEffect, useMemo, useState } from 'react';
import { Check, RotateCcw, Save } from 'lucide-react';
import {
  AED_DENOMINATIONS,
  FIELD_LIMITS,
  calcDenomTotal,
  emptyDenomCounts,
  type DenomCounts,
  type DenominationEntry,
} from '../types/flybook';
import { formatNumber } from '../lib/dateUtils';
import { saveDenomination } from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';

interface Props {
  uid: string;
  selectedDate: string;
  isDayOpen: boolean;
  dualDbEnabled: boolean;
  denominations: DenominationEntry[];
  onOpenDayPage: () => void;
}

export const DenominationView: React.FC<Props> = ({
  uid,
  selectedDate,
  isDayOpen,
  dualDbEnabled,
  denominations,
  onOpenDayPage,
}) => {
  const existing = useMemo(
    () => denominations.find((d) => d.date === selectedDate) ?? null,
    [denominations, selectedDate]
  );

  const [counts, setCounts] = useState<DenomCounts>(emptyDenomCounts());
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCounts(existing ? { ...existing.counts } : emptyDenomCounts());
    setNote(existing?.note ?? '');
    setFeedback(null);
    setError(null);
  }, [existing, selectedDate]);

  const totalAmount = useMemo(() => calcDenomTotal(counts), [counts]);
  const totalNotes = useMemo(
    () => AED_DENOMINATIONS.filter((d) => d.kind === 'note').reduce((s, d) => s + (counts[d.key] || 0), 0),
    [counts]
  );
  const totalCoins = useMemo(
    () => AED_DENOMINATIONS.filter((d) => d.kind === 'coin').reduce((s, d) => s + (counts[d.key] || 0), 0),
    [counts]
  );

  const handleCountChange = (key: keyof DenomCounts, raw: string) => {
    const val = raw === '' ? 0 : Math.max(0, Math.min(Math.floor(Number(raw) || 0), FIELD_LIMITS.DENOM_COUNT_MAX));
    setCounts((prev) => ({ ...prev, [key]: val }));
    setFeedback(null);
  };

  const handleSave = async () => {
    if (!isDayOpen) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await saveDenomination(uid, selectedDate, counts, note, dualDbEnabled);
      setFeedback('Cash denomination saved and synced across devices.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save denomination.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (!isDayOpen) return;
    setCounts(emptyDenomCounts());
    setNote('');
    setFeedback(null);
  };

  return (
    <div className="space-y-6">
      {!isDayOpen && <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />}

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Grand Total (AED)</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
            AED {formatNumber(totalAmount)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Banknotes Counted</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totalNotes.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Coins Counted</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {totalCoins.toLocaleString('en-US')}
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            AED Cash Denomination Count
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
            <button
              type="button"
              disabled={!isDayOpen || saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Count'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                <th className="py-3 px-4">Denomination</th>
                <th className="py-3 px-4 hidden sm:table-cell">Type</th>
                <th className="py-3 px-4 w-36">Count</th>
                <th className="py-3 px-4 text-right">Subtotal (AED)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {AED_DENOMINATIONS.map((def) => {
                const count = counts[def.key] || 0;
                const subtotal = Math.round(count * def.value * 100) / 100;
                return (
                  <tr key={def.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {def.label}
                    </td>
                    <td className="py-2.5 px-4 hidden sm:table-cell text-xs text-slate-500 dark:text-slate-400 capitalize">
                      {def.kind}
                    </td>
                    <td className="py-2.5 px-4">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        disabled={!isDayOpen}
                        value={count === 0 ? '' : count}
                        onChange={(e) => handleCountChange(def.key, e.target.value)}
                        placeholder="0"
                        className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                      />
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatNumber(subtotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-700">
                <td colSpan={3} className="py-3.5 px-4 font-semibold text-sm text-[#1B2A4A] dark:text-slate-100">
                  Total Cash Count
                </td>
                <td className="py-3.5 px-4 text-right font-mono text-base font-bold tabular-nums text-[#15803D] dark:text-emerald-400">
                  AED {formatNumber(totalAmount)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="p-5 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Closing Note (Optional)
            </label>
            <input
              type="text"
              disabled={!isDayOpen}
              maxLength={FIELD_LIMITS.DENOM_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Drawer verified before closing"
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
            />
          </div>
          {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {feedback}
            </p>
          )}
        </div>
      </section>
    </div>
  );
};
