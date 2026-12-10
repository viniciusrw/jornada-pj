import type { BreakKind, SessionKind, SettingsVersion, WorkSession } from '../domain/types';

export interface Profile { professionalName: string; clientName: string }

export interface MonthSnapshot {
  month: string;
  sessions: WorkSession[];
  settings: SettingsVersion[];
  profile: Profile;
  totals: { regularSeconds: number; additionalSeconds: number; additionalCents: number; fixedCents: number; totalCents: number };
  createdAt: number;
}

export interface Closure {
  month: string;
  status: 'fechado' | 'reaberto';
  snapshot: MonthSnapshot | null;
  closedAt: number | null;
  reopenedAt: number | null;
  reopenReason: string | null;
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
  saveProfile(p: Profile): Promise<void>;
  closeMonth(month: string, snapshot: MonthSnapshot): Promise<void>;
  reopenMonth(month: string, reason: string): Promise<void>;
  audit(): Promise<AuditEntry[]>;
}

export class RepoError extends Error {}

export function newId(): string {
  return crypto.randomUUID();
}
