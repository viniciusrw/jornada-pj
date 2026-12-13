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
  it('preenche o modelo só com horas e link', () => {
    const body = fillTemplate(DEFAULT_BODY, r, { professionalName: 'Fulano', clientName: 'ACME', approverName: 'Gestora' }, 'https://x/#/aprovar/abc', { hoursOnly: true });
    expect(body).toContain('Olá, Gestora.');
    expect(body).toContain('Dezembro de 2026');
    expect(body).toContain('Horas adicionais: 1h30 (1,50 h)');
    expect(body).toContain('https://x/#/aprovar/abc');
    expect(body).not.toContain('R$');
  });
  it('modelo antigo com valores: linhas de R$ e banco são retiradas no envio', () => {
    const old = 'Olá.\nHoras: {horas_adicionais}\nValor: {valor_adicionais}\nTotal previsto: {total}\nSaldo: {saldo_banco}\n{link}';
    const body = fillTemplate(old, r, { professionalName: 'F', clientName: 'A' }, 'L', { hoursOnly: true });
    expect(body).toBe('Olá.\nHoras: 1h30\nSaldo: 0h00\nL');
    expect(fillTemplate('{total}', r, { professionalName: 'F', clientName: 'A' }, 'L')).toMatch(/16\.142,86/);
  });
  it('CSV e cópia para aprovação não levam valores', async () => {
    const { reportToCsv } = await import('../src/domain/report');
    const csv = reportToCsv(r, { hoursOnly: true });
    expect(csv).not.toContain('R$'); expect(csv).toContain('Total de horas adicionais apuradas');
    const { hoursOnlySnapshot } = await import('../src/data/repo');
    const snap = hoursOnlySnapshot({ month: '2026-12', sessions, settings: [DEFAULT_SETTINGS], profile: { professionalName: 'F', clientName: 'A', approverEmail: 'x@y' }, totals: { regularSeconds: 1, additionalSeconds: 2, additionalCents: 3, fixedCents: 4, totalCents: 5 }, createdAt: 0 });
    expect(JSON.stringify(snap)).not.toMatch(/1600000|approverEmail|"additionalCents":3/);
  });
  it('monta mailto com cópia', () => {
    const u = mailtoUrl('chefe@empresa.com', 'a@x.com; b@y.com', 'Assunto á', 'Corpo');
    expect(u.startsWith('mailto:chefe@empresa.com?cc=a%40x.com%2Cb%40y.com&subject=Assunto%20%C3%A1')).toBe(true);
  });
});

import { ongoingSession } from '../src/domain/calc';
describe('Sessão em andamento não é pendência', () => {
  const now = at('2026-12-08', '10:30');
  it('identifica a sessão aberta há menos de 24h', () => {
    expect(ongoingSession(sessions, now)?.id).toBe('d');
    expect(ongoingSession(sessions, at('2026-12-09', '09:00'))).toBeUndefined();
  });
  it('relatório não marca a sessão em andamento como pendente', () => {
    const r = buildReport('2026-12', sessions, [DEFAULT_SETTINGS], { professionalName: 'F', clientName: 'A' }, undefined, 'd');
    expect(r.pending).toHaveLength(0);
    expect(r.ongoingId).toBe('d');
    const day = r.days.find((x) => x.date === '2026-12-08')!;
    expect(day.pending).toBe(false);
    expect(day.sessions[0].pending).toBe(false);
  });
});
