// Banco de horas: divisão das horas adicionais do mês entre pagamento e saldo.
// Cada hora creditada guarda o valor da hora do mês de origem; resgates consomem as mais antigas primeiro (PEPS).
import type { MonthSummary } from './calc';
import { additionalValue, dailyQuota, roundHalfUp, settingsFor } from './calc';
import { fmtDuration } from './format';
import { daysOfMonth, monthOf } from './time';
import type { Segment, SettingsVersion } from './types';

/** Fração exata em centavos por segundo, serializável (strings). */
export interface Rate { num: string; den: string }

export interface BankChoice {
  paidPercent: number;     // 0–100 das horas adicionais do mês pagas no próprio mês
  redeemSeconds: number;   // segundos resgatados do saldo e pagos neste mês
  deductSeconds?: number;  // horas que faltaram para a carga diária, abatidas do saldo (não mexe no pagamento)
  compensations?: Compensation[]; // horas compensadas, abatidas das adicionais do mês antes do percentual pago
}

/** Dados de um mês fechado relevantes ao banco. */
export interface ClosedBankMonth { month: string; creditSeconds: number; redeemSeconds: number; creditRate: Rate | null; deductSeconds?: number }
/** 'banco' (padrão) movimenta o saldo; 'mes' abate das horas adicionais do mês da data, sem passar pelo saldo. */
export interface BankAdjustment { id?: string; date: string; seconds: number; reason: string; rate?: Rate | null; scope?: 'banco' | 'mes' }
/** Horas compensadas num dia (positivas), já descontados os estornos. */
export interface Compensation { date: string; seconds: number }
/** Horas gozadas num dia: folga paga pelo saldo ('banco'), pelas adicionais do mês ('mes') ou falta abatida no fechamento ('falta'). */
export interface BankUsage extends Compensation { source: 'banco' | 'mes' | 'falta'; reason: string }

export interface Lot { origin: string; seconds: number; rate: Rate }

export interface RedeemPiece { origin: string; seconds: number; cents: number }

export interface BankResult {
  additionalSeconds: number;
  /** Ausentes em fechamentos anteriores à v1.10.0 (= nenhuma). */
  compensatedSeconds?: number;
  compensations?: Compensation[];
  /** Datas em que o banco de horas foi gozado (ausente em fechamentos anteriores à v1.11.0). */
  usage?: BankUsage[];
  paidPercent: number;
  paidSeconds: number;
  creditSeconds: number;
  creditRate: Rate | null;
  redeemSeconds: number;
  redeemPieces: RedeemPiece[];
  deductSeconds: number;
  deductPieces: RedeemPiece[];
  balanceBefore: number;
  balanceAfter: number;
  paidCents: number;
  redeemCents: number;
  additionalPaidCents: number;
  fullAdditionalCents: number;
  totalCents: number;
}

export const FULL: BankChoice = { paidPercent: 100, redeemSeconds: 0 };

const big = (r: Rate) => ({ n: BigInt(r.num), d: BigInt(r.den) });
function gcd(a: bigint, b: bigint): bigint { a = a < 0n ? -a : a; while (b) [a, b] = [b, a % b]; return a; }
function norm(n: bigint, d: bigint): Rate { const g = gcd(n, d) || 1n; return { num: String(n / g), den: String(d / g) }; }

/** Valor (centavos/segundo) da hora adicional vigente numa data. */
export function rateAt(date: string, versions: SettingsVersion[]): Rate {
  const c = settingsFor(date, versions);
  return norm(BigInt(c.monthlyFeeCents) * 1000n, BigInt(Math.round(c.divisorHours * 1000)) * 3600n);
}

const isBank = (a: BankAdjustment) => a.scope !== 'mes';

type Ev = { key: string; kind: 'lot'; lot: Lot } | { key: string; kind: 'take'; seconds: number };

function events(closed: ClosedBankMonth[], adjustments: BankAdjustment[], versions: SettingsVersion[]): Ev[] {
  const ev: Ev[] = [];
  for (const c of closed) {
    if (c.redeemSeconds > 0) ev.push({ key: `${c.month}-98`, kind: 'take', seconds: c.redeemSeconds });
    if (c.creditSeconds > 0) ev.push({ key: `${c.month}-99`, kind: 'lot', lot: { origin: c.month, seconds: c.creditSeconds, rate: c.creditRate ?? rateAt(`${c.month}-01`, versions) } });
    if ((c.deductSeconds ?? 0) > 0) ev.push({ key: `${c.month}-99d`, kind: 'take', seconds: c.deductSeconds! });
  }
  for (const a of adjustments.filter(isBank)) {
    if (a.seconds > 0) ev.push({ key: a.date, kind: 'lot', lot: { origin: a.date, seconds: a.seconds, rate: a.rate ?? rateAt(a.date, versions) } });
    else if (a.seconds < 0) ev.push({ key: a.date, kind: 'take', seconds: -a.seconds });
  }
  return ev.sort((x, y) => x.key.localeCompare(y.key));
}

function take(lots: Lot[], seconds: number): RedeemPiece[] {
  const pieces: RedeemPiece[] = [];
  let left = seconds;
  while (left > 0 && lots.length) {
    const l = lots[0];
    const s = Math.min(l.seconds, left);
    const { n, d } = big(l.rate);
    pieces.push({ origin: l.origin, seconds: s, cents: roundHalfUp(n * BigInt(s), d) });
    l.seconds -= s; left -= s;
    if (l.seconds === 0) lots.shift();
  }
  return pieces;
}

/** Lotes remanescentes antes do mês (ou após todos os eventos, se month omitido). */
export function lotsBefore(closed: ClosedBankMonth[], adjustments: BankAdjustment[], versions: SettingsVersion[], month?: string): Lot[] {
  return lotsUntil(closed, adjustments, versions, month && `${month}-01`);
}

/** Lotes disponíveis ao fechar o mês: já considera os ajustes lançados dentro dele. */
export function lotsAtClosing(closed: ClosedBankMonth[], adjustments: BankAdjustment[], versions: SettingsVersion[], month: string): Lot[] {
  return lotsUntil(closed, adjustments, versions, `${month}-98`);
}

function lotsUntil(closed: ClosedBankMonth[], adjustments: BankAdjustment[], versions: SettingsVersion[], end?: string): Lot[] {
  const lots: Lot[] = [];
  for (const e of events(closed, adjustments, versions)) {
    if (end && e.key >= end) break;
    if (e.kind === 'lot') lots.push({ ...e.lot });
    else take(lots, e.seconds);
  }
  return lots;
}

export const sumLots = (lots: Lot[]) => lots.reduce((s, l) => s + l.seconds, 0);

export function balanceBefore(month: string, closed: ClosedBankMonth[], adjustments: BankAdjustment[], versions: SettingsVersion[]): number {
  return sumLots(lotsBefore(closed, adjustments, versions, month));
}
export function currentBalance(closed: ClosedBankMonth[], adjustments: BankAdjustment[], versions: SettingsVersion[]): number {
  return sumLots(lotsBefore(closed, adjustments, versions));
}

/** Saldo disponível para abater faltas: saldo anterior − resgate + horas creditadas no próprio mês. */
export function deductAvailable(balance: number, redeemSeconds: number, creditSeconds: number): number {
  return Math.max(0, balance - redeemSeconds + creditSeconds);
}

export function validateChoice(choice: BankChoice, balance: number, creditSeconds = 0, additionalSeconds = Infinity): string | null {
  if (!(choice.paidPercent >= 0 && choice.paidPercent <= 100)) return 'O percentual pago deve estar entre 0% e 100%.';
  if (!Number.isInteger(choice.redeemSeconds) || choice.redeemSeconds < 0) return 'Horas resgatadas inválidas.';
  if (choice.redeemSeconds > Math.max(0, balance)) return 'O resgate é maior que o saldo disponível no banco de horas.';
  const comp = sumSeconds(choice.compensations ?? []);
  if (comp > additionalSeconds) return `As horas compensadas (${fmtDuration(comp)}) passam das adicionais do mês (${fmtDuration(additionalSeconds)}). Estorne a diferença em Ajustes → Banco de horas.`;
  const d = choice.deductSeconds ?? 0;
  if (!Number.isInteger(d) || d < 0) return 'Horas a abater inválidas.';
  if (d > deductAvailable(balance, choice.redeemSeconds, creditSeconds)) return 'O abatimento é maior que o saldo do banco de horas.';
  return null;
}

const sumSeconds = (xs: Array<{ seconds: number }>) => xs.reduce((a, x) => a + x.seconds, 0);

/** Débito líquido por dia (débitos − estornos); dias zerados ou com crédito ficam de fora. */
function debitsByDay(adjustments: BankAdjustment[]): Compensation[] {
  const by = new Map<string, number>();
  for (const a of adjustments) by.set(a.date, (by.get(a.date) ?? 0) - a.seconds);
  return [...by].filter(([, s]) => s > 0).map(([date, seconds]) => ({ date, seconds })).sort((x, y) => x.date.localeCompare(y.date));
}

/** Horas compensadas que abatem as adicionais do mês. */
export function monthCompensations(month: string, adjustments: BankAdjustment[]): Compensation[] {
  return debitsByDay(adjustments.filter((a) => !isBank(a) && monthOf(a.date) === month));
}

export interface DebitPlan { bankSeconds: number; monthSeconds: number; error: string | null }

/** Divide um débito: primeiro o saldo do banco livre a partir da data; o resto sai das adicionais do mês da data. */
export function planDebit(date: string, seconds: number, closed: ClosedBankMonth[], adjustments: BankAdjustment[], monthAdditionalSeconds: number): DebitPlan {
  let balance = 0, free: number | null = null;
  for (const [key, delta] of timeline(closed, adjustments)) {
    if (key > date) free = Math.min(free ?? balance, balance + delta);
    balance += delta;
  }
  const bankSeconds = Math.min(seconds, Math.max(0, free ?? balance));
  const monthSeconds = seconds - bankSeconds;
  const month = monthOf(date);
  const left = Math.max(0, monthAdditionalSeconds - sumSeconds(monthCompensations(month, adjustments)));
  let error: string | null = null;
  if (monthSeconds > 0 && closed.some((c) => c.month === month)) error = `O saldo do banco não cobre o débito e o mês ${month.slice(5)}/${month.slice(0, 4)} está fechado. Reabra o mês para compensar nas horas adicionais dele.`;
  else if (monthSeconds > left) error = `Não há horas suficientes: ${fmtDuration(bankSeconds)} livres no banco e ${fmtDuration(left)} adicionais a compensar no mês.`;
  return { bankSeconds, monthSeconds, error };
}

export interface ShortDay { date: string; quota: number; regular: number; missing: number }

/**
 * Dias úteis do mês (com carga > 0) em que o regular ficou abaixo da carga diária.
 * Só dias com algum registro entram; dias sem registro (folgas) não são presumidos.
 * Faltas já cobertas por débito ou compensação na mesma data não são contadas de novo.
 * Nunca reduz o pagamento: serve só para abater do banco de horas, se houver saldo.
 */
export function monthShortfall(summary: MonthSummary, versions: SettingsVersion[], adjustments: BankAdjustment[] = []): { days: ShortDay[]; seconds: number } {
  const covered = [...debitsByDay(adjustments.filter(isBank)), ...monthCompensations(summary.month, adjustments)];
  const days: ShortDay[] = [];
  for (const date of daysOfMonth(summary.month)) {
    const d = summary.days.find((x) => x.date === date);
    if (!d || d.regularSeconds + d.additionalSeconds === 0) continue;
    const cfg = settingsFor(date, versions);
    if (cfg.rule !== 'diaria') continue;
    const quota = dailyQuota(date, versions);
    const missing = quota - d.regularSeconds - sumSeconds(covered.filter((c) => c.date === date));
    if (quota > 0 && missing > 0) days.push({ date, quota, regular: d.regularSeconds, missing });
  }
  return { days, seconds: days.reduce((a, x) => a + x.missing, 0) };
}

/** Datas em que o banco de horas foi gozado no mês. As faltas são preenchidas em ordem de data até o total abatido. */
export function bankUsage(month: string, adjustments: BankAdjustment[], shortDays: ShortDay[], deductSeconds: number): BankUsage[] {
  const out: BankUsage[] = [];
  for (const source of ['banco', 'mes'] as const) {
    const own = adjustments.filter((a) => isBank(a) === (source === 'banco') && monthOf(a.date) === month);
    for (const d of debitsByDay(own)) {
      out.push({ ...d, source, reason: [...new Set(own.filter((a) => a.date === d.date && a.seconds < 0).map((a) => a.reason))].join('; ') });
    }
  }
  let left = deductSeconds;
  for (const d of shortDays) {
    const seconds = Math.min(left, d.missing);
    if (seconds > 0) out.push({ date: d.date, seconds, source: 'falta', reason: 'Dia com menos horas que a carga diária' });
    left -= seconds;
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

/** Horas pagas no mês para um percentual (arredonda ao segundo). */
export function paidPart(seconds: number, paidPercent: number): number {
  return Number((2n * BigInt(seconds) * BigInt(Math.round(paidPercent * 1000)) + 100_000n) / 200_000n);
}

/**
 * Aplica percentual pago e resgate ao mês. Aritmética exata; arredonda só os totais exibidos.
 * - Horas compensadas: saem das adicionais antes do percentual, sem valor.
 * - Horas do mês pagas: proporcionais ao valor exato das horas adicionais do mês.
 * - Horas creditadas: guardam o valor médio por segundo das horas adicionais do mês (valor de origem).
 * - Resgate: consome os lotes mais antigos, cada um pelo seu valor de origem.
 */
export function applyBank(summary: MonthSummary, segments: Segment[], versions: SettingsVersion[], choice: BankChoice, lots: Lot[]): BankResult {
  const A = summary.additionalSeconds;
  const compensations = choice.compensations ?? [];
  const compensatedSeconds = Math.min(A, sumSeconds(compensations));
  const paidSeconds = paidPart(A - compensatedSeconds, choice.paidPercent);
  const creditSeconds = A - compensatedSeconds - paidSeconds;
  const full = additionalValue(segments.filter((s) => s.date.startsWith(summary.month)), versions).exact;
  let pNum = 0n, pDen = 1n;
  let creditRate: Rate | null = null;
  if (A > 0) {
    pNum = full.num * BigInt(paidSeconds); pDen = full.den * BigInt(A);
    creditRate = norm(full.num, full.den * BigInt(A));
  }
  const before = sumLots(lots);
  const pieces = take(lots.map((l) => ({ ...l })), Math.min(choice.redeemSeconds, before));
  // soma exata do resgate
  let rNum = 0n, rDen = 1n;
  const pool = lots.map((l) => ({ ...l }));
  let left = Math.min(choice.redeemSeconds, before);
  while (left > 0 && pool.length) {
    const l = pool[0]; const s = Math.min(l.seconds, left); const { n, d } = big(l.rate);
    rNum = rNum * d + n * BigInt(s) * rDen; rDen = rDen * d;
    const g = gcd(rNum, rDen); if (g > 1n) { rNum /= g; rDen /= g; }
    l.seconds -= s; left -= s; if (!l.seconds) pool.shift();
  }
  const additionalPaidCents = roundHalfUp(pNum * rDen + rNum * pDen, pDen * rDen);
  // abatimento de faltas: depois do resgate e do crédito do mês, consome os lotes mais antigos (sem valor pago)
  if (creditSeconds > 0 && creditRate) pool.push({ origin: summary.month, seconds: creditSeconds, rate: creditRate });
  const deductSeconds = Math.min(choice.deductSeconds ?? 0, sumLots(pool));
  const deductPieces = take(pool, deductSeconds);
  return {
    additionalSeconds: A, compensatedSeconds, compensations, paidPercent: choice.paidPercent, paidSeconds, creditSeconds, creditRate,
    redeemSeconds: choice.redeemSeconds, redeemPieces: pieces, deductSeconds, deductPieces,
    balanceBefore: before, balanceAfter: before + creditSeconds - choice.redeemSeconds - deductSeconds,
    paidCents: roundHalfUp(pNum, pDen), redeemCents: roundHalfUp(rNum, rDen),
    additionalPaidCents, fullAdditionalCents: summary.additionalCents,
    totalCents: summary.fixedCents + additionalPaidCents,
  };
}

/** Movimentos do saldo em ordem: [data, segundos]. */
function timeline(closed: ClosedBankMonth[], adjustments: BankAdjustment[]): Array<[string, number]> {
  const ev: Array<[string, number]> = [];
  for (const c of closed) {
    if (c.redeemSeconds > 0) ev.push([`${c.month}-98`, -c.redeemSeconds]);
    if (c.creditSeconds > 0) ev.push([`${c.month}-99`, c.creditSeconds]);
    if ((c.deductSeconds ?? 0) > 0) ev.push([`${c.month}-99d`, -c.deductSeconds!]);
  }
  for (const a of adjustments.filter(isBank)) ev.push([a.date, a.seconds]);
  return ev.sort((x, y) => x[0].localeCompare(y[0]) || y[1] - x[1]);
}

/** Mesma regra do banco de dados: o saldo nunca fica negativo em nenhum ponto da linha do tempo. */
export function checkTimeline(closed: ClosedBankMonth[], adjustments: BankAdjustment[]): string | null {
  let b = 0;
  for (const [k, d] of timeline(closed, adjustments)) { b += d; if (b < 0) return `Saldo do banco de horas ficaria negativo (em ${k.slice(0, 7)}). Ajuste os resgates.`; }
  return null;
}
