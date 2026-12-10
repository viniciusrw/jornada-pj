/** 5400 → "1h30" (duração em horas e minutos) */
export function fmtDuration(seconds: number, withSeconds = false): string {
  const neg = seconds < 0; seconds = Math.abs(Math.round(seconds));
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  const base = `${h}h${String(m).padStart(2, '0')}` + (withSeconds ? `m${String(s).padStart(2, '0')}s` : '');
  return (neg ? '-' : '') + base;
}
/** 5400 → "1,50" (horas decimais) */
export function fmtDecimalHours(seconds: number, digits = 2): string {
  return (seconds / 3600).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function fmtMoney(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
export function fmtRate(value: number): string {
  return 'R$ ' + value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 10 });
}
