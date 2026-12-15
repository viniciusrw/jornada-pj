import { it, expect } from 'vitest';
import { parseDuration } from '../src/ui/util';
it('aceita formatos comuns de horas', () => {
  const c: Record<string, number|null> = { '2:30': 9000, '2h30': 9000, '12h': 43200, '12:30h': 45000, '2,5': 9000, '2.5': 9000, '12': 43200, '2h30min': 9000, '45min': 2700, '2,5h': 9000, 'abc': null, '-1:00': -3600, '0:45': 2700 };
  for (const [k, v] of Object.entries(c)) expect([k, parseDuration(k)]).toEqual([k, v]);
});
