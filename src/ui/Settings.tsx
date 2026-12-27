import { useState } from 'react';
import type { AppApi } from '../state/useApp';
import { useNow } from '../state/useApp';
import { repo } from '../data';
import { settingsFor, hourlyRateExact, summarizeMonth } from '../domain/calc';
import { localDate, monthOf } from '../domain/time';
import { fmtMoney, fmtRate } from '../domain/format';
import { fmtDate } from '../domain/report';
import type { SettingsVersion, TimeRange } from '../domain/types';
import { AuditDialog } from './History';
import { DEFAULT_BODY, DEFAULT_SUBJECT } from './email';
import { Manual } from './Manual';
import { getVisual, setVisual } from '../visual';
import type { Visual } from '../visual';
import { lotsBefore, monthCompensations, planDebit, rateAt, sumLots } from '../domain/bank';
import type { BankAdjustment, DebitPlan } from '../domain/bank';
import { fmtDuration as fmtDur } from '../domain/format';
import { monthLabel } from '../domain/report';
import { closedBankMonths } from '../state/bank';
import { parseDuration } from './util';
import { APP_VERSION, CHANGELOG } from '../changelog';
import { DEFAULT_HOLIDAYS, holidaysOfYear } from '../domain/holidays';
import { describeVersions, sameParams } from '../domain/vigencias';
import type { HolidayConfig } from '../domain/holidays';

const WD = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export function Settings({ app }: { app: AppApi }) {
  const now = useNow(60000);
  const tz = app.versions[0].timezone;
  const today = localDate(now, tz);
  const current = settingsFor(today, app.versions);
  const [profile, setProfile] = useState(app.data?.profile ?? { professionalName: '', clientName: '' });
  const [showManual, setShowManual] = useState(false);
  const [visual, setVisualState] = useState<Visual>(getVisual);
  const chooseVisual = (v: Visual) => { setVisual(v); setVisualState(v); };
  const [draft, setDraft] = useState<SettingsVersion>(() => ({ ...current, holidays: undefined, id: undefined, effectiveFrom: today, schedule: current.schedule.map((d) => d.map((r) => ({ ...r }))) }));
  const [fee, setFee] = useState((current.monthlyFeeCents / 100).toFixed(2).replace('.', ','));
  const [msg, setMsg] = useState<string | null>(null);
  const [showAudit, setShowAudit] = useState(false);
  const [adjDate, setAdjDate] = useState(today);
  const [adjHours, setAdjHours] = useState('');
  const [adjSign, setAdjSign] = useState<1 | -1>(1);
  const [adjReason, setAdjReason] = useState('');
  const closedBank = closedBankMonths(app.data);
  const adjustments = app.data?.bankAdjustments ?? [];
  const lots = lotsBefore(closedBank, adjustments, app.versions);
  const balance = sumLots(lots);
  const movements = [
    ...closedBank.flatMap((c) => [
      ...(c.creditSeconds ? [{ key: c.month + '-99', label: `Crédito do fechamento de ${monthLabel(c.month)}`, seconds: c.creditSeconds }] : []),
      ...(c.redeemSeconds ? [{ key: c.month + '-98', label: `Resgate pago em ${monthLabel(c.month)}`, seconds: -c.redeemSeconds }] : []),
      ...(c.deductSeconds ? [{ key: c.month + '-99d', label: `Faltas da carga diária em ${monthLabel(c.month)}`, seconds: -c.deductSeconds }] : []),
    ]),
    ...adjustments.filter((a) => a.scope !== 'mes').map((a) => ({ key: a.date, label: `Ajuste manual em ${fmtDate(a.date)}: ${a.reason}`, seconds: a.seconds })),
  ].sort((a, b) => b.key.localeCompare(a.key));

  const compensations = [...new Set(adjustments.filter((a) => a.scope === 'mes').map((a) => monthOf(a.date)))].sort().reverse()
    .flatMap((m) => monthCompensations(m, adjustments).reverse())
    .map((c) => ({ ...c, closed: closedBank.some((b) => b.month === monthOf(c.date)), reason: [...new Set(adjustments.filter((a) => a.scope === 'mes' && a.date === c.date && a.seconds < 0).map((a) => a.reason))].join('; ') }));
  const debitPlan = (secs: number) => planDebit(adjDate, secs, closedBank, adjustments, summarizeMonth(monthOf(adjDate), app.sessions, app.versions).additionalSeconds);
  const adjSecs = parseDuration(adjHours);
  const preview = adjSign < 0 && adjDate && adjSecs && adjSecs > 0 ? debitPlan(adjSecs) : null;

  const hcfg: HolidayConfig = profile.holidayConfig ?? DEFAULT_HOLIDAYS;
  const [holYear, setHolYear] = useState(Number(today.slice(0, 4)));
  const [newHol, setNewHol] = useState({ date: today, name: '', recurring: true });
  async function saveHolidays(cfg: HolidayConfig) {
    const p = { ...profile, holidayConfig: cfg, approverName: profile.approverName ?? '' };
    setProfile(p);
    await app.actions.run(() => repo.saveProfile(p));
  }

  const [adjMsg, setAdjMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [adjBusy, setAdjBusy] = useState(false);
  async function addAdjustment() {
    setAdjMsg(null);
    const secs = parseDuration(adjHours);
    if (!secs || secs <= 0) { setAdjMsg({ ok: false, text: 'Informe as horas do ajuste, por exemplo 12:30 ou 12h.' }); return; }
    if (!adjDate) { setAdjMsg({ ok: false, text: 'Informe a data do ajuste.' }); return; }
    if (!adjReason.trim()) { setAdjMsg({ ok: false, text: 'Informe o motivo do ajuste.' }); return; }
    const reason = adjReason.trim();
    const plan = adjSign < 0 ? debitPlan(secs) : null;
    if (plan?.error) { setAdjMsg({ ok: false, text: `Não foi registrado: ${plan.error}` }); return; }
    const entries: BankAdjustment[] = !plan ? [{ date: adjDate, seconds: secs, reason, rate: rateAt(adjDate, app.versions) }] : [
      ...(plan.bankSeconds > 0 ? [{ date: adjDate, seconds: -plan.bankSeconds, reason }] : []),
      ...(plan.monthSeconds > 0 ? [{ date: adjDate, seconds: -plan.monthSeconds, reason, scope: 'mes' as const }] : []),
    ];
    setAdjBusy(true);
    try {
      await repo.addBankAdjustments(entries);
      await app.reload();
      setAdjHours(''); setAdjReason('');
      setAdjMsg({ ok: true, text: `Ajuste registrado: ${adjSign > 0 ? '+' : '−'}${fmtDur(secs)} em ${fmtDate(adjDate)}${plan ? ` (${planText(plan, adjDate)})` : ''}.` });
    } catch (e) {
      setAdjMsg({ ok: false, text: `Não foi registrado: ${e instanceof Error ? e.message : String(e)}` });
    } finally { setAdjBusy(false); }
  }

  async function undoCompensation(c: { date: string; seconds: number }) {
    if (!confirm(`Estornar ${fmtDur(c.seconds)} compensadas em ${fmtDate(c.date)}? As horas voltam para as adicionais do mês.`)) return;
    await app.actions.run(() => repo.addBankAdjustments([{ date: c.date, seconds: c.seconds, reason: 'Estorno de horas compensadas', scope: 'mes' }]));
  }

  const setRange = (d: number, i: number, p: Partial<TimeRange>) => setDraft((x) => ({ ...x, schedule: x.schedule.map((day, di) => (di === d ? day.map((r, ri) => (ri === i ? { ...r, ...p } : r)) : day)) }));

  const [editingId, setEditingId] = useState<string | null>(null);
  const closedMonths = (app.data?.closures ?? []).filter((c) => c.status === 'fechado').map((c) => c.month);
  const infos = describeVersions(app.data?.settings.length ? app.data.settings : app.versions, today, closedMonths).reverse();
  function startEdit(v: SettingsVersion) {
    setEditingId(v.id ?? null);
    setDraft({ ...v, holidays: undefined, schedule: v.schedule.map((d) => d.map((r) => ({ ...r }))) });
    setFee((v.monthlyFeeCents / 100).toFixed(2).replace('.', ','));
    setMsg(null);
    document.getElementById('form-vigencia')?.scrollIntoView({ behavior: 'smooth' });
  }
  function cancelEdit() {
    setEditingId(null);
    setDraft({ ...current, holidays: undefined, id: undefined, effectiveFrom: today, schedule: current.schedule.map((d) => d.map((r) => ({ ...r }))) });
    setFee((current.monthlyFeeCents / 100).toFixed(2).replace('.', ','));
  }
  async function removeVersion(v: SettingsVersion) {
    if (!v.id || !confirm(`Excluir a vigência a partir de ${fmtDate(v.effectiveFrom)}? A exclusão fica registrada no histórico.`)) return;
    if (await app.actions.run(() => repo.deleteSettings(v.id!))) setMsg('Vigência excluída.');
  }

  async function saveVersion() {
    setMsg(null);
    const cents = Math.round(Number(fee.replace(/\./g, '').replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || cents <= 0) { setMsg('Valor mensal inválido.'); return; }
    for (const day of draft.schedule) for (const r of day) if (!(r.start < r.end)) { setMsg('Cada faixa precisa ter início antes do fim.'); return; }
    const v = { ...draft, monthlyFeeCents: cents };
    if (!editingId) {
      const prevV = settingsFor(v.effectiveFrom, app.versions);
      if (sameParams(prevV, v)) { setMsg('Os parâmetros são iguais aos já vigentes nessa data: nada a salvar.'); return; }
    }
    if (v.effectiveFrom < today && !confirm('A data é retroativa: meses abertos a partir dela serão recalculados com estes parâmetros. Confirmar?')) return;
    if (editingId) {
      if (await app.actions.run(() => repo.updateSettings(editingId, v))) { setMsg('Vigência alterada.'); cancelEdit(); }
    } else if (await app.actions.run(() => repo.addSettings(v))) setMsg('Nova vigência salva.');
  }

  return (
    <div>
      <section className="card manual-card">
        <h3>Manual do aplicativo</h3>
        <p className="muted small">Como lançar horas, usar o histórico, fechar o mês, enviar para aprovação e configurar o app.</p>
        <button className="primary" onClick={() => setShowManual(true)}>📖 Abrir manual</button>
      </section>
      {showManual && <Manual onClose={() => setShowManual(false)} />}
      <section className="card">
        <h3>Aparência</h3>
        <p className="muted small">Vale para este aparelho. Você pode voltar ao visual clássico quando quiser.</p>
        <div className="actions" role="radiogroup" aria-label="Visual do aplicativo">
          <button role="radio" aria-checked={visual === 'novo'} className={visual === 'novo' ? 'primary' : ''} onClick={() => chooseVisual('novo')}>Visual novo</button>
          <button role="radio" aria-checked={visual === 'classico'} className={visual === 'classico' ? 'primary' : ''} onClick={() => chooseVisual('classico')}>Visual clássico</button>
        </div>
      </section>
      <section className="card">
        <h3>Perfil (para o relatório)</h3>
        <label>Nome do profissional<input value={profile.professionalName} onChange={(e) => setProfile({ ...profile, professionalName: e.target.value })} /></label>
        <label>Cliente<input value={profile.clientName} onChange={(e) => setProfile({ ...profile, clientName: e.target.value })} /></label>
        <button onClick={() => app.actions.run(() => repo.saveProfile(profile))}>Salvar perfil</button>
      </section>

      <section className="card">
        <h3>Feriados</h3>
        <p className="muted small">Em feriados não há faixa regular: o dia é abonado e qualquer trabalho conta como adicional. Meses já fechados não mudam.</p>
        <label className="check"><input type="checkbox" checked={hcfg.national} onChange={(e) => saveHolidays({ ...hcfg, national: e.target.checked })} /> Feriados nacionais</label>
        <label className="check"><input type="checkbox" checked={hcfg.optionalPoints} onChange={(e) => saveHolidays({ ...hcfg, optionalPoints: e.target.checked })} /> Pontos facultativos (Carnaval e Corpus Christi)</label>
        <h4>Feriados municipais / estaduais / outros</h4>
        {hcfg.custom.length === 0 && <p className="muted small">Nenhum cadastrado.</p>}
        <ul className="small">{hcfg.custom.map((h, i) => (
          <li key={i}>{h.recurring ? `${h.date.slice(8, 10)}/${h.date.slice(5, 7)} (todo ano)` : fmtDate(h.date)} · {h.name}
            <button className="link" onClick={() => confirm(`Remover o feriado “${h.name}”?`) && saveHolidays({ ...hcfg, custom: hcfg.custom.filter((_, j) => j !== i) })}>remover</button></li>
        ))}</ul>
        <div className="row">
          <label>Data<input type="date" value={newHol.date} onChange={(e) => setNewHol({ ...newHol, date: e.target.value })} /></label>
          <label>Nome<input placeholder="Ex.: Aniversário da cidade" value={newHol.name} onChange={(e) => setNewHol({ ...newHol, name: e.target.value })} /></label>
        </div>
        <label className="check"><input type="checkbox" checked={newHol.recurring} onChange={(e) => setNewHol({ ...newHol, recurring: e.target.checked })} /> Repete todo ano na mesma data</label>
        <button onClick={() => { if (!newHol.name.trim() || !newHol.date) { setMsg('Informe data e nome do feriado.'); return; } saveHolidays({ ...hcfg, custom: [...hcfg.custom, { ...newHol, name: newHol.name.trim() }] }); setNewHol({ ...newHol, name: '' }); }}>Adicionar feriado</button>
        <details><summary className="small">Ver feriados de
          <select value={holYear} onChange={(e) => setHolYear(Number(e.target.value))} onClick={(e) => e.stopPropagation()}>{[holYear - 1, holYear, holYear + 1].map((y) => <option key={y}>{y}</option>)}</select></summary>
          <ul className="small">{[...holidaysOfYear(holYear, hcfg)].sort(([a], [b]) => a.localeCompare(b)).map(([d, n]) => <li key={d}>{fmtDate(d)} · {n}</li>)}</ul>
        </details>
      </section>

      <section className="card">
        <h3>Banco de horas</h3>
        <p>Saldo atual: <strong>{fmtDur(balance)}</strong></p>
        {lots.length > 0 && <p className="muted small">Composição (mais antigas são resgatadas primeiro): {lots.map((l) => `${fmtDur(l.seconds)} de ${l.origin.length === 7 ? monthLabel(l.origin) : fmtDate(l.origin)}`).join(' · ')}</p>}
        <label>Percentual padrão pago no fechamento (%)<input inputMode="decimal" value={profile.defaultPaidPercent ?? 100} onChange={(e) => setProfile({ ...profile, defaultPaidPercent: Number(e.target.value.replace(',', '.')) || 0 })} /></label>
        <button onClick={() => app.actions.run(() => repo.saveProfile({ ...profile, approverName: profile.approverName ?? '' }))}>Salvar percentual padrão</button>
        <h4>Extrato</h4>
        {movements.length === 0 ? <p className="muted small">Sem movimentações.</p> : <ul className="small">{movements.map((m, i) => <li key={i}>{m.seconds > 0 ? '+' : '−'}{fmtDur(Math.abs(m.seconds))} · {m.label}</li>)}</ul>}
        {compensations.length > 0 && <>
          <h4>Compensadas nas adicionais do mês</h4>
          <ul className="small">{compensations.map((c) => (
            <li key={c.date}>−{fmtDur(c.seconds)} · {fmtDate(c.date)}: {c.reason}
              {!c.closed && <> <button className="link" onClick={() => undoCompensation(c)}>estornar</button></>}</li>
          ))}</ul>
        </>}
        <h4>Ajuste manual</h4>
        <p className="muted small">Folga ou horas compensadas: use Débito. Sai primeiro do saldo do banco; o que faltar é abatido das horas adicionais do mês da data. O valor fixo não muda.</p>
        <div className="row">
          <label>Data<input type="date" value={adjDate} onChange={(e) => setAdjDate(e.target.value)} /></label>
          <label>Tipo<select value={adjSign} onChange={(e) => setAdjSign(Number(e.target.value) as 1 | -1)}><option value={1}>Crédito (+)</option><option value={-1}>Débito (−)</option></select></label>
          <label>Horas (h:mm)<input placeholder="2:30" value={adjHours} onChange={(e) => setAdjHours(e.target.value)} /></label>
        </div>
        <label className="highlight">Motivo (obrigatório)<input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} /></label>
        {preview && !preview.error && <p className="small">Vai sair: {planText(preview, adjDate)}.</p>}
        <button className="primary" disabled={adjBusy} onClick={addAdjustment}>{adjBusy ? 'Registrando…' : 'Registrar ajuste'}</button>
        {adjMsg && <p className={adjMsg.ok ? 'info' : 'error'} role={adjMsg.ok ? 'status' : 'alert'}>{adjMsg.text}</p>}
        <p className="muted small">Ajustes não podem ser editados: para corrigir, registre outro de sinal contrário. Créditos manuais usam o valor da hora vigente na data.</p>
      </section>

      <section className="card">
        <h3>Aprovação do relatório mensal</h3>
        <p className="muted small">Usado no botão “Enviar para aprovação” do Relatório. O aprovador recebe um link e aprova sem precisar de conta.</p>
        <div className="row">
          <label>Nome do aprovador<input value={profile.approverName ?? ''} onChange={(e) => setProfile({ ...profile, approverName: e.target.value })} /></label>
          <label>E-mail do aprovador<input type="email" autoComplete="off" spellCheck={false} value={profile.approverEmail ?? ''} onChange={(e) => setProfile({ ...profile, approverEmail: e.target.value })} /></label>
        </div>
        <label>Cópia (CC), separados por vírgula<input type="text" inputMode="email" autoComplete="off" spellCheck={false} value={profile.ccEmails ?? ''} onChange={(e) => setProfile({ ...profile, ccEmails: e.target.value })} /></label>
        <label>Assunto do e-mail<input value={profile.emailSubject || DEFAULT_SUBJECT} onChange={(e) => setProfile({ ...profile, emailSubject: e.target.value })} /></label>
        <label>Texto do e-mail<textarea rows={10} value={profile.emailBody || DEFAULT_BODY} onChange={(e) => setProfile({ ...profile, emailBody: e.target.value })} /></label>
        <p className="muted small">Campos disponíveis: {'{mes} {profissional} {cliente} {aprovador} {horas_regulares} {horas_adicionais} {horas_decimais} {horas_compensadas} {horas_pagas} {percentual} {horas_banco} {saldo_banco} {link}'}. O envio para aprovação não mostra valores em R$: linhas com {'{valor_adicionais} {valor_fixo} {total}'} são retiradas automaticamente.</p>
        <button onClick={() => app.actions.run(() => repo.saveProfile({ ...profile, approverName: profile.approverName ?? '' }))}>Salvar aprovação</button>
      </section>

      <section className="card">
        <h3>Parâmetros vigentes</h3>
        <p>{fmtMoney(current.monthlyFeeCents)} ÷ {current.divisorHours}h = {fmtRate(hourlyRateExact(current))} por hora adicional · fuso {current.timezone}</p>
        <p className="small">{ruleText(current)}</p>
        <h4>Vigências</h4>
        <ul className="versions">{infos.map(({ v, status, until, redundant, deleteBlock, editBlock }) => (
          <li key={v.id ?? v.effectiveFrom} className={`version ${status}`}>
            <div className="row-between">
              <div><span className={`vbadge ${status}`}>{status === 'vigente' ? 'Vigente' : status === 'futura' ? 'Futura' : 'Encerrada'}</span>{' '}
                <strong>{v.effectiveFrom <= '2000-01-01' ? 'Desde o início' : `A partir de ${fmtDate(v.effectiveFrom)}`}</strong>{until ? ` até ${fmtDate(until)}` : ''}
                {redundant && <span className="muted small"> · igual à anterior</span>}</div>
              <div>
                <button className="link" disabled={!!editBlock || !v.id} title={editBlock ?? ''} onClick={() => startEdit(v)}>editar</button>
                <button className="link danger-link" disabled={!!deleteBlock || !v.id} title={deleteBlock ?? ''} onClick={() => removeVersion(v)}>excluir</button>
              </div>
            </div>
            <div className="small">{fmtMoney(v.monthlyFeeCents)} · divisor {v.divisorHours}h · {(v.rule ?? 'faixas') === 'diaria' ? 'carga diária' : 'pelas faixas'} · {v.schedule.map((d, i) => d.length ? `${WD[i].slice(0, 3)} ${d.map((r) => `${r.start}–${r.end}`).join(' e ')}` : null).filter(Boolean).join('; ')}</div>
            {(editBlock || deleteBlock) && <div className="muted small">🔒 {deleteBlock ?? editBlock}</div>}
          </li>
        ))}</ul>
      </section>

      <section className="card" id="form-vigencia">
        <h3>{editingId ? `Editar vigência de ${fmtDate(draft.effectiveFrom)}` : 'Nova vigência'}</h3>
        <p className="muted small">Mudanças valem a partir da data escolhida. Meses anteriores não são recalculados, e meses fechados ficam protegidos.</p>
        <div className="row">
          <label>Vigente a partir de<input type="date" value={draft.effectiveFrom} onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })} /></label>
          <label>Valor fixo mensal (R$)<input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
          <label>Divisor nominal (h)<input type="number" min="1" step="0.5" value={draft.divisorHours} onChange={(e) => setDraft({ ...draft, divisorHours: Number(e.target.value) })} /></label>
        </div>
        <div className="row">
          <label>Como contar o horário regular
            <select value={draft.rule ?? 'faixas'} onChange={(e) => setDraft({ ...draft, rule: e.target.value as 'faixas' | 'diaria' })}>
              <option value="diaria">Carga diária (faixas são só sugestão)</option>
              <option value="faixas">Pelo horário das faixas</option>
            </select>
          </label>
        </div>
        {(draft.rule ?? 'faixas') === 'diaria' && (
          <label className="check"><input type="checkbox" checked={draft.extraAlwaysAdditional === true} onChange={(e) => setDraft({ ...draft, extraAlwaysAdditional: e.target.checked })} /> Registro de “atividade adicional” é sempre adicional (não completa a carga do dia)</label>
        )}
        <p className="muted small">{ruleText(draft)}</p>
        <h4>{(draft.rule ?? 'faixas') === 'diaria' ? 'Dias e faixas sugeridas (definem a carga de cada dia)' : 'Dias e faixas regulares'}</h4>
        {draft.schedule.map((day, d) => (
          <div key={d} className="sched-row">
            <span className="sched-day">{WD[d]}</span>
            {day.length === 0 && <span className="muted">sem faixa regular</span>}
            {day.map((r, i) => (
              <span key={i} className="sched-range">
                <input type="time" value={r.start} onChange={(e) => setRange(d, i, { start: e.target.value })} />–
                <input type="time" value={r.end} onChange={(e) => setRange(d, i, { end: e.target.value })} />
                <button className="link" onClick={() => setDraft((x) => ({ ...x, schedule: x.schedule.map((dd, di) => (di === d ? dd.filter((_, ri) => ri !== i) : dd)) }))}>×</button>
              </span>
            ))}
            <button className="link" onClick={() => setDraft((x) => ({ ...x, schedule: x.schedule.map((dd, di) => (di === d ? [...dd, { start: '08:30', end: '12:00' }] : dd)) }))}>+ faixa</button>
          </div>
        ))}
        <p className="muted small">Feriados são configurados na seção Feriados acima.</p>
        <div className="actions">
          <button className="primary" onClick={saveVersion}>{editingId ? 'Salvar alterações' : 'Salvar nova vigência'}</button>
          {editingId && <button onClick={cancelEdit}>Cancelar edição</button>}
        </div>
        {msg && <p className="info" role="status">{msg}</p>}
      </section>

      <section className="card">
        <h3>Conta</h3>
        <p className="muted">{app.user?.email ?? (repo.mode === 'local' ? 'Modo local (sem sincronização)' : '')}</p>
        <p className="muted small">Versão {APP_VERSION} · publicada em {__BUILD__} (UTC)</p>
        <div className="actions">
          <button onClick={() => setShowAudit(true)}>Histórico de alterações</button>
          {repo.mode === 'supabase' && <button className="danger" onClick={() => repo.signOut()}>Sair</button>}
        </div>
      </section>
      <section className="card" id="novidades">
        <h3>Novidades · versão {APP_VERSION}</h3>
        {CHANGELOG.map((r, i) => (
          <details key={r.version} open={i === 0}>
            <summary><strong>{r.version}</strong> <span className="muted small">· {fmtDate(r.date)}</span></summary>
            <ul className="small">{r.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
          </details>
        ))}
      </section>
      {showAudit && <AuditDialog tz={tz} onClose={() => setShowAudit(false)} />}
    </div>
  );
}

function planText(p: DebitPlan, date: string): string {
  return [
    p.bankSeconds > 0 && `${fmtDur(p.bankSeconds)} do banco de horas`,
    p.monthSeconds > 0 && `${fmtDur(p.monthSeconds)} das adicionais de ${monthLabel(monthOf(date))}`,
  ].filter(Boolean).join(' e ');
}

function ruleText(v: SettingsVersion): string {
  if ((v.rule ?? 'faixas') === 'faixas') return 'Regra: só o tempo dentro das faixas é regular; tudo fora delas é adicional.';
  const loads = v.schedule.map((d) => d.reduce((a, r) => a + toMin(r.end) - toMin(r.start), 0));
  const work = loads.filter((m) => m > 0);
  const same = work.length > 0 && work.every((m) => m === work[0]);
  const carga = same ? `${fmtMin(work[0])} por dia útil` : 'a soma das faixas de cada dia';
  return `Regra: carga diária. Até ${carga} conta como regular, em qualquer horário; o que passar disso é adicional. Fins de semana e feriados são adicionais. Dia com menos horas não gera desconto: no fechamento a falta é abatida do banco de horas, se houver saldo.`;
}
function toMin(hhmm: string) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
function fmtMin(m: number) { return `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`; }
