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
    expect(csv).toMatch(/Valor dos adicionais pagos;R\$\s142,86/);
    expect(csv).toContain('SEM ENCERRAMENTO');
    expect(csv).toContain('Registros pendentes;1');
  });
});

import { fillTemplate, mailtoUrl, DEFAULT_BODY } from '../src/ui/email';
describe('E-mail de aprovação', () => {
  const r = buildReport('2026-12', sessions, [DEFAULT_SETTINGS], { professionalName: 'Fulano', clientName: 'ACME' });
  it('preenche o modelo com valores e link', () => {
    const body = fillTemplate(DEFAULT_BODY, r, { professionalName: 'Fulano', clientName: 'ACME', approverName: 'Gestora' }, 'https://x/#/aprovar/abc');
    expect(body).toContain('Olá, Gestora.');
    expect(body).toContain('Dezembro de 2026');
    expect(body).toMatch(/Total previsto: R\$\s16\.142,86/);
    expect(body).toContain('Horas adicionais apuradas: 1h30 (1,50 h)');
    expect(body).toContain('https://x/#/aprovar/abc');
  });
  it('monta mailto com cópia', () => {
    const u = mailtoUrl('chefe@empresa.com', 'a@x.com; b@y.com', 'Assunto á', 'Corpo');
    expect(u.startsWith('mailto:chefe@empresa.com?cc=a%40x.com%2Cb%40y.com&subject=Assunto%20%C3%A1')).toBe(true);
  });
});
