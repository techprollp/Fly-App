import {
  AED_DENOMINATIONS,
  type BillEntry,
  type CoinEntry,
  type CurrencyCode,
  type DenominationEntry,
  type NoteTaskEntry,
} from '../types/flybook';
import { formatDateHuman, formatNumber } from './dateUtils';

function esc(value: string | number): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadXls(filename: string, title: string, subtitle: string, period: string, summaryHtml: string, tableHtml: string): void {
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { font-family: Arial, sans-serif; color: #111827; }
  .banner { background: #1B2A4A; color: #FFFFFF; font-size: 18px; font-weight: bold; padding: 12px; }
  .sub { background: #1B2A4A; color: #CBD5E1; font-size: 12px; padding: 0 12px 10px 12px; }
  .period { background: #F1F5F9; border: 1px solid #CBD5E1; padding: 8px 12px; font-size: 12px; }
  th { background: #1B2A4A; color: #FFFFFF; font-weight: bold; padding: 8px; border: 1px solid #CBD5E1; font-size: 12px; text-align: left; }
  td { padding: 7px 8px; border: 1px solid #E2E8F0; font-size: 12px; }
  .num { text-align: right; mso-number-format:"#,##0.00"; }
  .debit { color: #B91C1C; font-weight: bold; text-align: right; mso-number-format:"#,##0.00"; }
  .credit { color: #15803D; font-weight: bold; text-align: right; mso-number-format:"#,##0.00"; }
  .total td { background: #F1F5F9; font-weight: bold; color: #1B2A4A; }
</style>
</head>
<body>
  <table cellspacing="0" cellpadding="0" width="100%">
    <tr><td colspan="7" class="banner">${esc(title)}</td></tr>
    <tr><td colspan="7" class="sub">${esc(subtitle)} — FlyBook</td></tr>
    <tr><td colspan="7" class="period"><strong>Period:</strong> ${esc(period)} &nbsp; | &nbsp; <strong>Generated:</strong> ${esc(new Date().toLocaleString())}</td></tr>
  </table>
  <br />
  ${summaryHtml}
  <br />
  ${tableHtml}
</body>
</html>`;

  const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportBillsExcel(
  bills: BillEntry[],
  periodLabel: string,
  periodSlug: string,
  currency: CurrencyCode
): void {
  const totalDebit = bills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = bills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const net = totalCredit - totalDebit;

  const summary = `<table cellspacing="0" cellpadding="4">
    <tr>
      <th>Total Debit (${esc(currency)})</th>
      <th>Total Credit (${esc(currency)})</th>
      <th>Net Balance (${esc(currency)})</th>
      <th>Entries</th>
    </tr>
    <tr>
      <td class="debit">${totalDebit.toFixed(2)}</td>
      <td class="credit">${totalCredit.toFixed(2)}</td>
      <td class="${net >= 0 ? 'credit' : 'debit'}">${net.toFixed(2)}</td>
      <td class="num">${bills.length}</td>
    </tr>
  </table>`;

  const rows = bills
    .map(
      (b) => `<tr>
      <td>${esc(b.date)}</td>
      <td>${esc(b.time)}</td>
      <td>${esc(b.title)}</td>
      <td>${esc(b.category)}</td>
      <td>${esc(b.reference)}</td>
      <td class="debit">${b.type === 'debit' ? b.amount.toFixed(2) : ''}</td>
      <td class="credit">${b.type === 'credit' ? b.amount.toFixed(2) : ''}</td>
    </tr>`
    )
    .join('');

  const table = `<table cellspacing="0" cellpadding="4" width="100%">
    <tr>
      <th>Date</th><th>Time</th><th>Particulars</th><th>Category</th><th>Reference</th>
      <th style="text-align:right">Debit (${esc(currency)})</th>
      <th style="text-align:right">Credit (${esc(currency)})</th>
    </tr>
    ${rows || '<tr><td colspan="7">No bill entries for this period.</td></tr>'}
    <tr class="total">
      <td colspan="5">Totals</td>
      <td class="debit">${totalDebit.toFixed(2)}</td>
      <td class="credit">${totalCredit.toFixed(2)}</td>
    </tr>
  </table>`;

  downloadXls(
    `FlyBook_Bills_${periodSlug}.xls`,
    'Daily Report',
    'Bills Report (Debit & Credit)',
    periodLabel,
    summary,
    table
  );
}

export function exportCoinsExcel(
  coins: CoinEntry[],
  periodLabel: string,
  periodSlug: string,
  currency: CurrencyCode
): void {
  const totalCoins = coins.reduce((s, c) => s + c.coins, 0);
  const totalValue = coins.reduce((s, c) => s + c.totalAmount, 0);

  const summary = `<table cellspacing="0" cellpadding="4">
    <tr><th>Total Coins</th><th>Total Value (${esc(currency)})</th><th>Entries</th></tr>
    <tr><td class="num">${totalCoins}</td><td class="credit">${totalValue.toFixed(2)}</td><td class="num">${coins.length}</td></tr>
  </table>`;

  const rows = coins
    .map(
      (c) => `<tr>
      <td>${esc(c.date)}</td>
      <td>${esc(c.memberName)}</td>
      <td class="num">${c.coins}</td>
      <td class="num">${c.valuePerCoin.toFixed(2)}</td>
      <td class="num"><strong>${c.totalAmount.toFixed(2)}</strong></td>
      <td>${esc(c.note)}</td>
    </tr>`
    )
    .join('');

  const table = `<table cellspacing="0" cellpadding="4" width="100%">
    <tr><th>Date</th><th>Member</th><th style="text-align:right">Coins</th><th style="text-align:right">Unit Value</th><th style="text-align:right">Total (${esc(currency)})</th><th>Note</th></tr>
    ${rows || '<tr><td colspan="6">No coin entries for this period.</td></tr>'}
  </table>`;

  downloadXls(
    `FlyBook_Coins_${periodSlug}.xls`,
    'Daily Report',
    'Coins Report (Per Member)',
    periodLabel,
    summary,
    table
  );
}

export function exportNotesExcel(
  notes: NoteTaskEntry[],
  periodLabel: string,
  periodSlug: string
): void {
  const tasks = notes.filter((n) => n.isTask);
  const done = tasks.filter((n) => n.completed).length;

  const summary = `<table cellspacing="0" cellpadding="4">
    <tr><th>Total Records</th><th>Tasks</th><th>Completed</th><th>Pending</th></tr>
    <tr><td class="num">${notes.length}</td><td class="num">${tasks.length}</td><td class="num">${done}</td><td class="num">${tasks.length - done}</td></tr>
  </table>`;

  const rows = notes
    .map(
      (n) => `<tr>
      <td>${esc(n.date)}</td>
      <td>${n.isTask ? 'Task' : 'Note'}</td>
      <td>${esc(n.title)}</td>
      <td>${n.isTask ? (n.completed ? 'Done' : 'Pending') : 'Saved'}</td>
      <td>${esc(n.priority)}</td>
      <td>${esc(n.content)}</td>
    </tr>`
    )
    .join('');

  const table = `<table cellspacing="0" cellpadding="4" width="100%">
    <tr><th>Date</th><th>Type</th><th>Title</th><th>Status</th><th>Priority</th><th>Details</th></tr>
    ${rows || '<tr><td colspan="6">No notes or tasks for this period.</td></tr>'}
  </table>`;

  downloadXls(
    `FlyBook_Notes_Tasks_${periodSlug}.xls`,
    'Daily Report',
    'Notes & Daily Tasks Report',
    periodLabel,
    summary,
    table
  );
}

export function exportDenominationExcel(
  denom: DenominationEntry | null,
  dateKey: string
): void {
  const grandTotal = denom ? denom.totalAmount : 0;

  const summary = `<table cellspacing="0" cellpadding="4">
    <tr><th>Grand Total (AED)</th></tr>
    <tr><td class="credit">${formatNumber(grandTotal)}</td></tr>
  </table>`;

  const rows = AED_DENOMINATIONS.map((def) => {
    const count = denom?.counts[def.key] ?? 0;
    const subtotal = Math.round(count * def.value * 100) / 100;
    return `<tr>
      <td>${esc(def.label)}</td>
      <td>${def.kind === 'note' ? 'Note' : 'Coin'}</td>
      <td class="num">${count}</td>
      <td class="num">${subtotal.toFixed(2)}</td>
    </tr>`;
  }).join('');

  const table = `<table cellspacing="0" cellpadding="4" width="100%">
    <tr><th>Denomination</th><th>Type</th><th style="text-align:right">Count</th><th style="text-align:right">Subtotal (AED)</th></tr>
    ${rows}
    <tr class="total"><td colspan="3">Grand Total</td><td class="num">${grandTotal.toFixed(2)}</td></tr>
  </table>`;

  downloadXls(
    `FlyBook_Denomination_${dateKey}.xls`,
    'Daily Report',
    'Cash Denomination Report (AED)',
    formatDateHuman(dateKey),
    summary,
    table
  );
}
