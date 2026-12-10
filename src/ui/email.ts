import type { MonthReport } from '../domain/report';
import { paidTotals } from '../domain/report';
import { fmtDecimalHours, fmtDuration, fmtMoney } from '../domain/format';
import type { Profile } from '../data/repo';

export const DEFAULT_SUBJECT = 'Relatório de horas {mes} – {profissional}';
export const DEFAULT_BODY = `Olá, {aprovador}.

Segue o relatório de jornada de {mes} para aprovação.

Horas adicionais apuradas: {horas_adicionais} ({horas_decimais} h)
Percentual pago: {percentual} ({horas_pagas})
Horas para o banco: {horas_banco} · Saldo do banco: {saldo_banco}
Valor dos adicionais: {valor_adicionais}
Valor fixo mensal: {valor_fixo}
Total previsto: {total}

Para aprovar ou solicitar ajuste, acesse:
{link}

O relatório em PDF e CSV segue em anexo.

Atenciosamente,
{profissional}`;

export function fillTemplate(tpl: string, r: MonthReport, profile: Profile, link: string): string {
  const vars: Record<string, string> = {
    mes: r.monthLabel,
    profissional: profile.professionalName || '',
    cliente: profile.clientName || '',
    aprovador: profile.approverName || '',
    horas_adicionais: fmtDuration(r.summary.additionalSeconds),
    horas_decimais: fmtDecimalHours(r.summary.additionalSeconds),
    valor_adicionais: fmtMoney(paidTotals(r).additionalCents),
    valor_fixo: fmtMoney(r.summary.fixedCents),
    total: fmtMoney(paidTotals(r).totalCents),
    percentual: (r.bank?.paidPercent ?? 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '%',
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
