import { localParts, pad, zonedToUtc, parseHHMM } from '../domain/time';

/** epoch ms → valor de <input type="datetime-local"> no fuso do contrato */
export function toInput(ms: number | null | undefined, tz: string): string {
  if (ms == null) return '';
  const p = localParts(ms, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}
/** valor de datetime-local (no fuso do contrato) → epoch ms */
export function fromInput(v: string, tz: string): number | null {
  if (!v) return null;
  const [d, t] = v.split('T');
  return zonedToUtc(d, parseHHMM(t.length === 5 ? t + ':00' : t), tz);
}
export function currentMonth(now: number, tz: string): string {
  const p = localParts(now, tz);
  return `${p.year}-${pad(p.month)}`;
}
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
export function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** "2:30", "2h30", "2,5" ou "2.5" → segundos; null se inválido. */
export function parseDuration(v: string): number | null {
  let t = v.trim().toLowerCase().replace(/\s/g, '');
  if (!t) return 0;
  const neg = t.startsWith('-'); if (neg) t = t.slice(1);
  const sign = (x: number) => (neg ? -x : x);
  let m = t.match(/^(\d+)(?:min|m)$/);                          // 45min → minutos
  if (m) return sign(Number(m[1]) * 60);
  m = t.match(/^(\d+)(?:[:h](\d{1,2})?)?(?:h|hs|hrs|min|m)?$/); // 2:30, 2h30, 12h, 12:30h, 2h30min
  if (m) return sign(Number(m[1]) * 3600 + Number(m[2] || 0) * 60);
  m = t.match(/^(\d+(?:[.,]\d+)?)h?$/);                           // 2,5 ou 2.5
  if (m) return sign(Math.round(Number(m[1].replace(',', '.')) * 3600));
  return null;
}
