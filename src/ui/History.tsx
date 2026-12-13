import { useEffect, useMemo, useState } from 'react';
import type { AppApi } from '../state/useApp';
import { useNow } from '../state/useApp';
import { classifyAll, isIncomplete, ongoingSession, summarizeMonth } from '../domain/calc';
import { daysOfMonth, localDate, weekday, zonedToUtc, addDays } from '../domain/time';
import { fmtDuration } from '../domain/format';
import { fmtDate, hhmm, hhmmRef, monthLabel } from '../domain/report';
import type { WorkSession } from '../domain/types';
import { repo } from '../data';
import type { AuditEntry } from '../data/repo';
import { SessionEditor } from './Editor';
import { currentMonth, shiftMonth } from './util';
import { Dialog } from './Dialog';

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export function History({ app }: { app: AppApi }) {
  const now = useNow(30000);
  const tz = app.versions[0].timezone;
  const [month, setMonth] = useState(() => currentMonth(now, tz));
  const [selected, setSelected] = useState<string>(() => localDate(now, tz));
  const [editing, setEditing] = useState<WorkSession | 'jornada' | 'adicional' | null>(null);
  const [auditFor, setAuditFor] = useState<string | null>(null);
  // a sessão em andamento (aberta agora) não é pendência
  const ongoing = ongoingSession(app.sessions, now);
  const summary = useMemo(() => summarizeMonth(month, app.sessions, app.versions, undefined, ongoing?.id), [month, app.sessions, app.versions, ongoing?.id]);
  const allSegs = useMemo(() => classifyAll(app.sessions, app.versions), [app.sessions, app.versions]);
  const closure = app.data?.closures.find((c) => c.month === month);
  const closed = closure?.status === 'fechado';
  const days = daysOfMonth(month);
  const lead = weekday(days[0]);
  const dayInfo = (d: string) => summary.days.find((x) => x.date === d);

  const a = zonedToUtc(selected, 0, tz), b = zonedToUtc(addDays(selected, 1), 0, tz);
  const daySessions = app.sessions.filter((s) => s.start < b && (s.end ?? s.start + 1) > a);
  const pendingAll = app.sessions.filter((x) => isIncomplete(x) && x !== ongoing);

  return (
    <div>
      <div className="month-nav">
        <button aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <h2 aria-live="polite">{monthLabel(month)}</h2>
        <button aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
      </div>
      {closed && <p className="info">🔒 Mês fechado. Para alterar registros, reabra-o na aba Relatório.</p>}
      {pendingAll.length > 0 && <div className="warn">⚠ Registros incompletos: {pendingAll.map((s) => <button key={s.id} className="link" onClick={() => { const d = localDate(s.start, tz); setMonth(d.slice(0, 7)); setSelected(d); }}>{fmtDate(localDate(s.start, tz))}</button>)}</div>}
      <div className="calendar" role="group" aria-label={`Calendário de ${monthLabel(month)}`}>
        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((w, i) => <div key={i} className="cal-head" aria-hidden="true">{w}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={'e' + i} />)}
        {days.map((d) => {
          const info = dayInfo(d);
          const hol = app.versions[0].holidays?.[d];
          const label = [
            `${Number(d.slice(8))} de ${monthLabel(month).split(' de ')[0].toLowerCase()}, ${WEEKDAYS[weekday(d)]}`,
            hol && `feriado: ${hol}`,
            info && info.regularSeconds > 0 && `${fmtDuration(info.regularSeconds)} regulares`,
            info && info.additionalSeconds > 0 && `${fmtDuration(info.additionalSeconds)} adicionais`,
            info?.pending && 'registro incompleto',
          ].filter(Boolean).join(', ');
          return (
            <button key={d} title={hol} aria-label={label} aria-pressed={d === selected} className={`cal-day ${d === selected ? 'sel' : ''} ${info?.pending ? 'pending' : ''} ${[0, 6].includes(weekday(d)) || app.versions[0].holidays?.[d] ? 'weekend' : ''}`} onClick={() => setSelected(d)}>
              <span className="cal-num" aria-hidden="true">{Number(d.slice(8))}{app.versions[0].holidays?.[d] && <span className="hol"> F</span>}</span>
              {info && info.regularSeconds > 0 && <span className="cal-r">{fmtDuration(info.regularSeconds)}</span>}
              {info && info.additionalSeconds > 0 && <span className="cal-a">+{fmtDuration(info.additionalSeconds)}</span>}
              {info?.pending && <span className="cal-p">!</span>}
            </button>
          );
        })}
      </div>
      <p className="muted small">Mês: {fmtDuration(summary.regularSeconds)} regulares · {fmtDuration(summary.additionalSeconds)} adicionais</p>

      <section className="card">
        <div className="row-between">
          <h3>{fmtDate(selected)}{app.versions[0].holidays?.[selected] && <span className="hol"> · {app.versions[0].holidays[selected]}</span>}</h3>
          {!closed && <div className="inline-actions"><button onClick={() => setEditing('jornada')}>+ Jornada</button><button onClick={() => setEditing('adicional')}>+ Atividade adicional</button></div>}
        </div>
        {daySessions.length === 0 && <p className="muted">Sem registros.</p>}
        {daySessions.map((s) => {
          const live = s === ongoing;
          const pend = isIncomplete(s) && !live;
          const segs = isIncomplete(s) ? [] : allSegs.filter((g) => g.sessionId === s.id && g.date === selected);
          return (
            <div key={s.id} className={`session ${pend ? 'pending' : ''}`}>
              <div className="row-between">
                <div><strong>{s.kind === 'adicional' ? 'Atividade adicional' : 'Jornada'}</strong> {hhmmRef(s.start, selected, tz)} – {s.end ? hhmmRef(s.end, selected, tz) : live ? 'em andamento' : <span className="error">sem encerramento</span>}</div>
                <div className="inline-actions">
                  {!closed && <button className="link" onClick={() => setEditing(s)}>Corrigir</button>}
                  <button className="link" onClick={() => setAuditFor(s.id)}>Ver alterações</button>
                </div>
              </div>
              {s.breaks.map((b) => <div key={b.id} className="muted">↳ {b.kind === 'almoco' ? 'Almoço' : 'Pausa'} {hhmmRef(b.start, selected, tz)} – {b.end ? hhmmRef(b.end, selected, tz) : live ? 'em andamento' : <span className="error">sem retorno</span>}{b.note ? ` · ${b.note}` : ''}</div>)}
              {s.note && <div className="note">📝 {s.note}</div>}
              {pend && <div className="warn small">Registro incompleto: não entra nos totais até ser corrigido.</div>}
              <div className="segs">{segs.map((g, i) => <span key={i} className={`seg ${g.category}`}>{hhmm(g.start, tz)}–{hhmm(g.end, tz)} {g.category} ({fmtDuration(g.seconds)})</span>)}</div>
            </div>
          );
        })}
      </section>
      {editing && <SessionEditor app={app} session={typeof editing === 'string' ? undefined : editing} defaultKind={typeof editing === 'string' ? editing : undefined} defaultDate={selected} onClose={() => setEditing(null)} />}
      {auditFor && <AuditDialog entityIds={[auditFor, ...(app.sessions.find((s) => s.id === auditFor)?.breaks.map((b) => b.id) ?? [])]} tz={tz} onClose={() => setAuditFor(null)} />}
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = { registro: 'Registro', inclusao_manual: 'Inclusão manual', correcao: 'Correção', exclusao: 'Exclusão', fechamento: 'Fechamento do mês', reabertura: 'Reabertura do mês', nova_vigencia: 'Nova vigência de parâmetros' };

export function describeTimes(d: Record<string, unknown> | null, tz: string): string {
  if (!d) return '—';
  const s = (d.started_at ?? d.start) as string | number | undefined;
  const e = (d.ended_at ?? d.end) as string | number | null | undefined;
  const f = (v: string | number | null | undefined) => (v == null ? '…' : `${fmtDate(localDate(typeof v === 'number' ? v : Date.parse(v), tz))} ${hhmm(typeof v === 'number' ? v : Date.parse(v), tz, true)}`);
  if (s === undefined) return JSON.stringify(d);
  return `${d.kind ?? ''} ${f(s)} → ${f(e)}${d.note ? ` · ${d.note}` : ''}`;
}

export function AuditDialog({ entityIds, tz, onClose }: { entityIds?: string[]; tz: string; onClose: () => void }) {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  useEffect(() => { repo.audit().then((r) => setRows(entityIds ? r.filter((x) => entityIds.includes(x.entityId)) : r)); }, [entityIds]);
  return (
    <Dialog title="Histórico de alterações" onClose={onClose}>
        {!rows && <p className="muted" aria-live="polite">Carregando…</p>}
        {rows?.length === 0 && <p className="muted">Nada registrado.</p>}
        <ul className="audit">
          {rows?.map((r) => (
            <li key={r.id}>
              <div><strong>{ACTION_LABEL[r.action] ?? r.action}</strong> · {fmtDate(localDate(r.changedAt, tz))} {hhmm(r.changedAt, tz, true)} · {r.entity === 'breaks' ? 'pausa' : r.entity === 'work_sessions' ? 'sessão' : r.entity === 'month_closures' ? `mês ${r.entityId}` : 'parâmetros'}</div>
              {r.reason && <div>Motivo: {r.reason}</div>}
              {(r.entity === 'work_sessions' || r.entity === 'breaks') && <div className="muted small">Antes: {describeTimes(r.oldData, tz)}<br />Depois: {describeTimes(r.newData, tz)}</div>}
            </li>
          ))}
        </ul>
        <button onClick={onClose}>Fechar</button>
    </Dialog>
  );
}
