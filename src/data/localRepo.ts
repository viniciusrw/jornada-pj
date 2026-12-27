// Repositório local (navegador) — usado em desenvolvimento/demonstração quando o Supabase
// não está configurado. Aplica as mesmas regras do banco (sobreposição, motivo, mês fechado).
import type { SettingsVersion, WorkSession } from '../domain/types';
import { validateNoOverlap, validateSession } from '../domain/calc';
import { localDate, monthOf, addDays } from '../domain/time';
import { RepoError, sha256Hex } from './repo';
import { checkTimeline } from '../domain/bank';
import { describeVersions, rangeHasClosed, sameParams } from '../domain/vigencias';
import type { BankAdjustment } from '../domain/bank';
import type { AppData, ApprovalRequest, Closure, ClosureBank, AuditEntry, AuthUser, BreakInsert, BreakPatch, MonthSnapshot, Profile, PublicApproval, Repo, SessionInsert, SessionPatch } from './repo';

interface LocalApproval extends ApprovalRequest { tokenHash: string; snapshot: MonthSnapshot }

interface Store extends Omit<AppData, 'approvals'> { audit: AuditEntry[]; deleted: WorkSession[]; approvalsFull: LocalApproval[] }
const KEY = 'jornada-pj-local-v1';
const TZ = 'America/Sao_Paulo';

function empty(): Store {
  return { sessions: [], settings: [], profile: { professionalName: '', clientName: '' }, closures: [], audit: [], deleted: [], approvalsFull: [], bankAdjustments: [] };
}

export class LocalRepo implements Repo {
  readonly mode = 'local' as const;
  private listeners = new Set<() => void>();
  private storage: Storage;
  constructor(storage: Storage = localStorage) { this.storage = storage; }

  private read(): Store { try { return { ...empty(), ...JSON.parse(this.storage.getItem(KEY) || '{}') }; } catch { return empty(); } }
  private write(s: Store) { this.storage.setItem(KEY, JSON.stringify(s)); this.listeners.forEach((l) => l()); }

  async currentUser(): Promise<AuthUser> { return { id: 'local', email: null }; }
  onAuthChange() { return () => {}; }
  async signIn() {}
  async signUp() {}
  async signOut() {}

  async load(): Promise<AppData> {
    const s = this.read();
    const approvals: ApprovalRequest[] = s.approvalsFull.map(({ tokenHash: _t, snapshot: _s, ...a }) => { void _t; void _s; return a; });
    const closures = s.closures.map((c) => ({ ...c, bank: c.bank ?? { paidPercent: 100, creditSeconds: 0, redeemSeconds: 0, creditRate: null } }));
    return { sessions: s.sessions, settings: s.settings, profile: s.profile, closures, approvals, bankAdjustments: s.bankAdjustments };
  }
  subscribe(cb: () => void) {
    this.listeners.add(cb);
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) cb(); };
    window.addEventListener('storage', onStorage);
    return () => { this.listeners.delete(cb); window.removeEventListener('storage', onStorage); };
  }

  private months(a: number, b: number | null): string[] {
    const out: string[] = []; let d = localDate(a, TZ); const last = localDate(b ?? a, TZ);
    while (d <= last) { if (!out.includes(monthOf(d))) out.push(monthOf(d)); d = addDays(d, 1); }
    return out;
  }
  private assertOpen(st: Store, a: number, b: number | null) {
    for (const m of this.months(a, b)) if (st.closures.some((c) => c.month === m && c.status === 'fechado')) throw new RepoError('Mês fechado: reabra o mês antes de alterar registros.');
  }
  private log(st: Store, entity: string, entityId: string, action: string, oldData: unknown, newData: unknown, reason: string | null) {
    st.audit.unshift({ id: crypto.randomUUID(), entity, entityId, action, oldData: oldData as never, newData: newData as never, reason, changedAt: Date.now() });
  }
  private check(st: Store, s: WorkSession) {
    const errs = [...validateSession(s), ...validateNoOverlap(s, st.sessions)];
    if (errs.length) throw new RepoError(errs[0].message);
  }

  async insertSession(i: SessionInsert) {
    const st = this.read();
    if (st.sessions.some((s) => s.id === i.id)) return;
    if (i.isManual && !i.reason?.trim()) throw new RepoError('Informe o motivo para inclusão manual.');
    const s: WorkSession = { id: i.id, kind: i.kind, start: i.start, end: i.end, note: i.note, breaks: [] };
    this.check(st, s); this.assertOpen(st, s.start, s.end);
    st.sessions.push(s); st.sessions.sort((a, b) => a.start - b.start);
    this.log(st, 'work_sessions', s.id, i.isManual ? 'inclusao_manual' : 'registro', null, s, i.reason);
    this.write(st);
  }
  async updateSession(id: string, p: SessionPatch, reason: string | null) {
    const st = this.read();
    const idx = st.sessions.findIndex((s) => s.id === id);
    if (idx < 0) throw new RepoError('Registro não encontrado.');
    const old = st.sessions[idx];
    const next: WorkSession = { ...old, ...('kind' in p && p.kind ? { kind: p.kind } : {}), ...(p.start !== undefined ? { start: p.start } : {}), ...(p.end !== undefined ? { end: p.end } : {}), ...(p.note !== undefined ? { note: p.note } : {}) };
    const manual = next.start !== old.start || (old.end != null && next.end !== old.end) || !!p.deleted || next.kind !== old.kind;
    if (manual && !reason?.trim()) throw new RepoError('Informe o motivo da alteração manual.');
    this.assertOpen(st, old.start, old.end); this.assertOpen(st, next.start, next.end);
    if (p.deleted) {
      st.sessions.splice(idx, 1); st.deleted.push(old);
      this.log(st, 'work_sessions', id, 'exclusao', old, null, reason);
    } else {
      this.check(st, next);
      st.sessions[idx] = next;
      this.log(st, 'work_sessions', id, manual ? 'correcao' : 'registro', old, next, reason);
    }
    this.write(st);
  }
  async insertBreak(b: BreakInsert) {
    const st = this.read();
    const s = st.sessions.find((x) => x.id === b.sessionId);
    if (!s) throw new RepoError('Sessão não encontrada.');
    if (s.breaks.some((x) => x.id === b.id)) return;
    if (b.isManual && !b.reason?.trim()) throw new RepoError('Informe o motivo para inclusão manual.');
    const brk = { id: b.id, kind: b.kind, start: b.start, end: b.end, note: b.note };
    const next = { ...s, breaks: [...s.breaks, brk] };
    this.check(st, next); this.assertOpen(st, b.start, b.end);
    Object.assign(s, next);
    this.log(st, 'breaks', b.id, b.isManual ? 'inclusao_manual' : 'registro', null, brk, b.reason);
    this.write(st);
  }
  async saveSession(s: WorkSession, deletedBreakIds: string[], reason: string, isNew: boolean) {
    if (!reason.trim()) throw new RepoError('Informe o motivo da inclusão/alteração.');
    const st = this.read();
    const idx = st.sessions.findIndex((x) => x.id === s.id);
    if (!isNew && idx < 0) throw new RepoError('Registro não encontrado.');
    if (isNew && idx >= 0) return;
    const old = idx >= 0 ? st.sessions[idx] : null;
    this.check(st, s);
    if (old) this.assertOpen(st, old.start, old.end);
    this.assertOpen(st, s.start, s.end);
    if (old) st.sessions[idx] = s; else { st.sessions.push(s); st.sessions.sort((a, b) => a.start - b.start); }
    this.log(st, 'work_sessions', s.id, isNew ? 'inclusao_manual' : 'correcao', old, s, reason);
    for (const id of deletedBreakIds) this.log(st, 'breaks', id, 'exclusao', old?.breaks.find((b) => b.id === id) ?? null, null, reason);
    this.write(st);
  }
  async updateBreak(id: string, p: BreakPatch, reason: string | null) {
    const st = this.read();
    const s = st.sessions.find((x) => x.breaks.some((b) => b.id === id));
    if (!s) throw new RepoError('Pausa não encontrada.');
    const old = s.breaks.find((b) => b.id === id)!;
    const nb = { ...old, ...(p.kind ? { kind: p.kind } : {}), ...(p.start !== undefined ? { start: p.start } : {}), ...(p.end !== undefined ? { end: p.end } : {}), ...(p.note !== undefined ? { note: p.note } : {}) };
    const manual = nb.start !== old.start || (old.end != null && nb.end !== old.end) || !!p.deleted || nb.kind !== old.kind;
    if (manual && !reason?.trim()) throw new RepoError('Informe o motivo da alteração manual.');
    this.assertOpen(st, old.start, old.end); this.assertOpen(st, nb.start, nb.end);
    const next = { ...s, breaks: p.deleted ? s.breaks.filter((b) => b.id !== id) : s.breaks.map((b) => (b.id === id ? nb : b)) };
    if (!p.deleted) this.check(st, next);
    Object.assign(s, next);
    this.log(st, 'breaks', id, p.deleted ? 'exclusao' : manual ? 'correcao' : 'registro', old, p.deleted ? null : nb, reason);
    this.write(st);
  }
  async addSettings(v: SettingsVersion) {
    const st = this.read();
    if (st.settings.some((x) => x.effectiveFrom === v.effectiveFrom)) throw new RepoError('Já existe uma vigência nessa data.');
    if (st.closures.some((c) => c.status === 'fechado' && c.month >= v.effectiveFrom.slice(0, 7))) throw new RepoError('Há mês fechado a partir dessa vigência. Reabra-o ou escolha uma data posterior.');
    const { holidays: _h, ...rest } = v; void _h;
    const nv = { ...rest, id: crypto.randomUUID() };
    st.settings.push(nv); st.settings.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    this.log(st, 'settings_versions', nv.id, 'nova_vigencia', null, nv, null);
    this.write(st);
  }
  async updateSettings(id: string, v: SettingsVersion) {
    const st = this.read();
    const old = st.settings.find((x) => x.id === id);
    if (!old) throw new RepoError('Vigência não encontrada.');
    const { holidays: _h, ...rest } = v; void _h;
    const nv = { ...rest, id };
    if (st.settings.some((x) => x.id !== id && x.effectiveFrom === nv.effectiveFrom)) throw new RepoError('Já existe uma vigência nessa data.');
    const closed = st.closures.filter((c) => c.status === 'fechado').map((c) => c.month);
    if (!(sameParams(old, nv) && old.effectiveFrom === nv.effectiveFrom)
      && (rangeHasClosed(st.settings, old, old.effectiveFrom, closed) || rangeHasClosed(st.settings, old, nv.effectiveFrom, closed)))
      throw new RepoError('Esta vigência é usada por mês fechado. Reabra o mês antes de alterá-la, ou crie uma nova vigência a partir de uma data posterior.');
    st.settings = st.settings.map((x) => (x.id === id ? nv : x)).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    this.log(st, 'settings_versions', id, 'alteracao_vigencia', old, nv, null);
    this.write(st);
  }
  async deleteSettings(id: string) {
    const st = this.read();
    const info = describeVersions(st.settings, '9999-12-31', st.closures.filter((c) => c.status === 'fechado').map((c) => c.month)).find((i) => i.v.id === id);
    if (!info) throw new RepoError('Vigência não encontrada.');
    if (info.deleteBlock) throw new RepoError(info.deleteBlock);
    st.settings = st.settings.filter((x) => x.id !== id);
    this.log(st, 'settings_versions', id, 'exclusao_vigencia', info.v, null, null);
    this.write(st);
  }
  async saveProfile(p: Profile) { const st = this.read(); st.profile = p; this.write(st); }
  private bankCheck(closures: Closure[], adj: BankAdjustment[]) {
    const err = checkTimeline(closures.filter((c) => c.status === 'fechado').map((c) => ({ month: c.month, ...(c.bank ?? { creditSeconds: 0, redeemSeconds: 0, creditRate: null }) })), adj);
    if (err) throw new RepoError(err);
  }
  async closeMonth(month: string, snapshot: MonthSnapshot, bank: ClosureBank) {
    const st = this.read();
    if (!(bank.paidPercent >= 0 && bank.paidPercent <= 100)) throw new RepoError('O percentual pago deve estar entre 0% e 100%.');
    const old = st.closures.find((c) => c.month === month);
    const c: Closure = { month, status: 'fechado', snapshot, closedAt: Date.now(), reopenedAt: old?.reopenedAt ?? null, reopenReason: null, bank };
    const next = [...st.closures.filter((x) => x.month !== month), c];
    this.bankCheck(next, st.bankAdjustments);
    st.closures = next;
    this.log(st, 'month_closures', month, 'fechamento', null, { month, status: 'fechado' }, null);
    this.write(st);
  }
  async reopenMonth(month: string, reason: string) {
    if (!reason.trim()) throw new RepoError('Informe o motivo da reabertura.');
    const st = this.read();
    const c = st.closures.find((x) => x.month === month);
    if (!c) return;
    this.bankCheck(st.closures.map((x) => (x.month === month ? { ...x, status: 'reaberto' as const } : x)), st.bankAdjustments);
    c.status = 'reaberto'; c.reopenedAt = Date.now(); c.reopenReason = reason;
    for (const a of st.approvalsFull) if (a.month === month && a.status === 'pendente') { a.status = 'cancelado'; a.decisionComment = 'Mês reaberto: ' + reason; }
    this.log(st, 'month_closures', month, 'reabertura', { status: 'fechado' }, { status: 'reaberto' }, reason);
    this.write(st);
  }
  async audit() { return this.read().audit; }
  async addBankAdjustments(list: BankAdjustment[]) {
    const st = this.read();
    for (const a of list) {
      if (!a.reason.trim()) throw new RepoError('Informe o motivo do ajuste.');
      if (!a.seconds) throw new RepoError('Informe a quantidade de horas.');
      if (a.scope === 'mes' && st.closures.some((c) => c.status === 'fechado' && c.month === monthOf(a.date))) throw new RepoError('Mês fechado: reabra o mês antes de alterar as horas compensadas.');
    }
    const next = [...st.bankAdjustments, ...list.map((a) => ({ ...a, id: crypto.randomUUID() }))].sort((x, y) => x.date.localeCompare(y.date));
    this.bankCheck(st.closures, next);
    st.bankAdjustments = next;
    for (const a of list) this.log(st, 'bank_adjustments', a.date, 'ajuste_banco', null, a, a.reason);
    this.write(st);
  }

  async createApproval(month: string, tokenHash: string, snapshot: MonthSnapshot, approverName: string, approverEmail: string) {
    const st = this.read();
    if (!st.closures.some((c) => c.month === month && c.status === 'fechado')) throw new RepoError('Feche o mês antes de enviar para aprovação.');
    if (st.approvalsFull.some((a) => a.month === month && a.status === 'pendente')) throw new RepoError('Já existe um envio pendente para este mês. Cancele-o antes de reenviar.');
    st.approvalsFull.unshift({ id: crypto.randomUUID(), month, status: 'pendente', approverName, approverEmail, sentAt: Date.now(), decidedAt: null, deciderName: null, decisionComment: null, tokenHash, snapshot });
    this.log(st, 'approval_requests', month, 'envio_aprovacao', null, { approverName, approverEmail }, null);
    this.write(st);
  }
  async cancelApproval(id: string) {
    const st = this.read();
    const a = st.approvalsFull.find((x) => x.id === id && x.status === 'pendente');
    if (!a) return;
    a.status = 'cancelado'; a.decisionComment = 'Cancelado pelo profissional';
    this.log(st, 'approval_requests', a.month, 'cancelamento_envio', null, null, null);
    this.write(st);
  }
  private toPublic(a: LocalApproval): PublicApproval {
    return { month: a.month, status: a.status, snapshot: a.snapshot, sentAt: a.sentAt, decidedAt: a.decidedAt, deciderName: a.deciderName, decisionComment: a.decisionComment, approverName: a.approverName };
  }
  async getApproval(token: string) {
    const h = await sha256Hex(token);
    const a = this.read().approvalsFull.find((x) => x.tokenHash === h);
    return a ? this.toPublic(a) : null;
  }
  async decideApproval(token: string, decision: 'aprovado' | 'ajuste_solicitado', name: string, comment: string) {
    if (!name.trim()) throw new RepoError('Informe seu nome.');
    if (decision === 'ajuste_solicitado' && !comment.trim()) throw new RepoError('Descreva o ajuste solicitado.');
    const h = await sha256Hex(token);
    const st = this.read();
    const a = st.approvalsFull.find((x) => x.tokenHash === h);
    if (!a) throw new RepoError('Link inválido.');
    if (a.status !== 'pendente') throw new RepoError('Este pedido já foi respondido ou cancelado.');
    a.status = decision; a.decidedAt = Date.now(); a.deciderName = name.trim(); a.decisionComment = comment.trim() || null;
    this.log(st, 'approval_requests', a.month, decision === 'aprovado' ? 'aprovacao' : 'ajuste_solicitado', null, { deciderName: a.deciderName }, a.decisionComment);
    if (decision === 'ajuste_solicitado') {
      const c = st.closures.find((x) => x.month === a.month && x.status === 'fechado');
      if (c) { c.status = 'reaberto'; c.reopenedAt = Date.now(); c.reopenReason = `Ajuste solicitado por ${a.deciderName}: ${comment.trim()}`; }
    }
    this.write(st);
    return this.toPublic(a);
  }
}
