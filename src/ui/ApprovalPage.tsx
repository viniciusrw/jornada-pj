import { useEffect, useMemo, useState } from 'react';
import { repo } from '../data';
import type { PublicApproval } from '../data/repo';
import { buildReport, fmtDate, hhmm } from '../domain/report';
import type { MonthReport } from '../domain/report';
import { localDate } from '../domain/time';
import { fmtDecimalHours, fmtDuration } from '../domain/format';
import { ReportView } from './ReportView';

const TZ = 'America/Sao_Paulo';

/** Página pública aberta pelo aprovador a partir do link enviado por e-mail. Só horas, sem valores.
 *  preview: simulação dentro do app (não carrega link nem grava decisão). */
export function ApprovalPage({ token, preview }: { token: string; preview?: MonthReport }) {
  const [loaded, setData] = useState<PublicApproval | null | undefined>(undefined);
  const data: PublicApproval | null | undefined = preview
    ? { month: preview.month, status: 'pendente', snapshot: { month: preview.month, sessions: [], settings: [], profile: preview.profile, totals: { regularSeconds: 0, additionalSeconds: 0, additionalCents: 0, fixedCents: 0, totalCents: 0 }, createdAt: Date.now() }, sentAt: Date.now(), approverName: '', decidedAt: null, deciderName: null, decisionComment: null }
    : loaded;
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!preview) repo.getApproval(token).then(setData).catch((e) => { setErr(e.message); setData(null); }); }, [token, preview]);
  useEffect(() => { if (data?.approverName && !name) setName(data.approverName); }, [data, name]);

  const report = useMemo(() => (preview ?? (loaded ? buildReport(loaded.month, loaded.snapshot.sessions, loaded.snapshot.settings, loaded.snapshot.profile, loaded.snapshot.bank) : null)), [loaded, preview]);

  async function decide(decision: 'aprovado' | 'ajuste_solicitado') {
    setErr(null);
    if (preview) { setErr('Simulação: na página real, este botão registra a decisão do aprovador.'); return; }
    if (!name.trim()) { setErr('Informe seu nome.'); return; }
    if (decision === 'ajuste_solicitado' && !comment.trim()) { setErr('Descreva o ajuste solicitado.'); return; }
    if (decision === 'aprovado' && !confirm(`Confirmar a aprovação do relatório de ${report?.monthLabel}?`)) return;
    setBusy(true);
    try { setData(await repo.decideApproval(token, decision, name, comment)); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  if (data === undefined) return <div className="center muted">Carregando…</div>;
  if (!data || !report) return <div className="login"><h1>Jornada PJ</h1><p className="error" role="alert">{err ?? 'Link de aprovação inválido ou expirado.'}</p></div>;

  return (
    <div className="app approval-page">
      <header className="no-print"><h1>Aprovação de relatório</h1></header>
      <section className="card no-print">
        <p><strong>{report.profile.professionalName || 'Profissional'}</strong>{report.profile.clientName ? ` · ${report.profile.clientName}` : ''} · <span >{report.monthLabel}</span></p>
        <p>Horas regulares: <strong>{fmtDuration(report.summary.regularSeconds)}</strong> · Horas adicionais: <strong>{fmtDuration(report.summary.additionalSeconds)}</strong> ({fmtDecimalHours(report.summary.additionalSeconds)} h)
          {!!report.bank?.compensatedSeconds && <><br />Horas compensadas: <strong>{fmtDuration(report.bank.compensatedSeconds)}</strong></>}
          {report.bank && <><br />Horas para o banco: <strong>{fmtDuration(report.bank.creditSeconds)}</strong> · Saldo do banco de horas: <strong>{fmtDuration(report.bank.balanceAfter)}</strong></>}</p>
        <p className="muted small">{preview ? 'Simulação: data do envio aparece aqui.' : <>Enviado em {fmtDate(localDate(data.sentAt, TZ))} {hhmm(data.sentAt, TZ)}.</>}</p>
        {data.status === 'pendente' ? (
          <>
            <label>Seu nome<input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>Comentário {`(obrigatório para solicitar ajuste)`}<textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
            {err && <p className="error" role="alert">{err}</p>}
            <div className="actions">
              <button className="primary big" disabled={busy} onClick={() => decide('aprovado')}>Aprovar</button>
              <button className="danger big" disabled={busy} onClick={() => decide('ajuste_solicitado')}>Solicitar ajuste</button>
            </div>
          </>
        ) : (
          <p className={`info ap-${data.status}`}>
            {data.status === 'aprovado' && <>✅ Aprovado por <strong>{data.deciderName}</strong> em {fmtDate(localDate(data.decidedAt!, TZ))} {hhmm(data.decidedAt!, TZ)}.</>}
            {data.status === 'ajuste_solicitado' && <>✏️ Ajuste solicitado por <strong>{data.deciderName}</strong> em {fmtDate(localDate(data.decidedAt!, TZ))} {hhmm(data.decidedAt!, TZ)}. O profissional fará as correções e enviará um novo link.</>}
            {data.status === 'cancelado' && <>Este envio foi cancelado pelo profissional. Aguarde um novo link.</>}
            {data.decisionComment && <><br />Comentário: “{data.decisionComment}”</>}
          </p>
        )}
      </section>
      <ReportView report={report} hoursOnly />
    </div>
  );
}
