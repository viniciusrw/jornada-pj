import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SettingsVersion, WorkSession } from '../domain/types';
import { RepoError } from './repo';
import type { AppData, ApprovalRequest, AuditEntry, AuthUser, BreakInsert, BreakPatch, Closure, MonthSnapshot, Profile, PublicApproval, Repo, SessionInsert, SessionPatch } from './repo';

const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());
const ms = (s: string | null) => (s == null ? null : Date.parse(s));

function friendly(err: { message?: string; code?: string; details?: string } | null): never {
  const m = err?.message || 'Erro desconhecido';
  if (m.includes('work_sessions_no_overlap')) throw new RepoError('O período se sobrepõe a outro registro (talvez feito em outro dispositivo). Atualize a tela.');
  if (m.includes('work_sessions_one_open')) throw new RepoError('Já existe uma jornada ou atividade em aberto (talvez iniciada em outro dispositivo).');
  if (m.includes('breaks_no_overlap')) throw new RepoError('A pausa se sobrepõe a outra pausa.');
  if (m.includes('month_closures_check')) throw new RepoError('Informe o motivo da reabertura.');
  if (m.includes('Failed to fetch') || m.includes('NetworkError')) throw new RepoError('Sem conexão. Verifique a internet e tente de novo.');
  throw new RepoError(m);
}

export class SupabaseRepo implements Repo {
  readonly mode = 'supabase' as const;
  private sb: SupabaseClient;
  constructor(url: string, key: string) {
    this.sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  }

  async currentUser(): Promise<AuthUser | null> {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    return u ? { id: u.id, email: u.email ?? null } : null;
  }
  onAuthChange(cb: (u: AuthUser | null) => void) {
    const { data } = this.sb.auth.onAuthStateChange((_e, s) => cb(s?.user ? { id: s.user.id, email: s.user.email ?? null } : null));
    return () => data.subscription.unsubscribe();
  }
  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new RepoError(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message);
  }
  async signUp(email: string, password: string) {
    const { error, data } = await this.sb.auth.signUp({ email, password });
    if (error) throw new RepoError(error.message);
    if (!data.session) throw new RepoError('Conta criada. Confirme o e-mail recebido e depois entre.');
  }
  async signOut() { await this.sb.auth.signOut(); }

  async load(): Promise<AppData> {
    const [sess, brk, set, prof, clo, apr] = await Promise.all([
      this.sb.from('work_sessions').select('*').is('deleted_at', null).order('started_at'),
      this.sb.from('breaks').select('*').is('deleted_at', null).order('started_at'),
      this.sb.from('settings_versions').select('*').order('effective_from'),
      this.sb.from('profiles').select('*').maybeSingle(),
      this.sb.from('month_closures').select('*'),
      this.sb.from('approval_requests').select('id,month,status,approver_name,approver_email,sent_at,decided_at,decider_name,decision_comment').order('sent_at', { ascending: false }),
    ]);
    for (const r of [sess, brk, set, prof, clo]) if (r.error) friendly(r.error);
    // aprovação é opcional (migração 002): sem a tabela, o restante do app continua funcionando
    const approvals: ApprovalRequest[] = apr.error ? [] : (apr.data || []).map((r) => ({
      id: r.id, month: r.month, status: r.status, approverName: r.approver_name, approverEmail: r.approver_email,
      sentAt: Date.parse(r.sent_at), decidedAt: ms(r.decided_at), deciderName: r.decider_name, decisionComment: r.decision_comment,
    }));
    const byId = new Map<string, WorkSession>();
    const sessions: WorkSession[] = (sess.data || []).map((r) => {
      const s: WorkSession = { id: r.id, kind: r.kind, start: ms(r.started_at)!, end: ms(r.ended_at), note: r.note ?? undefined, breaks: [] };
      byId.set(s.id, s);
      return s;
    });
    for (const b of brk.data || []) {
      byId.get(b.session_id)?.breaks.push({ id: b.id, kind: b.kind, start: ms(b.started_at)!, end: ms(b.ended_at), note: b.note ?? undefined });
    }
    const settings: SettingsVersion[] = (set.data || []).map((r) => ({
      id: r.id, effectiveFrom: r.effective_from, monthlyFeeCents: Number(r.monthly_fee_cents),
      divisorHours: Number(r.divisor_hours), timezone: r.timezone, schedule: r.schedule,
    }));
    const profile: Profile = {
      professionalName: prof.data?.professional_name ?? '', clientName: prof.data?.client_name ?? '',
      approverName: prof.data?.approver_name ?? '', approverEmail: prof.data?.approver_email ?? '', ccEmails: prof.data?.cc_emails ?? '',
      emailSubject: prof.data?.email_subject ?? '', emailBody: prof.data?.email_body ?? '',
    };
    const closures: Closure[] = (clo.data || []).map((r) => ({
      month: r.month, status: r.status, snapshot: r.snapshot as MonthSnapshot | null,
      closedAt: ms(r.closed_at), reopenedAt: ms(r.reopened_at), reopenReason: r.reopen_reason,
    }));
    return { sessions, settings, profile, closures, approvals };
  }

  subscribe(onChange: () => void) {
    const ch = this.sb.channel('sync-' + Math.random().toString(36).slice(2));
    for (const table of ['work_sessions', 'breaks', 'settings_versions', 'month_closures', 'profiles', 'approval_requests']) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => onChange());
    }
    ch.subscribe();
    const onFocus = () => onChange();
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => { this.sb.removeChannel(ch); window.removeEventListener('focus', onFocus); window.removeEventListener('online', onFocus); };
  }

  async insertSession(s: SessionInsert) {
    const { error } = await this.sb.from('work_sessions').insert({
      id: s.id, kind: s.kind, started_at: iso(s.start), ended_at: iso(s.end), note: s.note || null,
      is_manual: s.isManual, change_reason: s.reason,
    });
    if (error && error.code === '23505' && error.message.includes('work_sessions_pkey')) return; // reenvio: já gravado
    if (error) friendly(error);
  }
  async updateSession(id: string, p: SessionPatch, reason: string | null) {
    const row: Record<string, unknown> = { change_reason: reason };
    if (p.kind !== undefined) row.kind = p.kind;
    if (p.start !== undefined) row.started_at = iso(p.start);
    if (p.end !== undefined) row.ended_at = iso(p.end);
    if (p.note !== undefined) row.note = p.note || null;
    if (p.deleted) row.deleted_at = new Date().toISOString();
    const { error } = await this.sb.from('work_sessions').update(row).eq('id', id);
    if (error) friendly(error);
  }
  async insertBreak(b: BreakInsert) {
    const { error } = await this.sb.from('breaks').insert({
      id: b.id, session_id: b.sessionId, kind: b.kind, started_at: iso(b.start), ended_at: iso(b.end),
      note: b.note || null, is_manual: b.isManual, change_reason: b.reason,
    });
    if (error && error.code === '23505' && error.message.includes('breaks_pkey')) return;
    if (error) friendly(error);
  }
  async saveSession(s: WorkSession, deletedBreakIds: string[], reason: string, isNew: boolean) {
    const { error } = await this.sb.rpc('save_session', {
      p_session: { id: s.id, kind: s.kind, start: iso(s.start), end: iso(s.end), note: s.note ?? '' },
      p_breaks: s.breaks.map((b) => ({ id: b.id, kind: b.kind, start: iso(b.start), end: iso(b.end), note: b.note ?? '' })),
      p_deleted_breaks: deletedBreakIds, p_reason: reason, p_is_new: isNew,
    });
    if (error) friendly(error);
  }
  async updateBreak(id: string, p: BreakPatch, reason: string | null) {
    const row: Record<string, unknown> = { change_reason: reason };
    if (p.kind !== undefined) row.kind = p.kind;
    if (p.start !== undefined) row.started_at = iso(p.start);
    if (p.end !== undefined) row.ended_at = iso(p.end);
    if (p.note !== undefined) row.note = p.note || null;
    if (p.deleted) row.deleted_at = new Date().toISOString();
    const { error } = await this.sb.from('breaks').update(row).eq('id', id);
    if (error) friendly(error);
  }
  async addSettings(v: SettingsVersion) {
    const { error } = await this.sb.from('settings_versions').insert({
      effective_from: v.effectiveFrom, monthly_fee_cents: v.monthlyFeeCents, divisor_hours: v.divisorHours,
      timezone: v.timezone, schedule: v.schedule,
    });
    if (error?.code === '23505') throw new RepoError('Já existe uma vigência nessa data.');
    if (error) friendly(error);
  }
  async saveProfile(p: Profile) {
    const user = await this.currentUser();
    const row: Record<string, unknown> = { user_id: user?.id, professional_name: p.professionalName, client_name: p.clientName };
    if (p.approverName !== undefined) Object.assign(row, {
      approver_name: p.approverName ?? '', approver_email: p.approverEmail ?? '', cc_emails: p.ccEmails ?? '',
      email_subject: p.emailSubject ?? '', email_body: p.emailBody ?? '',
    });
    let { error } = await this.sb.from('profiles').upsert(row);
    if (error && /approver_|cc_emails|email_(subject|body)/.test(error.message)) {
      // banco ainda sem a migração 002: salva só nome e cliente
      ({ error } = await this.sb.from('profiles').upsert({ user_id: user?.id, professional_name: p.professionalName, client_name: p.clientName }));
      if (!error && p.approverEmail) throw new RepoError('Perfil salvo, mas os dados de aprovação exigem rodar a migração 002_aprovacao.sql no Supabase.');
    }
    if (error) friendly(error);
  }
  async closeMonth(month: string, snapshot: MonthSnapshot) {
    const user = await this.currentUser();
    const { error } = await this.sb.from('month_closures').upsert({ user_id: user?.id, month, status: 'fechado', snapshot, reopen_reason: null });
    if (error) friendly(error);
  }
  async reopenMonth(month: string, reason: string) {
    const { error } = await this.sb.from('month_closures').update({ status: 'reaberto', reopen_reason: reason }).eq('month', month);
    if (error) friendly(error);
  }
  async audit(): Promise<AuditEntry[]> {
    const { data, error } = await this.sb.from('audit_log').select('*').order('changed_at', { ascending: false }).limit(500);
    if (error) friendly(error);
    return (data || []).map((r) => ({
      id: String(r.id), entity: r.entity, entityId: r.entity_id, action: r.action,
      oldData: r.old_data, newData: r.new_data, reason: r.reason, changedAt: Date.parse(r.changed_at),
    }));
  }

  async createApproval(month: string, tokenHash: string, snapshot: MonthSnapshot, approverName: string, approverEmail: string) {
    const { error } = await this.sb.from('approval_requests').insert({ month, token_hash: tokenHash, snapshot, approver_name: approverName, approver_email: approverEmail });
    if (error?.message.includes('approval_requests_one_pending')) throw new RepoError('Já existe um envio pendente para este mês. Cancele-o antes de reenviar.');
    if (error) friendly(error);
  }
  async cancelApproval(id: string) {
    const { error } = await this.sb.from('approval_requests').update({ status: 'cancelado', decision_comment: 'Cancelado pelo profissional' }).eq('id', id);
    if (error) friendly(error);
  }
  private mapPublic(d: Record<string, unknown> | null): PublicApproval | null {
    if (!d) return null;
    return {
      month: d.month as string, status: d.status as PublicApproval['status'], snapshot: d.snapshot as MonthSnapshot,
      sentAt: Date.parse(d.sent_at as string), decidedAt: ms(d.decided_at as string | null), deciderName: d.decider_name as string | null,
      decisionComment: d.decision_comment as string | null, approverName: d.approver_name as string | null,
    };
  }
  async getApproval(token: string) {
    const { data, error } = await this.sb.rpc('get_approval', { p_token: token });
    if (error) friendly(error);
    return this.mapPublic(data);
  }
  async decideApproval(token: string, decision: 'aprovado' | 'ajuste_solicitado', name: string, comment: string) {
    const { data, error } = await this.sb.rpc('decide_approval', { p_token: token, p_decision: decision, p_name: name, p_comment: comment });
    if (error) friendly(error);
    return this.mapPublic(data);
  }
}
