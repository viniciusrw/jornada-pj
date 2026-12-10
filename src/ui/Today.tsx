import { useMemo, useState } from 'react';
import type { AppApi } from '../state/useApp';
import { useNow } from '../state/useApp';
import { classifySession, currentState, hourlyRateExact, isIncomplete, settingsFor, summarizeMonth } from '../domain/calc';
import { addDays, localDate, zonedToUtc } from '../domain/time';
import { fmtDecimalHours, fmtDuration, fmtMoney, fmtRate } from '../domain/format';
import { hhmm, hhmmRef } from '../domain/report';
import { currentMonth } from './util';
import { lotsBefore, sumLots } from '../domain/bank';
import { closedBankMonths } from '../state/bank';

const STATE_LABEL = { sem_registro: 'Sem registro hoje', trabalhando: 'Trabalhando', em_pausa: 'Em pausa', encerrada: 'Jornada encerrada' } as const;

export function Today({ app }: { app: AppApi }) {
  const now = useNow();
  const { versions, sessions, actions, busy } = app;
  const tz = versions[0].timezone;
  const today = localDate(now, tz);
  const month = currentMonth(now, tz);
  const [note, setNote] = useState('');
  const [otherBreak, setOtherBreak] = useState(false);

  const st = currentState(sessions);
  const todays = useMemo(() => {
    const a = zonedToUtc(today, 0, tz), b = zonedToUtc(addDays(today, 1), 0, tz);
    return sessions.filter((s) => s.start < b && (s.end ?? now) > a);
  }, [sessions, today, now, tz]);
  const hadJourneyToday = sessions.some((s) => s.kind === 'jornada' && localDate(s.start, tz) === today);
  const summary = useMemo(() => summarizeMonth(month, sessions, versions, now), [month, sessions, versions, now]);
  const day = summary.days.find((d) => d.date === today);
  const lunchTaken = st.session?.breaks.some((b) => b.kind === 'almoco');
  const nextIsAdditional = st.state !== 'trabalhando' && st.state !== 'em_pausa' && hadJourneyToday;
  const cfg = settingsFor(today, versions);
  const pendingOld = sessions.filter((s) => isIncomplete(s) && s !== st.session);

  async function act(fn: () => Promise<boolean>) { if (await fn()) { setNote(''); setOtherBreak(false); } }

  return (
    <div className="today">
      <section className={`card status status-${st.state}`}>
        <div className="status-row">
          <span className="badge">{STATE_LABEL[st.state === 'sem_registro' && sessions.length ? 'encerrada' : st.state]}</span>
          <span className="clock">{hhmm(now, tz, true)}</span>
        </div>
        {st.session && <p className="muted">
          {st.session.kind === 'adicional' ? 'Atividade adicional' : 'Jornada'} iniciada às {hhmmRef(st.session.start, today, tz)}
          {st.openBreak && ` · ${st.openBreak.kind === 'almoco' ? 'almoço' : 'pausa'} desde ${hhmm(st.openBreak.start, tz)}`}
        </p>}

        <label className={nextIsAdditional ? 'highlight' : ''}>
          {nextIsAdditional ? 'Motivo da atividade adicional' : 'Observação (tarefa, projeto, cliente, chamado…)'}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={nextIsAdditional ? 'Ex.: incidente em produção, chamado #123' : 'Opcional'} />
        </label>

        <div className="actions">
          {!st.session && !hadJourneyToday && <button className="primary big" disabled={busy} onClick={() => act(() => actions.startSession('jornada', note))}>Iniciar jornada</button>}
          {!st.session && hadJourneyToday && <button className="accent big" disabled={busy} onClick={() => act(() => actions.startSession('adicional', note))}>Iniciar atividade adicional</button>}
          {st.state === 'trabalhando' && !lunchTaken && <button className="big" disabled={busy} onClick={() => act(() => actions.startBreak('almoco', note))}>Sair para almoço</button>}
          {st.state === 'trabalhando' && !otherBreak && <button disabled={busy} onClick={() => setOtherBreak(true)}>Outra pausa</button>}
          {st.state === 'trabalhando' && otherBreak && <button disabled={busy} onClick={() => act(() => actions.startBreak('outra', note))}>Confirmar pausa (motivo no campo acima)</button>}
          {st.state === 'em_pausa' && <button className="primary big" disabled={busy} onClick={() => act(actions.endBreak)}>{st.openBreak?.kind === 'almoco' ? 'Retornar do almoço' : 'Retornar da pausa'}</button>}
          {st.session && <button className="danger big" disabled={busy} onClick={() => act(() => actions.endSession(note))}>{st.session.kind === 'adicional' ? 'Encerrar atividade adicional' : 'Encerrar jornada'}</button>}
        </div>
        {versions[0].holidays?.[today] && <p className="info">Hoje é feriado ({versions[0].holidays[today]}): todo o tempo trabalhado conta como adicional.</p>}
        {pendingOld.length > 0 && <p className="warn">⚠ {pendingOld.length} registro(s) incompleto(s) em outros dias. Corrija em Histórico.</p>}
      </section>

      <section className="grid">
        <Stat label="Regular hoje" value={fmtDuration(day?.regularSeconds ?? 0)} />
        <Stat label="Adicional hoje" value={fmtDuration(day?.additionalSeconds ?? 0)} accent />
        <Stat label="Intervalos hoje" value={fmtDuration(day?.breakSeconds ?? 0)} />
        <Stat label="Adicionais no mês" value={fmtDuration(summary.additionalSeconds)} sub={`${fmtDecimalHours(summary.additionalSeconds)} h decimais`} accent />
        <Stat label="Valor adicionais no mês" value={fmtMoney(summary.additionalCents)} accent />
        <Stat label="Valor fixo mensal" value={fmtMoney(summary.fixedCents)} />
        <Stat label="Saldo banco de horas" value={fmtDuration(sumLots(lotsBefore(closedBankMonths(app.data), app.data?.bankAdjustments ?? [], versions)))} />
        <Stat label="Total previsto (100% pago)" value={fmtMoney(summary.totalCents)} big />
      </section>
      <p className="muted small">Hora adicional: {fmtMoney(cfg.monthlyFeeCents)} ÷ {cfg.divisorHours} = {fmtRate(hourlyRateExact(cfg))} (precisão total no cálculo). Valores incluem a sessão em andamento.</p>

      <section className="card">
        <h3>Registros de hoje</h3>
        {todays.length === 0 && <p className="muted">Nenhum registro hoje.</p>}
        {todays.map((s) => {
          const segs = classifySession(s, versions, s.end == null ? now : undefined).filter((g) => g.date === today);
          return (
            <div key={s.id} className="session">
              <div><strong>{s.kind === 'adicional' ? 'Atividade adicional' : 'Jornada'}</strong> {hhmmRef(s.start, today, tz)} – {s.end ? hhmmRef(s.end, today, tz) : 'em andamento'}</div>
              {s.breaks.map((b) => <div key={b.id} className="muted">↳ {b.kind === 'almoco' ? 'Almoço' : 'Pausa'} {hhmm(b.start, tz)} – {b.end ? hhmm(b.end, tz) : '…'}{b.note ? ` · ${b.note}` : ''}</div>)}
              {s.note && <div className="note">📝 {s.note}</div>}
              <div className="segs">{segs.map((g, i) => <span key={i} className={`seg ${g.category}`}>{hhmm(g.start, tz)}–{hhmm(g.end, tz)} {g.category} ({fmtDuration(g.seconds)})</span>)}</div>
            </div>
          );
        })}
      </section>
    </div>
  );
}

function Stat({ label, value, sub, accent, big }: { label: string; value: string; sub?: string; accent?: boolean; big?: boolean }) {
  return <div className={`stat ${accent ? 'accent' : ''} ${big ? 'big' : ''}`}><div className="stat-label">{label}</div><div className="stat-value">{value}</div>{sub && <div className="stat-sub">{sub}</div>}</div>;
}
