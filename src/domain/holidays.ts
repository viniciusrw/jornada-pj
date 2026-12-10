// Feriados: nacionais (fixos + Sexta-feira Santa), pontos facultativos opcionais e feriados cadastrados (municipais etc.).
import { addDays, pad } from './time';

export interface CustomHoliday { date: string; name: string; recurring: boolean } // date: YYYY-MM-DD (recorrente usa só MM-DD)
export interface HolidayConfig { national: boolean; optionalPoints: boolean; custom: CustomHoliday[] }

export const DEFAULT_HOLIDAYS: HolidayConfig = { national: true, optionalPoints: false, custom: [] };

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
export function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const FIXED: Array<[string, string]> = [
  ['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalho'],
  ['09-07', 'Independência do Brasil'], ['10-12', 'Nossa Senhora Aparecida'], ['11-02', 'Finados'],
  ['11-15', 'Proclamação da República'], ['11-20', 'Dia Nacional de Zumbi e da Consciência Negra'], ['12-25', 'Natal'],
];

/** Mapa data → nome dos feriados do ano conforme a configuração. */
export function holidaysOfYear(year: number, cfg: HolidayConfig): Map<string, string> {
  const m = new Map<string, string>();
  const e = easter(year);
  if (cfg.national) {
    for (const [md, name] of FIXED) {
      if (md === '11-20' && year < 2024) continue; // feriado nacional desde a Lei 14.759/2023
      m.set(`${year}-${md}`, name);
    }
    m.set(addDays(e, -2), 'Sexta-feira Santa');
  }
  if (cfg.optionalPoints) {
    m.set(addDays(e, -48), 'Carnaval (ponto facultativo)');
    m.set(addDays(e, -47), 'Carnaval (ponto facultativo)');
    m.set(addDays(e, 60), 'Corpus Christi (ponto facultativo)');
  }
  for (const h of cfg.custom) {
    if (h.recurring) m.set(`${year}-${h.date.slice(5)}`, h.name);
    else if (h.date.startsWith(String(year))) m.set(h.date, h.name);
  }
  return m;
}

/** Feriados de um intervalo de anos (para anexar às vigências usadas no cálculo). */
export function holidayMap(cfg: HolidayConfig, fromYear: number, toYear: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (let y = fromYear; y <= toYear; y++) for (const [d, n] of holidaysOfYear(y, cfg)) out[d] = n;
  return out;
}
