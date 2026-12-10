import type { Segment, SettingsVersion, WorkSession } from './types';
import { classifySession, hourlyRateExact, isIncomplete, summarizeMonth } from './calc';
import type { MonthSummary } from './calc';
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

export function buildReport(month: string, sessions: WorkSession[], versions: SettingsVersion[], profile: ReportProfile): MonthReport {
  const summary = summarizeMonth(month, sessions, versions);
  const tz = versions[0].timezone;
  const byDay = new Map<string, ReportDayRow>();
  const ensure = (date: string) => {
    let r = byDay.get(date);
    if (!r) {
      const d = summary.days.find((x) => x.date === date);
      r = { date, weekdayLabel: WD[new Date(date + 'T12:00:00Z').getUTCDay()], sessions: [], regularSeconds: d?.regularSeconds ?? 0, additionalSeconds: d?.additionalSeconds ?? 0, breakSeconds: d?.breakSeconds ?? 0, pending: d?.pending ?? false };
      byDay.set(date, r);
    }
    return r;
  };
  const additionalPeriods: AdditionalPeriod[] = [];
  for (const s of [...sessions].sort((a, b) => a.start - b.start)) {
    const startDate = localDate(s.start, tz);
    const segs: Segment[] = isIncomplete(s) ? [] : classifySession(s, versions);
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
  };
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV no padrão brasileiro (separador ";", decimal ","), com BOM para abrir corretamente no Excel. */
export function reportToCsv(r: MonthReport): string {
  const tz = r.tz;
  const L: (string | number)[][] = [];
  L.push(['Relatório de jornada', r.monthLabel]);
  L.push(['Profissional', r.profile.professionalName]);
  L.push(['Cliente', r.profile.clientName]);
  L.push(['Valor fixo mensal', fmtMoney(r.summary.fixedCents)]);
  L.push(['Divisor nominal (h)', String(r.settings.divisorHours).replace('.', ',')]);
  L.push(['Valor da hora adicional', fmtRate(r.hourlyRate)]);
  L.push(['Fórmula', `${fmtMoney(r.settings.monthlyFeeCents)} ÷ ${r.settings.divisorHours}; adicionais = segundos adicionais ÷ 3600 × valor da hora`]);
  L.push([]);
  L.push(['Data', 'Dia', 'Tipo', 'Entrada', 'Saída', 'Almoço', 'Retorno', 'Outras pausas', 'Regular (h:mm)', 'Adicional (h:mm)', 'Adicional (h decimais)', 'Observações', 'Pendente']);
  for (const d of r.days) {
    if (!d.sessions.length) {
      L.push([fmtDate(d.date), d.weekdayLabel, '(continuação)', '', '', '', '', '', fmtDuration(d.regularSeconds), fmtDuration(d.additionalSeconds), fmtDecimalHours(d.additionalSeconds), '', d.pending ? 'sim' : '']);
      continue;
    }
    d.sessions.forEach(({ session: s, pending }, i) => {
      const lunch = s.breaks.filter((b) => b.kind === 'almoco');
      const others = s.breaks.filter((b) => b.kind !== 'almoco');
      L.push([
        fmtDate(d.date), d.weekdayLabel, s.kind === 'adicional' ? 'Atividade adicional' : 'Jornada',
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
  L.push([]);
  L.push(['Total de horas regulares', fmtDuration(r.summary.regularSeconds)]);
  L.push(['Total de horas adicionais', fmtDuration(r.summary.additionalSeconds), fmtDecimalHours(r.summary.additionalSeconds) + ' h']);
  L.push(['Valor dos adicionais', fmtMoney(r.summary.additionalCents)]);
  L.push(['Valor fixo mensal', fmtMoney(r.summary.fixedCents)]);
  L.push(['Total previsto a receber', fmtMoney(r.summary.totalCents)]);
  L.push(['Registros pendentes', r.pending.length]);
  return '﻿' + L.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export function fmtDate(date: string): string { return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`; }
