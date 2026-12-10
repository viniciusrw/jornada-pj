import { describe, it, expect } from 'vitest';
import { describeVersions, rangeHasClosed } from '../src/domain/vigencias';
import { DEFAULT_SETTINGS } from '../src/domain/types';

const base = { ...DEFAULT_SETTINGS, id: 'a', effectiveFrom: '2000-01-01' };
const dup = { ...DEFAULT_SETTINGS, id: 'b', effectiveFrom: '2026-12-09' };
const fut = { ...DEFAULT_SETTINGS, id: 'c', effectiveFrom: '2027-03-01', monthlyFeeCents: 2_000_000 };

describe('Gestão de vigências', () => {
  it('marca vigente, encerrada e futura', () => {
    const info = describeVersions([base, dup, fut], '2026-12-10', []);
    expect(info.map((i) => [i.v.id, i.status])).toEqual([['a', 'encerrada'], ['b', 'vigente'], ['c', 'futura']]);
    expect(info[0].until).toBe('2026-12-08');
    expect(info[1].redundant).toBe(true);
  });
  it('duplicata pode ser excluída mesmo com mês fechado; base usada não', () => {
    const info = describeVersions([base, dup, fut], '2026-12-10', ['2026-12']);
    expect(info[1].deleteBlock).toBeNull();
    expect(info[1].editBlock).not.toBeNull();
    expect(info[2].deleteBlock).toBeNull();
    expect(info[2].editBlock).toBeNull();
    expect(describeVersions([base], '2026-12-10', [])[0].deleteBlock).toMatch(/única/);
  });
  it('detecta mês fechado no período da vigência', () => {
    expect(rangeHasClosed([base, fut], fut, '2026-12-01', ['2026-12'])).toBe(true);
    expect(rangeHasClosed([base, fut], fut, '2027-03-01', ['2026-12'])).toBe(false);
    expect(rangeHasClosed([base, fut], base, '2000-01-01', ['2026-12'])).toBe(true);
  });
});
