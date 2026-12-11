// Regras de edição/exclusão de vigências (espelham o banco de dados, migração 004).
import type { SettingsVersion } from './types';
import { addDays } from './time';

export function sameParams(a: SettingsVersion, b: SettingsVersion): boolean {
  return a.monthlyFeeCents === b.monthlyFeeCents && a.divisorHours === b.divisorHours && a.timezone === b.timezone
    && JSON.stringify(a.schedule) === JSON.stringify(b.schedule)
    && (a.rule ?? 'faixas') === (b.rule ?? 'faixas') && (a.extraAlwaysAdditional !== false) === (b.extraAlwaysAdditional !== false);
}

const sorted = (vs: SettingsVersion[]) => [...vs].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

/** Mês fechado no período em que a vigência (com a data informada) valeria. */
export function rangeHasClosed(versions: SettingsVersion[], self: SettingsVersion, from: string, closedMonths: string[]): boolean {
  const key = (v: SettingsVersion) => v.id ?? v.effectiveFrom;
  const others = sorted(versions.filter((v) => key(v) !== key(self)));
  const next = others.find((v) => v.effectiveFrom > from)?.effectiveFrom;
  const first = others[0]?.effectiveFrom;
  const start = !first || from < first ? '0001-01-01' : from;
  return closedMonths.some((m) => `${m}-31` >= start && (!next || `${m}-01` < next));
}

export type Status = 'vigente' | 'futura' | 'encerrada';

export interface VersionInfo { v: SettingsVersion; status: Status; until: string | null; redundant: boolean; deleteBlock: string | null; editBlock: string | null }

export function describeVersions(versions: SettingsVersion[], today: string, closedMonths: string[]): VersionInfo[] {
  const s = sorted(versions);
  let currentIdx = 0;
  s.forEach((v, i) => { if (v.effectiveFrom <= today) currentIdx = i; });
  return s.map((v, i) => {
    const prev = s[i - 1], next = s[i + 1];
    const status: Status = i === currentIdx ? 'vigente' : i > currentIdx ? 'futura' : 'encerrada';
    const redundant = prev ? sameParams(v, prev) : next ? sameParams(v, next) : false;
    const used = rangeHasClosed(s, v, v.effectiveFrom, closedMonths);
    const deleteBlock = s.length === 1 ? 'É a única vigência.' : !redundant && used ? 'Usada por mês fechado: reabra o mês antes de excluir.' : null;
    const editBlock = used ? 'Usada por mês fechado: reabra o mês ou crie uma nova vigência a partir de uma data posterior.' : null;
    return { v, status, until: next ? addDays(next.effectiveFrom, -1) : null, redundant, deleteBlock, editBlock };
  });
}
