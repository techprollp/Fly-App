import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, RotateCcw, Save } from 'lucide-react';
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
import { EntryModal } from './EntryModal';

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

  const [modalOpen, setModalOpen] = useState(false);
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

  const savedCounts = existing ? existing.counts : emptyDenomCounts();
  const savedTotal = useMemo(() => calcDenomTotal(savedCounts), [savedCounts]);
  const savedNotes = useMemo(
    () => AED_DENOMINATIONS.filter((d) => d.kind === 'note').reduce((s, d) => s + (savedCounts[d.key] || 0), 0),
    [savedCounts]
  );
  const savedCoins = useMemo(
    () => AED_DENOMINATIONS.filter((d) => d.kind === 'coin').reduce((s, d) => s + (savedCounts[d.key] || 0), 0),
    [savedCounts]
  );

  const draftTotal = useMemo(() => calcDenomTotal(counts), [counts]);

  const openCountModal = () => {
    setCounts(existing ? { ...existing.counts } : emptyDenomCounts());
    setNote(existing?.note ?? '');
    setError(null);
    setFeedback(null);
    setModalOpen(true);
  };

  const handleCountChange = (key: keyof DenomCounts, raw: string) => {
    const val = raw === '' ? 0 : Math.max(0, Math.min(Math.floor(Number(raw) || 0), FIELD_LIMITS.DENOM_COUNT_MAX));
    setCounts((prev) => ({ ...prev, [key]: val }));
    setFeedback(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDayOpen) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await saveDenomination(uid, selectedDate, counts, note, dualDbEnabled);
      setFeedback('Cash denomination saved and synced across devices.');
      setModalOpen(false);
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
            AED {formatNumber(savedTotal)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Banknotes Counted</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {savedNotes.toLocaleString('en-US')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Coins Counted</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {savedCoins.toLocaleString('en-US')}
          </p>
        </div>
      </section>

      {feedback && (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-emerald-400">
          <Check className="h-3.5 w-3.5" /> {feedback}
        </p>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              AED Cash Denomination Count
            </h2>
            {existing?.note && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{existing.note}</p>
            )}
          </div>
          <button
            type="button"
            disabled={!isDayOpen}
            onClick={openCountModal}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {existing ? 'Update Count' : 'Add Denomination'}
          </button>
        </div>

        {!existing ? (
          <div className="px-6 py-12 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No denomination count recorded for {selectedDate} yet.
            </p>
            {isDayOpen && (
              <button
                type="button"
                onClick={openCountModal}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Add Denomination
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                  <th className="py-3 px-4">Denomination</th>
                  <th className="py-3 px-4 hidden sm:table-cell">Type</th>
                  <th className="py-3 px-4 text-right">Count</th>
                  <th className="py-3 px-4 text-right">Subtotal (AED)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {AED_DENOMINATIONS.map((def) => {
                  const count = savedCounts[def.key] || 0;
                  const subtotal = Math.round(count * def.value * 100) / 100;
                  return (
                    <tr key={def.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {def.label}
                      </td>
                      <td className="py-2.5 px-4 hidden sm:table-cell text-xs text-slate-500 dark:text-slate-400 capitalize">
                        {def.kind}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {count.toLocaleString('en-US')}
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
                    AED {formatNumber(savedTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Centered Add / Edit Denomination Modal */}
      <EntryModal
        open={modalOpen}
        title={existing ? 'Update Cash Denomination' : 'Add Cash Denomination'}
        subtitle={`AED note & coin count for ${selectedDate}`}
        maxWidthClass="max-w-lg"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="divide-y divide-slate-100 dark:divide-slate-800">
          <div className="p-5 space-y-2.5">
            {AED_DENOMINATIONS.map((def) => {
              const count = counts[def.key] || 0;
              const subtotal = Math.round(count * def.value * 100) / 100;
              return (
                <div key={def.key} className="grid grid-cols-12 items-center gap-3">
                  <div className="col-span-5">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{def.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">{def.kind}</p>
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={count === 0 ? '' : count}
                      onChange={(e) => handleCountChange(def.key, e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-sm font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
                    />
                  </div>
                  <div className="col-span-4 text-right font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatNumber(subtotal)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="p-5 space-y-4 bg-slate-50/70 dark:bg-slate-900/40">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[#1B2A4A] dark:text-slate-100">Grand Total</span>
              <span className="font-mono text-lg font-bold tabular-nums text-[#15803D] dark:text-emerald-400">
                AED {formatNumber(draftTotal)}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Closing Note (Optional)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.DENOM_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g., Drawer verified before closing"
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={!isDayOpen || saving}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Count'}
                </button>
              </div>
            </div>
          </div>
        </form>
      </EntryModal>
    </div>
  );
};
