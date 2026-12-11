import { describe, it, expect } from 'vitest';
import { summarizeMonth, classifySession, validateNoOverlap, additionalValue } from '../src/domain/calc';
import { DEFAULT_SETTINGS } from '../src/domain/types';
import type { WorkSession, SettingsVersion } from '../src/domain/types';
import { zonedToUtc, parseHHMM, weekday } from '../src/domain/time';
import { fmtDuration, fmtDecimalHours, fmtMoney } from '../src/domain/format';

const V = [DEFAULT_SETTINGS];
const TZ = 'America/Sao_Paulo';
const at = (date: string, hhmm: string) => zonedToUtc(date, parseHHMM(hhmm), TZ);
let n = 0;
function sess(date: string, start: string, end: string | null, opts: { breaks?: [string, string][]; kind?: 'jornada' | 'adicional'; endDate?: string } = {}): WorkSession {
  return {
    id: `s${++n}`, kind: opts.kind ?? 'jornada',
    start: at(date, start), end: end == null ? null : at(opts.endDate ?? date, end),
    breaks: (opts.breaks ?? []).map(([a, b], i) => ({ id: `b${n}-${i}`, kind: 'almoco', start: at(date, a), end: at(date, b) })),
  };
}
const H = 3600;
const MON = '2026-12-07';
const SAT = '2026-12-12';

function day(sessions: WorkSession[], date: string, versions: SettingsVersion[] = V) {
  const m = summarizeMonth(date.slice(0, 7), sessions, versions);
  return m.days.find((d) => d.date === date)!;
}

describe('Cenários obrigatórios (seção 9)', () => {
  it('sanidade das datas', () => { expect(weekday(MON)).toBe(1); expect(weekday(SAT)).toBe(6); });

  it('1. Seg 08h30–12h e 13h30–18h → 8h regulares, 0 adicional', () => {
    const d = day([sess(MON, '08:30', '18:00', { breaks: [['12:00', '13:30']] })], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(0);
  });
  it('2. Seg 08h30–12h e 13h30–19h → 8h regulares, 1h adicional', () => {
    const d = day([sess(MON, '08:30', '19:00', { breaks: [['12:00', '13:30']] })], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(1 * H);
  });
  it('3. Seg 08h–12h e 13h30–18h → 8h regulares, 30min adicionais', () => {
    const d = day([sess(MON, '08:00', '18:00', { breaks: [['12:00', '13:30']] })], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(0.5 * H);
  });
  it('4. Seg 08h30–12h e 13h–18h → 8h regulares, 30min adicionais', () => {
    const d = day([sess(MON, '08:30', '18:00', { breaks: [['12:00', '13:00']] })], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(0.5 * H);
  });
  it('5. Jornada até 18h + nova atividade 20h–22h → 2h adicionais', () => {
    const d = day([
      sess(MON, '08:30', '18:00', { breaks: [['12:00', '13:30']] }),
      sess(MON, '20:00', '22:00', { kind: 'adicional' }),
    ], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(2 * H);
  });
  it('6. Sábado 09h–12h → 3h adicionais', () => {
    const d = day([sess(SAT, '09:00', '12:00')], SAT);
    expect(d.regularSeconds).toBe(0); expect(d.additionalSeconds).toBe(3 * H);
  });
  it('7. Dia com 6h regulares e 2h noturnas → regra por faixas: 2h adicionais, sem compensação', () => {
    const d = day([
      sess(MON, '08:30', '16:00', { breaks: [['12:00', '13:30']] }), // 3h30 + 2h30 = 6h
      sess(MON, '20:00', '22:00', { kind: 'adicional' }),
    ], MON, [{ ...DEFAULT_SETTINGS, rule: 'faixas' }]);
    expect(d.regularSeconds).toBe(6 * H); expect(d.additionalSeconds).toBe(2 * H);
  });
  it('7b. Mesmo dia na regra de carga diária (padrão): as 2h noturnas completam as 8h', () => {
    const d = day([
      sess(MON, '08:30', '16:00', { breaks: [['12:00', '13:30']] }),
      sess(MON, '20:00', '22:00', { kind: 'adicional' }),
    ], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(0);
  });
  it('8. Mês com < 168h e 3h adicionais → fixo + 3h', () => {
    const s = [
      sess(MON, '08:30', '18:00', { breaks: [['12:00', '13:30']] }),
      sess(SAT, '09:00', '12:00'),
    ];
    const m = summarizeMonth('2026-12', s, V);
    expect(m.regularSeconds + m.additionalSeconds).toBeLessThan(168 * H);
    expect(m.additionalSeconds).toBe(3 * H);
    expect(m.additionalCents).toBe(28571); // 3 × 16000/168 = 285,714...
    expect(m.totalCents).toBe(1_600_000 + 28571);
  });
  it('9. Mês com > 168h só nas faixas regulares → apenas o fixo', () => {
    const s: WorkSession[] = [];
    for (let d = 1; d <= 31; d++) {
      const date = `2026-12-${String(d).padStart(2, '0')}`;
      if ([0, 6].includes(weekday(date))) continue;
      s.push(sess(date, '08:30', '18:00', { breaks: [['12:00', '13:30']] }));
    }
    const m = summarizeMonth('2026-12', s, V);
    expect(m.regularSeconds).toBeGreaterThan(168 * H);
    expect(m.additionalSeconds).toBe(0);
    expect(m.totalCents).toBe(1_600_000);
  });
  it('10. 1h30 adicional no mês → R$ 142,86 e total R$ 16.142,86', () => {
    const m = summarizeMonth('2026-12', [sess(SAT, '09:00', '10:30')], V);
    expect(m.additionalSeconds).toBe(5400);
    expect(m.additionalCents).toBe(14286);
    expect(m.totalCents).toBe(1_614_286);
    expect(fmtMoney(m.additionalCents).replace(/\s/g, ' ')).toBe('R$ 142,86');
    expect(fmtMoney(m.totalCents).replace(/\s/g, ' ')).toBe('R$ 16.142,86');
  });
});

describe('Regras complementares', () => {
  it('sem arredondamento intermediário: 30 × 3min ≠ 30 × R$4,76', () => {
    // 30 sábados de 3min = 1h30 → 142,86 (e não 30 × 4,76 = 142,80)
    const segs = Array.from({ length: 30 }, (_, i) => ({ sessionId: 'x', date: SAT, start: 0, end: 0, category: 'adicional' as const, seconds: 180 + 0 * i }));
    expect(additionalValue(segs, V).cents).toBe(14286);
  });
  it('precisão de segundos', () => {
    const d = day([sess(SAT, '18:00', '18:00:59')], SAT);
    expect(d.additionalSeconds).toBe(59);
  });
  it('jornada atravessando a meia-noite divide por dia (sex → sáb)', () => {
    const FRI = '2026-12-11';
    const s = sess(FRI, '22:00', '02:00', { endDate: SAT });
    const segs = classifySession(s, V);
    expect(segs.map((x) => [x.date, x.seconds])).toEqual([[FRI, 2 * H], [SAT, 2 * H]]);
    expect(segs.every((x) => x.category === 'adicional')).toBe(true);
  });
  it('virada de mês distribui entre os meses', () => {
    const s = sess('2026-10-31', '23:00', '01:00', { endDate: '2026-11-01' }); // sáb → dom
    expect(summarizeMonth('2026-10', [s], V).additionalSeconds).toBe(H);
    expect(summarizeMonth('2026-11', [s], V).additionalSeconds).toBe(H);
  });
  it('registro sem encerramento fica pendente e não soma', () => {
    const m = summarizeMonth('2026-12', [sess(MON, '08:30', null)], V);
    expect(m.pendingSessions).toHaveLength(1);
    expect(m.regularSeconds).toBe(0);
  });
  it('impede sobreposição e duas sessões abertas', () => {
    const a = sess(MON, '08:30', '18:00');
    expect(validateNoOverlap(sess(MON, '17:00', '19:00'), [a]).length).toBeGreaterThan(0);
    expect(validateNoOverlap(sess(MON, '18:00', '19:00'), [a])).toEqual([]);
    expect(validateNoOverlap(sess(MON, '20:00', null), [sess(MON, '19:00', null)])[0].code).toBe('two_open');
  });
  it('trabalho no almoço sem pausa registrada é adicional', () => {
    const d = day([sess(MON, '08:30', '18:00')], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(1.5 * H);
  });
  it('vigência: mudança de valor não altera meses anteriores', () => {
    const v2: SettingsVersion[] = [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, effectiveFrom: '2027-01-01', monthlyFeeCents: 2_000_000 }];
    const m = summarizeMonth('2026-12', [sess(SAT, '09:00', '10:30')], v2);
    expect(m.totalCents).toBe(1_614_286);
    const j = summarizeMonth('2027-01', [sess('2027-01-02', '09:00', '10:30')], v2);
    expect(j.fixedCents).toBe(2_000_000);
    expect(j.additionalCents).toBe(17857); // 1,5 × 20000/168 = 178,571...
  });
  it('formatação de duração × horas decimais', () => {
    expect(fmtDuration(5400)).toBe('1h30');
    expect(fmtDecimalHours(5400)).toBe('1,50');
  });
});

import { easter, holidayMap, DEFAULT_HOLIDAYS } from '../src/domain/holidays';
describe('Feriados', () => {
  const VH = [{ ...DEFAULT_SETTINGS, holidays: holidayMap(DEFAULT_HOLIDAYS, 2026, 2027) }];
  it('Páscoa e Sexta-feira Santa', () => {
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    expect(VH[0].holidays['2026-04-03']).toBe('Sexta-feira Santa');
    expect(VH[0].holidays['2026-11-20']).toMatch(/Consciência Negra/);
  });
  it('trabalho em feriado nacional (Natal, sexta) é todo adicional', () => {
    const s: WorkSession = { id: 'n', kind: 'jornada', start: at('2026-12-25', '08:30'), end: at('2026-12-25', '18:00'), breaks: [{ id: 'l', kind: 'almoco', start: at('2026-12-25', '12:00'), end: at('2026-12-25', '13:30') }] };
    const m = summarizeMonth('2026-12', [s], VH);
    expect(m.regularSeconds).toBe(0); expect(m.additionalSeconds).toBe(8 * H);
  });
  it('feriado municipal cadastrado e pontos facultativos opcionais', () => {
    const cfg = { national: true, optionalPoints: true, custom: [{ date: '2000-01-25', name: 'Aniversário de SP', recurring: true }] };
    const h = holidayMap(cfg, 2027, 2027);
    expect(h['2027-01-25']).toBe('Aniversário de SP');
    expect(h['2027-02-09']).toMatch(/Carnaval/);
    expect(h['2027-05-27']).toMatch(/Corpus Christi/);
    expect(holidayMap(DEFAULT_HOLIDAYS, 2027, 2027)['2027-02-09']).toBeUndefined();
  });
});

import { classifyAll } from '../src/domain/calc';
describe('Regra de carga diária (8h por dia útil; faixas são sugestão)', () => {
  it('exemplo real: 08:29–18:27 com almoço 12:26–13:46 (8h38) → 8h regulares e 38min adicionais', () => {
    const s = sess(MON, '08:29', '18:27', { breaks: [['12:26', '13:46']] });
    const d = day([s], MON);
    expect(d.regularSeconds).toBe(8 * H);
    expect(d.additionalSeconds).toBe(38 * 60);
    const segs = classifyAll([s], V).filter((g) => g.category === 'adicional').map((g) => [g.start, g.end]);
    expect(segs).toEqual([[at(MON, '12:15'), at(MON, '12:26')], [at(MON, '18:00'), at(MON, '18:27')]]);
  });
  it('jornada com 7h e saída tarde: completa 8h antes de gerar adicional', () => {
    const d = day([sess(MON, '09:30', '18:30', { breaks: [['12:00', '13:30']] })], MON); // 7h30 trabalhadas
    expect(d.regularSeconds).toBe(7.5 * H); expect(d.additionalSeconds).toBe(0);
  });
  it('dia útil com menos de 8h: tudo regular, sem desconto e sem compensação de outro dia', () => {
    const tue = '2026-12-08';
    const m = summarizeMonth('2026-12', [sess(MON, '08:30', '20:00', { breaks: [['12:00', '13:30']] }), sess(tue, '08:30', '12:00')], V);
    expect(m.days.find((x) => x.date === MON)!.additionalSeconds).toBe(2 * H);
    expect(m.days.find((x) => x.date === tue)!.regularSeconds).toBe(3.5 * H);
    expect(m.additionalSeconds).toBe(2 * H);
  });
  it('atividade adicional completa a carga primeiro (padrão); opção "sempre extra" mantém tudo adicional', () => {
    const base = sess(MON, '08:30', '16:00', { breaks: [['12:00', '13:30']] }); // 6h
    const d = day([base, sess(MON, '20:00', '23:00', { kind: 'adicional' })], MON);
    expect(d.regularSeconds).toBe(8 * H); expect(d.additionalSeconds).toBe(H);
    const VX = [{ ...DEFAULT_SETTINGS, extraAlwaysAdditional: true }];
    const m = summarizeMonth('2026-12', [base, sess(MON, '20:00', '22:00', { kind: 'adicional' })], VX);
    expect(m.additionalSeconds).toBe(2 * H); expect(m.regularSeconds).toBe(6 * H);
  });
  it('regra por faixas (vigências antigas) continua disponível', () => {
    const VF = [{ ...DEFAULT_SETTINGS, rule: 'faixas' as const }];
    const m = summarizeMonth('2026-12', [sess(MON, '08:29', '18:27', { breaks: [['12:26', '13:46']] })], VF);
    expect(m.regularSeconds).toBe(7 * H + 44 * 60); expect(m.additionalSeconds).toBe(54 * 60);
  });
});
