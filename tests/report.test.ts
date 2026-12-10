import { describe, it, expect } from 'vitest';
import { buildReport, reportToCsv } from '../src/domain/report';
import { DEFAULT_SETTINGS } from '../src/domain/types';
import type { WorkSession } from '../src/domain/types';
import { zonedToUtc, parseHHMM } from '../src/domain/time';

const at = (d: string, t: string) => zonedToUtc(d, parseHHMM(t), 'America/Sao_Paulo');
const sessions: WorkSession[] = [
  { id: 'a', kind: 'jornada', start: at('2026-12-07', '08:30'), end: at('2026-12-07', '18:00'), breaks: [{ id: 'b', kind: 'almoco', start: at('2026-12-07', '12:00'), end: at('2026-12-07', '13:30') }] },
  { id: 'c', kind: 'adicional', start: at('2026-12-07', '20:00'), end: at('2026-12-07', '21:30'), note: 'Chamado #123; deploy', breaks: [] },
  { id: 'd', kind: 'jornada', start: at('2026-12-08', '08:30'), end: null, breaks: [] },
];

describe('Relatório mensal', () => {
  const r = buildReport('2026-12', sessions, [DEFAULT_SETTINGS], { professionalName: 'Fulano', clientName: 'ACME' });
  it('totais e pendências', () => {
    expect(r.summary.additionalSeconds).toBe(5400);
    expect(r.summary.totalCents).toBe(1_614_286);
    expect(r.pending.map((s) => s.id)).toEqual(['d']);
    expect(r.additionalPeriods).toHaveLength(1);
    expect(r.additionalPeriods[0].note).toContain('Chamado #123');
  });
  it('CSV pt-BR com totais e observações escapadas', () => {
    const csv = reportToCsv(r);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"Chamado #123; deploy"');
    expect(csv).toContain('Total previsto a receber;R$');
    expect(csv).toMatch(/Valor dos adicionais;R\$\s142,86/);
    expect(csv).toContain('SEM ENCERRAMENTO');
    expect(csv).toContain('Registros pendentes;1');
  });
});
