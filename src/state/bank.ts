import type { AppData } from '../data/repo';
import type { ClosedBankMonth } from '../domain/bank';

/** Meses fechados com seus dados de banco de horas (opcionalmente excluindo um mês). */
export function closedBankMonths(data: AppData | null, exceptMonth?: string): ClosedBankMonth[] {
  return (data?.closures ?? [])
    .filter((c) => c.status === 'fechado' && c.month !== exceptMonth)
    .map((c) => ({ month: c.month, creditSeconds: c.bank?.creditSeconds ?? 0, redeemSeconds: c.bank?.redeemSeconds ?? 0, creditRate: c.bank?.creditRate ?? null, deductSeconds: c.bank?.deductSeconds ?? 0 }));
}
