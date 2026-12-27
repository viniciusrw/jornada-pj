import type { BreakKind, SessionKind, SettingsVersion, WorkSession } from '../domain/types';
import type { BankAdjustment, BankResult, Rate } from '../domain/bank';
import type { HolidayConfig } from '../domain/holidays';

export interface Profile {
  professionalName: string;
  clientName: string;
  approverName?: string;
  approverEmail?: string;
  ccEmails?: string;
  emailSubject?: string;
  emailBody?: string;
  defaultPaidPercent?: number;
  holidayConfig?: HolidayConfig;
}

export type ApprovalStatus = 'pendente' | 'aprovado' | 'ajuste_solicitado' | 'cancelado';

export interface ApprovalRequest {
  id: string;
  month: string;
  status: ApprovalStatus;
  approverName: string | null;
  approverEmail: string | null;
  sentAt: number;
  decidedAt: number | null;
  deciderName: string | null;
  decisionComment: string | null;
}

/** O que a página pública de aprovação enxerga (via token do link). */
export interface PublicApproval {
  month: string;
  status: ApprovalStatus;
  snapshot: MonthSnapshot;
  sentAt: number;
  decidedAt: number | null;
  deciderName: string | null;
  decisionComment: string | null;
  approverName: string | null;
}

export interface MonthSnapshot {
  month: string;
  sessions: WorkSession[];
  settings: SettingsVersion[];
  profile: Profile;
  totals: { regularSeconds: number; additionalSeconds: number; additionalCents: number; fixedCents: number; totalCents: number };
  /** Resultado do banco de horas no fechamento (ausente em fechamentos antigos = 100% pago). */
  bank?: BankResult;
  createdAt: number;
}

/** Cópia enviada ao aprovador: horas e banco de horas em horas. Sem valor mensal nem valores em R$. */
export function hoursOnlySnapshot(s: MonthSnapshot): MonthSnapshot {
  return {
    month: s.month, sessions: s.sessions, createdAt: s.createdAt,
    settings: s.settings.map((v) => ({ ...v, monthlyFeeCents: 0 })),
    profile: { professionalName: s.profile.professionalName, clientName: s.profile.clientName },
    totals: { regularSeconds: s.totals.regularSeconds, additionalSeconds: s.totals.additionalSeconds, additionalCents: 0, fixedCents: 0, totalCents: 0 },
    ...(s.bank ? { bank: {
      ...s.bank, creditRate: null, paidCents: 0, redeemCents: 0, additionalPaidCents: 0, fullAdditionalCents: 0, totalCents: 0,
      redeemPieces: s.bank.redeemPieces.map((p) => ({ ...p, cents: 0 })), deductPieces: (s.bank.deductPieces ?? []).map((p) => ({ ...p, cents: 0 })),
    } } : {}),
  };
}

export interface ClosureBank { paidPercent: number; creditSeconds: number; redeemSeconds: number; creditRate: Rate | null; deductSeconds?: number }

export interface Closure {
  month: string;
  status: 'fechado' | 'reaberto';
  snapshot: MonthSnapshot | null;
  closedAt: number | null;
  reopenedAt: number | null;
  reopenReason: string | null;
  bank: ClosureBank;
}

export interface AuditEntry {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  reason: string | null;
  changedAt: number;
}

export interface AppData {
  sessions: WorkSession[];
  settings: SettingsVersion[];
  profile: Profile;
  closures: Closure[];
  approvals: ApprovalRequest[];
  bankAdjustments: BankAdjustment[];
}

export interface SessionInsert { id: string; kind: SessionKind; start: number; end: number | null; note?: string; isManual: boolean; reason: string | null }
export interface SessionPatch { kind?: SessionKind; start?: number; end?: number | null; note?: string; deleted?: boolean }
export interface BreakInsert { id: string; sessionId: string; kind: BreakKind; start: number; end: number | null; note?: string; isManual: boolean; reason: string | null }
export interface BreakPatch { kind?: BreakKind; start?: number; end?: number | null; note?: string; deleted?: boolean }

export interface AuthUser { id: string; email: string | null }

export interface Repo {
  readonly mode: 'supabase' | 'local';
  currentUser(): Promise<AuthUser | null>;
  onAuthChange(cb: (u: AuthUser | null) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;

  load(): Promise<AppData>;
  subscribe(onChange: () => void): () => void;

  insertSession(s: SessionInsert): Promise<void>;
  updateSession(id: string, patch: SessionPatch, reason: string | null): Promise<void>;
  insertBreak(b: BreakInsert): Promise<void>;
  /** Inclusão manual ou correção de uma sessão com pausas, de forma atômica. */
  saveSession(s: WorkSession, deletedBreakIds: string[], reason: string, isNew: boolean): Promise<void>;
  updateBreak(id: string, patch: BreakPatch, reason: string | null): Promise<void>;
  addSettings(v: SettingsVersion): Promise<void>;
  updateSettings(id: string, v: SettingsVersion): Promise<void>;
  deleteSettings(id: string): Promise<void>;
  saveProfile(p: Profile): Promise<void>;
  closeMonth(month: string, snapshot: MonthSnapshot, bank: ClosureBank): Promise<void>;
  /** Grava todos os lançamentos ou nenhum. */
  addBankAdjustments(list: BankAdjustment[]): Promise<void>;
  reopenMonth(month: string, reason: string): Promise<void>;
  audit(): Promise<AuditEntry[]>;

  createApproval(month: string, tokenHash: string, snapshot: MonthSnapshot, approverName: string, approverEmail: string): Promise<void>;
  cancelApproval(id: string): Promise<void>;
  getApproval(token: string): Promise<PublicApproval | null>;
  decideApproval(token: string, decision: 'aprovado' | 'ajuste_solicitado', name: string, comment: string): Promise<PublicApproval | null>;
}

export class RepoError extends Error {}

export function newId(): string {
  return crypto.randomUUID();
}

/** Token aleatório (256 bits) para o link de aprovação, em base64url. */
export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
