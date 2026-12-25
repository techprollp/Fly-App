import React, { useMemo, useRef, useState } from 'react';
import { Check, FileDown, FileSpreadsheet, FileText, Upload } from 'lucide-react';
import type {
  BillEntry,
  CoinEntry,
  CurrencyCode,
  DenominationEntry,
  NoteTaskEntry,
} from '../types/flybook';
import { formatDateHuman, formatMoney, getCurrentTimeHM } from '../lib/dateUtils';
import {
  exportBillsPdf,
  exportCoinsPdf,
  exportDenominationPdf,
  exportFullDailyPdf,
  exportNotesPdf,
} from '../lib/pdfExport';
import {
  exportBillsExcel,
  exportCoinsExcel,
  exportDenominationExcel,
  exportNotesExcel,
} from '../lib/excelExport';
import {
  buildMarkdownReport,
  downloadTextFile,
  parseMarkdownContent,
  type ParsedMarkdownImport,
} from '../lib/markdownIO';
import { createBill, createCoin, createNoteTask } from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';

interface Props {
  uid: string;
  accountName: string;
  selectedDate: string;
  isDayOpen: boolean;
  currency: CurrencyCode;
  dualDbEnabled: boolean;
  bills: BillEntry[];
  coins: CoinEntry[];
  notes: NoteTaskEntry[];
  denominations: DenominationEntry[];
  onOpenDayPage: () => void;
}

export const ReportsView: React.FC<Props> = ({
  uid,
  accountName,
  selectedDate,
  isDayOpen,
  currency,
  dualDbEnabled,
  bills,
  coins,
  notes,
  denominations,
  onOpenDayPage,
}) => {
  const [rangeMode, setRangeMode] = useState<'single' | 'range'>('single');
  const [fromDate, setFromDate] = useState(selectedDate);
  const [toDate, setToDate] = useState(selectedDate);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ name: string; size: number }>>([]);
  const [parsedImport, setParsedImport] = useState<ParsedMarkdownImport | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const activeStart = rangeMode === 'single' ? selectedDate : fromDate <= toDate ? fromDate : toDate;
  const activeEnd = rangeMode === 'single' ? selectedDate : toDate >= fromDate ? toDate : fromDate;

  const periodLabel =
    rangeMode === 'single'
      ? formatDateHuman(selectedDate)
      : `${formatDateHuman(activeStart)} — ${formatDateHuman(activeEnd)}`;
  const periodSlug = rangeMode === 'single' ? selectedDate : `${activeStart}_to_${activeEnd}`;

  const scopedBills = useMemo(
    () =>
      bills
        .filter((b) => b.date >= activeStart && b.date <= activeEnd)
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)),
    [bills, activeStart, activeEnd]
  );

  const scopedCoins = useMemo(
    () =>
      coins
        .filter((c) => c.date >= activeStart && c.date <= activeEnd)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [coins, activeStart, activeEnd]
  );

  const scopedNotes = useMemo(
    () =>
      notes
        .filter((n) => n.date >= activeStart && n.date <= activeEnd)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [notes, activeStart, activeEnd]
  );

  const selectedDenom = useMemo(
    () => denominations.find((d) => d.date === selectedDate) ?? null,
    [denominations, selectedDate]
  );

  const totalDebit = scopedBills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = scopedBills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const totalCoinsVal = scopedCoins.reduce((s, c) => s + c.totalAmount, 0);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 2);
    if (files.length === 0) return;

    setImportError(null);
    setImportMessage(null);
    setUploadedFiles(files.map((f) => ({ name: f.name, size: f.size })));

    const merged: ParsedMarkdownImport = { bills: [], tasks: [], coins: [] };
    for (const file of files) {
      const text = await file.text();
      const parsed = parseMarkdownContent(text, getCurrentTimeHM());
      merged.bills.push(...parsed.bills);
      merged.tasks.push(...parsed.tasks);
      merged.coins.push(...parsed.coins);
    }
    setParsedImport(merged);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCommitImport = async () => {
    if (!parsedImport || !isDayOpen) return;
    setImporting(true);
    setImportError(null);
    setImportMessage(null);
    try {
      let count = 0;
      for (const b of parsedImport.bills) {
        await createBill(uid, { date: selectedDate, ...b }, dualDbEnabled);
        count++;
      }
      for (const t of parsedImport.tasks) {
        await createNoteTask(uid, { date: selectedDate, ...t }, dualDbEnabled);
        count++;
      }
      for (const c of parsedImport.coins) {
        await createCoin(uid, { date: selectedDate, ...c }, dualDbEnabled);
        count++;
      }
      setImportMessage(`Imported ${count} entries into ${formatDateHuman(selectedDate)}.`);
      setParsedImport(null);
      setUploadedFiles([]);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleExportMarkdown = () => {
    const md = buildMarkdownReport(
      selectedDate,
      scopedBills,
      scopedCoins,
      scopedNotes,
      selectedDenom,
      currency
    );
    downloadTextFile(`FlyBook_Daily_Report_${periodSlug}.md`, md);
  };

  return (
    <div className="space-y-6">
      {/* Period Selector */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Daily Report &amp; Exports
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{periodLabel}</p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setRangeMode('single')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                rangeMode === 'single'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Single Day
            </button>
            <button
              type="button"
              onClick={() => setRangeMode('range')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                rangeMode === 'range'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Date Range
            </button>
          </div>
        </div>

        {rangeMode === 'range' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 max-w-md">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                From Date
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                To Date
              </label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-slate-100 dark:border-slate-800 pt-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Bills Debit</p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-[#B91C1C] dark:text-red-400 tabular-nums">
              {formatMoney(totalDebit, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Bills Credit</p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
              {formatMoney(totalCredit, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Coins Value</p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
              {formatMoney(totalCoinsVal, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Tasks &amp; Notes</p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
              {scopedNotes.length}
            </p>
          </div>
        </div>
      </section>

      {/* Complete Summary + Individual PDF & Excel Downloads */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Export Reports (PDF, Excel &amp; Markdown)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Header: Daily Report · Navy table headers · Red debit &amp; green credit formatting
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportFullDailyPdf(
                  selectedDate,
                  scopedBills,
                  scopedCoins,
                  scopedNotes,
                  selectedDenom,
                  accountName,
                  currency
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] text-white text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              Complete Daily PDF
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              Export .MD
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {[
            {
              title: 'Daily Bills Report',
              meta: `${scopedBills.length} entries · Debit & Credit`,
              onPdf: () => exportBillsPdf(scopedBills, periodLabel, periodSlug, accountName, currency),
              onExcel: () => exportBillsExcel(scopedBills, periodLabel, periodSlug, currency),
            },
            {
              title: 'Daily Coins Report',
              meta: `${scopedCoins.length} entries · Per member breakdown`,
              onPdf: () => exportCoinsPdf(scopedCoins, periodLabel, periodSlug, accountName, currency),
              onExcel: () => exportCoinsExcel(scopedCoins, periodLabel, periodSlug, currency),
            },
            {
              title: 'Daily Notes & Tasks Report',
              meta: `${scopedNotes.length} items · Tasks & notes status`,
              onPdf: () => exportNotesPdf(scopedNotes, periodLabel, periodSlug, accountName, currency),
              onExcel: () => exportNotesExcel(scopedNotes, periodLabel, periodSlug),
            },
            {
              title: 'Cash Denomination Report',
              meta: `AED count for ${selectedDate} · Total AED ${(selectedDenom?.totalAmount ?? 0).toFixed(2)}`,
              onPdf: () => exportDenominationPdf(selectedDenom, selectedDate, accountName, currency),
              onExcel: () => exportDenominationExcel(selectedDenom, selectedDate),
            },
          ].map((row) => (
            <div
              key={row.title}
              className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{row.title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{row.meta}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={row.onPdf}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={row.onExcel}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 text-xs font-medium text-[#15803D] dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel (.xls)
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Markdown (.md) File Upload & Import */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Import from Markdown (.md) Files
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Upload up to 2 .md or .txt files containing tasks (- [ ] / - [x]), debit/credit lines, or Markdown tables.
            </p>
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#1B2A4A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Select .MD Files
            </button>
          </div>
        </div>

        {!isDayOpen && parsedImport && (
          <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />
        )}

        {uploadedFiles.length > 0 && parsedImport && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Selected: {uploadedFiles.map((f) => `${f.name} (${(f.size / 1024).toFixed(1)} KB)`).join(' · ')}
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Bills detected: </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {parsedImport.bills.length}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Tasks / Notes: </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {parsedImport.tasks.length}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Coins entries: </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {parsedImport.coins.length}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={
                  !isDayOpen ||
                  importing ||
                  parsedImport.bills.length + parsedImport.tasks.length + parsedImport.coins.length === 0
                }
                onClick={handleCommitImport}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
              >
                {importing ? 'Importing...' : `Import into ${selectedDate}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setParsedImport(null);
                  setUploadedFiles([]);
                }}
                className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:underline"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {importError && <p className="text-xs text-[#B91C1C] dark:text-red-400">{importError}</p>}
        {importMessage && (
          <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" /> {importMessage}
          </p>
        )}
      </section>
    </div>
  );
};
