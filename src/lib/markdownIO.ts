import {
  AED_DENOMINATIONS,
  type BillEntry,
  type BillType,
  type CoinEntry,
  type CurrencyCode,
  type DenominationEntry,
  type NoteTaskEntry,
  type TaskPriority,
} from '../types/flybook';
import { formatNumber } from './dateUtils';

export interface ParsedMarkdownImport {
  bills: Array<{
    type: BillType;
    title: string;
    category: string;
    amount: number;
    time: string;
    reference: string;
    note: string;
  }>;
  tasks: Array<{
    title: string;
    content: string;
    isTask: boolean;
    completed: boolean;
    priority: TaskPriority;
  }>;
  coins: Array<{
    memberName: string;
    coins: number;
    valuePerCoin: number;
    note: string;
  }>;
}

export function parseMarkdownContent(markdown: string, defaultTime: string): ParsedMarkdownImport {
  const result: ParsedMarkdownImport = { bills: [], tasks: [], coins: [] };
  const lines = markdown.split(/\r?\n/);
  let currentSection: 'auto' | 'bills' | 'coins' | 'notes' = 'auto';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Detect section headings
    if (/^#{1,4}\s+/i.test(line)) {
      const h = line.toLowerCase();
      if (h.includes('bill') || h.includes('debit') || h.includes('credit')) currentSection = 'bills';
      else if (h.includes('coin')) currentSection = 'coins';
      else if (h.includes('task') || h.includes('note') || h.includes('todo')) currentSection = 'notes';
      continue;
    }

    // Skip markdown table divider rows
    if (/^\|[\s:|-]+\|$/.test(line)) continue;

    // Parse Markdown table rows
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (cells.length >= 2) {
        const headerCheck = cells.join(' ').toLowerCase();
        if (
          headerCheck.includes('particular') ||
          headerCheck.includes('member') ||
          headerCheck.includes('debit') && headerCheck.includes('credit') && cells.every((c) => !/\d/.test(c))
        ) {
          continue;
        }

        if (currentSection === 'coins' && cells.length >= 2) {
          const memberName = cells[0].replace(/^\*\*|\*\*$/g, '').trim();
          const coinsNum = Number(cells[1].replace(/[^0-9.-]/g, ''));
          const unitVal = cells[2] ? Number(cells[2].replace(/[^0-9.-]/g, '')) || 1 : 1;
          if (memberName && Number.isFinite(coinsNum) && coinsNum >= 0) {
            result.coins.push({
              memberName: memberName.slice(0, 100),
              coins: coinsNum,
              valuePerCoin: unitVal >= 0 ? unitVal : 1,
              note: (cells[3] ?? '').slice(0, 300),
            });
          }
          continue;
        }

        if (currentSection === 'bills' || currentSection === 'auto') {
          const joined = cells.map((c) => c.toLowerCase());
          const hasTypeWord = joined.some((c) => c === 'debit' || c === 'credit');
          if (hasTypeWord && cells.length >= 3) {
            const typeIdx = joined.findIndex((c) => c === 'debit' || c === 'credit');
            const type: BillType = joined[typeIdx] === 'credit' ? 'credit' : 'debit';
            const title = cells.find((_, i) => i !== typeIdx && !/^[\d,.\s]+$/.test(cells[i])) ?? 'Imported Entry';
            const amtCell = cells.find((c, i) => i !== typeIdx && /[\d]+(\.\d{1,2})?/.test(c.replace(/,/g, '')));
            const amt = amtCell ? Number(amtCell.replace(/[^0-9.]/g, '')) : 0;
            if (amt > 0) {
              result.bills.push({
                type,
                title: title.slice(0, 160),
                category: 'Imported',
                amount: Math.round(amt * 100) / 100,
                time: defaultTime,
                reference: 'MD-IMPORT',
                note: '',
              });
              continue;
            }
          }
        }
      }
    }

    // Parse Markdown task checkboxes: - [ ] or - [x]
    const taskMatch = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      const completed = taskMatch[1].toLowerCase() === 'x';
      let title = taskMatch[2].trim();
      let priority: TaskPriority = 'medium';
      if (/\b(high|urgent|!high)\b/i.test(title)) priority = 'high';
      else if (/\b(low|!low)\b/i.test(title)) priority = 'low';
      result.tasks.push({
        title: title.slice(0, 160),
        content: '',
        isTask: true,
        completed,
        priority,
      });
      continue;
    }

    // Parse simple debit/credit lines: e.g. "- Debit: Office Supplies 125.50"
    const billLineMatch = line.match(/^[-*]?\s*(debit|credit)\s*[:\-]\s*(.+?)\s+(?:AED\s*|USD\s*)?([0-9]+(?:[.,][0-9]{1,2})?)\s*$/i);
    if (billLineMatch) {
      const type: BillType = billLineMatch[1].toLowerCase() === 'credit' ? 'credit' : 'debit';
      const title = billLineMatch[2].trim();
      const amount = Number(billLineMatch[3].replace(/,/g, ''));
      if (title && Number.isFinite(amount) && amount > 0) {
        result.bills.push({
          type,
          title: title.slice(0, 160),
          category: 'Imported',
          amount: Math.round(amount * 100) / 100,
          time: defaultTime,
          reference: 'MD-IMPORT',
          note: '',
        });
        continue;
      }
    }

    // Parse plain bullet notes when inside a notes section or as generic lines
    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      result.tasks.push({
        title: bulletMatch[1].trim().slice(0, 160),
        content: '',
        isTask: currentSection === 'notes' ? false : true,
        completed: false,
        priority: 'medium',
      });
    }
  }

  return result;
}

export function buildMarkdownReport(
  dateKey: string,
  bills: BillEntry[],
  coins: CoinEntry[],
  notes: NoteTaskEntry[],
  denom: DenominationEntry | null,
  currency: CurrencyCode
): string {
  const totalDebit = bills.filter((b) => b.type === 'debit').reduce((s, b) => s + b.amount, 0);
  const totalCredit = bills.filter((b) => b.type === 'credit').reduce((s, b) => s + b.amount, 0);
  const net = totalCredit - totalDebit;

  const lines: string[] = [
    `# Daily Report — ${dateKey}`,
    '',
    `Generated by FlyBook on ${new Date().toLocaleString()}`,
    `Currency: ${currency}`,
    '',
    '## Summary',
    `- Total Debit: ${currency} ${formatNumber(totalDebit)}`,
    `- Total Credit: ${currency} ${formatNumber(totalCredit)}`,
    `- Net Balance: ${currency} ${formatNumber(net)}`,
    `- Coins Value: ${currency} ${formatNumber(coins.reduce((s, c) => s + c.totalAmount, 0))}`,
    `- Cash Denomination: AED ${formatNumber(denom?.totalAmount ?? 0)}`,
    '',
    '## Daily Bills',
  ];

  if (bills.length === 0) {
    lines.push('_No bill entries recorded._');
  } else {
    lines.push(`| Time | Type | Particulars | Category | Amount (${currency}) | Reference |`);
    lines.push('| --- | --- | --- | --- | ---: | --- |');
    for (const b of bills) {
      lines.push(`| ${b.time} | ${b.type} | ${b.title} | ${b.category || '-'} | ${formatNumber(b.amount)} | ${b.reference || '-'} |`);
    }
  }

  lines.push('', '## Daily Coins');
  if (coins.length === 0) {
    lines.push('_No coin entries recorded._');
  } else {
    lines.push(`| Member | Coins | Unit Value | Total (${currency}) | Note |`);
    lines.push('| --- | ---: | ---: | ---: | --- |');
    for (const c of coins) {
      lines.push(`| ${c.memberName} | ${c.coins} | ${formatNumber(c.valuePerCoin)} | ${formatNumber(c.totalAmount)} | ${c.note || '-'} |`);
    }
  }

  lines.push('', '## Daily Tasks & Notes');
  if (notes.length === 0) {
    lines.push('_No tasks or notes recorded._');
  } else {
    for (const n of notes) {
      if (n.isTask) {
        lines.push(`- [${n.completed ? 'x' : ' '}] ${n.title}${n.content ? ` — ${n.content}` : ''}`);
      } else {
        lines.push(`- **${n.title}**${n.content ? `: ${n.content}` : ''}`);
      }
    }
  }

  lines.push('', '## Cash Denomination (AED)');
  if (!denom) {
    lines.push('_No denomination count saved for this date._');
  } else {
    lines.push('| Denomination | Count | Subtotal (AED) |');
    lines.push('| --- | ---: | ---: |');
    for (const d of AED_DENOMINATIONS) {
      const cnt = denom.counts[d.key] ?? 0;
      lines.push(`| ${d.label} | ${cnt} | ${formatNumber(cnt * d.value)} |`);
    }
    lines.push(`| **Total** | | **${formatNumber(denom.totalAmount)}** |`);
  }

  lines.push('');
  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/markdown;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
