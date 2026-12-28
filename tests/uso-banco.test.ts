import { describe, it, expect } from 'vitest';
import { classifyAll, summarizeMonth } from '../src/domain/calc';
import { applyBank, bankUsage, lotsAtClosing, sumLots } from '../src/domain/bank';
import type { BankAdjustment, ClosedBankMonth } from '../src/domain/bank';
import { buildReport, reportToCsv, usageRows } from '../src/domain/report';
import { hoursOnlySnapshot } from '../src/data/repo';
import { DEFAULT_SETTINGS } from '../src/domain/types';
import type { WorkSession } from '../src/domain/types';
import { zonedToUtc, parseHHMM } from '../src/domain/time';

const V = [DEFAULT_SETTINGS];
const H = 3600;
const at = (d: string, t: string) => zonedToUtc(d, parseHHMM(t), 'America/Sao_Paulo');
const sat: WorkSession = { id: 's', kind: 'jornada', start: at('2026-12-12', '08:00'), end: at('2026-12-12', '18:00'), breaks: [] };
const mes: BankAdjustment = { date: '2026-12-24', seconds: -4 * H, reason: 'Compensado Natal', scope: 'mes' };
const banco: BankAdjustment = { date: '2026-12-10', seconds: -2 * H, reason: 'Folga', scope: 'banco' };
const nov: ClosedBankMonth = { month: '2026-11', creditSeconds: 3 * H, redeemSeconds: 0, creditRate: null };
const short = [{ date: '2026-12-07', quota: 8 * H, regular: 7 * H, missing: H }, { date: '2026-12-15', quota: 8 * H, regular: 5 * H, missing: 3 * H }];

function report(adj: BankAdjustment[]) {
  const bank = applyBank(summarizeMonth('2026-12', [sat], V), classifyAll([sat], V), V, { paidPercent: 100, redeemSeconds: 0, compensations: [{ date: '2026-12-24', seconds: 4 * H }] }, []);
  return buildReport('2026-12', [sat], V, { professionalName: 'F', clientName: 'A' }, { ...bank, usage: bankUsage('2026-12', adj, [], 0) });
}

describe('Datas em que o banco de horas foi gozado', () => {
  it('lista por data as folgas do saldo e das adicionais do mês, com motivo', () => {
    expect(bankUsage('2026-12', [mes, banco, { ...banco, date: '2026-11-10' }], [], 0)).toEqual([
      { date: '2026-12-10', seconds: 2 * H, source: 'banco', reason: 'Folga' },
      { date: '2026-12-24', seconds: 4 * H, source: 'mes', reason: 'Compensado Natal' },
    ]);
  });
  it('estorno retira a data e crédito não aparece', () => {
    expect(bankUsage('2026-12', [mes, { ...mes, seconds: 4 * H, reason: 'Estorno' }, { ...banco, seconds: H }], [], 0)).toEqual([]);
  });
  it('faltas abatidas no fechamento entram pelas datas, até o total abatido', () => {
    expect(bankUsage('2026-12', [], short, 2 * H)).toMatchObject([
      { date: '2026-12-07', seconds: H, source: 'falta' }, { date: '2026-12-15', seconds: H, source: 'falta' },
    ]);
  });
  it('CSV da aprovação traz data, horas, origem e motivo', () => {
    const csv = reportToCsv(report([mes]), { hoursOnly: true });
    expect(csv).toContain('Banco de horas gozado');
    expect(csv).toContain('24/12/2026;quinta;4h00;Adicionais do mês;Compensado Natal');
    expect(csv).not.toContain('R$');
  });
  it('fechamento da v1.10.0, sem a lista, usa as datas compensadas', () => {
    const r = report([mes]); delete r.bank!.usage;
    expect(usageRows(r)).toEqual([['24/12/2026', 'quinta', '4h00', 'Adicionais do mês', '']]);
  });
  it('a cópia enviada ao aprovador mantém as datas', () => {
    const snap = hoursOnlySnapshot({ month: '2026-12', sessions: [], settings: V, profile: { professionalName: 'F', clientName: 'A' }, totals: { regularSeconds: 0, additionalSeconds: 0, additionalCents: 0, fixedCents: 0, totalCents: 0 }, createdAt: 0, bank: report([mes]).bank });
    expect(snap.bank?.usage).toHaveLength(1);
  });
  it('saldo no fechamento já desconta as folgas lançadas no mês', () => {
    expect(sumLots(lotsAtClosing([nov], [banco, mes, { ...banco, date: '2027-01-05', seconds: -H }], V, '2026-12'))).toBe(H);
  });
});
