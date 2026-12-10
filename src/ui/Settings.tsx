import { useState } from 'react';
import type { AppApi } from '../state/useApp';
import { useNow } from '../state/useApp';
import { repo } from '../data';
import { settingsFor, hourlyRateExact } from '../domain/calc';
import { localDate } from '../domain/time';
import { fmtMoney, fmtRate } from '../domain/format';
import { fmtDate } from '../domain/report';
import type { SettingsVersion, TimeRange } from '../domain/types';
import { AuditDialog } from './History';
import { DEFAULT_BODY, DEFAULT_SUBJECT } from './email';

const WD = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export function Settings({ app }: { app: AppApi }) {
  const now = useNow(60000);
  const tz = app.versions[0].timezone;
  const today = localDate(now, tz);
  const current = settingsFor(today, app.versions);
  const [profile, setProfile] = useState(app.data?.profile ?? { professionalName: '', clientName: '' });
  const [draft, setDraft] = useState<SettingsVersion>(() => ({ ...current, id: undefined, effectiveFrom: today, schedule: current.schedule.map((d) => d.map((r) => ({ ...r }))) }));
  const [fee, setFee] = useState((current.monthlyFeeCents / 100).toFixed(2).replace('.', ','));
  const [msg, setMsg] = useState<string | null>(null);
  const [showAudit, setShowAudit] = useState(false);

  const setRange = (d: number, i: number, p: Partial<TimeRange>) => setDraft((x) => ({ ...x, schedule: x.schedule.map((day, di) => (di === d ? day.map((r, ri) => (ri === i ? { ...r, ...p } : r)) : day)) }));

  async function saveVersion() {
    setMsg(null);
    const cents = Math.round(Number(fee.replace(/\./g, '').replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || cents <= 0) { setMsg('Valor mensal inválido.'); return; }
    if (draft.effectiveFrom < today && !confirm('A vigência é retroativa: meses abertos a partir dessa data serão recalculados com os novos parâmetros. Confirmar?')) return;
    for (const day of draft.schedule) for (const r of day) if (!(r.start < r.end)) { setMsg('Cada faixa precisa ter início antes do fim.'); return; }
    if (await app.actions.run(() => repo.addSettings({ ...draft, monthlyFeeCents: cents }))) setMsg('Nova vigência salva.');
  }

  return (
    <div>
      <section className="card">
        <h3>Perfil (para o relatório)</h3>
        <label>Nome do profissional<input value={profile.professionalName} onChange={(e) => setProfile({ ...profile, professionalName: e.target.value })} /></label>
        <label>Cliente<input value={profile.clientName} onChange={(e) => setProfile({ ...profile, clientName: e.target.value })} /></label>
        <button onClick={() => app.actions.run(() => repo.saveProfile(profile))}>Salvar perfil</button>
      </section>

      <section className="card">
        <h3>Aprovação do relatório mensal</h3>
        <p className="muted small">Usado no botão “Enviar para aprovação” do Relatório. O aprovador recebe um link e aprova sem precisar de conta.</p>
        <div className="row">
          <label>Nome do aprovador<input value={profile.approverName ?? ''} onChange={(e) => setProfile({ ...profile, approverName: e.target.value })} /></label>
          <label>E-mail do aprovador<input type="email" value={profile.approverEmail ?? ''} onChange={(e) => setProfile({ ...profile, approverEmail: e.target.value })} /></label>
        </div>
        <label>Cópia (CC), separados por vírgula<input value={profile.ccEmails ?? ''} onChange={(e) => setProfile({ ...profile, ccEmails: e.target.value })} /></label>
        <label>Assunto do e-mail<input value={profile.emailSubject || DEFAULT_SUBJECT} onChange={(e) => setProfile({ ...profile, emailSubject: e.target.value })} /></label>
        <label>Texto do e-mail<textarea rows={10} value={profile.emailBody || DEFAULT_BODY} onChange={(e) => setProfile({ ...profile, emailBody: e.target.value })} /></label>
        <p className="muted small">Campos disponíveis: {'{mes} {profissional} {cliente} {aprovador} {horas_adicionais} {horas_decimais} {valor_adicionais} {valor_fixo} {total} {link}'}</p>
        <button onClick={() => app.actions.run(() => repo.saveProfile({ ...profile, approverName: profile.approverName ?? '' }))}>Salvar aprovação</button>
      </section>

      <section className="card">
        <h3>Parâmetros vigentes</h3>
        <p>{fmtMoney(current.monthlyFeeCents)} ÷ {current.divisorHours}h = {fmtRate(hourlyRateExact(current))} por hora adicional · fuso {current.timezone}</p>
        <h4>Histórico de vigências</h4>
        <ul>{[...app.versions].reverse().map((v) => (
          <li key={v.id ?? v.effectiveFrom}>A partir de {fmtDate(v.effectiveFrom)}: {fmtMoney(v.monthlyFeeCents)}, divisor {v.divisorHours}h, {v.schedule.map((d, i) => d.length ? `${WD[i].slice(0, 3)} ${d.map((r) => `${r.start}–${r.end}`).join(' e ')}` : null).filter(Boolean).join('; ')}</li>
        ))}</ul>
      </section>

      <section className="card">
        <h3>Nova vigência</h3>
        <p className="muted small">Mudanças valem a partir da data escolhida. Meses anteriores não são recalculados, e meses fechados ficam protegidos.</p>
        <div className="row">
          <label>Vigente a partir de<input type="date" value={draft.effectiveFrom} onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })} /></label>
          <label>Valor fixo mensal (R$)<input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
          <label>Divisor nominal (h)<input type="number" min="1" step="0.5" value={draft.divisorHours} onChange={(e) => setDraft({ ...draft, divisorHours: Number(e.target.value) })} /></label>
        </div>
        <h4>Dias e faixas regulares</h4>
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
        <p className="muted small">Feriados não têm tratamento especial.</p>
        <button className="primary" onClick={saveVersion}>Salvar nova vigência</button>
        {msg && <p className="info">{msg}</p>}
      </section>

      <section className="card">
        <h3>Conta</h3>
        <p className="muted">{app.user?.email ?? (repo.mode === 'local' ? 'Modo local (sem sincronização)' : '')}</p>
        <div className="actions">
          <button onClick={() => setShowAudit(true)}>Histórico de alterações</button>
          {repo.mode === 'supabase' && <button className="danger" onClick={() => repo.signOut()}>Sair</button>}
        </div>
      </section>
      {showAudit && <AuditDialog tz={tz} onClose={() => setShowAudit(false)} />}
    </div>
  );
}
