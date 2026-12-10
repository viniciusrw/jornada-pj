import { useEffect, useMemo, useState } from 'react';
import { repo } from '../data';
import type { PublicApproval } from '../data/repo';
import { buildReport, fmtDate, hhmm } from '../domain/report';
import { localDate } from '../domain/time';
import { fmtDuration, fmtMoney } from '../domain/format';
import { ReportView } from './ReportView';

const TZ = 'America/Sao_Paulo';

/** Página pública aberta pelo aprovador a partir do link enviado por e-mail. */
export function ApprovalPage({ token }: { token: string }) {
  const [data, setData] = useState<PublicApproval | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { repo.getApproval(token).then(setData).catch((e) => { setErr(e.message); setData(null); }); }, [token]);
  useEffect(() => { if (data?.approverName && !name) setName(data.approverName); }, [data, name]);

  const report = useMemo(() => (data ? buildReport(data.month, data.snapshot.sessions, data.snapshot.settings, data.snapshot.profile) : null), [data]);

  async function decide(decision: 'aprovado' | 'ajuste_solicitado') {
    setErr(null);
    if (!name.trim()) { setErr('Informe seu nome.'); return; }
    if (decision === 'ajuste_solicitado' && !comment.trim()) { setErr('Descreva o ajuste solicitado.'); return; }
    if (decision === 'aprovado' && !confirm(`Confirmar a aprovação do relatório de ${report?.monthLabel}?`)) return;
    setBusy(true);
    try { setData(await repo.decideApproval(token, decision, name, comment)); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  if (data === undefined) return <div className="center muted">Carregando…</div>;
  if (!data || !report) return <div className="login"><h1>Jornada PJ</h1><p className="error">{err ?? 'Link de aprovação inválido ou expirado.'}</p></div>;

  return (
    <div className="app approval-page">
      <header className="no-print"><h1>Aprovação de relatório</h1></header>
      <section className="card no-print">
        <p><strong>{report.profile.professionalName || 'Profissional'}</strong>{report.profile.clientName ? ` · ${report.profile.clientName}` : ''} · <span >{report.monthLabel}</span></p>
        <p>Horas adicionais: <strong>{fmtDuration(report.summary.additionalSeconds)}</strong> · Adicionais: <strong>{fmtMoney(report.summary.additionalCents)}</strong> · Total previsto: <strong>{fmtMoney(report.summary.totalCents)}</strong></p>
        <p className="muted small">Enviado em {fmtDate(localDate(data.sentAt, TZ))} {hhmm(data.sentAt, TZ)}.</p>
        {data.status === 'pendente' ? (
          <>
            <label>Seu nome<input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>Comentário {`(obrigatório para solicitar ajuste)`}<textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
            {err && <p className="error">{err}</p>}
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
      <ReportView report={report} />
    </div>
  );
}
