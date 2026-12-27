import { useMemo, useState } from 'react';
import type { AppApi } from '../state/useApp';
import { useNow } from '../state/useApp';
import { classifyAll, currentState, hourlyRateExact, isIncomplete, settingsFor, summarizeMonth } from '../domain/calc';
import { addDays, localDate, zonedToUtc } from '../domain/time';
import { fmtDecimalHours, fmtDuration, fmtMoney, fmtRate } from '../domain/format';
import { hhmm, hhmmRef } from '../domain/report';
import { currentMonth } from './util';
import { applyBank, FULL, lotsBefore, monthCompensations, sumLots } from '../domain/bank';
import { closedBankMonths } from '../state/bank';

const SHOW_KEY = 'jornada-pj-mostrar-valores';
const MASK = 'R$ •••••';
const STATE_LABEL = { sem_registro: 'Sem registro hoje', trabalhando: 'Trabalhando', em_pausa: 'Em pausa', encerrada: 'Jornada encerrada' } as const;

export function Today({ app }: { app: AppApi }) {
  const now = useNow();
  const { versions, sessions, actions, busy } = app;
  const tz = versions[0].timezone;
  const today = localDate(now, tz);
  const month = currentMonth(now, tz);
  const [note, setNote] = useState('');
  const [otherBreak, setOtherBreak] = useState(false);
  const [showMoney, setShowMoney] = useState(() => localStorage.getItem(SHOW_KEY) === '1');
  const toggleMoney = () => setShowMoney((v) => { localStorage.setItem(SHOW_KEY, v ? '0' : '1'); return !v; });
  const money = (cents: number) => (showMoney ? fmtMoney(cents) : MASK);

  const st = currentState(sessions);
  const todays = useMemo(() => {
    const a = zonedToUtc(today, 0, tz), b = zonedToUtc(addDays(today, 1), 0, tz);
    return sessions.filter((s) => s.start < b && (s.end ?? now) > a);
  }, [sessions, today, now, tz]);
  const hadJourneyToday = sessions.some((s) => s.kind === 'jornada' && localDate(s.start, tz) === today);
  const summary = useMemo(() => summarizeMonth(month, sessions, versions, now), [month, sessions, versions, now]);
  const day = summary.days.find((d) => d.date === today);
  const allSegs = useMemo(() => classifyAll(sessions, versions, now), [sessions, versions, now]);
  const bank = useMemo(() => applyBank(summary, allSegs, versions, { ...FULL, compensations: monthCompensations(month, app.data?.bankAdjustments ?? []) }, []), [summary, allSegs, versions, month, app.data]);
  const compensated = bank.compensatedSeconds ?? 0;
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
        {versions[0].holidays?.[today] && <p className="info" role="status">Hoje é feriado ({versions[0].holidays[today]}): todo o tempo trabalhado conta como adicional.</p>}
        {pendingOld.length > 0 && <p className="warn">⚠ {pendingOld.length} registro(s) incompleto(s) em outros dias. Corrija em Histórico.</p>}
      </section>

      <div className="money-toggle">
        <button className="link eye" aria-pressed={showMoney} aria-label={showMoney ? 'Ocultar valores' : 'Mostrar valores'} title={showMoney ? 'Ocultar valores' : 'Mostrar valores'} onClick={toggleMoney}>
          <EyeIcon open={showMoney} /> {showMoney ? 'Ocultar valores' : 'Mostrar valores'}
        </button>
      </div>
      <section className="grid">
        <Stat label="Regular hoje" value={fmtDuration(day?.regularSeconds ?? 0)} />
        <Stat label="Adicional hoje" value={fmtDuration(day?.additionalSeconds ?? 0)} accent />
        <Stat label="Intervalos hoje" value={fmtDuration(day?.breakSeconds ?? 0)} />
        <Stat label="Adicionais no mês" value={fmtDuration(bank.paidSeconds)} sub={compensated > 0 ? `${fmtDuration(summary.additionalSeconds)} − ${fmtDuration(compensated)} compensadas` : `${fmtDecimalHours(summary.additionalSeconds)} h decimais`} accent />
        <Stat label="Valor adicionais no mês" value={money(bank.additionalPaidCents)} accent />
        <Stat label="Valor fixo mensal" value={money(summary.fixedCents)} />
        <Stat label="Saldo banco de horas" value={fmtDuration(sumLots(lotsBefore(closedBankMonths(app.data), app.data?.bankAdjustments ?? [], versions)))} />
        <Stat label="Total previsto (100% pago)" value={money(bank.totalCents)} big />
      </section>
      <p className="muted small">{(cfg.rule ?? 'faixas') === 'diaria'
        ? 'Em dia útil, até a carga do dia conta como regular (as faixas são sugestão); o que passar é adicional. Fim de semana e feriado são adicionais. Falta nunca desconta do valor; no fechamento sai do banco de horas, se houver saldo.'
        : 'Só o tempo dentro das faixas é regular; fora delas é adicional.'}{' '}
        {showMoney ? <>Hora adicional: {fmtMoney(cfg.monthlyFeeCents)} ÷ {cfg.divisorHours} = {fmtRate(hourlyRateExact(cfg))} (precisão total no cálculo). </> : null}Valores incluem a sessão em andamento.</p>

      <section className="card">
        <h3>Registros de hoje</h3>
        {todays.length === 0 && <p className="muted">Nenhum registro hoje.</p>}
        {todays.map((s) => {
          const segs = allSegs.filter((g) => g.sessionId === s.id && g.date === today);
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

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <line x1="3" y1="3" x2="21" y2="21" />}
    </svg>
  );
}
