import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { MonthReport } from '../domain/report';
import { bankLines, fmtDate, hhmm, hhmmRef, paidTotals, USAGE_HEAD, USAGE_TITLE, usageRows } from '../domain/report';
import { fmtDecimalHours, fmtDuration, fmtMoney, fmtRate } from '../domain/format';
import { localDate } from '../domain/time';

type DocWithTable = jsPDF & { lastAutoTable?: { finalY: number } };

/** Gera o PDF do relatório mensal (A4). */
export function reportToPdf(r: MonthReport, extra?: { approvalLine?: string; hoursOnly?: boolean }): Blob {
  const money = !extra?.hoursOnly;
  const tz = r.tz;
  const s = r.summary;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as DocWithTable;
  const y = () => (doc.lastAutoTable?.finalY ?? 20) + 8;
  doc.setFontSize(14);
  doc.text(`Relatório de jornada · ${r.monthLabel}`, 14, 16);
  autoTable(doc, {
    startY: 21, theme: 'plain', styles: { fontSize: 9, cellPadding: 1 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 48 } },
    body: [
      ['Profissional', r.profile.professionalName || '—'],
      ['Cliente', r.profile.clientName || '—'],
      ...(money ? [] : [['Tipo', 'Relatório de horas para aprovação']]),
    ].concat(money ? [
      ['Valor fixo mensal', fmtMoney(s.fixedCents)],
      ['Divisor nominal', `${r.settings.divisorHours}h (referência usada apenas como divisor)`],
      ['Valor da hora adicional', fmtRate(r.hourlyRate)],
      ['Fórmula', `${fmtMoney(r.settings.monthlyFeeCents)} ÷ ${r.settings.divisorHours}; adicionais = segundos adicionais ÷ 3.600 × hora adicional`],
    ] : []),
  });
  const rows: string[][] = [];
  for (const d of r.days) {
    const list = d.sessions.length ? d.sessions : [null];
    list.forEach((x, i) => {
      const ss = x?.session;
      const lunch = ss?.breaks.filter((b) => b.kind === 'almoco') ?? [];
      const others = ss?.breaks.filter((b) => b.kind !== 'almoco') ?? [];
      rows.push([
        i === 0 ? `${fmtDate(d.date).slice(0, 5)} ${d.weekdayLabel.slice(0, 3)}${d.holiday ? ' (feriado)' : ''}` : '',
        ss ? (ss.kind === 'adicional' ? 'Adicional' : 'Jornada') : '(cont.)',
        ss ? hhmmRef(ss.start, d.date, tz) : '',
        ss ? (ss.end ? hhmmRef(ss.end, d.date, tz) : 'PENDENTE') : '',
        lunch.map((b) => hhmm(b.start, tz)).join(', '),
        lunch.map((b) => (b.end ? hhmm(b.end, tz) : '?')).join(', '),
        others.map((b) => `${hhmm(b.start, tz)}–${b.end ? hhmm(b.end, tz) : '?'}`).join(', '),
        i === 0 ? fmtDuration(d.regularSeconds) : '',
        i === 0 ? fmtDuration(d.additionalSeconds) : '',
      ]);
    });
  }
  doc.setFontSize(11); doc.text('Registros por dia', 14, y());
  autoTable(doc, {
    startY: y() + 2, styles: { fontSize: 7.5, cellPadding: 1 }, headStyles: { fillColor: [31, 111, 235] },
    head: [['Data', 'Tipo', 'Entrada', 'Saída', 'Almoço', 'Retorno', 'Outras pausas', 'Regular', 'Adicional']],
    body: rows.length ? rows : [['—', '', '', '', '', '', '', '', '']],
  });
  doc.setFontSize(11); doc.text('Períodos adicionais', 14, y());
  autoTable(doc, {
    startY: y() + 2, styles: { fontSize: 7.5, cellPadding: 1 }, headStyles: { fillColor: [180, 83, 9] },
    columnStyles: { 4: { cellWidth: 80 } },
    head: [['Data', 'Período', 'Duração', 'Horas dec.', 'Observações']],
    body: r.additionalPeriods.length ? r.additionalPeriods.map((p) => [fmtDate(p.date).slice(0, 5), `${hhmm(p.start, tz)}–${hhmm(p.end, tz)}`, fmtDuration(p.seconds), fmtDecimalHours(p.seconds), p.note]) : [['Nenhum período adicional', '', '', '', '']],
  });
  const usage = usageRows(r);
  if (usage.length) {
    doc.setFontSize(11); doc.text(USAGE_TITLE, 14, y());
    autoTable(doc, {
      startY: y() + 2, styles: { fontSize: 7.5, cellPadding: 1 }, headStyles: { fillColor: [31, 111, 235] },
      columnStyles: { 4: { cellWidth: 80 } }, head: [USAGE_HEAD], body: usage,
    });
  }
  doc.setFontSize(11); doc.text('Totais', 14, y());
  autoTable(doc, {
    startY: y() + 2, theme: 'plain', styles: { fontSize: 9.5, cellPadding: 1 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 60 } },
    body: [
      ['Horas regulares', fmtDuration(s.regularSeconds)],
      ['Horas adicionais apuradas', `${fmtDuration(s.additionalSeconds)} (${fmtDecimalHours(s.additionalSeconds)} h decimais)`],
      ...bankLines(r, { hoursOnly: !money }),
      ...(money ? [
        ['Valor dos adicionais pagos', fmtMoney(paidTotals(r).additionalCents)],
        ['Valor fixo mensal', fmtMoney(s.fixedCents)],
        ['Total previsto a receber', fmtMoney(paidTotals(r).totalCents)],
      ] : []),
      ['Registros pendentes', r.pending.length ? r.pending.map((p) => fmtDate(localDate(p.start, tz))).join(', ') : 'nenhum'],
    ],
    didParseCell: (h) => { if (String(h.row.raw && (h.row.raw as string[])[0]) === 'Total previsto a receber') h.cell.styles.fontStyle = 'bold'; },
  });
  doc.setFontSize(7.5); doc.setTextColor(100);
  const foot = [money ? 'Cálculo conforme parâmetros contratuais configurados no aplicativo; não constitui validação jurídica.' : 'Relatório de horas para aprovação.'];
  if (extra?.approvalLine) foot.unshift(extra.approvalLine);
  doc.text(foot, 14, Math.min(y(), 285));
  return doc.output('blob');
}
