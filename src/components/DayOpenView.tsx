import React, { useMemo, useState } from 'react';
import { Check, Lock, Unlock } from 'lucide-react';
import { FIELD_LIMITS, type DayStateEntry } from '../types/flybook';
import { formatDateHuman, getTodayKey } from '../lib/dateUtils';
import { setDayState } from '../lib/flybookService';

interface Props {
  uid: string;
  userName: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  dualDbEnabled: boolean;
  dayStates: DayStateEntry[];
}

export const DayOpenView: React.FC<Props> = ({
  uid,
  userName,
  selectedDate,
  onSelectDate,
  dualDbEnabled,
  dayStates,
}) => {
  const today = getTodayKey();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedState = useMemo(
    () => dayStates.find((d) => d.date === selectedDate) ?? null,
    [dayStates, selectedDate]
  );

  // Rule: Today is open by default; other dates are closed until explicitly opened.
  const isEffectiveOpen = selectedState
    ? selectedState.status === 'open'
    : selectedDate === today;

  const sortedHistory = useMemo(
    () => [...dayStates].sort((a, b) => b.date.localeCompare(a.date)),
    [dayStates]
  );

  const handleToggleDay = async (targetStatus: 'open' | 'closed', targetDate = selectedDate) => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await setDayState(uid, targetDate, targetStatus, note, userName, dualDbEnabled);
      setNote('');
      setFeedback(
        `${formatDateHuman(targetDate)} is now ${targetStatus === 'open' ? 'open for edits' : 'closed and locked'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update day status.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Active Date Status
            </p>
            <h2 className="mt-1 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              {formatDateHuman(selectedDate)}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {isEffectiveOpen ? (
                <span className="text-[#15803D] dark:text-emerald-400 font-medium inline-flex items-center gap-1.5">
                  <Unlock className="h-4 w-4" /> Open — adding, editing, and deleting are enabled
                </span>
              ) : (
                <span className="text-[#B91C1C] dark:text-red-400 font-medium inline-flex items-center gap-1.5">
                  <Lock className="h-4 w-4" /> Closed — all records for this date are locked
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) onSelectDate(e.target.value);
              }}
              className="min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Remark (Optional)
            </label>
            <input
              type="text"
              value={note}
              maxLength={FIELD_LIMITS.DAY_NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Reopened for receipt correction, or Finalized closing"
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={saving || isEffectiveOpen}
              onClick={() => handleToggleDay('open')}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-lg bg-[#15803D] hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Unlock className="h-4 w-4" />
              Open Day
            </button>
            <button
              type="button"
              disabled={saving || !isEffectiveOpen}
              onClick={() => handleToggleDay('closed')}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-lg bg-[#B91C1C] hover:bg-red-700 text-white text-sm font-medium disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Lock className="h-4 w-4" />
              Close &amp; Lock Day
            </button>
          </div>

          {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {feedback}
            </p>
          )}
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <p>Day Open Rules:</p>
          <p>· Today ({today}) is open by default unless you close it manually.</p>
          <p>· Past and future dates remain closed until opened from this page.</p>
          <p>· Closed days prevent add, edit, and delete actions across Bills, Coins, Notes, and Denomination.</p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Date Lock History
          </h2>
        </div>

        {sortedHistory.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No custom day locks saved yet. Today is open by default.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2A4A] text-white text-xs font-semibold">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Updated By</th>
                  <th className="py-3 px-4">Remark</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {sortedHistory.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {d.date}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {d.status === 'open' ? (
                        <span className="text-xs font-semibold text-[#15803D] dark:text-emerald-400">
                          Open
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-[#B91C1C] dark:text-red-400">
                          Closed
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 text-xs whitespace-nowrap">
                      {d.updatedBy || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 text-xs">
                      {d.note || '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleToggleDay(d.status === 'open' ? 'closed' : 'open', d.date)}
                        className="text-xs font-medium text-[#1B2A4A] dark:text-sky-400 hover:underline disabled:opacity-40"
                      >
                        {d.status === 'open' ? 'Lock Day' : 'Open Day'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
