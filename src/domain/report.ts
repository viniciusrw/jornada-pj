import type { Segment, SettingsVersion, WorkSession } from './types';
import { classifyAll, hourlyRateExact, isIncomplete, settingsFor, summarizeMonth } from './calc';
import type { MonthSummary } from './calc';
import type { BankResult, BankUsage } from './bank';
import { localDate, localParts, pad, monthOf } from './time';
import { fmtDecimalHours, fmtDuration, fmtMoney, fmtRate } from './format';

export interface ReportProfile { professionalName: string; clientName: string }

export interface ReportDayRow {
  date: string;
  weekdayLabel: string;
  sessions: Array<{ session: WorkSession; pending: boolean }>;
  regularSeconds: number;
  additionalSeconds: number;
  breakSeconds: number;
  pending: boolean;
  holiday?: string;
}

export interface AdditionalPeriod { date: string; start: number; end: number; seconds: number; sessionKind: string; note: string }

export interface MonthReport {
  month: string;
  monthLabel: string;
  profile: ReportProfile;
  settings: SettingsVersion;
  hourlyRate: number;
  summary: MonthSummary;
  days: ReportDayRow[];
  additionalPeriods: AdditionalPeriod[];
  pending: WorkSession[];
  tz: string;
  /** Divisão pagamento × banco de horas (definida no fechamento). */
  bank?: BankResult;
}

const WD = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const n = MONTHS[m - 1];
  return `${n[0].toUpperCase()}${n.slice(1)} de ${y}`;
}

export function hhmm(ms: number, tz: string, withSeconds = false): string {
  const p = localParts(ms, tz);
  return `${pad(p.hour)}:${pad(p.minute)}${withSeconds ? ':' + pad(p.second) : ''}`;
}

/** Hora local com data quando difere da data de referência (jornadas que atravessam a meia-noite). */
export function hhmmRef(ms: number, refDate: string, tz: string): string {
  const d = localDate(ms, tz);
  return d === refDate ? hhmm(ms, tz) : `${hhmm(ms, tz)} (${d.slice(8, 10)}/${d.slice(5, 7)})`;
}

export function buildReport(month: string, sessions: WorkSession[], versions: SettingsVersion[], profile: ReportProfile, bank?: BankResult): MonthReport {
  const summary = summarizeMonth(month, sessions, versions);
  const tz = versions[0].timezone;
  const byDay = new Map<string, ReportDayRow>();
  const ensure = (date: string) => {
    let r = byDay.get(date);
    if (!r) {
      const d = summary.days.find((x) => x.date === date);
      r = { date, weekdayLabel: WD[new Date(date + 'T12:00:00Z').getUTCDay()], sessions: [], regularSeconds: d?.regularSeconds ?? 0, additionalSeconds: d?.additionalSeconds ?? 0, breakSeconds: d?.breakSeconds ?? 0, pending: d?.pending ?? false, holiday: settingsFor(date, versions).holidays?.[date] };
      byDay.set(date, r);
    }
    return r;
  };
  const additionalPeriods: AdditionalPeriod[] = [];
  const allSegs = classifyAll(sessions, versions);
  for (const s of [...sessions].sort((a, b) => a.start - b.start)) {
    const startDate = localDate(s.start, tz);
    const segs: Segment[] = isIncomplete(s) ? [] : allSegs.filter((g) => g.sessionId === s.id);
    const touchesMonth = monthOf(startDate) === month || segs.some((g) => monthOf(g.date) === month);
    if (!touchesMonth) continue;
    if (monthOf(startDate) === month) ensure(startDate).sessions.push({ session: s, pending: isIncomplete(s) });
    for (const g of segs) {
      if (monthOf(g.date) !== month) continue;
      ensure(g.date);
      if (g.category === 'adicional') additionalPeriods.push({ date: g.date, start: g.start, end: g.end, seconds: g.seconds, sessionKind: s.kind, note: s.note ?? '' });
    }
  }
  // Mescla trechos adicionais contíguos da mesma sessão/dia (ex.: separados apenas por classificação)
  return {
    month, monthLabel: monthLabel(month), profile,
    settings: summary.settings, hourlyRate: hourlyRateExact(summary.settings),
    summary,
    days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    additionalPeriods,
    pending: summary.pendingSessions,
    tz,
    bank,
  };
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV no padrão brasileiro (separador ";", decimal ","), com BOM para abrir corretamente no Excel. */
/** hoursOnly: versão para aprovação, só horas (sem valores em R$ nem banco de horas). */
export function reportToCsv(r: MonthReport, opts: { hoursOnly?: boolean } = {}): string {
  const money = !opts.hoursOnly;
  const tz = r.tz;
  const L: (string | number)[][] = [];
  L.push(['Relatório de jornada', r.monthLabel]);
  L.push(['Profissional', r.profile.professionalName]);
  L.push(['Cliente', r.profile.clientName]);
  if (money) {
    L.push(['Valor fixo mensal', fmtMoney(r.summary.fixedCents)]);
    L.push(['Divisor nominal (h)', String(r.settings.divisorHours).replace('.', ',')]);
    L.push(['Valor da hora adicional', fmtRate(r.hourlyRate)]);
    L.push(['Fórmula', `${fmtMoney(r.settings.monthlyFeeCents)} ÷ ${r.settings.divisorHours}; adicionais = segundos adicionais ÷ 3600 × valor da hora`]);
  }
  L.push([]);
  L.push(['Data', 'Dia', 'Tipo', 'Entrada', 'Saída', 'Almoço', 'Retorno', 'Outras pausas', 'Regular (h:mm)', 'Adicional (h:mm)', 'Adicional (h decimais)', 'Observações', 'Pendente']);
  for (const d of r.days) {
    if (!d.sessions.length) {
      L.push([fmtDate(d.date), d.weekdayLabel + (d.holiday ? ` (feriado: ${d.holiday})` : ''), '(continuação)', '', '', '', '', '', fmtDuration(d.regularSeconds), fmtDuration(d.additionalSeconds), fmtDecimalHours(d.additionalSeconds), '', d.pending ? 'sim' : '']);
      continue;
    }
    d.sessions.forEach(({ session: s, pending }, i) => {
      const lunch = s.breaks.filter((b) => b.kind === 'almoco');
      const others = s.breaks.filter((b) => b.kind !== 'almoco');
      L.push([
        fmtDate(d.date), d.weekdayLabel + (d.holiday ? ` (feriado: ${d.holiday})` : ''), s.kind === 'adicional' ? 'Atividade adicional' : 'Jornada',
        hhmmRef(s.start, d.date, tz), s.end ? hhmmRef(s.end, d.date, tz) : 'SEM ENCERRAMENTO',
        lunch.map((b) => hhmmRef(b.start, d.date, tz)).join(' / '),
        lunch.map((b) => (b.end ? hhmmRef(b.end, d.date, tz) : 'sem retorno')).join(' / '),
        others.map((b) => `${hhmmRef(b.start, d.date, tz)}–${b.end ? hhmmRef(b.end, d.date, tz) : '?'}${b.note ? ' (' + b.note + ')' : ''}`).join(' / '),
        i === 0 ? fmtDuration(d.regularSeconds) : '', i === 0 ? fmtDuration(d.additionalSeconds) : '', i === 0 ? fmtDecimalHours(d.additionalSeconds) : '',
        s.note ?? '', pending ? 'sim' : '',
      ]);
    });
  }
  L.push([]);
  L.push(['Períodos adicionais']);
  L.push(['Data', 'Início', 'Fim', 'Duração (h:mm)', 'Horas decimais', 'Observações']);
  for (const p of r.additionalPeriods) L.push([fmtDate(p.date), hhmm(p.start, tz), hhmm(p.end, tz), fmtDuration(p.seconds), fmtDecimalHours(p.seconds), p.note]);
  const usage = usageRows(r);
  if (usage.length) {
    L.push([]);
    L.push([USAGE_TITLE]);
    L.push(USAGE_HEAD, ...usage);
  }
  L.push([]);
  L.push(['Total de horas regulares', fmtDuration(r.summary.regularSeconds)]);
  L.push(['Total de horas adicionais apuradas', fmtDuration(r.summary.additionalSeconds), fmtDecimalHours(r.summary.additionalSeconds) + ' h']);
  for (const [k, v] of bankLines(r, opts)) L.push([k, v]);
  if (money) {
    L.push(['Valor dos adicionais pagos', fmtMoney(paidTotals(r).additionalCents)]);
    L.push(['Valor fixo mensal', fmtMoney(r.summary.fixedCents)]);
    L.push(['Total previsto a receber', fmtMoney(paidTotals(r).totalCents)]);
  }
  L.push(['Registros pendentes', r.pending.length]);
  return '﻿' + L.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export function fmtDate(date: string): string { return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`; }

/** Valores efetivamente pagos (considerando banco de horas, se houver). */
export function paidTotals(r: MonthReport): { additionalCents: number; totalCents: number } {
  return r.bank ? { additionalCents: r.bank.additionalPaidCents, totalCents: r.bank.totalCents } : { additionalCents: r.summary.additionalCents, totalCents: r.summary.totalCents };
}

export const USAGE_TITLE = 'Banco de horas gozado';
export const USAGE_HEAD = ['Data', 'Dia', 'Horas', 'Origem', 'Motivo'];
const USAGE_SOURCE = { banco: 'Saldo do banco', mes: 'Adicionais do mês', falta: 'Falta abatida do banco' } as const;

/** Uma linha por data em que o banco de horas foi gozado, na ordem de USAGE_HEAD (tela, PDF e CSV). */
export function usageRows(r: MonthReport): string[][] {
  const list: BankUsage[] = r.bank?.usage ?? (r.bank?.compensations ?? []).map((c) => ({ ...c, source: 'mes', reason: '' }));
  return list.map((u) => [fmtDate(u.date), WD[new Date(u.date + 'T12:00:00Z').getUTCDay()], fmtDuration(u.seconds), USAGE_SOURCE[u.source], u.reason]);
}

/** Linhas descritivas do banco de horas para relatório/CSV/PDF (vazio quando 100% pago e sem banco). */
export function bankLines(r: MonthReport, opts: { hoursOnly?: boolean } = {}): Array<[string, string]> {
  const money = !opts.hoursOnly;
  const b = r.bank;
  if (!b) return [];
  const comp = b.compensatedSeconds ?? 0;
  if (b.paidPercent === 100 && comp === 0 && b.redeemSeconds === 0 && b.balanceBefore === 0) return money ? [] : [['Saldo do banco de horas', fmtDuration(b.balanceAfter)]];
  const pct = b.paidPercent.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '%';
  const out: Array<[string, string]> = [
    ...(comp > 0 ? [['Horas compensadas (abatidas das adicionais)', `${fmtDuration(comp)} (${(b.compensations ?? []).map((c) => fmtDate(c.date).slice(0, 5)).join(', ')})`] as [string, string]] : []),
    ['Percentual pago no mês', pct],
    ['Horas do mês pagas', `${fmtDuration(b.paidSeconds)} (${fmtDecimalHours(b.paidSeconds)} h)${money ? ` · ${fmtMoney(b.paidCents)}` : ''}`],
    ['Horas do mês para o banco', `${fmtDuration(b.creditSeconds)} (${fmtDecimalHours(b.creditSeconds)} h)`],
  ];
  const origins = b.redeemPieces.map((p) => `${fmtDuration(p.seconds)} de ${p.origin.length === 7 ? monthLabel(p.origin) : fmtDate(p.origin)}`).join('; ');
  if (b.redeemSeconds > 0) out.push(['Horas resgatadas do banco', money ? `${fmtDuration(b.redeemSeconds)} · ${fmtMoney(b.redeemCents)} (${origins}, valor do mês de origem)` : `${fmtDuration(b.redeemSeconds)} (${origins})`]);
  if ((b.deductSeconds ?? 0) > 0) out.push(['Faltas da carga diária abatidas do banco', money ? `${fmtDuration(b.deductSeconds)} (não altera o valor pago)` : fmtDuration(b.deductSeconds)]);
  out.push(['Saldo do banco de horas', `${fmtDuration(b.balanceBefore)} antes e ${fmtDuration(b.balanceAfter)} depois`]);
  return out;
}
