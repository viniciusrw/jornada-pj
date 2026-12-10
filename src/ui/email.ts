import type { MonthReport } from '../domain/report';
import { fmtDecimalHours, fmtDuration, fmtMoney } from '../domain/format';
import type { Profile } from '../data/repo';

export const DEFAULT_SUBJECT = 'Relatório de horas {mes} – {profissional}';
export const DEFAULT_BODY = `Olá, {aprovador}.

Segue o relatório de jornada de {mes} para aprovação.

Horas adicionais: {horas_adicionais} ({horas_decimais} h)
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
    valor_adicionais: fmtMoney(r.summary.additionalCents),
    valor_fixo: fmtMoney(r.summary.fixedCents),
    total: fmtMoney(r.summary.totalCents),
    link,
  };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

export function mailtoUrl(to: string, cc: string, subject: string, body: string): string {
  const q = [`subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(body)}`];
  if (cc.trim()) q.unshift(`cc=${encodeURIComponent(cc.replace(/\s*[;,]\s*/g, ','))}`);
  return `mailto:${encodeURIComponent(to.trim()).replace(/%40/g, '@')}?${q.join('&')}`;
}
