import { useMemo, useRef, useState } from 'react';
import type { AppApi } from '../state/useApp';
import { useNow } from '../state/useApp';
import { buildReport, fmtDate, hhmm, reportToCsv } from '../domain/report';
import { applyBank, deductAvailable, lotsBefore, monthShortfall, sumLots, validateChoice } from '../domain/bank';
import { classifyAll, isIncomplete, ongoingSession } from '../domain/calc';
import { fmtDecimalHours, fmtDuration, fmtMoney } from '../domain/format';
import { closedBankMonths } from '../state/bank';
import { localDate, monthOf } from '../domain/time';
import { repo } from '../data';
import { newToken, sha256Hex } from '../data/repo';
import { hoursOnlySnapshot } from '../data/repo';
import type { ApprovalRequest, MonthSnapshot, Profile } from '../data/repo';
import { ApprovalPage } from './ApprovalPage';
import { currentMonth, download, parseDuration, shiftMonth } from './util';
import { ReportView } from './ReportView';
import { Dialog } from './Dialog';
import { DEFAULT_BODY, DEFAULT_SUBJECT, fillTemplate, mailtoUrl } from './email';

export const APPROVAL_LABEL: Record<ApprovalRequest['status'], string> = {
  pendente: 'Aguardando aprovação', aprovado: 'Aprovado', ajuste_solicitado: 'Ajuste solicitado', cancelado: 'Envio cancelado',
};

export function approvalLink(token: string): string {
  return `${location.origin}${location.pathname}#/aprovar/${token}`;
}

interface Sent { link: string; subject: string; body: string; pdf: Blob; csv: string }

export function Report({ app }: { app: AppApi }) {
  const now = useNow(60000);
  const tz = app.versions[0].timezone;
  const [month, setMonth] = useState(() => currentMonth(now, tz));
  const [sent, setSent] = useState<Sent | null>(null);
  const [simulate, setSimulate] = useState(false);
  const closure = app.data?.closures.find((c) => c.month === month);
  const closed = closure?.status === 'fechado' && closure.snapshot;
  const profile = app.data?.profile ?? { professionalName: '', clientName: '' };
  const approvals = (app.data?.approvals ?? []).filter((a) => a.month === month);
  const latest = approvals[0];
  const pending = approvals.find((a) => a.status === 'pendente');
  const approved = approvals.find((a) => a.status === 'aprovado');

  const [pctText, setPctText] = useState<string | null>(null);
  const [redeemText, setRedeemText] = useState('');
  const [deductText, setDeductText] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const defaultPct = profile.defaultPaidPercent ?? 100;
  const paidPercent = pctText == null ? defaultPct : Number(pctText.replace(',', '.'));
  const redeemSeconds = parseDuration(redeemText);
  const lots = useMemo(() => lotsBefore(closedBankMonths(app.data, month), app.data?.bankAdjustments ?? [], app.versions, month), [app.data, app.versions, month]);
  const available = sumLots(lots);
  const ongoingId = ongoingSession(app.sessions, now)?.id;
  const base = useMemo(() => buildReport(month, app.sessions, app.versions, profile, undefined, ongoingId), [month, app.sessions, app.versions, profile, ongoingId]);
  const shortfall = useMemo(() => monthShortfall(base.summary, app.versions), [base, app.versions]);
  // horas que irão ao banco neste mês (mesma conta de applyBank), para saber quanto dá para abater
  const creditPreview = base.summary.additionalSeconds - Number((2n * BigInt(base.summary.additionalSeconds) * BigInt(Math.round((Number.isFinite(paidPercent) ? paidPercent : 100) * 1000)) + 100_000n) / 200_000n);
  const deductMax = deductAvailable(available, redeemSeconds ?? 0, Math.max(0, creditPreview));
  const deductDefault = Math.min(shortfall.seconds, deductMax);
  const deductSeconds = deductText == null ? deductDefault : parseDuration(deductText);
  const choiceError = redeemSeconds == null ? 'Horas resgatadas inválidas (use 2:30 ou 2,5).'
    : deductSeconds == null ? 'Horas a abater inválidas (use 2:30 ou 2,5).'
    : validateChoice({ paidPercent, redeemSeconds, deductSeconds }, available, Math.max(0, creditPreview));

  const report = useMemo(() => {
    if (closed && closure?.snapshot) {
      const s = closure.snapshot;
      return buildReport(month, s.sessions, s.settings, s.profile, s.bank);
    }
    if (choiceError) return base;
    const segs = classifyAll(app.sessions, app.versions);
    const bank = applyBank(base.summary, segs, app.versions, { paidPercent, redeemSeconds: redeemSeconds ?? 0, deductSeconds: deductSeconds ?? 0 }, lots);
    return { ...base, bank };
  }, [closed, closure, month, base, app.sessions, app.versions, paidPercent, redeemSeconds, deductSeconds, lots, choiceError]);

  const lastDay = `${month}-${String(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
  const today = localDate(now, tz);
  const monthNotOver = today < lastDay;

  async function closeMonth() {
    if (monthNotOver) { alert(`O mês só pode ser fechado a partir do último dia (${fmtDate(lastDay)}).`); return; }
    if (choiceError || !report.bank) { alert(choiceError ?? 'Verifique os dados do fechamento.'); return; }
    if (!checked) { alert('Confirme que conferiu o total de horas adicionais.'); return; }
    const sessions = app.sessions.filter((s) => monthOf(localDate(s.start, tz)) === month || monthOf(localDate(s.end ?? s.start, tz)) === month);
    // inclui a sessão em andamento: fechar com ela aberta a deixaria fora dos totais
    const incomplete = sessions.filter((s) => isIncomplete(s) && monthOf(localDate(s.start, tz)) === month).length;
    if (incomplete && !confirm(`Há ${incomplete} registro(s) sem encerramento. Fechar mesmo assim?`)) return;
    const snapshot: MonthSnapshot = {
      month, sessions, settings: app.versions, profile: { professionalName: profile.professionalName, clientName: profile.clientName },
      totals: { regularSeconds: report.summary.regularSeconds, additionalSeconds: report.summary.additionalSeconds, additionalCents: report.summary.additionalCents, fixedCents: report.summary.fixedCents, totalCents: report.summary.totalCents },
      bank: report.bank,
      createdAt: Date.now(),
    };
    snapshot.totals.totalCents = report.bank.totalCents;
    const b = report.bank;
    if (await app.actions.run(() => repo.closeMonth(month, snapshot, { paidPercent: b.paidPercent, creditSeconds: b.creditSeconds, redeemSeconds: b.redeemSeconds, creditRate: b.creditRate, deductSeconds: b.deductSeconds }))) {
      setChecked(false); setRedeemText(''); setPctText(null); setDeductText(null);
    }
  }
  async function reopen() {
    const msg = approved ? 'Este mês já foi APROVADO. Reabrir exigirá novo envio e nova aprovação.\n\nMotivo da reabertura (obrigatório):' : 'Motivo da reabertura do mês (obrigatório):';
    const reason = prompt(msg);
    if (!reason?.trim()) return;
    await app.actions.run(() => repo.reopenMonth(month, reason));
  }
  async function sendForApproval() {
    if (!closure?.snapshot) return;
    if (!profile.approverEmail) { alert('Cadastre o e-mail do aprovador em Ajustes → Aprovação.'); return; }
    const token = newToken();
    const hash = await sha256Hex(token);
    const ok = await app.actions.run(() => repo.createApproval(month, hash, hoursOnlySnapshot(closure.snapshot!), profile.approverName ?? '', profile.approverEmail ?? ''));
    if (!ok) return;
    const link = approvalLink(token);
    const { reportToPdf } = await import('./pdf');
    setSent({
      link,
      subject: fillTemplate(profile.emailSubject || DEFAULT_SUBJECT, report, profile, link, { hoursOnly: true }),
      body: fillTemplate(profile.emailBody || DEFAULT_BODY, report, profile, link, { hoursOnly: true }),
      pdf: reportToPdf(report, { hoursOnly: true }),
      csv: reportToCsv(report, { hoursOnly: true }),
    });
  }
  async function exportPdf() {
    const { reportToPdf } = await import('./pdf');
    const line = approved ? `Aprovado por ${approved.deciderName} em ${fmtDate(localDate(approved.decidedAt!, tz))} ${hhmm(approved.decidedAt!, tz)}.` : undefined;
    const blob = reportToPdf(report, { approvalLine: line });
    downloadBlob(`jornada-${month}.pdf`, blob);
  }

  return (
    <div className="report">
      <div className="month-nav no-print">
        <button aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <h2 aria-live="polite">{report.monthLabel}</h2>
        <button aria-label="Próximo mês" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
      </div>
      <p className="muted small no-print">Período: 01/{month.slice(5, 7)} a {new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()}/{month.slice(5, 7)}/{month.slice(0, 4)}</p>
      <div className="actions no-print">
        <ExportMenu items={[
          ['Exportar PDF', exportPdf],
          ['Exportar CSV', () => download(`jornada-${month}.csv`, reportToCsv(report), 'text/csv;charset=utf-8')],
          ['Imprimir', () => window.print()],
        ]} />
        <button onClick={() => setSimulate(true)}>Simular aprovação</button>
        {closure?.status === 'fechado' && <button className="danger" onClick={reopen}>Desfazer fechamento (reabrir mês)</button>}
      </div>

      {closure?.status !== 'fechado' && (
        <section className="card no-print closing">
          <h3>Fechamento do mês</h3>
          <p>Horas adicionais apuradas: <strong>{fmtDuration(report.summary.additionalSeconds)}</strong> ({fmtDecimalHours(report.summary.additionalSeconds)} h) · valor integral {fmtMoney(report.summary.additionalCents)}</p>
          <div className="row">
            <label>Percentual pago neste mês (%)<input inputMode="decimal" value={pctText ?? String(defaultPct)} onChange={(e) => setPctText(e.target.value)} /></label>
            <label>Resgatar do banco (h:mm) · saldo {fmtDuration(available)}<input placeholder="0:00" value={redeemText} onChange={(e) => setRedeemText(e.target.value)} disabled={available === 0} /></label>
          </div>
          {shortfall.seconds > 0 && (
            <div className="shortfall">
              <p className="small">Dias com menos de {fmtDuration(shortfall.days[0].quota)}: faltaram <strong>{fmtDuration(shortfall.seconds)}</strong>
                {' '}({shortfall.days.map((d) => `${fmtDate(d.date).slice(0, 5)} ${fmtDuration(d.missing)}`).join(', ')}). A falta nunca reduz o valor pago: só é abatida do banco de horas, se houver saldo.</p>
              <div className="row">
                <label>Abater do banco (h:mm) · até {fmtDuration(deductMax)}<input value={deductText ?? fmtDuration(deductDefault).replace('h', ':')} onChange={(e) => setDeductText(e.target.value)} disabled={deductMax === 0} /></label>
              </div>
              {deductMax === 0 && <p className="muted small">Sem saldo no banco de horas: nada é abatido.</p>}
            </div>
          )}
          {choiceError ? <p className="error" role="alert">{choiceError}</p> : report.bank && (
            <p className="small">
              Pagas no mês: <strong>{fmtDuration(report.bank.paidSeconds)}</strong> ({fmtMoney(report.bank.paidCents)})
              {report.bank.redeemSeconds > 0 && <> + resgatadas <strong>{fmtDuration(report.bank.redeemSeconds)}</strong> ({fmtMoney(report.bank.redeemCents)}, valor de origem)</>}
              {' · '}Para o banco: <strong>{fmtDuration(report.bank.creditSeconds)}</strong>
              {report.bank.deductSeconds > 0 && <>{' · '}Faltas abatidas: <strong>{fmtDuration(report.bank.deductSeconds)}</strong></>}
              {' · '}Saldo: {fmtDuration(report.bank.balanceBefore)} → <strong>{fmtDuration(report.bank.balanceAfter)}</strong>
              <br />Total previsto: <strong>{fmtMoney(report.bank.totalCents)}</strong>
            </p>
          )}
          <label className="check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> Conferi o total de {fmtDuration(report.summary.additionalSeconds)} de horas adicionais</label>
          {monthNotOver && <p className="warn small">Mês em andamento: o fechamento fica disponível a partir de {fmtDate(lastDay)}. Os valores acima são uma prévia.</p>}
          <button className="primary" disabled={!!choiceError || !checked || monthNotOver} onClick={closeMonth}>Fechar mês</button>
        </section>
      )}

      <section className="card no-print approval">
        <h3>Aprovação</h3>
        <div className="steps">
          <span className={closure?.status === 'fechado' || approvals.length ? 'done' : 'cur'}>1. Fechar mês</span>
          <span className={pending ? 'cur' : latest && latest.status !== 'cancelado' ? 'done' : ''}>2. Enviar</span>
          <span className={approved ? 'done' : latest?.status === 'ajuste_solicitado' ? 'warn-step' : ''}>3. Aprovação</span>
        </div>
        {latest && <p><strong className={`ap-${latest.status}`}>{APPROVAL_LABEL[latest.status]}</strong>
          {latest.status === 'pendente' && <> · enviado em {fmtDate(localDate(latest.sentAt, tz))} {hhmm(latest.sentAt, tz)}{latest.approverEmail ? ` para ${latest.approverEmail}` : ''}</>}
          {latest.decidedAt && <> · por {latest.deciderName} em {fmtDate(localDate(latest.decidedAt, tz))} {hhmm(latest.decidedAt, tz)}</>}
          {latest.decisionComment && <><br />“{latest.decisionComment}”</>}
        </p>}
        {closure?.status !== 'fechado' && !approved && <p className="muted small">Feche o mês para enviar o relatório para aprovação.</p>}
        <div className="actions">
          {closure?.status === 'fechado' && !pending && !approved && <button className="primary" onClick={sendForApproval}>Enviar para aprovação</button>}
          {pending && <button className="danger" onClick={() => confirm('Cancelar o envio pendente? O link enviado deixará de aceitar respostas.') && app.actions.run(() => repo.cancelApproval(pending.id))}>Cancelar envio</button>}
        </div>
        {approvals.length > 1 && <details><summary className="small">Envios anteriores ({approvals.length - 1})</summary>
          <ul className="small">{approvals.slice(1).map((a) => <li key={a.id}>{fmtDate(localDate(a.sentAt, tz))}: {APPROVAL_LABEL[a.status]}{a.deciderName ? ` por ${a.deciderName}` : ''}{a.decisionComment ? ` – “${a.decisionComment}”` : ''}</li>)}</ul>
        </details>}
      </section>

      {closure?.status === 'fechado' && <p className="info">🔒 Mês fechado em {closure.closedAt ? fmtDate(localDate(closure.closedAt, tz)) : ''}. Relatório gerado a partir dos registros e parâmetros preservados no fechamento.</p>}
      {closure?.status === 'reaberto' && <p className="warn no-print">Mês reaberto{closure.reopenReason ? `: ${closure.reopenReason}` : ''}. Feche novamente após as correções.</p>}

      <ReportView report={report} />
      {simulate && <SimulateDialog report={report} profile={profile} month={month} onClose={() => setSimulate(false)} />}
      {sent && <SendDialog sent={sent} to={profile.approverEmail ?? ''} cc={profile.ccEmails ?? ''} month={month} onClose={() => setSent(null)} />}
    </div>
  );
}

/** Agrupa as ações de exportação num menu, para não competir com o fechamento do mês. */
function ExportMenu({ items }: { items: Array<[string, () => void]> }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="export-menu" onKeyDown={(e) => { if (e.key === 'Escape' && ref.current) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); } }}>
      <summary>Exportar ▾</summary>
      <div className="menu">
        {items.map(([label, fn]) => <button key={label} onClick={() => { if (ref.current) ref.current.open = false; fn(); }}>{label}</button>)}
      </div>
    </details>
  );
}

function downloadBlob(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function SendDialog({ sent, to, cc, month, onClose }: { sent: Sent; to: string; cc: string; month: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const files = [new File([sent.pdf], `jornada-${month}.pdf`, { type: 'application/pdf' }), new File([sent.csv], `jornada-${month}.csv`, { type: 'text/csv' })];
  const canShareFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files });
  return (
    <Dialog title="Pedido de aprovação criado" onClose={onClose}>
        <p className="small">O link abaixo vale para este envio. O aprovador não precisa de conta. Agora envie pelo seu e-mail:</p>
        <ol className="small">
          <li><strong>Abra o e-mail</strong> já preenchido para <em>{to}</em>{cc ? <> (cópia: {cc})</> : null}.</li>
          <li><strong>Anexe</strong> o PDF e o CSV: {canShareFiles ? 'no celular use “Compartilhar arquivos”;' : ''} no PC use “Baixar arquivos” e anexe.</li>
        </ol>
        <div className="actions">
          <a className="button primary" href={mailtoUrl(to, cc, sent.subject, sent.body)}>Abrir e-mail</a>
          {canShareFiles && <button onClick={() => navigator.share({ files, title: sent.subject, text: sent.body }).catch(() => {})}>Compartilhar arquivos</button>}
          <button onClick={() => { downloadBlob(files[0].name, files[0]); downloadBlob(files[1].name, files[1]); }}>Baixar arquivos</button>
          <button onClick={() => navigator.clipboard.writeText(sent.link).then(() => setCopied(true))}>{copied ? 'Link copiado' : 'Copiar link'}</button>
        </div>
        <label>Link de aprovação<input readOnly value={sent.link} onFocus={(e) => e.target.select()} /></label>
        <details><summary className="small">Ver texto do e-mail</summary><pre className="email-preview">{sent.subject}{'\n\n'}{sent.body}</pre></details>
        <button onClick={onClose}>Concluir</button>
    </Dialog>
  );
}

/** Mostra o que o aprovador vai ver (página do link, e-mail e anexos), sem fechar o mês nem enviar nada. */
function SimulateDialog({ report, profile, month, onClose }: { report: ReturnType<typeof buildReport>; profile: Profile; month: string; onClose: () => void }) {
  const link = '(o link é gerado no envio)';
  const subject = fillTemplate(profile.emailSubject || DEFAULT_SUBJECT, report, profile, link, { hoursOnly: true });
  const body = fillTemplate(profile.emailBody || DEFAULT_BODY, report, profile, link, { hoursOnly: true });
  async function downloadPdf() {
    const { reportToPdf } = await import('./pdf');
    downloadBlob(`jornada-${month}-aprovacao-simulacao.pdf`, reportToPdf(report, { hoursOnly: true }));
  }
  return (
    <Dialog title="Simulação do envio para aprovação" onClose={onClose} className="simulate" bodyClassName="modal-body wide" titleHidden>
        <div className="card">
          <h3>Simulação do envio para aprovação</h3>
          <p className="small">Nada foi enviado e o mês não foi fechado. Abaixo está exatamente o que o aprovador recebe: só horas, sem valores.</p>
          <div className="actions">
            <button onClick={downloadPdf}>Baixar PDF (simulação)</button>
            <button onClick={() => download(`jornada-${month}-aprovacao-simulacao.csv`, reportToCsv(report, { hoursOnly: true }), 'text/csv;charset=utf-8')}>Baixar CSV (simulação)</button>
            <button className="primary" onClick={onClose}>Fechar simulação</button>
          </div>
          <details><summary className="small">Texto do e-mail</summary><pre className="email-preview">{subject}{'\n\n'}{body}</pre></details>
        </div>
        <ApprovalPage token="" preview={report} />
    </Dialog>
  );
}
