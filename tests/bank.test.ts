import { describe, it, expect } from 'vitest';
import { summarizeMonth, classifySession } from '../src/domain/calc';
import { applyBank, balanceBefore, currentBalance, lotsBefore, validateChoice, FULL } from '../src/domain/bank';
import type { ClosedBankMonth } from '../src/domain/bank';
import { DEFAULT_SETTINGS } from '../src/domain/types';
import type { WorkSession } from '../src/domain/types';
import { zonedToUtc, parseHHMM } from '../src/domain/time';

const V = [DEFAULT_SETTINGS];
const at = (d: string, t: string) => zonedToUtc(d, parseHHMM(t), 'America/Sao_Paulo');
const H = 3600;
function month(sessions: WorkSession[], m = '2026-12') {
  const summary = summarizeMonth(m, sessions, V);
  const segs = sessions.flatMap((s) => classifySession(s, V));
  return { summary, segs };
}
// 10h adicionais: sábado 08h–18h
const ten: WorkSession[] = [{ id: 's', kind: 'jornada', start: at('2026-12-12', '08:00'), end: at('2026-12-12', '18:00'), breaks: [] }];

describe('Banco de horas', () => {
  it('100% pago = comportamento original', () => {
    const { summary, segs } = month(ten);
    const r = applyBank(summary, segs, V, FULL, []);
    expect(r.paidSeconds).toBe(10 * H); expect(r.creditSeconds).toBe(0);
    expect(r.additionalPaidCents).toBe(summary.additionalCents);
    expect(r.totalCents).toBe(summary.totalCents);
  });
  it('10h com 50% pago → 5h pagas (R$ 476,19) e 5h para o banco', () => {
    const { summary, segs } = month(ten);
    const r = applyBank(summary, segs, V, { paidPercent: 50, redeemSeconds: 0 }, []);
    expect(r.paidSeconds).toBe(5 * H); expect(r.creditSeconds).toBe(5 * H);
    expect(r.additionalPaidCents).toBe(47619); // 5 × 95,238095…
    expect(r.totalCents).toBe(1_647_619);
    expect(r.balanceAfter).toBe(5 * H);
  });
  it('resgate usa o valor do mês de origem, mais antigas primeiro', () => {
    // dez/26: 5h creditadas a 16000/168; jan/27 reajuste para 20000/168, 2h creditadas
    const V2 = [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, effectiveFrom: '2027-01-01', monthlyFeeCents: 2_000_000 }];
    const dec = applyBank(summarizeMonth('2026-12', ten, V2), ten.flatMap((s) => classifySession(s, V2)), V2, { paidPercent: 50, redeemSeconds: 0 }, []);
    const closed: ClosedBankMonth[] = [{ month: '2026-12', creditSeconds: dec.creditSeconds, redeemSeconds: 0, creditRate: dec.creditRate }];
    const jan: WorkSession[] = [{ id: 'j', kind: 'jornada', start: at('2027-01-09', '09:00'), end: at('2027-01-09', '13:00'), breaks: [] }];
    const js = summarizeMonth('2027-01', jan, V2), jsegs = jan.flatMap((s) => classifySession(s, V2));
    const janR = applyBank(js, jsegs, V2, { paidPercent: 50, redeemSeconds: 0 }, lotsBefore(closed, [], V2, '2027-01'));
    closed.push({ month: '2027-01', creditSeconds: janR.creditSeconds, redeemSeconds: 0, creditRate: janR.creditRate });
    expect(balanceBefore('2027-02', closed, [], V2)).toBe(7 * H);
    // fev: resgata 6h → 5h de dez (95,238…) + 1h de jan (119,047…) = 476,19 + 119,05 = 595,24
    const feb: WorkSession[] = [];
    const r = applyBank(summarizeMonth('2027-02', feb, V2), [], V2, { paidPercent: 100, redeemSeconds: 6 * H }, lotsBefore(closed, [], V2, '2027-02'));
    expect(r.redeemPieces.map((p) => [p.origin, p.seconds])).toEqual([['2026-12', 5 * H], ['2027-01', H]]);
    expect(r.redeemCents).toBe(59524);
    expect(r.totalCents).toBe(2_000_000 + 59524);
    expect(r.balanceAfter).toBe(H);
  });
  it('arredonda só no total (1h30 em 100% → 142,86)', () => {
    const s: WorkSession[] = [{ id: 'x', kind: 'jornada', start: at('2026-12-12', '09:00'), end: at('2026-12-12', '10:30'), breaks: [] }];
    const { summary, segs } = month(s);
    expect(applyBank(summary, segs, V, FULL, []).additionalPaidCents).toBe(14286);
  });
  it('validações e saldo com ajustes', () => {
    expect(validateChoice({ paidPercent: 120, redeemSeconds: 0 }, 0)).toMatch(/entre 0% e 100%/);
    expect(validateChoice({ paidPercent: 100, redeemSeconds: 3601 }, 3600)).toMatch(/maior que o saldo/);
    expect(validateChoice({ paidPercent: 50, redeemSeconds: 3600 }, 3600)).toBeNull();
    expect(currentBalance([{ month: '2026-12', creditSeconds: 5 * H, redeemSeconds: 0, creditRate: null }, { month: '2027-01', creditSeconds: 0, redeemSeconds: H, creditRate: null }], [{ date: '2027-02-05', seconds: -H, reason: 'acerto' }], V)).toBe(3 * H);
  });
});
