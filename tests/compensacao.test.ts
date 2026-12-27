import { describe, it, expect } from 'vitest';
import { classifyAll, summarizeMonth } from '../src/domain/calc';
import { applyBank, checkTimeline, currentBalance, monthCompensations, monthShortfall, planDebit, validateChoice } from '../src/domain/bank';
import type { BankAdjustment, ClosedBankMonth } from '../src/domain/bank';
import { bankLines, buildReport } from '../src/domain/report';
import { DEFAULT_BODY, fillTemplate } from '../src/ui/email';
import { LocalRepo } from '../src/data/localRepo';
import { DEFAULT_SETTINGS } from '../src/domain/types';
import type { WorkSession } from '../src/domain/types';
import { zonedToUtc, parseHHMM } from '../src/domain/time';

const V = [DEFAULT_SETTINGS];
const H = 3600;
const at = (d: string, t: string) => zonedToUtc(d, parseHHMM(t), 'America/Sao_Paulo');
// sábado 12/12: 10h adicionais; quinta 24/12: 4h trabalhadas (faltam 4h)
const sat: WorkSession = { id: 's', kind: 'jornada', start: at('2026-12-12', '08:00'), end: at('2026-12-12', '18:00'), breaks: [] };
const eve: WorkSession = { id: 'n', kind: 'jornada', start: at('2026-12-24', '08:00'), end: at('2026-12-24', '12:00'), breaks: [] };
const natal: BankAdjustment = { date: '2026-12-24', seconds: -4 * H, reason: 'Compensado Natal', scope: 'mes' };
const nov: ClosedBankMonth = { month: '2026-11', creditSeconds: 3 * H, redeemSeconds: 0, creditRate: null };
const apply = (sessions: WorkSession[], paidPercent: number, adj: BankAdjustment[]) =>
  applyBank(summarizeMonth('2026-12', sessions, V), classifyAll(sessions, V), V, { paidPercent, redeemSeconds: 0, compensations: monthCompensations('2026-12', adj) }, []);

describe('Horas compensadas do mês', () => {
  it('sem saldo no banco, o débito inteiro sai das adicionais do mês', () => {
    expect(planDebit('2026-12-24', 4 * H, [], [], 10 * H)).toEqual({ bankSeconds: 0, monthSeconds: 4 * H, error: null });
  });
  it('usa primeiro o saldo do banco e completa com o mês', () => {
    expect(planDebit('2026-12-24', 4 * H, [nov], [], 10 * H)).toMatchObject({ bankSeconds: 3 * H, monthSeconds: H, error: null });
    expect(planDebit('2026-12-24', 2 * H, [nov], [], 10 * H)).toMatchObject({ bankSeconds: 2 * H, monthSeconds: 0 });
  });
  it('não usa saldo do banco já comprometido depois da data', () => {
    const later: BankAdjustment = { date: '2026-12-28', seconds: -2 * H, reason: 'x' };
    expect(planDebit('2026-12-24', 4 * H, [nov], [later], 10 * H)).toMatchObject({ bankSeconds: H, monthSeconds: 3 * H });
  });
  it('recusa quando passa das adicionais do mês, contando o que já foi compensado', () => {
    expect(planDebit('2026-12-24', 4 * H, [], [], 3 * H).error).toMatch(/3h00/);
    expect(planDebit('2026-12-28', 4 * H, [], [natal], 7 * H).error).toMatch(/3h00/);
  });
  it('mês fechado só aceita débito coberto pelo banco', () => {
    expect(planDebit('2026-11-20', H, [nov], [], 10 * H).error).toMatch(/fechado/);
  });
  it('não mexe no saldo do banco', () => {
    expect(checkTimeline([], [natal])).toBeNull();
    expect(currentBalance([nov], [natal], V)).toBe(3 * H);
  });
  it('soma por dia e o estorno cancela', () => {
    expect(monthCompensations('2026-12', [natal, { ...natal, seconds: -H }])).toEqual([{ date: '2026-12-24', seconds: 5 * H }]);
    expect(monthCompensations('2026-12', [natal, { ...natal, seconds: 4 * H }])).toEqual([]);
    expect(monthCompensations('2027-01', [natal])).toEqual([]);
  });
  it('100% pago: 10h − 4h = 6h pagas (R$ 571,43) e o fixo não muda', () => {
    const r = apply([sat], 100, [natal]);
    expect(r).toMatchObject({ additionalSeconds: 10 * H, compensatedSeconds: 4 * H, paidSeconds: 6 * H, creditSeconds: 0 });
    expect(r.additionalPaidCents).toBe(57143);
    expect(r.totalCents).toBe(1_657_143);
  });
  it('percentual pago incide sobre o que sobra após a compensação', () => {
    const r = apply([sat], 50, [natal]);
    expect(r).toMatchObject({ paidSeconds: 3 * H, creditSeconds: 3 * H, balanceAfter: 3 * H });
    expect(r.additionalPaidCents).toBe(28571);
  });
  it('fechamento é barrado se as compensadas passarem das adicionais', () => {
    const c = { paidPercent: 100, redeemSeconds: 0, compensations: [{ date: '2026-12-24', seconds: 4 * H }] };
    expect(validateChoice(c, 0, 0, 3 * H)).toMatch(/compensadas/);
    expect(validateChoice(c, 0, 0, 4 * H)).toBeNull();
  });
  it('a falta de 24/12 já compensada não é sugerida de novo', () => {
    const s = summarizeMonth('2026-12', [sat, eve], V);
    expect(monthShortfall(s, V).seconds).toBe(4 * H);
    expect(monthShortfall(s, V, [natal]).seconds).toBe(0);
    expect(monthShortfall(s, V, [{ ...natal, seconds: -3 * H }]).days).toMatchObject([{ date: '2026-12-24', missing: H }]);
    expect(monthShortfall(s, V, [{ ...natal, scope: 'banco' }]).seconds).toBe(0);
  });
  it('relatório e e-mail mostram as compensadas sem valores', () => {
    const r = buildReport('2026-12', [sat], V, { professionalName: 'F', clientName: 'A' }, apply([sat], 100, [natal]));
    const lines = Object.fromEntries(bankLines(r, { hoursOnly: true }));
    expect(lines['Horas compensadas (abatidas das adicionais)']).toBe('4h00 (24/12)');
    expect(lines['Horas do mês pagas']).toContain('6h00');
    const p = { professionalName: 'F', clientName: 'A' };
    expect(fillTemplate(DEFAULT_BODY, r, p, 'L', { hoursOnly: true })).toContain('Horas compensadas: 4h00');
    expect(fillTemplate(DEFAULT_BODY, { ...r, bank: undefined }, p, 'L', { hoursOnly: true })).not.toContain('compensadas');
  });
  it('repositório local grava as partes juntas e protege mês fechado', async () => {
    const m = new Map<string, string>();
    const repo = new LocalRepo({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } } as unknown as Storage);
    await repo.addBankAdjustments([natal]);
    expect((await repo.load()).bankAdjustments).toMatchObject([{ seconds: -4 * H, scope: 'mes' }]);
    await expect(repo.addBankAdjustments([natal, { ...natal, scope: 'banco' }])).rejects.toThrow(/negativo/);
    expect((await repo.load()).bankAdjustments).toHaveLength(1);
    await repo.closeMonth('2026-12', {} as never, { paidPercent: 100, creditSeconds: 0, redeemSeconds: 0, creditRate: null });
    await expect(repo.addBankAdjustments([{ ...natal, seconds: 4 * H }])).rejects.toThrow(/fechado/);
  });
});
