import type { Break, Category, Segment, SettingsVersion, WorkSession } from './types';
import { addDays, localDate, monthOf, parseHHMM, weekday, zonedToUtc } from './time';

/** Versão de parâmetros vigente numa data local. */
export function settingsFor(date: string, versions: SettingsVersion[]): SettingsVersion {
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  let cur = sorted[0];
  for (const v of sorted) if (v.effectiveFrom <= date) cur = v;
  return cur;
}

/** Trunca para segundos inteiros (precisão do app). */
export const toSec = (ms: number) => Math.floor(ms / 1000) * 1000;

/** Intervalos efetivamente trabalhados de uma sessão (sessão menos pausas). */
export function workIntervals(s: WorkSession, now?: number): Array<[number, number]> {
  const end = s.end ?? now;
  if (end == null) return [];
  const breaks = s.breaks
    .map((b) => [b.start, b.end ?? (s.end == null ? now ?? b.start : b.start)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  let cursor = s.start;
  for (const [bs, be] of breaks) {
    if (bs > cursor) out.push([cursor, Math.min(bs, end)]);
    cursor = Math.max(cursor, be);
    if (cursor >= end) break;
  }
  if (end > cursor) out.push([cursor, end]);
  return out.filter(([a, b]) => b > a);
}

/** Classifica um intervalo trabalhado em trechos regulares/adicionais, dividindo por dia local. */
export function classifyInterval(sessionId: string, a: number, b: number, versions: SettingsVersion[]): Segment[] {
  const tz = settingsFor(localDate(a, versions[0].timezone), versions).timezone;
  const segs: Segment[] = [];
  let date = localDate(a, tz);
  while (true) {
    const dayStart = zonedToUtc(date, 0, tz);
    const dayEnd = zonedToUtc(addDays(date, 1), 0, tz);
    const s = Math.max(a, dayStart), e = Math.min(b, dayEnd);
    if (e > s) {
      const cfg = settingsFor(date, versions);
      const windows = (cfg.holidays?.[date] ? [] : cfg.schedule[weekday(date)] || [])
        .map((r) => [zonedToUtc(date, parseHHMM(r.start), tz), zonedToUtc(date, parseHHMM(r.end), tz)] as [number, number])
        .sort((x, y) => x[0] - y[0]);
      let cursor = s;
      for (const [ws, we] of windows) {
        const is = Math.max(cursor, ws), ie = Math.min(e, we);
        if (ie > is) {
          if (is > cursor) segs.push(seg(sessionId, date, cursor, is, 'adicional'));
          segs.push(seg(sessionId, date, is, ie, 'regular'));
          cursor = ie;
        }
      }
      if (e > cursor) segs.push(seg(sessionId, date, cursor, e, 'adicional'));
    }
    if (dayEnd >= b) break;
    date = addDays(date, 1);
  }
  return segs;
}

function seg(sessionId: string, date: string, start: number, end: number, category: Category): Segment {
  return { sessionId, date, start, end, category, seconds: Math.round((end - start) / 1000) };
}

/** Classificação de uma sessão isolada pelo horário das faixas (sem a regra de carga diária). */
export function classifySession(s: WorkSession, versions: SettingsVersion[], now?: number): Segment[] {
  return workIntervals(s, now).flatMap(([a, b]) => classifyInterval(s.id, a, b, versions));
}

/** Carga diária regular de uma data (soma das faixas do dia; 0 em fim de semana/feriado). */
export function dailyQuota(date: string, versions: SettingsVersion[]): number {
  const cfg = settingsFor(date, versions);
  if (cfg.holidays?.[date]) return 0;
  return (cfg.schedule[weekday(date)] || []).reduce((a, r) => a + parseHHMM(r.end) - parseHHMM(r.start), 0);
}

function splitSeg(g: Segment, at: number): [Segment, Segment] {
  return [seg(g.sessionId, g.date, g.start, at, g.category), seg(g.sessionId, g.date, at, g.end, g.category)];
}

/**
 * Classifica todas as sessões considerando a regra de cada dia.
 * - Regra 'faixas': pelo horário.
 * - Regra 'diaria': por dia útil, até a carga diária (ex. 8h) é regular e o excedente é adicional. Os minutos dentro
 *   das faixas sugeridas contam primeiro; se faltar para a carga, minutos fora delas completam em ordem cronológica.
 *   Fim de semana e feriado: tudo adicional. Sem compensação entre dias.
 * Sessões incompletas são ignoradas, exceto a sessão aberta quando `now` é informado (painel ao vivo).
 */
export function classifyAll(sessions: WorkSession[], versions: SettingsVersion[], now?: number): Segment[] {
  const kindOf = new Map<string, WorkSession['kind']>();
  const raw: Segment[] = [];
  for (const s of sessions) {
    const live = s.end == null && now != null;
    if (isIncomplete(s) && !live) continue;
    kindOf.set(s.id, s.kind);
    raw.push(...classifySession(s, versions, live ? now : undefined));
  }
  const byDate = new Map<string, Segment[]>();
  for (const g of raw) { const l = byDate.get(g.date) ?? []; l.push(g); byDate.set(g.date, l); }
  const out: Segment[] = [];
  for (const [date, list] of byDate) {
    const cfg = settingsFor(date, versions);
    if (cfg.rule !== 'diaria') { out.push(...list); continue; }
    const quota = dailyQuota(date, versions);
    const extraAlways = cfg.extraAlwaysAdditional === true;
    const counts = (g: Segment) => !(extraAlways && kindOf.get(g.sessionId) === 'adicional');
    const fixed = list.filter((g) => !counts(g)).map((g) => ({ ...g, category: 'adicional' as const }));
    let pool = list.filter(counts).sort((a, b) => a.start - b.start);
    // 1) regulares dentro das faixas (limitados à carga; o que passar vira adicional, do fim para o começo)
    let regIn = pool.filter((g) => g.category === 'regular').reduce((a, g) => a + g.seconds, 0);
    if (regIn > quota) {
      let over = regIn - quota;
      const next: Segment[] = [];
      for (const g of [...pool].reverse()) {
        if (over > 0 && g.category === 'regular') {
          if (g.seconds <= over) { next.push({ ...g, category: 'adicional' }); over -= g.seconds; continue; }
          const [a, b] = splitSeg(g, g.end - over * 1000);
          next.push({ ...b, category: 'adicional' }, a); over = 0; continue;
        }
        next.push(g);
      }
      pool = next.reverse(); regIn = quota;
    }
    // 2) completa a carga com minutos fora das faixas, em ordem cronológica
    let need = quota - regIn;
    const res: Segment[] = [];
    for (const g of pool) {
      if (need > 0 && g.category === 'adicional') {
        if (g.seconds <= need) { res.push({ ...g, category: 'regular' }); need -= g.seconds; continue; }
        const [a, b] = splitSeg(g, g.start + need * 1000);
        res.push({ ...a, category: 'regular' }, b); need = 0; continue;
      }
      res.push(g);
    }
    out.push(...res, ...fixed);
  }
  return out.sort((a, b) => a.start - b.start);
}

export function isIncomplete(s: WorkSession): boolean {
  return s.end == null || s.breaks.some((b) => b.end == null);
}

/** Sessão aberta agora (iniciada há menos de 24h): está em andamento, não é pendência. */
export function ongoingSession(sessions: WorkSession[], now: number): WorkSession | undefined {
  const s = sessions.find((x) => x.end == null);
  return s && s.start <= now && now - s.start < 24 * 3600_000 ? s : undefined;
}

export interface DaySummary {
  date: string;
  regularSeconds: number;
  additionalSeconds: number;
  breakSeconds: number;
  segments: Segment[];
  pending: boolean;
}

export interface Money { cents: number; exact: { num: bigint; den: bigint } }

/** Soma exata de frações para valores monetários (sem arredondamento intermediário). */
export function additionalValue(segments: Segment[], versions: SettingsVersion[]): Money {
  let num = 0n, den = 1n;
  for (const s of segments) {
    if (s.category !== 'adicional') continue;
    const cfg = settingsFor(s.date, versions);
    // valor = seg × fee / (divisor × 3600); divisor em milésimos para permitir decimais
    const divMilli = BigInt(Math.round(cfg.divisorHours * 1000));
    const n = BigInt(s.seconds) * BigInt(cfg.monthlyFeeCents) * 1000n;
    const d = divMilli * 3600n;
    num = num * d + n * den;
    den = den * d;
    const g = gcd(num, den); if (g > 1n) { num /= g; den /= g; }
  }
  return { cents: roundHalfUp(num, den), exact: { num, den } };
}

export function roundHalfUp(num: bigint, den: bigint): number {
  if (num < 0n) return -roundHalfUp(-num, den);
  return Number((2n * num + den) / (2n * den));
}

function gcd(a: bigint, b: bigint): bigint { a = a < 0n ? -a : a; while (b) { [a, b] = [b, a % b]; } return a; }

export function hourlyRateExact(cfg: SettingsVersion): number {
  return cfg.monthlyFeeCents / 100 / cfg.divisorHours;
}

export interface MonthSummary {
  month: string;
  settings: SettingsVersion;      // vigente no 1º dia do mês (valor fixo)
  days: DaySummary[];
  regularSeconds: number;
  additionalSeconds: number;
  additionalCents: number;
  fixedCents: number;
  totalCents: number;
  pendingSessions: WorkSession[];
}

function breakSecondsByDate(s: WorkSession, versions: SettingsVersion[], now?: number): Map<string, number> {
  const m = new Map<string, number>();
  const tz = versions[0].timezone;
  for (const b of s.breaks) {
    const end = b.end ?? (s.end == null ? now : undefined);
    if (end == null || end <= b.start) continue;
    for (const piece of classifyInterval(s.id, b.start, end, versions)) {
      m.set(piece.date, (m.get(piece.date) || 0) + piece.seconds);
    }
  }
  void tz;
  return m;
}

/**
 * Resumo mensal. Sessões incompletas não entram nos totais (só são sinalizadas),
 * a menos que `now` seja passado (painel ao vivo da sessão em curso).
 * `ongoingId`: sessão em andamento, que não é sinalizada como pendente.
 */
export function summarizeMonth(month: string, sessions: WorkSession[], versions: SettingsVersion[], now?: number, ongoingId?: string): MonthSummary {
  const days = new Map<string, DaySummary>();
  const all: Segment[] = [];
  const pendingSessions: WorkSession[] = [];
  const getDay = (d: string) => {
    let x = days.get(d);
    if (!x) { x = { date: d, regularSeconds: 0, additionalSeconds: 0, breakSeconds: 0, segments: [], pending: false }; days.set(d, x); }
    return x;
  };
  const tz = versions[0].timezone;
  const counted: WorkSession[] = [];
  for (const s of sessions) {
    const incomplete = isIncomplete(s);
    const live = incomplete && now != null && isLiveCandidate(s);
    if (incomplete) {
      const d = localDate(s.start, tz);
      if (monthOf(d) === month && s.id !== ongoingId) { pendingSessions.push(s); getDay(d).pending = true; }
      if (!live) continue;
    }
    counted.push(s);
    for (const [d, secs] of breakSecondsByDate(s, versions, live ? now : undefined)) {
      if (monthOf(d) === month) getDay(d).breakSeconds += secs;
    }
  }
  for (const sg of classifyAll(counted, versions, now)) {
    if (monthOf(sg.date) !== month) continue;
    const day = getDay(sg.date);
    day.segments.push(sg);
    if (sg.category === 'regular') day.regularSeconds += sg.seconds; else day.additionalSeconds += sg.seconds;
    all.push(sg);
  }
  const settings = settingsFor(`${month}-01`, versions);
  const add = additionalValue(all, versions);
  const regularSeconds = all.filter((s) => s.category === 'regular').reduce((a, s) => a + s.seconds, 0);
  const additionalSeconds = all.filter((s) => s.category === 'adicional').reduce((a, s) => a + s.seconds, 0);
  return {
    month, settings,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    regularSeconds, additionalSeconds,
    additionalCents: add.cents,
    fixedCents: settings.monthlyFeeCents,
    totalCents: settings.monthlyFeeCents + add.cents,
    pendingSessions,
  };
}

/** Só a sessão aberta (sem fim) conta ao vivo; pausas abertas em sessão já encerrada continuam pendentes. */
function isLiveCandidate(s: WorkSession): boolean { return s.end == null; }

// ---------- Validações de consistência ----------

export interface ValidationError { code: string; message: string }

export function validateSession(s: WorkSession): ValidationError[] {
  const errs: ValidationError[] = [];
  if (s.end != null && s.end <= s.start) errs.push({ code: 'end_before_start', message: 'O encerramento deve ser depois do início.' });
  const bs = [...s.breaks].sort((a, b) => a.start - b.start);
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (b.start < s.start || (s.end != null && b.start >= s.end)) errs.push({ code: 'break_outside', message: 'Pausa fora do período da sessão.' });
    if (b.end != null && b.end <= b.start) errs.push({ code: 'break_end_before_start', message: 'O fim da pausa deve ser depois do início.' });
    if (b.end != null && s.end != null && b.end > s.end) errs.push({ code: 'break_outside', message: 'Pausa termina depois do encerramento.' });
    if (b.end == null && i < bs.length - 1) errs.push({ code: 'break_open', message: 'Há uma pausa sem retorno antes de outra pausa.' });
    const nx = bs[i + 1];
    if (nx && b.end != null && nx.start < b.end) errs.push({ code: 'break_overlap', message: 'Pausas sobrepostas.' });
  }
  return errs;
}

/** Impede sessões sobrepostas e mais de uma sessão aberta. */
export function validateNoOverlap(candidate: WorkSession, others: WorkSession[]): ValidationError[] {
  const errs: ValidationError[] = [];
  const cEnd = candidate.end ?? Infinity;
  for (const o of others) {
    if (o.id === candidate.id) continue;
    const oEnd = o.end ?? Infinity;
    if (candidate.end == null && o.end == null) { errs.push({ code: 'two_open', message: 'Já existe uma jornada/atividade em aberto.' }); continue; }
    if (candidate.start < oEnd && o.start < cEnd) errs.push({ code: 'overlap', message: 'O período se sobrepõe a outro registro.' });
  }
  return errs;
}

export type State = 'sem_registro' | 'trabalhando' | 'em_pausa' | 'encerrada';

export function currentState(sessions: WorkSession[]): { state: State; session?: WorkSession; openBreak?: Break } {
  const open = sessions.find((s) => s.end == null);
  if (open) {
    const ob = open.breaks.find((b) => b.end == null);
    return ob ? { state: 'em_pausa', session: open, openBreak: ob } : { state: 'trabalhando', session: open };
  }
  return { state: sessions.length ? 'encerrada' : 'sem_registro' };
}
