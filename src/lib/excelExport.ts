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

function combineBillNote(bill: BillEntry): string {
  const ref = (bill.reference || '').trim();
  const note = (bill.note || '').trim();
  if (ref && note) return `${ref}<br />${esc(note)}`;
  if (ref) return esc(ref);
  if (note) return esc(note);
  return '-';
}

function triggerXlsDownload(filename: string, html: string): void {
  const blob = new Blob(['\uFEFF', html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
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
  currency: CurrencyCode,
  accountName = 'All branches'
): void {
  const totalDebit = bills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = bills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const hasCredit = totalCredit > 0;
  const net = hasCredit ? totalCredit - totalDebit : totalDebit;
  const totalCols = hasCredit ? 8 : 7;

  // Group bills by branch/category just like the PDF sample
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

  let rowNum = 1;
  const groupHtml =
    bills.length === 0
      ? `<table class="grid" cellspacing="0" cellpadding="0" width="100%">
          <tr>
            <th style="width:32px">#</th>
            <th style="width:82px">Date</th>
            <th style="width:170px">Bill Name</th>
            <th style="width:130px">Member</th>
            <th style="width:92px;text-align:right">Debit</th>
            <th style="width:170px">Notes</th>
            <th style="width:34px;text-align:center">&#10003;</th>
          </tr>
          <tr>
            <td colspan="7">No bill entries for this period.</td>
          </tr>
        </table>`
      : sortedGroups
          .map(([groupName, groupBills]) => {
            const gDebit = groupBills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
            const gCredit = groupBills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
            const gNet = hasCredit ? gCredit - gDebit : gDebit;
            const metaText = hasCredit
              ? `Debit ${formatNumber(gDebit)} | Credit ${formatNumber(gCredit)} | Net ${formatNumber(gNet)}`
              : `Debit ${formatNumber(gDebit)} | Net ${formatNumber(gNet)}`;

            const rowsHtml = groupBills
              .map((b) => {
                const idx = rowNum++;
                const member = (b.memberName || '').trim() || (b.category || '').trim() || '-';
                const tickCell = b.checked ? '<td class="tick">&#9989;</td>' : '<td class="tick"></td>';
                return `<tr>
                  <td class="idx">${idx}</td>
                  <td class="date">${esc(formatDateDMY(b.date))}</td>
                  <td>${esc(b.title)}</td>
                  <td>${esc(member)}</td>
                  <td class="debit">${b.type === 'debit' ? b.amount.toFixed(2) : ''}</td>
                  ${hasCredit ? `<td class="credit">${b.type === 'credit' ? b.amount.toFixed(2) : ''}</td>` : ''}
                  <td>${combineBillNote(b)}</td>
                  ${tickCell}
                </tr>`;
              })
              .join('');

            const subtotalCells = hasCredit
              ? `<td colspan="4" class="subtotal-label">${esc(groupName)} subtotal</td>
                 <td class="subtotal-num">${gDebit.toFixed(2)}</td>
                 <td class="subtotal-num">${gCredit.toFixed(2)}</td>
                 <td colspan="2" class="subtotal-blank"></td>`
              : `<td colspan="4" class="subtotal-label">${esc(groupName)} subtotal</td>
                 <td class="subtotal-num">${gDebit.toFixed(2)}</td>
                 <td colspan="2" class="subtotal-blank"></td>`;

            return `<table class="section-head" cellspacing="0" cellpadding="0" width="100%">
              <tr>
                <td colspan="4" class="branch-name">${esc(groupName)}</td>
                <td colspan="${totalCols - 4}" class="branch-meta">${esc(metaText)}</td>
              </tr>
            </table>
            <table class="grid" cellspacing="0" cellpadding="0" width="100%">
              <tr>
                <th style="width:32px">#</th>
                <th style="width:82px">Date</th>
                <th style="width:170px">Bill Name</th>
                <th style="width:130px">Member</th>
                <th style="width:92px;text-align:right">Debit</th>
                ${hasCredit ? '<th style="width:92px;text-align:right">Credit</th>' : ''}
                <th style="width:170px">Notes</th>
                <th style="width:34px;text-align:center">&#10003;</th>
              </tr>
              ${rowsHtml}
              <tr>${subtotalCells}</tr>
            </table>
            <table cellspacing="0" cellpadding="0"><tr><td style="height:8px;border:none;"></td></tr></table>`;
          })
          .join('');

  const grandTotalValue = hasCredit ? `${esc(currency)} ${net.toFixed(2)}` : totalDebit.toFixed(2);
  const grandTotalRow = hasCredit
    ? `<tr class="grand-total">
         <td colspan="${totalCols - 2}" class="grand-label">GRAND TOTAL</td>
         <td colspan="2" class="grand-num">${grandTotalValue}</td>
       </tr>`
    : `<tr class="grand-total">
         <td colspan="4" class="grand-label">GRAND TOTAL</td>
         <td class="grand-num" style="mso-number-format:'#,##0.00';">${totalDebit.toFixed(2)}</td>
         <td colspan="2" class="grand-blank"></td>
       </tr>`;

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<!--[if gte mso 9]>
<xml>
  <x:ExcelWorkbook>
    <x:ExcelWorksheets>
      <x:ExcelWorksheet>
        <x:Name>Bills Report</x:Name>
        <x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
      </x:ExcelWorksheet>
    </x:ExcelWorksheets>
  </x:ExcelWorkbook>
</xml>
<![endif]-->
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #181818; background: #FFFFFF; font-size: 11px; }
  table { border-collapse: collapse; }
  .header-period { font-size: 12px; font-weight: normal; color: #181818; padding: 3px 2px; border: none; }
  .header-balance { font-size: 10.5px; color: #5F5F5F; padding: 2px 2px 8px 2px; border-bottom: 1px solid #5A5A5A; }
  .key-heading { font-size: 12.5px; font-weight: bold; color: #181818; padding: 10px 2px 4px 2px; border: none; }
  .key-cell { border: 1px solid #5A5A5A; background: #FFFFFF; font-weight: bold; font-size: 11px; padding: 6px 8px; }
  .key-net { border: 1px solid #5A5A5A; background: #FFE46B; font-weight: bold; font-size: 11px; padding: 6px 8px; }
  .branch-name { font-size: 11.5px; font-weight: bold; color: #181818; padding: 6px 2px 3px 2px; border: none; }
  .branch-meta { font-size: 10.5px; color: #181818; text-align: right; padding: 6px 2px 3px 2px; border: none; }
  .grid th { background: #F0F0F0; color: #181818; font-weight: bold; font-size: 10.5px; padding: 5px 6px; border: 1px solid #C3C3C3; text-align: left; }
  .grid td { background: #FFFFFF; color: #181818; font-size: 10.5px; padding: 4px 6px; border: 1px solid #C3C3C3; vertical-align: top; }
  .grid td.idx { text-align: left; width: 32px; }
  .grid td.date { white-space: nowrap; mso-number-format:"@"; }
  .grid td.debit { text-align: right; color: #C02020; font-weight: bold; white-space: nowrap; mso-number-format:"#,##0.00"; }
  .grid td.credit { text-align: right; color: #15803D; font-weight: bold; white-space: nowrap; mso-number-format:"#,##0.00"; }
  .grid td.tick { text-align: center; vertical-align: middle; font-size: 12px; color: #15803D; width: 34px; }
  .grid td.subtotal-label { border: none; font-weight: bold; font-size: 10.5px; padding: 5px 6px; color: #181818; }
  .grid td.subtotal-num { border: none; font-weight: bold; font-size: 10.5px; padding: 5px 6px; text-align: right; color: #181818; mso-number-format:"#,##0.00"; }
  .grid td.subtotal-blank { border: none; }
  .grand-total td { background: #FFE46B; border: 1px solid #C3C3C3; font-weight: bold; font-size: 11px; padding: 6px; color: #181818; }
  .grand-label { text-align: left; }
  .grand-num { text-align: right; }
  .footer { font-size: 9.5px; color: #5F5F5F; padding-top: 10px; border: none; }
</style>
</head>
<body>
  <table cellspacing="0" cellpadding="0" width="100%">
    <tr><td colspan="${totalCols}" class="header-period">Period: ${esc(periodLabel)} - ${esc(accountName)}</td></tr>
    <tr><td colspan="${totalCols}" class="header-balance">Balance : ${esc(currency)} ${esc(formatNumber(Math.abs(net)))}</td></tr>
    <tr><td colspan="${totalCols}" class="key-heading">Key Totals</td></tr>
  </table>
  <table cellspacing="0" cellpadding="0" width="100%">
    <tr>
      <td colspan="2" class="key-cell">Debit &nbsp; ${esc(currency)} ${esc(formatNumber(totalDebit))}</td>
      <td colspan="${hasCredit ? 3 : 2}" class="key-cell">${hasCredit ? `Credit &nbsp; ${esc(currency)} ${esc(formatNumber(totalCredit))}` : '&nbsp;'}</td>
      <td colspan="${hasCredit ? 3 : 3}" class="key-net">Net &nbsp; ${esc(currency)} ${esc(formatNumber(net))}</td>
    </tr>
  </table>
  <table cellspacing="0" cellpadding="0"><tr><td style="height:10px;border:none;"></td></tr></table>
  ${groupHtml}
  <table cellspacing="0" cellpadding="0" width="100%">
    ${grandTotalRow}
  </table>
  <table cellspacing="0" cellpadding="0" width="100%">
    <tr><td colspan="${totalCols}" class="footer">Generated ${esc(formatGeneratedTimestamp())}</td></tr>
  </table>
</body>
</html>`;

  triggerXlsDownload(`FlyBook_Bills_Report_${periodSlug.replace(/[^a-zA-Z0-9_-]/g, '_')}.xls`, html);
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
