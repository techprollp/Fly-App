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

// Restrained print-friendly palette matching the attached simple PDF sample
const TEXT_DARK: [number, number, number] = [24, 24, 24];
const TEXT_MUTED: [number, number, number] = [95, 95, 95];
const HEAD_BG: [number, number, number] = [240, 240, 240];
const BORDER_DARK: [number, number, number] = [90, 90, 90];
const BORDER_LIGHT: [number, number, number] = [195, 195, 195];
const DEBIT_RED: [number, number, number] = [192, 32, 32];
const CREDIT_GREEN: [number, number, number] = [21, 128, 61];
const HIGHLIGHT_YELLOW: [number, number, number] = [255, 228, 107];
const WHITE: [number, number, number] = [255, 255, 255];

const MARGIN_X = 12;
const TOP_FIRST_PAGE = 12;
const TOP_CONT_PAGE = 16;
const BOTTOM_MARGIN = 16;

type AutoTableDoc = jsPDF & { lastAutoTable?: { finalY: number } };

function getLastTableY(doc: jsPDF, fallback: number): number {
  return (doc as AutoTableDoc).lastAutoTable?.finalY ?? fallback;
}

function formatDateDMY(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || '');
  if (!m) return isoDate || '-';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function formatGeneratedTimestamp(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function safeFilename(prefix: string, periodSlug: string): string {
  return `FlyBook_${prefix}_${periodSlug.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
}

function ensureSpace(doc: jsPDF, currentY: number, neededHeight: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededHeight > pageHeight - BOTTOM_MARGIN) {
    doc.addPage();
    return TOP_CONT_PAGE;
  }
  return currentY;
}

function drawSimpleHeader(doc: jsPDF, periodLine: string, balanceLine: string): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = TOP_FIRST_PAGE;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text(periodLine, MARGIN_X, y + 3);

  y += 7.5;
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(balanceLine, MARGIN_X, y + 1);

  y += 4.5;
  doc.setDrawColor(...BORDER_DARK);
  doc.setLineWidth(0.35);
  doc.line(MARGIN_X, y, pageWidth - MARGIN_X, y);

  return y + 7;
}

interface TotalCell {
  label: string;
  value: string;
  highlight?: boolean;
}

function drawKeyTotals(doc: jsPDF, startY: number, cells: TotalCell[]): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const totalW = pageWidth - MARGIN_X * 2;
  const cellW = totalW / Math.max(cells.length, 1);
  const rowH = 7.2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...TEXT_DARK);
  doc.text('Key Totals', MARGIN_X, startY + 2);

  const boxY = startY + 4.5;
  doc.setLineWidth(0.2);
  doc.setDrawColor(...BORDER_DARK);

  cells.forEach((cell, idx) => {
    const x = MARGIN_X + idx * cellW;
    if (cell.highlight) {
      doc.setFillColor(...HIGHLIGHT_YELLOW);
      doc.rect(x, boxY, cellW, rowH, 'FD');
    } else {
      doc.setFillColor(...WHITE);
      doc.rect(x, boxY, cellW, rowH, 'FD');
    }

    if (cell.label || cell.value) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...TEXT_DARK);
      const text = cell.label ? `${cell.label}  ${cell.value}` : cell.value;
      doc.text(text, x + 2.5, boxY + 4.8);
    }
  });

  return boxY + rowH + 6.5;
}

function drawGrandTotalBar(
  doc: jsPDF,
  startY: number,
  label: string,
  valueText: string,
  valueAlignX?: number
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const totalW = pageWidth - MARGIN_X * 2;
  const rowH = 7.2;
  const y = ensureSpace(doc, startY, rowH + 4);

  doc.setFillColor(...HIGHLIGHT_YELLOW);
  doc.setDrawColor(...BORDER_LIGHT);
  doc.setLineWidth(0.25);
  doc.rect(MARGIN_X, y, totalW, rowH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_DARK);
  doc.text(label, MARGIN_X + 2.5, y + 4.8);
  doc.text(valueText, valueAlignX ?? pageWidth - MARGIN_X - 2.5, y + 4.8, {
    align: 'right',
  });

  return y + rowH + 5;
}

function drawSectionHeading(
  doc: jsPDF,
  y: number,
  leftTitle: string,
  rightMeta?: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_DARK);
  doc.text(leftTitle, MARGIN_X, y);

  if (rightMeta) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...TEXT_DARK);
    doc.text(rightMeta, pageWidth - MARGIN_X, y, { align: 'right' });
  }
  return y + 2.2;
}

function drawSubtotalRow(
  doc: jsPDF,
  y: number,
  label: string,
  amountText: string,
  amountRightX: number,
  extraRight?: { text: string; x: number }
): number {
  const rowY = ensureSpace(doc, y, 7);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...TEXT_DARK);
  doc.text(label, MARGIN_X + 2.5, rowY + 4.2);
  doc.text(amountText, amountRightX, rowY + 4.2, { align: 'right' });
  if (extraRight) {
    doc.text(extraRight.text, extraRight.x, rowY + 4.2, { align: 'right' });
  }
  return rowY + 8.2;
}

function addSimpleFooters(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  const generated = formatGeneratedTimestamp();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    if (i > 1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...TEXT_MUTED);
      doc.text('(continued)', MARGIN_X, 9.5);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(`Generated ${generated}  |  Page ${i} of ${pageCount}`, MARGIN_X, pageHeight - 8);
  }
}

const baseTableOptions = {
  theme: 'grid' as const,
  margin: { left: MARGIN_X, right: MARGIN_X, top: TOP_CONT_PAGE, bottom: BOTTOM_MARGIN },
  headStyles: {
    fillColor: HEAD_BG,
    textColor: TEXT_DARK,
    fontStyle: 'bold' as const,
    fontSize: 7.5,
    lineColor: BORDER_LIGHT,
    lineWidth: 0.2,
    cellPadding: 1.9,
  },
  bodyStyles: {
    fillColor: WHITE,
    textColor: TEXT_DARK,
    fontSize: 7.5,
    lineColor: BORDER_LIGHT,
    lineWidth: 0.2,
    cellPadding: 1.8,
  },
  alternateRowStyles: {
    fillColor: WHITE,
  },
};

function combineBillNote(bill: BillEntry): string {
  const ref = (bill.reference || '').trim();
  const note = (bill.note || '').trim();
  if (ref && note) return `${ref}\n${note}`;
  return ref || note || '-';
}

// Draws a crisp vector checkmark (or green rounded tick badge matching ✅) inside a table cell
function drawTickBadge(doc: jsPDF, x: number, y: number, w: number, h: number, filled: boolean): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (filled) {
    const size = 3.6;
    doc.setFillColor(...CREDIT_GREEN);
    doc.roundedRect(cx - size / 2, cy - size / 2, size, size, 0.7, 0.7, 'F');
    doc.setDrawColor(...WHITE);
    doc.setLineWidth(0.5);
    doc.setLineCap('round');
    doc.setLineJoin('round');
    doc.lines(
      [
        [0.85, 0.85],
        [1.55, -1.75],
      ],
      cx - 1.15,
      cy + 0.05
    );
  } else {
    doc.setDrawColor(...TEXT_DARK);
    doc.setLineWidth(0.4);
    doc.setLineCap('round');
    doc.setLineJoin('round');
    doc.lines(
      [
        [0.8, 0.8],
        [1.5, -1.65],
      ],
      cx - 1.1,
      cy + 0.1
    );
  }
  doc.setLineCap('butt');
  doc.setLineJoin('miter');
}

export function exportBillsPdf(
  bills: BillEntry[],
  periodLabel: string,
  periodSlug: string,
  accountName: string,
  currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentW = pageWidth - MARGIN_X * 2; // 186mm on A4

  const totalDebit = bills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = bills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const hasCredit = totalCredit > 0;
  const net = hasCredit ? totalCredit - totalDebit : totalDebit;

  let y = drawSimpleHeader(
    doc,
    `Period: ${periodLabel} - ${accountName}`,
    `Balance : ${currency} ${formatNumber(Math.abs(net))}`
  );

  y = drawKeyTotals(doc, y, [
    { label: 'Debit', value: `${currency} ${formatNumber(totalDebit)}` },
    hasCredit ? { label: 'Credit', value: `${currency} ${formatNumber(totalCredit)}` } : { label: '', value: '' },
    { label: 'Net', value: `${currency} ${formatNumber(net)}`, highlight: true },
  ]);

  if (bills.length === 0) {
    autoTable(doc, {
      ...baseTableOptions,
      startY: y,
      head: [['#', 'Date', 'Bill Name', 'Member', 'Debit', 'Notes']],
      body: [['-', '-', 'No bill entries for this period.', '-', '-', '-']],
    });
    addSimpleFooters(doc);
    doc.save(safeFilename('Bills_Report', periodSlug));
    return;
  }

  // Group bills by category so branches/categories render cleanly like the sample PDF
  const groups = new Map<string, BillEntry[]>();
  bills.forEach((b) => {
    const key = (b.category || '').trim() || 'General';
    const arr = groups.get(key) ?? [];
    arr.push(b);
    groups.set(key, arr);
  });
  const sortedGroups = Array.from(groups.entries()).sort(([a], [b]) => {
    if (a === 'General') return 1;
    if (b === 'General') return -1;
    return a.localeCompare(b);
  });

  // Fixed proportional widths summing to 186mm (with narrow tick column right of Notes)
  const tickColW = 8;
  const colWidths = hasCredit
    ? { idx: 8, date: 19, title: 40, cat: 28, debit: 21, credit: 21, notes: contentW - 137 - tickColW, tick: tickColW }
    : { idx: 8, date: 20, title: 44, cat: 32, debit: 23, credit: 0, notes: contentW - 127 - tickColW, tick: tickColW };

  const debitRightX =
    MARGIN_X + colWidths.idx + colWidths.date + colWidths.title + colWidths.cat + colWidths.debit - 2;
  const creditRightX = debitRightX + colWidths.credit;
  const tickColIdx = hasCredit ? 7 : 6;

  let rowNum = 1;
  sortedGroups.forEach(([groupName, groupBills]) => {
    const gDebit = groupBills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
    const gCredit = groupBills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
    const gNet = hasCredit ? gCredit - gDebit : gDebit;

    y = ensureSpace(doc, y, 22);
    const rightMeta = hasCredit
      ? `Debit ${formatNumber(gDebit)} | Credit ${formatNumber(gCredit)} | Net ${formatNumber(gNet)}`
      : `Debit ${formatNumber(gDebit)} | Net ${formatNumber(gNet)}`;

    const tableStartY = drawSectionHeading(doc, y, groupName, rightMeta);

    const head = hasCredit
      ? [['#', 'Date', 'Bill Name', 'Member', 'Debit', 'Credit', 'Notes', '']]
      : [['#', 'Date', 'Bill Name', 'Member', 'Debit', 'Notes', '']];

    const body = groupBills.map((b) => {
      const idxStr = String(rowNum++);
      const base = [
        idxStr,
        formatDateDMY(b.date),
        b.title,
        (b.memberName || '').trim() || (b.category || '').trim() || '-',
        b.type === 'debit' ? formatNumber(b.amount) : '',
      ];
      if (hasCredit) {
        base.push(b.type === 'credit' ? formatNumber(b.amount) : '');
      }
      base.push(combineBillNote(b));
      base.push('');
      return base;
    });

    autoTable(doc, {
      ...baseTableOptions,
      startY: tableStartY,
      head,
      body,
      columnStyles: hasCredit
        ? {
            0: { cellWidth: colWidths.idx },
            1: { cellWidth: colWidths.date },
            2: { cellWidth: colWidths.title },
            3: { cellWidth: colWidths.cat },
            4: { cellWidth: colWidths.debit, halign: 'right', textColor: DEBIT_RED, fontStyle: 'bold' },
            5: { cellWidth: colWidths.credit, halign: 'right', textColor: CREDIT_GREEN, fontStyle: 'bold' },
            6: { cellWidth: colWidths.notes },
            7: { cellWidth: colWidths.tick, halign: 'center' },
          }
        : {
            0: { cellWidth: colWidths.idx },
            1: { cellWidth: colWidths.date },
            2: { cellWidth: colWidths.title },
            3: { cellWidth: colWidths.cat },
            4: { cellWidth: colWidths.debit, halign: 'right', textColor: DEBIT_RED, fontStyle: 'bold' },
            5: { cellWidth: colWidths.notes },
            6: { cellWidth: colWidths.tick, halign: 'center' },
          },
      didDrawCell: (data) => {
        if (data.column.index !== tickColIdx) return;
        if (data.section === 'head') {
          drawTickBadge(doc, data.cell.x, data.cell.y, data.cell.width, data.cell.height, false);
        } else if (data.section === 'body') {
          const bill = groupBills[data.row.index];
          if (bill?.checked) {
            drawTickBadge(doc, data.cell.x, data.cell.y, data.cell.width, data.cell.height, true);
          }
        }
      },
    });

    y = getLastTableY(doc, tableStartY + 12);
    y = drawSubtotalRow(
      doc,
      y,
      `${groupName} subtotal`,
      formatNumber(gDebit),
      debitRightX,
      hasCredit ? { text: formatNumber(gCredit), x: creditRightX } : undefined
    );
  });

  drawGrandTotalBar(
    doc,
    y + 1,
    'GRAND TOTAL',
    hasCredit ? `${currency} ${formatNumber(net)}` : formatNumber(totalDebit),
    hasCredit ? undefined : debitRightX
  );

  addSimpleFooters(doc);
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

  let y = drawSimpleHeader(
    doc,
    `Period: ${periodLabel} - Coins Report (${accountName})`,
    `Total Value : ${currency} ${formatNumber(totalValue)}`
  );

  y = drawKeyTotals(doc, y, [
    { label: 'Coins', value: totalCoins.toLocaleString('en-US') },
    { label: 'Members', value: String(uniqueMembers) },
    { label: 'Total', value: `${currency} ${formatNumber(totalValue)}`, highlight: true },
  ]);

  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: [['#', 'Date', 'Member', 'Coins', 'Unit Value', `Total (${currency})`, 'Note']],
    body:
      coins.length > 0
        ? coins.map((c, idx) => [
            String(idx + 1),
            formatDateDMY(c.date),
            c.memberName,
            c.coins.toLocaleString('en-US'),
            formatNumber(c.valuePerCoin),
            formatNumber(c.totalAmount),
            c.note || '-',
          ])
        : [['-', '-', 'No coin entries for this period.', '-', '-', '-', '-']],
    columnStyles: {
      0: { cellWidth: 9 },
      1: { cellWidth: 22 },
      3: { halign: 'right', cellWidth: 20 },
      4: { halign: 'right', cellWidth: 22 },
      5: { halign: 'right', cellWidth: 28, fontStyle: 'bold' },
    },
  });

  drawGrandTotalBar(doc, getLastTableY(doc, y + 12) + 2, 'GRAND TOTAL', `${currency} ${formatNumber(totalValue)}`);

  addSimpleFooters(doc);
  doc.save(safeFilename('Coins_Report', periodSlug));
}

export function exportNotesPdf(
  notes: NoteTaskEntry[],
  periodLabel: string,
  periodSlug: string,
  accountName: string,
  _currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const tasks = notes.filter((n) => n.isTask);
  const doneCount = tasks.filter((n) => n.completed).length;

  let y = drawSimpleHeader(
    doc,
    `Period: ${periodLabel} - Notes & Tasks (${accountName})`,
    `Records : ${notes.length} (${doneCount}/${tasks.length} tasks done)`
  );

  y = drawKeyTotals(doc, y, [
    { label: 'Total', value: String(notes.length) },
    { label: 'Completed', value: String(doneCount) },
    { label: 'Pending', value: String(tasks.length - doneCount), highlight: true },
  ]);

  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: [['#', 'Date', 'Type', 'Title', 'Status', 'Priority', 'Details']],
    body:
      notes.length > 0
        ? notes.map((n, idx) => [
            String(idx + 1),
            formatDateDMY(n.date),
            n.isTask ? 'Task' : 'Note',
            n.title,
            n.isTask ? (n.completed ? 'Done' : 'Pending') : 'Saved',
            n.priority.charAt(0).toUpperCase() + n.priority.slice(1),
            n.content || '-',
          ])
        : [['-', '-', '-', 'No notes or tasks for this period.', '-', '-', '-']],
    columnStyles: {
      0: { cellWidth: 9 },
      1: { cellWidth: 21 },
      2: { cellWidth: 14 },
      4: { cellWidth: 18 },
      5: { cellWidth: 17 },
    },
  });

  addSimpleFooters(doc);
  doc.save(safeFilename('Notes_Tasks_Report', periodSlug));
}

export function exportDenominationPdf(
  denom: DenominationEntry | null,
  dateKey: string,
  accountName: string,
  _currency: CurrencyCode
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const totalNotes = denom
    ? AED_DENOMINATIONS.filter((d) => d.kind === 'note').reduce((s, d) => s + (denom.counts[d.key] || 0), 0)
    : 0;
  const totalCoins = denom
    ? AED_DENOMINATIONS.filter((d) => d.kind === 'coin').reduce((s, d) => s + (denom.counts[d.key] || 0), 0)
    : 0;
  const grandTotal = denom ? denom.totalAmount : 0;

  let y = drawSimpleHeader(
    doc,
    `Period: ${formatDateHuman(dateKey)} - Cash Denomination (${accountName})`,
    `Grand Total : AED ${formatNumber(grandTotal)}`
  );

  y = drawKeyTotals(doc, y, [
    { label: 'Notes', value: String(totalNotes) },
    { label: 'Coins', value: String(totalCoins) },
    { label: 'Total', value: `AED ${formatNumber(grandTotal)}`, highlight: true },
  ]);

  const rows = AED_DENOMINATIONS.map((def, idx) => {
    const count = denom?.counts[def.key] ?? 0;
    const subtotal = Math.round(count * def.value * 100) / 100;
    return [
      String(idx + 1),
      def.label,
      def.kind === 'note' ? 'Note' : 'Coin',
      String(count),
      formatNumber(subtotal),
    ];
  });

  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: [['#', 'Denomination', 'Type', 'Count', 'Subtotal (AED)']],
    body: rows,
    columnStyles: {
      0: { cellWidth: 10 },
      2: { cellWidth: 22 },
      3: { halign: 'right', cellWidth: 24 },
      4: { halign: 'right', cellWidth: 38, fontStyle: 'bold' },
    },
  });

  let finalY = drawGrandTotalBar(
    doc,
    getLastTableY(doc, y + 70) + 2,
    'TOTAL CASH',
    `AED ${formatNumber(grandTotal)}`
  );

  if (denom?.note) {
    finalY = ensureSpace(doc, finalY, 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(`Note: ${denom.note}`, MARGIN_X, finalY + 3);
  }

  addSimpleFooters(doc);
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
  const hasCredit = totalCredit > 0;
  const billsNet = hasCredit ? totalCredit - totalDebit : totalDebit;
  const totalCoinsVal = coins.reduce((s, c) => s + c.totalAmount, 0);
  const cashTotal = denom?.totalAmount ?? 0;

  let y = drawSimpleHeader(
    doc,
    `Period: ${formatDateHuman(dateKey)} - Daily Summary (${accountName})`,
    `Balance : ${currency} ${formatNumber(Math.abs(billsNet))}  |  Cash Count : AED ${formatNumber(cashTotal)}`
  );

  y = drawKeyTotals(doc, y, [
    { label: 'Debit', value: `${currency} ${formatNumber(totalDebit)}` },
    hasCredit
      ? { label: 'Credit', value: `${currency} ${formatNumber(totalCredit)}` }
      : { label: 'Coins', value: `${currency} ${formatNumber(totalCoinsVal)}` },
    { label: 'Net', value: `${currency} ${formatNumber(billsNet)}`, highlight: true },
  ]);

  // 1. Daily Bills
  y = drawSectionHeading(
    doc,
    y,
    '1. Daily Bills',
    `Debit ${formatNumber(totalDebit)}${hasCredit ? ` | Credit ${formatNumber(totalCredit)}` : ''}`
  );
  const dailyTickIdx = hasCredit ? 7 : 6;
  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: hasCredit
      ? [['#', 'Date', 'Bill Name', 'Category', 'Debit', 'Credit', 'Notes', '']]
      : [['#', 'Date', 'Bill Name', 'Category', 'Debit', 'Notes', '']],
    body:
      bills.length > 0
        ? bills.map((b, idx) => {
            const row = [
              String(idx + 1),
              formatDateDMY(b.date),
              b.title,
              (b.category || '').trim() || '-',
              b.type === 'debit' ? formatNumber(b.amount) : '',
            ];
            if (hasCredit) row.push(b.type === 'credit' ? formatNumber(b.amount) : '');
            row.push(combineBillNote(b));
            row.push('');
            return row;
          })
        : [hasCredit ? ['-', '-', 'No bills recorded.', '-', '-', '-', '-', ''] : ['-', '-', 'No bills recorded.', '-', '-', '-', '']],
    columnStyles: hasCredit
      ? {
          0: { cellWidth: 8 },
          1: { cellWidth: 20 },
          4: { halign: 'right', cellWidth: 22, textColor: DEBIT_RED, fontStyle: 'bold' },
          5: { halign: 'right', cellWidth: 22, textColor: CREDIT_GREEN, fontStyle: 'bold' },
          7: { cellWidth: 8, halign: 'center' },
        }
      : {
          0: { cellWidth: 8 },
          1: { cellWidth: 20 },
          4: { halign: 'right', cellWidth: 24, textColor: DEBIT_RED, fontStyle: 'bold' },
          6: { cellWidth: 8, halign: 'center' },
        },
    didDrawCell: (data) => {
      if (data.column.index !== dailyTickIdx) return;
      if (data.section === 'head') {
        drawTickBadge(doc, data.cell.x, data.cell.y, data.cell.width, data.cell.height, false);
      } else if (data.section === 'body' && bills[data.row.index]?.checked) {
        drawTickBadge(doc, data.cell.x, data.cell.y, data.cell.width, data.cell.height, true);
      }
    },
  });

  y = getLastTableY(doc, y + 12) + 8;

  // 2. Daily Coins
  y = ensureSpace(doc, y, 22);
  y = drawSectionHeading(doc, y, '2. Daily Coins', `Total ${currency} ${formatNumber(totalCoinsVal)}`);
  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: [['#', 'Member', 'Coins', 'Unit Value', `Total (${currency})`, 'Note']],
    body:
      coins.length > 0
        ? coins.map((c, idx) => [
            String(idx + 1),
            c.memberName,
            c.coins.toLocaleString('en-US'),
            formatNumber(c.valuePerCoin),
            formatNumber(c.totalAmount),
            c.note || '-',
          ])
        : [['-', 'No coins recorded.', '-', '-', '-', '-']],
    columnStyles: {
      0: { cellWidth: 8 },
      2: { halign: 'right', cellWidth: 20 },
      3: { halign: 'right', cellWidth: 22 },
      4: { halign: 'right', cellWidth: 26, fontStyle: 'bold' },
    },
  });

  y = getLastTableY(doc, y + 12) + 8;

  // 3. Daily Notes & Tasks
  y = ensureSpace(doc, y, 22);
  y = drawSectionHeading(doc, y, '3. Daily Notes & Tasks', `${notes.length} items`);
  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: [['#', 'Type', 'Title', 'Status', 'Priority', 'Details']],
    body:
      notes.length > 0
        ? notes.map((n, idx) => [
            String(idx + 1),
            n.isTask ? 'Task' : 'Note',
            n.title,
            n.isTask ? (n.completed ? 'Done' : 'Pending') : 'Saved',
            n.priority.charAt(0).toUpperCase() + n.priority.slice(1),
            n.content || '-',
          ])
        : [['-', '-', 'No notes or tasks recorded.', '-', '-', '-']],
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 14 },
      3: { cellWidth: 18 },
      4: { cellWidth: 17 },
    },
  });

  if (denom) {
    y = getLastTableY(doc, y + 12) + 8;
    drawGrandTotalBar(doc, y, 'CASH DENOMINATION TOTAL', `AED ${formatNumber(cashTotal)}`);
  }

  addSimpleFooters(doc);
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

  let y = drawSimpleHeader(
    doc,
    `Period: ${periodLabel} - Fly NCND Report (${accountName})`,
    `Pending Balance : ${currency} ${formatNumber(totalPending)}`
  );

  y = drawKeyTotals(doc, y, [
    { label: 'Total NCND', value: `${currency} ${formatNumber(totalBills)}` },
    { label: 'Received', value: `${currency} ${formatNumber(totalReceived)}` },
    { label: 'Pending', value: `${currency} ${formatNumber(totalPending)}`, highlight: true },
  ]);

  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: [['#', 'Date', 'AWB', 'Bill Name', 'Bill Amt', 'Received', 'Pending', 'Status']],
    body:
      items.length > 0
        ? items.map(({ bill, settlement }, idx) => {
            const recv = settlement?.cashReceived ?? 0;
            const pend = Math.max(0, bill.amount - recv);
            const status = pend <= 0 ? 'Received' : recv > 0 ? 'Partial' : 'Pending';
            return [
              String(idx + 1),
              formatDateDMY(bill.date),
              bill.reference || '-',
              bill.memberName ? `${bill.title} (${bill.memberName})` : bill.title,
              formatNumber(bill.amount),
              formatNumber(recv),
              formatNumber(pend),
              status,
            ];
          })
        : [['-', '-', '-', 'No Fly NCND bills found.', '-', '-', '-', '-']],
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 19 },
      2: { cellWidth: 20 },
      4: { halign: 'right', cellWidth: 22 },
      5: { halign: 'right', cellWidth: 22, textColor: CREDIT_GREEN, fontStyle: 'bold' },
      6: { halign: 'right', cellWidth: 22, textColor: DEBIT_RED, fontStyle: 'bold' },
      7: { halign: 'center', cellWidth: 18 },
    },
  });

  drawGrandTotalBar(
    doc,
    getLastTableY(doc, y + 12) + 2,
    'PENDING TOTAL',
    `${currency} ${formatNumber(totalPending)}`
  );

  addSimpleFooters(doc);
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
  const hasCredit = totalCredit > 0;
  const net = hasCredit ? totalCredit - totalDebit : totalDebit;

  let y = drawSimpleHeader(
    doc,
    `Period: All dates (${thresholdLabel}) - ${accountName}`,
    `Balance : ${currency} ${formatNumber(Math.abs(net))}`
  );

  y = drawKeyTotals(doc, y, [
    { label: 'Debit', value: `${currency} ${formatNumber(totalDebit)}` },
    hasCredit ? { label: 'Credit', value: `${currency} ${formatNumber(totalCredit)}` } : { label: '', value: '' },
    { label: 'Net', value: `${currency} ${formatNumber(net)}`, highlight: true },
  ]);

  const aboveTickIdx = hasCredit ? 7 : 6;
  autoTable(doc, {
    ...baseTableOptions,
    startY: y,
    head: hasCredit
      ? [['#', 'Date', 'Bill Name', 'Category', 'Debit', 'Credit', 'Notes', '']]
      : [['#', 'Date', 'Bill Name', 'Category', 'Debit', 'Notes', '']],
    body:
      bills.length > 0
        ? bills.map((b, idx) => {
            const row = [
              String(idx + 1),
              formatDateDMY(b.date),
              b.title,
              (b.category || '').trim() || '-',
              b.type === 'debit' ? formatNumber(b.amount) : '',
            ];
            if (hasCredit) row.push(b.type === 'credit' ? formatNumber(b.amount) : '');
            row.push(combineBillNote(b));
            row.push('');
            return row;
          })
        : [hasCredit ? ['-', '-', 'No bills above threshold.', '-', '-', '-', '-', ''] : ['-', '-', 'No bills above threshold.', '-', '-', '-', '']],
    columnStyles: hasCredit
      ? {
          0: { cellWidth: 8 },
          1: { cellWidth: 20 },
          4: { halign: 'right', cellWidth: 24, textColor: DEBIT_RED, fontStyle: 'bold' },
          5: { halign: 'right', cellWidth: 24, textColor: CREDIT_GREEN, fontStyle: 'bold' },
          7: { cellWidth: 8, halign: 'center' },
        }
      : {
          0: { cellWidth: 8 },
          1: { cellWidth: 20 },
          4: { halign: 'right', cellWidth: 24, textColor: DEBIT_RED, fontStyle: 'bold' },
          6: { cellWidth: 8, halign: 'center' },
        },
    didDrawCell: (data) => {
      if (data.column.index !== aboveTickIdx) return;
      if (data.section === 'head') {
        drawTickBadge(doc, data.cell.x, data.cell.y, data.cell.width, data.cell.height, false);
      } else if (data.section === 'body' && bills[data.row.index]?.checked) {
        drawTickBadge(doc, data.cell.x, data.cell.y, data.cell.width, data.cell.height, true);
      }
    },
  });

  drawGrandTotalBar(
    doc,
    getLastTableY(doc, y + 12) + 2,
    'GRAND TOTAL',
    `${currency} ${formatNumber(Math.abs(net))}`
  );

  addSimpleFooters(doc);
  doc.save(safeFilename('Above_10k_Report', new Date().toISOString().slice(0, 10)));
}
