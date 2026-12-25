import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AED_DENOMINATIONS,
  type BillEntry,
  type CoinEntry,
  type CurrencyCode,
  type DenominationEntry,
  type NcndSettlementEntry,
  type NoteTaskEntry,
} from '../types/flybook';
import { formatDateHuman, formatNumber } from './dateUtils';

const NAVY: [number, number, number] = [27, 42, 74];
const NAVY_LIGHT: [number, number, number] = [241, 245, 249];
const RED: [number, number, number] = [185, 28, 28];
const GREEN: [number, number, number] = [21, 128, 61];
const SLATE_TEXT: [number, number, number] = [71, 85, 105];
const BORDER_COLOR: [number, number, number] = [203, 213, 225];

interface ReportMeta {
  subtitle: string;
  periodLabel: string;
  accountName: string;
  currency: CurrencyCode;
}

function drawHeader(doc: jsPDF, meta: ReportMeta): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Top navy header band
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Daily Report', 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(226, 232, 240);
  doc.text(`${meta.subtitle}  ·  FlyBook`, 14, 21);

  doc.setFontSize(9);
  doc.text(`Currency: ${meta.currency}`, pageWidth - 14, 13, { align: 'right' });
  doc.text(`Account: ${meta.accountName}`, pageWidth - 14, 21, { align: 'right' });

  // Period box
  const boxY = 34;
  doc.setFillColor(...NAVY_LIGHT);
  doc.setDrawColor(...BORDER_COLOR);
  doc.roundedRect(14, boxY, pageWidth - 28, 15, 2, 2, 'FD');

  doc.setTextColor(...NAVY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('REPORT PERIOD', 18, boxY + 5.5);
  doc.text('GENERATED', pageWidth - 18, boxY + 5.5, { align: 'right' });

  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(meta.periodLabel, 18, boxY + 11.2);
  doc.text(new Date().toLocaleString(), pageWidth - 18, boxY + 11.2, { align: 'right' });

  return boxY + 21;
}

function drawSummaryRow(
  doc: jsPDF,
  startY: number,
  cards: Array<{ label: string; value: string; color?: [number, number, number] }>
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const totalW = pageWidth - 28;
  const gap = 4;
  const cardW = (totalW - gap * (cards.length - 1)) / cards.length;

  cards.forEach((c, idx) => {
    const x = 14 + idx * (cardW + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER_COLOR);
    doc.roundedRect(x, startY, cardW, 16, 1.5, 1.5, 'FD');

    doc.setTextColor(...SLATE_TEXT);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(c.label.toUpperCase(), x + 4, startY + 5.5);

    doc.setTextColor(...(c.color ?? NAVY));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(c.value, x + 4, startY + 12);
  });

  return startY + 22;
}

function addFooters(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_COLOR);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_TEXT);
    doc.setFont('helvetica', 'normal');
    doc.text('FlyBook Daily Report', 14, pageHeight - 7);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 7, { align: 'right' });
  }
}

function safeFilename(prefix: string, periodSlug: string): string {
  return `FlyBook_${prefix}_${periodSlug.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
}

export function exportBillsPdf(
  bills: BillEntry[],
  periodLabel: string,
  periodSlug: string,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalDebit = bills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = bills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const net = totalCredit - totalDebit;

  let y = drawHeader(doc, {
    subtitle: 'Bills Report (Debit & Credit)',
    periodLabel,
    accountName,
    currency,
  });

  y = drawSummaryRow(doc, y, [
    { label: 'Total Debit', value: `${currency} ${formatNumber(totalDebit)}`, color: RED },
    { label: 'Total Credit', value: `${currency} ${formatNumber(totalCredit)}`, color: GREEN },
    {
      label: 'Net Balance',
      value: `${currency} ${formatNumber(net)}`,
      color: net >= 0 ? GREEN : RED,
    },
    { label: 'Entries', value: String(bills.length) },
  ]);

  const rows = bills.map((b) => [
    b.date,
    b.time,
    b.title,
    b.category || '—',
    b.reference || '—',
    b.type === 'debit' ? formatNumber(b.amount) : '',
    b.type === 'credit' ? formatNumber(b.amount) : '',
  ]);

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Time', 'Particulars', 'Category', 'Ref', `Debit (${currency})`, `Credit (${currency})`]],
    body: rows.length > 0 ? rows : [['—', '—', 'No bill entries for this period.', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [30, 41, 59],
    },
    columnStyles: {
      0: { cellWidth: 20 },
      1: { cellWidth: 13 },
      3: { cellWidth: 22 },
      4: { cellWidth: 20 },
      5: { halign: 'right', cellWidth: 24, textColor: RED, fontStyle: 'bold' },
      6: { halign: 'right', cellWidth: 24, textColor: GREEN, fontStyle: 'bold' },
    },
    foot: [
      [
        '',
        '',
        'Totals',
        '',
        '',
        formatNumber(totalDebit),
        formatNumber(totalCredit),
      ],
    ],
    footStyles: {
      fillColor: NAVY_LIGHT,
      textColor: NAVY,
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'right',
    },
  });

  addFooters(doc);
  doc.save(safeFilename('Bills_Report', periodSlug));
}

export function exportCoinsPdf(
  coins: CoinEntry[],
  periodLabel: string,
  periodSlug: string,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalCoins = coins.reduce((s, c) => s + c.coins, 0);
  const totalValue = coins.reduce((s, c) => s + c.totalAmount, 0);
  const uniqueMembers = new Set(coins.map((c) => c.memberName.toLowerCase())).size;

  let y = drawHeader(doc, {
    subtitle: 'Coins Report (Per Member)',
    periodLabel,
    accountName,
    currency,
  });

  y = drawSummaryRow(doc, y, [
    { label: 'Total Coins', value: totalCoins.toLocaleString('en-US') },
    { label: 'Total Value', value: `${currency} ${formatNumber(totalValue)}`, color: GREEN },
    { label: 'Members', value: String(uniqueMembers) },
    { label: 'Entries', value: String(coins.length) },
  ]);

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Member', 'Coins', 'Unit Value', `Total (${currency})`, 'Note']],
    body:
      coins.length > 0
        ? coins.map((c) => [
            c.date,
            c.memberName,
            c.coins.toLocaleString('en-US'),
            formatNumber(c.valuePerCoin),
            formatNumber(c.totalAmount),
            c.note || '—',
          ])
        : [['—', 'No coin entries for this period.', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold', textColor: NAVY },
    },
  });

  addFooters(doc);
  doc.save(safeFilename('Coins_Report', periodSlug));
}

export function exportNotesPdf(
  notes: NoteTaskEntry[],
  periodLabel: string,
  periodSlug: string,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const tasks = notes.filter((n) => n.isTask);
  const doneCount = tasks.filter((n) => n.completed).length;

  let y = drawHeader(doc, {
    subtitle: 'Notes & Daily Tasks Report',
    periodLabel,
    accountName,
    currency,
  });

  y = drawSummaryRow(doc, y, [
    { label: 'Total Records', value: String(notes.length) },
    { label: 'Tasks', value: String(tasks.length) },
    { label: 'Completed', value: String(doneCount), color: GREEN },
    { label: 'Pending', value: String(tasks.length - doneCount), color: tasks.length - doneCount > 0 ? RED : GREEN },
  ]);

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Type', 'Title', 'Status', 'Priority', 'Details']],
    body:
      notes.length > 0
        ? notes.map((n) => [
            n.date,
            n.isTask ? 'Task' : 'Note',
            n.title,
            n.isTask ? (n.completed ? 'Done' : 'Pending') : 'Saved',
            n.priority.charAt(0).toUpperCase() + n.priority.slice(1),
            n.content || '—',
          ])
        : [['—', '—', 'No notes or tasks for this period.', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 21 },
      1: { cellWidth: 14 },
      3: { cellWidth: 18 },
      4: { cellWidth: 17 },
    },
  });

  addFooters(doc);
  doc.save(safeFilename('Notes_Tasks_Report', periodSlug));
}

export function exportDenominationPdf(
  denom: DenominationEntry | null,
  dateKey: string,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalNotes = denom
    ? AED_DENOMINATIONS.filter((d) => d.kind === 'note').reduce((s, d) => s + (denom.counts[d.key] || 0), 0)
    : 0;
  const totalCoins = denom
    ? AED_DENOMINATIONS.filter((d) => d.kind === 'coin').reduce((s, d) => s + (denom.counts[d.key] || 0), 0)
    : 0;
  const grandTotal = denom ? denom.totalAmount : 0;

  let y = drawHeader(doc, {
    subtitle: 'Cash Denomination Report (AED)',
    periodLabel: formatDateHuman(dateKey),
    accountName,
    currency: 'AED',
  });

  y = drawSummaryRow(doc, y, [
    { label: 'Total Notes', value: String(totalNotes) },
    { label: 'Total Coins', value: String(totalCoins) },
    { label: 'Grand Total', value: `AED ${formatNumber(grandTotal)}`, color: GREEN },
  ]);

  const rows = AED_DENOMINATIONS.map((def) => {
    const count = denom?.counts[def.key] ?? 0;
    const subtotal = Math.round(count * def.value * 100) / 100;
    return [def.label, def.kind === 'note' ? 'Note' : 'Coin', String(count), formatNumber(subtotal)];
  });

  autoTable(doc, {
    startY: y,
    head: [['Denomination', 'Type', 'Count', 'Subtotal (AED)']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [30, 41, 59] },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
    foot: [['', '', 'Total Cash', `AED ${formatNumber(grandTotal)}`]],
    footStyles: {
      fillColor: NAVY_LIGHT,
      textColor: NAVY,
      fontStyle: 'bold',
      fontSize: 9.5,
      halign: 'right',
    },
  });

  if (denom?.note) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 90;
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_TEXT);
    doc.text(`Note: ${denom.note}`, 14, finalY + 10);
  }

  addFooters(doc);
  doc.save(safeFilename('Denomination_Report', dateKey));
}

export function exportFullDailyPdf(
  dateKey: string,
  bills: BillEntry[],
  coins: CoinEntry[],
  notes: NoteTaskEntry[],
  denom: DenominationEntry | null,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalDebit = bills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = bills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const totalCoinsVal = coins.reduce((s, c) => s + c.totalAmount, 0);
  const cashTotal = denom?.totalAmount ?? 0;

  let y = drawHeader(doc, {
    subtitle: 'Complete Daily Summary',
    periodLabel: formatDateHuman(dateKey),
    accountName,
    currency,
  });

  y = drawSummaryRow(doc, y, [
    { label: 'Bills Debit', value: `${currency} ${formatNumber(totalDebit)}`, color: RED },
    { label: 'Bills Credit', value: `${currency} ${formatNumber(totalCredit)}`, color: GREEN },
    { label: 'Coins Total', value: `${currency} ${formatNumber(totalCoinsVal)}` },
    { label: 'Cash Count', value: `AED ${formatNumber(cashTotal)}` },
  ]);

  // Bills table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text('1. Daily Bills', 14, y + 3);
  autoTable(doc, {
    startY: y + 6,
    head: [['Time', 'Particulars', 'Category', `Debit (${currency})`, `Credit (${currency})`]],
    body:
      bills.length > 0
        ? bills.map((b) => [
            b.time,
            b.title,
            b.category || '—',
            b.type === 'debit' ? formatNumber(b.amount) : '',
            b.type === 'credit' ? formatNumber(b.amount) : '',
          ])
        : [['—', 'No bills recorded.', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    columnStyles: {
      3: { halign: 'right', textColor: RED, fontStyle: 'bold' },
      4: { halign: 'right', textColor: GREEN, fontStyle: 'bold' },
    },
  });

  let nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30) + 10;

  // Coins table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text('2. Daily Coins', 14, nextY);
  autoTable(doc, {
    startY: nextY + 3,
    head: [['Member', 'Coins', 'Unit Value', `Total (${currency})`, 'Note']],
    body:
      coins.length > 0
        ? coins.map((c) => [c.memberName, String(c.coins), formatNumber(c.valuePerCoin), formatNumber(c.totalAmount), c.note || '—'])
        : [['No coins recorded.', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
  });

  nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 30) + 10;

  // Notes & Tasks
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text('3. Daily Notes & Tasks', 14, nextY);
  autoTable(doc, {
    startY: nextY + 3,
    head: [['Type', 'Title', 'Status', 'Priority', 'Details']],
    body:
      notes.length > 0
        ? notes.map((n) => [
            n.isTask ? 'Task' : 'Note',
            n.title,
            n.isTask ? (n.completed ? 'Done' : 'Pending') : 'Saved',
            n.priority,
            n.content || '—',
          ])
        : [['—', 'No notes or tasks recorded.', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
  });

  addFooters(doc);
  doc.save(safeFilename('Daily_Summary', dateKey));
}

export function exportNcndPdf(
  items: Array<{ bill: BillEntry; settlement: NcndSettlementEntry | null }>,
  periodLabel: string,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalBills = items.reduce((s, x) => s + x.bill.amount, 0);
  const totalReceived = items.reduce((s, x) => s + (x.settlement?.cashReceived ?? 0), 0);
  const totalPending = items.reduce(
    (s, x) => s + Math.max(0, x.bill.amount - (x.settlement?.cashReceived ?? 0)),
    0
  );

  let y = drawHeader(doc, {
    subtitle: 'Fly NCND Report (Cash Received & Pending)',
    periodLabel,
    accountName,
    currency,
  });

  y = drawSummaryRow(doc, y, [
    { label: 'Total NCND', value: `${currency} ${formatNumber(totalBills)}` },
    { label: 'Cash Received', value: `${currency} ${formatNumber(totalReceived)}`, color: GREEN },
    { label: 'Pending Balance', value: `${currency} ${formatNumber(totalPending)}`, color: totalPending > 0 ? RED : GREEN },
    { label: 'Bills', value: String(items.length) },
  ]);

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Particulars', 'Bill Amt', 'Cash Received', 'Pending', 'Status']],
    body:
      items.length > 0
        ? items.map(({ bill, settlement }) => {
            const recv = settlement?.cashReceived ?? 0;
            const pend = Math.max(0, bill.amount - recv);
            const status = pend <= 0 ? 'Received' : recv > 0 ? 'Partial' : 'Pending';
            return [
              bill.date,
              bill.title,
              formatNumber(bill.amount),
              formatNumber(recv),
              formatNumber(pend),
              status,
            ];
          })
        : [['—', 'No Fly NCND bills found.', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right', textColor: GREEN, fontStyle: 'bold' },
      4: { halign: 'right', textColor: RED, fontStyle: 'bold' },
      5: { halign: 'center' },
    },
  });

  addFooters(doc);
  doc.save(safeFilename('Fly_NCND_Report', periodLabel));
}

export function exportAbove10kPdf(
  bills: BillEntry[],
  thresholdLabel: string,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalDebit = bills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = bills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const net = totalCredit - totalDebit;

  let y = drawHeader(doc, {
    subtitle: `High-Value Bills (${thresholdLabel})`,
    periodLabel: `All recorded dates (${thresholdLabel})`,
    accountName,
    currency,
  });

  y = drawSummaryRow(doc, y, [
    { label: 'Debit', value: `${currency} ${formatNumber(totalDebit)}`, color: RED },
    { label: 'Credit', value: `${currency} ${formatNumber(totalCredit)}`, color: GREEN },
    { label: 'Net', value: `${currency} ${formatNumber(net)}`, color: net >= 0 ? GREEN : RED },
    { label: 'Entries', value: String(bills.length) },
  ]);

  autoTable(doc, {
    startY: y,
    head: [['Date', 'Time', 'Particulars', 'Category', `Debit (${currency})`, `Credit (${currency})`]],
    body:
      bills.length > 0
        ? bills.map((b) => [
            b.date,
            b.time,
            b.title,
            b.category || '—',
            b.type === 'debit' ? formatNumber(b.amount) : '',
            b.type === 'credit' ? formatNumber(b.amount) : '',
          ])
        : [['—', '—', 'No bills above threshold.', '—', '—', '—']],
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: {
      4: { halign: 'right', textColor: RED, fontStyle: 'bold' },
      5: { halign: 'right', textColor: GREEN, fontStyle: 'bold' },
    },
  });

  addFooters(doc);
  doc.save(safeFilename('Above_10k_Report', new Date().toISOString().slice(0, 10)));
}
