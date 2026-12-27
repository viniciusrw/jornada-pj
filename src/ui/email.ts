import type { MonthReport } from '../domain/report';
import { paidTotals } from '../domain/report';
import { fmtDecimalHours, fmtDuration, fmtMoney } from '../domain/format';
import type { Profile } from '../data/repo';

export const DEFAULT_SUBJECT = 'Relatório de horas {mes} – {profissional}';
export const DEFAULT_BODY = `Olá, {aprovador}.

Segue o relatório de jornada de {mes} para aprovação.

Horas regulares: {horas_regulares}
Horas adicionais: {horas_adicionais} ({horas_decimais} h)
Horas compensadas: {horas_compensadas}
Horas pagas no mês: {horas_pagas} ({percentual})
Horas para o banco: {horas_banco} · Saldo do banco de horas: {saldo_banco}

Para aprovar ou solicitar ajuste, acesse:
{link}

O relatório em PDF e CSV segue em anexo.

Atenciosamente,
{profissional}`;

/** Campos com valores em R$: não vão para o aprovador (horas e banco de horas vão). */
export const MONEY_VARS = ['valor_adicionais', 'valor_fixo', 'total'];

/** hoursOnly (padrão no envio para aprovação): remove as linhas que usam campos de valor em R$. */
export function fillTemplate(tpl: string, r: MonthReport, profile: Profile, link: string, opts: { hoursOnly?: boolean } = {}): string {
  if (opts.hoursOnly) tpl = tpl.split('\n').filter((line) => !MONEY_VARS.some((v) => line.includes(`{${v}}`))).join('\n');
  if (!r.bank?.compensatedSeconds) tpl = tpl.split('\n').filter((line) => !line.includes('{horas_compensadas}')).join('\n');
  const vars: Record<string, string> = {
    mes: r.monthLabel,
    profissional: profile.professionalName || '',
    cliente: profile.clientName || '',
    aprovador: profile.approverName || '',
    horas_regulares: fmtDuration(r.summary.regularSeconds),
    horas_adicionais: fmtDuration(r.summary.additionalSeconds),
    horas_decimais: fmtDecimalHours(r.summary.additionalSeconds),
    valor_adicionais: fmtMoney(paidTotals(r).additionalCents),
    valor_fixo: fmtMoney(r.summary.fixedCents),
    total: fmtMoney(paidTotals(r).totalCents),
    percentual: (r.bank?.paidPercent ?? 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '%',
    horas_compensadas: fmtDuration(r.bank?.compensatedSeconds ?? 0),
    horas_pagas: fmtDuration((r.bank?.paidSeconds ?? r.summary.additionalSeconds) + (r.bank?.redeemSeconds ?? 0)),
    horas_banco: fmtDuration(r.bank?.creditSeconds ?? 0),
    saldo_banco: fmtDuration(r.bank?.balanceAfter ?? 0),
    link,
  };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

export function mailtoUrl(to: string, cc: string, subject: string, body: string): string {
  const q = [`subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(body)}`];
  if (cc.trim()) q.unshift(`cc=${encodeURIComponent(cc.replace(/\s*[;,]\s*/g, ','))}`);
  return `mailto:${encodeURIComponent(to.trim()).replace(/%40/g, '@')}?${q.join('&')}`;
}
