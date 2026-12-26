import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Check, Coins, Layers, Plus, RotateCcw, Save } from 'lucide-react';
import {
  AED_DENOMINATIONS,
  FIELD_LIMITS,
  calcDenomTotal,
  emptyDenomCounts,
  type DenomCounts,
  type DenominationEntry,
} from '../types/flybook';
import { formatNumber } from '../lib/dateUtils';
import {
  saveDenominationSection,
  type DenomSaveMode,
  type DenomSaveScope,
} from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';

interface Props {
  uid: string;
  selectedDate: string;
  isDayOpen: boolean;
  dualDbEnabled: boolean;
  denominations: DenominationEntry[];
  onOpenDayPage: () => void;
}

interface SaveHistoryItem {
  id: string;
  time: string;
  scope: DenomSaveScope;
  mode: DenomSaveMode;
  amount: number;
  pieces: number;
}

const NOTE_DEFS = AED_DENOMINATIONS.filter((d) => d.kind === 'note');
const COIN_DEFS = AED_DENOMINATIONS.filter((d) => d.kind === 'coin');

function pickKeys(source: DenomCounts, defs: typeof AED_DENOMINATIONS): Partial<DenomCounts> {
  const out: Partial<DenomCounts> = {};
  for (const d of defs) {
    out[d.key] = source[d.key] || 0;
  }
  return out;
}

function zeroSection(prev: DenomCounts, defs: typeof AED_DENOMINATIONS): DenomCounts {
  const next = { ...prev };
  for (const d of defs) {
    next[d.key] = 0;
  }
  return next;
}

function copySection(target: DenomCounts, source: DenomCounts, defs: typeof AED_DENOMINATIONS): DenomCounts {
  const next = { ...target };
  for (const d of defs) {
    next[d.key] = source[d.key] || 0;
  }
  return next;
}

function sectionTotal(counts: DenomCounts, defs: typeof AED_DENOMINATIONS): number {
  const raw = defs.reduce((sum, d) => sum + (Number(counts[d.key]) || 0) * d.value, 0);
  return Math.round(raw * 100) / 100;
}

function sectionPieces(counts: DenomCounts, defs: typeof AED_DENOMINATIONS): number {
  return defs.reduce((sum, d) => sum + (Number(counts[d.key]) || 0), 0);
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

  const savedCounts = useMemo(
    () => (existing ? existing.counts : emptyDenomCounts()),
    [existing]
  );

  // Separate save modes for Notes and Coins (default 'add' enables instant multi-save batches)
  const [notesMode, setNotesMode] = useState<DenomSaveMode>('add');
  const [coinsMode, setCoinsMode] = useState<DenomSaveMode>('add');
  const [draft, setDraft] = useState<DenomCounts>(emptyDenomCounts());
  const [note, setNote] = useState('');
  const [savingScope, setSavingScope] = useState<DenomSaveScope | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<SaveHistoryItem[]>([]);

  // Reset drafts & history only when switching date
  useEffect(() => {
    setDraft(emptyDenomCounts());
    setNotesMode('add');
    setCoinsMode('add');
    setHistory([]);
    setFeedback(null);
    setError(null);
  }, [selectedDate]);

  // Keep closing note synced from Firestore when switching date or loading initial doc
  useEffect(() => {
    setNote(existing?.note ?? '');
  }, [selectedDate, existing?.note]);

  const savedTotal = useMemo(() => calcDenomTotal(savedCounts), [savedCounts]);
  const savedNotesTotal = useMemo(() => sectionTotal(savedCounts, NOTE_DEFS), [savedCounts]);
  const savedCoinsTotal = useMemo(() => sectionTotal(savedCounts, COIN_DEFS), [savedCounts]);
  const savedNotesPieces = useMemo(() => sectionPieces(savedCounts, NOTE_DEFS), [savedCounts]);
  const savedCoinsPieces = useMemo(() => sectionPieces(savedCounts, COIN_DEFS), [savedCounts]);

  const notesEntryTotal = useMemo(() => sectionTotal(draft, NOTE_DEFS), [draft]);
  const coinsEntryTotal = useMemo(() => sectionTotal(draft, COIN_DEFS), [draft]);
  const notesEntryPieces = useMemo(() => sectionPieces(draft, NOTE_DEFS), [draft]);
  const coinsEntryPieces = useMemo(() => sectionPieces(draft, COIN_DEFS), [draft]);

  const projectedNotesTotal =
    notesMode === 'add'
      ? Math.round((savedNotesTotal + notesEntryTotal) * 100) / 100
      : notesEntryTotal;
  const projectedCoinsTotal =
    coinsMode === 'add'
      ? Math.round((savedCoinsTotal + coinsEntryTotal) * 100) / 100
      : coinsEntryTotal;
  const projectedGrandTotal = Math.round((projectedNotesTotal + projectedCoinsTotal) * 100) / 100;

  const hasNoteDraft = notesEntryPieces > 0;
  const hasCoinDraft = coinsEntryPieces > 0;

  const handleCountChange = (key: keyof DenomCounts, raw: string) => {
    const val =
      raw === ''
        ? 0
        : Math.max(0, Math.min(Math.floor(Number(raw) || 0), FIELD_LIMITS.DENOM_COUNT_MAX));
    setDraft((prev) => ({ ...prev, [key]: val }));
    setFeedback(null);
    setError(null);
  };

  const switchMode = (section: 'notes' | 'coins', nextMode: DenomSaveMode) => {
    const defs = section === 'notes' ? NOTE_DEFS : COIN_DEFS;
    if (section === 'notes') {
      setNotesMode(nextMode);
    } else {
      setCoinsMode(nextMode);
    }
    setDraft((prev) =>
      nextMode === 'replace' ? copySection(prev, savedCounts, defs) : zeroSection(prev, defs)
    );
    setFeedback(null);
    setError(null);
  };

  const pushHistory = (scope: DenomSaveScope, mode: DenomSaveMode, amount: number, pieces: number) => {
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setHistory((prev) => [
      { id: `${Date.now()}_${scope}`, time, scope, mode, amount, pieces },
      ...prev.slice(0, 14),
    ]);
  };

  const handleSaveNotes = async () => {
    if (!isDayOpen || savingScope) return;
    setSavingScope('notes');
    setError(null);
    setFeedback(null);
    try {
      await saveDenominationSection(
        uid,
        selectedDate,
        'notes',
        notesMode,
        pickKeys(draft, NOTE_DEFS),
        undefined,
        dualDbEnabled
      );
      pushHistory('notes', notesMode, notesEntryTotal, notesEntryPieces);
      setFeedback(
        notesMode === 'add'
          ? `Notes added (+AED ${formatNumber(notesEntryTotal)}). Saved coins were kept unchanged.`
          : `Notes saved (AED ${formatNumber(notesEntryTotal)}). Saved coins were kept unchanged.`
      );
      if (notesMode === 'add') {
        setDraft((prev) => zeroSection(prev, NOTE_DEFS));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save banknotes.');
    } finally {
      setSavingScope(null);
    }
  };

  const handleSaveCoins = async () => {
    if (!isDayOpen || savingScope) return;
    setSavingScope('coins');
    setError(null);
    setFeedback(null);
    try {
      await saveDenominationSection(
        uid,
        selectedDate,
        'coins',
        coinsMode,
        pickKeys(draft, COIN_DEFS),
        undefined,
        dualDbEnabled
      );
      pushHistory('coins', coinsMode, coinsEntryTotal, coinsEntryPieces);
      setFeedback(
        coinsMode === 'add'
          ? `Coins added (+AED ${formatNumber(coinsEntryTotal)}). Saved notes were kept unchanged.`
          : `Coins saved (AED ${formatNumber(coinsEntryTotal)}). Saved notes were kept unchanged.`
      );
      if (coinsMode === 'add') {
        setDraft((prev) => zeroSection(prev, COIN_DEFS));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save coins.');
    } finally {
      setSavingScope(null);
    }
  };

  const handleSaveAll = async () => {
    if (!isDayOpen || savingScope) return;
    setSavingScope('all');
    setError(null);
    setFeedback(null);
    try {
      const mergedDraft: Partial<DenomCounts> = {};
      for (const d of NOTE_DEFS) {
        mergedDraft[d.key] =
          notesMode === 'add' ? (savedCounts[d.key] || 0) + (draft[d.key] || 0) : draft[d.key] || 0;
      }
      for (const d of COIN_DEFS) {
        mergedDraft[d.key] =
          coinsMode === 'add' ? (savedCounts[d.key] || 0) + (draft[d.key] || 0) : draft[d.key] || 0;
      }
      await saveDenominationSection(
        uid,
        selectedDate,
        'all',
        'replace',
        mergedDraft,
        note,
        dualDbEnabled
      );
      const batchAmount = Math.round((notesEntryTotal + coinsEntryTotal) * 100) / 100;
      const batchPieces = notesEntryPieces + coinsEntryPieces;
      pushHistory(
        'all',
        notesMode === 'add' && coinsMode === 'add' ? 'add' : 'replace',
        batchAmount,
        batchPieces
      );
      setFeedback(
        `Notes & coins saved together. Grand total: AED ${formatNumber(projectedGrandTotal)}.`
      );
      setDraft((prev) => {
        let next = { ...prev };
        if (notesMode === 'add') next = zeroSection(next, NOTE_DEFS);
        if (coinsMode === 'add') next = zeroSection(next, COIN_DEFS);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save denomination.');
    } finally {
      setSavingScope(null);
    }
  };

  const handleClearSection = (section: 'notes' | 'coins') => {
    const defs = section === 'notes' ? NOTE_DEFS : COIN_DEFS;
    setDraft((prev) => zeroSection(prev, defs));
    setFeedback(null);
    setError(null);
  };

  const renderSectionCard = (
    section: 'notes' | 'coins',
    title: string,
    Icon: React.FC<{ className?: string }>,
    defs: typeof AED_DENOMINATIONS,
    mode: DenomSaveMode,
    savedSectionTotal: number,
    savedSectionPieces: number,
    entryTotal: number,
    entryPieces: number,
    projectedTotal: number,
    hasDraft: boolean,
    onSave: () => void
  ) => {
    const isSaving = savingScope === section || savingScope === 'all';
    const buttonLabel = isSaving
      ? 'Saving...'
      : mode === 'add'
        ? section === 'notes'
          ? 'Add & Save Notes'
          : 'Add & Save Coins'
        : section === 'notes'
          ? 'Save Notes'
          : 'Save Coins';

    return (
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#1B2A4A]/10 dark:bg-slate-800 flex items-center justify-center text-[#1B2A4A] dark:text-slate-200">
              <Icon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Saved: {savedSectionPieces.toLocaleString('en-US')} pcs · AED{' '}
                {formatNumber(savedSectionTotal)}
              </p>
            </div>
          </div>

          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900"
            role="group"
            aria-label={`${title} save mode`}
          >
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={() => switchMode(section, 'add')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                mode === 'add'
                  ? 'bg-[#1B2A4A] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Add (+)
            </button>
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={() => switchMode(section, 'replace')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                mode === 'replace'
                  ? 'bg-[#1B2A4A] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Replace
            </button>
          </div>
        </div>

        <div className="overflow-x-auto flex-1">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#1B2A4A] text-white text-[11px] font-semibold">
                <th className="py-2.5 px-4">Denomination</th>
                <th className="py-2.5 px-3 text-right">Saved</th>
                <th className="py-2.5 px-3 text-right w-28">
                  {mode === 'add' ? 'Add Qty' : 'New Qty'}
                </th>
                <th className="py-2.5 px-4 text-right">Total (AED)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {defs.map((def) => {
                const savedQty = savedCounts[def.key] || 0;
                const entryQty = draft[def.key] || 0;
                const nextQty = mode === 'add' ? savedQty + entryQty : entryQty;
                const rowTotal = Math.round(nextQty * def.value * 100) / 100;
                return (
                  <tr key={def.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {def.label}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {savedQty.toLocaleString('en-US')}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        disabled={!isDayOpen || isSaving}
                        value={entryQty === 0 ? '' : entryQty}
                        onChange={(e) => handleCountChange(def.key, e.target.value)}
                        placeholder="0"
                        aria-label={`${def.label} ${mode === 'add' ? 'add quantity' : 'quantity'}`}
                        className="w-24 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-sm font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
                      />
                    </td>
                    <td className="py-2 px-4 text-right font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatNumber(rowTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-4 bg-slate-50/80 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              {mode === 'add'
                ? entryPieces > 0
                  ? `Adding ${entryPieces.toLocaleString('en-US')} pcs (+AED ${formatNumber(entryTotal)})`
                  : 'Enter a batch to add onto saved count'
                : `${entryPieces.toLocaleString('en-US')} pcs entered`}
            </span>
            <span className="font-mono text-sm font-bold tabular-nums text-[#15803D] dark:text-emerald-400">
              AED {formatNumber(projectedTotal)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!isDayOpen || isSaving || (mode === 'add' && !hasDraft)}
              onClick={onSave}
              className="fb-btn-add inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-[#1B2A4A] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              {mode === 'add' ? <Plus className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
              {buttonLabel}
            </button>
            <button
              type="button"
              disabled={!isDayOpen || isSaving}
              onClick={() => handleClearSection(section)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>
      </section>
    );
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
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Banknotes Saved</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            AED {formatNumber(savedNotesTotal)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
            {savedNotesPieces.toLocaleString('en-US')} notes counted
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Coins Saved</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            AED {formatNumber(savedCoinsTotal)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
            {savedCoinsPieces.toLocaleString('en-US')} coins counted
          </p>
        </div>
      </section>

      {error && (
        <p className="text-xs font-medium text-[#B91C1C] dark:text-red-400">{error}</p>
      )}
      {feedback && (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] dark:text-emerald-400">
          <Check className="h-3.5 w-3.5 shrink-0" /> {feedback}
        </p>
      )}

      {/* Separate Notes & Coins Multi-Save Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {renderSectionCard(
          'notes',
          'Banknotes (AED)',
          Banknote,
          NOTE_DEFS,
          notesMode,
          savedNotesTotal,
          savedNotesPieces,
          notesEntryTotal,
          notesEntryPieces,
          projectedNotesTotal,
          hasNoteDraft,
          handleSaveNotes
        )}
        {renderSectionCard(
          'coins',
          'Coins (AED)',
          Coins,
          COIN_DEFS,
          coinsMode,
          savedCoinsTotal,
          savedCoinsPieces,
          coinsEntryTotal,
          coinsEntryPieces,
          projectedCoinsTotal,
          hasCoinDraft,
          handleSaveCoins
        )}
      </div>

      {/* Combined Save Bar + Closing Note */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex-1">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
            Closing Note (Optional)
          </label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.DENOM_NOTE_MAX}
            disabled={!isDayOpen}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g., Drawer verified before closing"
            className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-50"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-right">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Preview Grand Total</p>
            <p className="font-mono text-base font-bold tabular-nums text-[#15803D] dark:text-emerald-400">
              AED {formatNumber(projectedGrandTotal)}
            </p>
          </div>
          <button
            type="button"
            disabled={!isDayOpen || savingScope !== null}
            onClick={handleSaveAll}
            className="fb-btn-add inline-flex items-center justify-center gap-1.5 min-h-[40px] px-5 rounded-lg bg-[#15803D] hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <Layers className="h-4 w-4" />
            {savingScope === 'all' ? 'Saving...' : 'Save Notes & Coins'}
          </button>
        </div>
      </section>

      {/* Session Multi-Save Batch Log */}
      {history.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="font-display text-xs font-semibold text-slate-800 dark:text-slate-200">
              Saved Batches ({selectedDate})
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.map((item) => (
              <div
                key={item.id}
                className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-slate-500 dark:text-slate-400">{item.time}</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200 capitalize">
                    {item.scope === 'all' ? 'Notes & Coins' : item.scope}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {item.mode === 'add' ? 'Added batch' : 'Replaced count'} ·{' '}
                    {item.pieces.toLocaleString('en-US')} pcs
                  </span>
                </div>
                <span className="font-mono font-semibold tabular-nums text-[#15803D] dark:text-emerald-400">
                  {item.mode === 'add' ? '+' : ''}AED {formatNumber(item.amount)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
