import { useMemo, useState } from 'react';
import type { AppApi } from '../state/useApp';
import { useNow } from '../state/useApp';
import { buildReport, fmtDate, hhmm, hhmmRef, reportToCsv } from '../domain/report';
import { fmtDecimalHours, fmtDuration, fmtMoney, fmtRate } from '../domain/format';
import { localDate, monthOf } from '../domain/time';
import { repo } from '../data';
import type { MonthSnapshot } from '../data/repo';
import { currentMonth, download, shiftMonth } from './util';

export function Report({ app }: { app: AppApi }) {
  const now = useNow(60000);
  const tz = app.versions[0].timezone;
  const [month, setMonth] = useState(() => currentMonth(now, tz));
  const closure = app.data?.closures.find((c) => c.month === month);
  const closed = closure?.status === 'fechado' && closure.snapshot;
  const profile = app.data?.profile ?? { professionalName: '', clientName: '' };

  const report = useMemo(() => {
    if (closed && closure?.snapshot) {
      const s = closure.snapshot;
      return buildReport(month, s.sessions, s.settings, s.profile);
    }
    return buildReport(month, app.sessions, app.versions, profile);
  }, [closed, closure, month, app.sessions, app.versions, profile]);

  async function closeMonth() {
    if (report.pending.length && !confirm(`Há ${report.pending.length} registro(s) pendente(s). Fechar mesmo assim?`)) return;
    const sessions = app.sessions.filter((s) => monthOf(localDate(s.start, tz)) === month || monthOf(localDate(s.end ?? s.start, tz)) === month);
    const snapshot: MonthSnapshot = {
      month, sessions, settings: app.versions, profile,
      totals: { regularSeconds: report.summary.regularSeconds, additionalSeconds: report.summary.additionalSeconds, additionalCents: report.summary.additionalCents, fixedCents: report.summary.fixedCents, totalCents: report.summary.totalCents },
      createdAt: Date.now(),
    };
    await app.actions.run(() => repo.closeMonth(month, snapshot));
  }
  async function reopen() {
    const reason = prompt('Motivo da reabertura do mês (obrigatório):');
    if (!reason?.trim()) return;
    await app.actions.run(() => repo.reopenMonth(month, reason));
  }
  const s = report.summary;
  const cfg = report.settings;

  return (
    <div className="report">
      <div className="month-nav no-print">
        <button onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <h2>{report.monthLabel}</h2>
        <button onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
      </div>
      <div className="actions no-print">
        <button onClick={() => window.print()}>Exportar PDF</button>
        <button onClick={() => download(`jornada-${month}.csv`, reportToCsv(report), 'text/csv;charset=utf-8')}>Exportar CSV</button>
        {closure?.status === 'fechado' ? <button className="danger" onClick={reopen}>Reabrir mês</button> : <button className="primary" onClick={closeMonth}>Fechar mês</button>}
      </div>
      {closure?.status === 'fechado' && <p className="info">🔒 Mês fechado em {closure.closedAt ? fmtDate(localDate(closure.closedAt, tz)) : ''}. Relatório gerado a partir dos registros e parâmetros preservados no fechamento.</p>}
      {closure?.status === 'reaberto' && <p className="warn no-print">Mês reaberto{closure.reopenReason ? `: ${closure.reopenReason}` : ''}. Feche novamente após as correções.</p>}

      <article className="card print-area">
        <h2>Relatório de jornada · {report.monthLabel}</h2>
        <table className="kv"><tbody>
          <tr><th>Profissional</th><td>{report.profile.professionalName || '—'}</td></tr>
          <tr><th>Cliente</th><td>{report.profile.clientName || '—'}</td></tr>
          <tr><th>Valor fixo mensal</th><td>{fmtMoney(s.fixedCents)}</td></tr>
          <tr><th>Divisor nominal</th><td>{cfg.divisorHours}h (referência usada apenas como divisor)</td></tr>
          <tr><th>Valor da hora adicional</th><td>{fmtRate(report.hourlyRate)}</td></tr>
          <tr><th>Fórmula</th><td>{fmtMoney(cfg.monthlyFeeCents)} ÷ {cfg.divisorHours} = hora adicional; adicionais = segundos adicionais ÷ 3.600 × hora adicional (arredondamento só no total)</td></tr>
        </tbody></table>

        <h3>Registros por dia</h3>
        <div className="table-wrap"><table className="grid-table">
          <thead><tr><th>Data</th><th>Tipo</th><th>Entrada</th><th>Saída</th><th>Almoço</th><th>Retorno</th><th>Outras pausas</th><th>Regular</th><th>Adicional</th></tr></thead>
          <tbody>
            {report.days.map((d) => (d.sessions.length ? d.sessions : [null]).map((x, i) => {
              const ss = x?.session;
              const lunch = ss?.breaks.filter((b) => b.kind === 'almoco') ?? [];
              const others = ss?.breaks.filter((b) => b.kind !== 'almoco') ?? [];
              return (
                <tr key={d.date + i} className={x?.pending ? 'pending' : ''}>
                  <td>{i === 0 ? `${fmtDate(d.date).slice(0, 5)} ${d.weekdayLabel.slice(0, 3)}` : ''}</td>
                  <td>{ss ? (ss.kind === 'adicional' ? 'Adicional' : 'Jornada') : '(cont.)'}</td>
                  <td>{ss ? hhmmRef(ss.start, d.date, tz) : ''}</td>
                  <td>{ss ? (ss.end ? hhmmRef(ss.end, d.date, tz) : 'PENDENTE') : ''}</td>
                  <td>{lunch.map((b) => hhmm(b.start, tz)).join(', ')}</td>
                  <td>{lunch.map((b) => (b.end ? hhmm(b.end, tz) : '?')).join(', ')}</td>
                  <td>{others.map((b) => `${hhmm(b.start, tz)}–${b.end ? hhmm(b.end, tz) : '?'}`).join(', ')}</td>
                  <td>{i === 0 ? fmtDuration(d.regularSeconds) : ''}</td>
                  <td>{i === 0 ? fmtDuration(d.additionalSeconds) : ''}</td>
                </tr>
              );
            }))}
          </tbody>
        </table></div>

        <h3>Períodos adicionais</h3>
        {report.additionalPeriods.length === 0 ? <p className="muted">Nenhum período adicional.</p> : (
          <div className="table-wrap"><table className="grid-table">
            <thead><tr><th>Data</th><th>Período</th><th>Duração</th><th>Horas dec.</th><th>Observações</th></tr></thead>
            <tbody>{report.additionalPeriods.map((p, i) => (
              <tr key={i}><td>{fmtDate(p.date).slice(0, 5)}</td><td>{hhmm(p.start, tz)}–{hhmm(p.end, tz)}</td><td>{fmtDuration(p.seconds)}</td><td>{fmtDecimalHours(p.seconds)}</td><td>{p.note}</td></tr>
            ))}</tbody>
          </table></div>
        )}

        <h3>Totais</h3>
        <table className="kv"><tbody>
          <tr><th>Horas regulares</th><td>{fmtDuration(s.regularSeconds)}</td></tr>
          <tr><th>Horas adicionais</th><td>{fmtDuration(s.additionalSeconds)} ({fmtDecimalHours(s.additionalSeconds)} h decimais)</td></tr>
          <tr><th>Valor dos adicionais</th><td>{fmtMoney(s.additionalCents)}</td></tr>
          <tr><th>Valor fixo mensal</th><td>{fmtMoney(s.fixedCents)}</td></tr>
          <tr className="total"><th>Total previsto a receber</th><td>{fmtMoney(s.totalCents)}</td></tr>
          <tr><th>Registros pendentes</th><td>{report.pending.length ? report.pending.map((p) => fmtDate(localDate(p.start, tz))).join(', ') : 'nenhum'}</td></tr>
        </tbody></table>
        <p className="muted small">Cálculo conforme parâmetros contratuais configurados no aplicativo; não constitui validação jurídica.</p>
      </article>
    </div>
  );
}
