import type { MonthReport } from '../domain/report';
import { bankLines, paidTotals, USAGE_HEAD, USAGE_TITLE, usageRows } from '../domain/report';
import { fmtDate, hhmm, hhmmRef } from '../domain/report';
import { fmtDecimalHours, fmtDuration, fmtMoney, fmtRate } from '../domain/format';
import { localDate } from '../domain/time';

/** Relatório mensal (tela e impressão). Usado pelo profissional e pela página de aprovação. */
export function ReportView({ report, hoursOnly }: { report: MonthReport; hoursOnly?: boolean }) {
  const money = !hoursOnly;
  const tz = report.tz;
  const s = report.summary;
  const cfg = report.settings;
  const usage = usageRows(report);
  return (
    <article className="card print-area">
        <h2>Relatório de jornada · {report.monthLabel}</h2>
        <table className="kv"><tbody>
          <tr><th>Profissional</th><td>{report.profile.professionalName || '—'}</td></tr>
          <tr><th>Cliente</th><td>{report.profile.clientName || '—'}</td></tr>
          {money && <>
          <tr><th>Valor fixo mensal</th><td>{fmtMoney(s.fixedCents)}</td></tr>
          <tr><th>Divisor nominal</th><td>{cfg.divisorHours}h (referência usada apenas como divisor)</td></tr>
          <tr><th>Valor da hora adicional</th><td>{fmtRate(report.hourlyRate)}</td></tr>
          <tr><th>Fórmula</th><td>{fmtMoney(cfg.monthlyFeeCents)} ÷ {cfg.divisorHours} = hora adicional; adicionais = segundos adicionais ÷ 3.600 × hora adicional (arredondamento só no total)</td></tr>
          </>}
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
                  <td>{i === 0 ? <>{fmtDate(d.date).slice(0, 5)} {d.weekdayLabel.slice(0, 3)}{d.holiday && <span className="hol" title={d.holiday}> · feriado</span>}</> : ''}</td>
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

        {usage.length > 0 && <>
          <h3>{USAGE_TITLE}</h3>
          <div className="table-wrap"><table className="grid-table usage-table">
            <thead><tr>{USAGE_HEAD.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{usage.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table></div>
        </>}

        <h3>Totais</h3>
        <table className="kv"><tbody>
          <tr><th>Horas regulares</th><td>{fmtDuration(s.regularSeconds)}</td></tr>
          <tr><th>Horas adicionais apuradas</th><td>{fmtDuration(s.additionalSeconds)} ({fmtDecimalHours(s.additionalSeconds)} h decimais)</td></tr>
          {bankLines(report, { hoursOnly }).map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
          {money && <>
          <tr><th>Valor dos adicionais {report.bank ? 'pagos' : ''}</th><td>{fmtMoney(paidTotals(report).additionalCents)}</td></tr>
          <tr><th>Valor fixo mensal</th><td>{fmtMoney(s.fixedCents)}</td></tr>
          <tr className="total"><th>Total previsto a receber</th><td>{fmtMoney(paidTotals(report).totalCents)}</td></tr>
          </>}
          <tr><th>Registros pendentes</th><td>{report.pending.length ? report.pending.map((p) => fmtDate(localDate(p.start, tz))).join(', ') : 'nenhum'}</td></tr>
        </tbody></table>
        <p className="muted small">{money ? 'Cálculo conforme parâmetros contratuais configurados no aplicativo; não constitui validação jurídica.' : 'Relatório de horas para aprovação. Horário regular: até a carga diária em dias úteis; o excedente, fins de semana e feriados são horas adicionais.'}</p>
    </article>
  );
}
