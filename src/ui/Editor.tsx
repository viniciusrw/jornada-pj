import { useState } from 'react';
import type { AppApi } from '../state/useApp';
import { repo } from '../data';
import { newId, RepoError } from '../data/repo';
import type { Break, BreakKind, SessionKind, WorkSession } from '../domain/types';
import { validateNoOverlap, validateSession } from '../domain/calc';
import { fromInput, toInput } from './util';
import { Dialog } from './Dialog';

interface DraftBreak { id: string; isNew: boolean; kind: BreakKind; start: string; end: string; note: string; deleted: boolean; orig?: Break }

/** Edição/inclusão manual de uma sessão com suas pausas. Exige motivo. */
export function SessionEditor({ app, session, defaultDate, defaultKind = 'jornada', onClose }: { app: AppApi; session?: WorkSession; defaultDate?: string; defaultKind?: SessionKind; onClose: () => void }) {
  const extra = !session && defaultKind === 'adicional';
  const tz = app.versions[0].timezone;
  const isNew = !session;
  const [kind, setKind] = useState<SessionKind>(session?.kind ?? defaultKind);
  const [start, setStart] = useState(session ? toInput(session.start, tz) : `${defaultDate}T${extra ? '19:00' : '08:30'}:00`);
  const [end, setEnd] = useState(session ? toInput(session.end, tz) : `${defaultDate}T${extra ? '21:00' : '18:00'}:00`);
  const [note, setNote] = useState(session?.note ?? '');
  const [reason, setReason] = useState('');
  const [breaks, setBreaks] = useState<DraftBreak[]>(() =>
    session ? session.breaks.map((b) => ({ id: b.id, isNew: false, kind: b.kind, start: toInput(b.start, tz), end: toInput(b.end, tz), note: b.note ?? '', deleted: false, orig: b }))
      : extra ? [] : [{ id: newId(), isNew: true, kind: 'almoco', start: `${defaultDate}T12:00:00`, end: `${defaultDate}T13:30:00`, note: '', deleted: false }]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // alterações não salvas: pede confirmação antes de descartar (Esc ou Cancelar)
  const [initial] = useState(() => JSON.stringify({ kind, start, end, note, breaks }));
  const dirty = reason.trim() !== '' || JSON.stringify({ kind, start, end, note, breaks }) !== initial;
  const requestClose = () => { if (!dirty || confirm('Descartar as alterações não salvas?')) onClose(); };

  const upd = (id: string, p: Partial<DraftBreak>) => setBreaks((bs) => bs.map((b) => (b.id === id ? { ...b, ...p } : b)));

  async function save() {
    setErr(null);
    if (!reason.trim()) { setErr('Informe o motivo da inclusão/alteração.'); return; }
    const s = fromInput(start, tz)!; const e = fromInput(end, tz);
    const live = breaks.filter((b) => !b.deleted);
    const candidate: WorkSession = { id: session?.id ?? newId(), kind, start: s, end: e, note, breaks: live.map((b) => ({ id: b.id, kind: b.kind, start: fromInput(b.start, tz)!, end: fromInput(b.end, tz), note: b.note })) };
    const errs = [...validateSession(candidate), ...validateNoOverlap(candidate, app.sessions)];
    if (errs.length) { setErr(errs[0].message); return; }
    setBusy(true);
    try {
      const deleted = breaks.filter((x) => x.deleted && !x.isNew).map((x) => x.id);
      await repo.saveSession(candidate, deleted, reason, isNew);
      await app.reload();
      onClose();
    } catch (x) {
      setErr(x instanceof RepoError || x instanceof Error ? x.message : String(x));
      await app.reload();
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!reason.trim()) { setErr('Informe o motivo da exclusão.'); return; }
    if (!confirm('Excluir este registro? Ele continuará no histórico de alterações.')) return;
    setBusy(true);
    try { await repo.updateSession(session!.id, { deleted: true }, reason); await app.reload(); onClose(); }
    catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    finally { setBusy(false); }
  }

  return (
    <Dialog title={isNew ? (extra ? 'Incluir atividade adicional' : 'Incluir jornada esquecida') : 'Corrigir registro'} onClose={requestClose}>
        {!isNew && <p className="muted small">Isto altera este registro. Para acrescentar outro período no mesmo dia (ex.: atividade adicional), feche e use “+ Atividade adicional”.</p>}
        <label>Tipo
          <select value={kind} onChange={(e) => setKind(e.target.value as SessionKind)}>
            <option value="jornada">Jornada</option><option value="adicional">Atividade adicional</option>
          </select>
        </label>
        <div className="row">
          <label>Entrada<input type="datetime-local" step="1" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label>Saída<input type="datetime-local" step="1" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        </div>
        {!end && <p className="warn" role="status">Sem saída: o registro fica pendente e não entra nos totais.</p>}
        <label className={kind === 'adicional' ? 'highlight extra' : ''}>{kind === 'adicional' ? 'Motivo da atividade adicional / observações' : 'Observações'}
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <h4>Pausas</h4>
        {breaks.filter((b) => !b.deleted).map((b, n) => (
          <div key={b.id} className="break-row" role="group" aria-label={`Pausa ${n + 1}`}>
            <select aria-label={`Tipo da pausa ${n + 1}`} value={b.kind} onChange={(e) => upd(b.id, { kind: e.target.value as BreakKind })}><option value="almoco">Almoço</option><option value="outra">Outra</option></select>
            <input aria-label={`Início da pausa ${n + 1}`} type="datetime-local" step="1" value={b.start} onChange={(e) => upd(b.id, { start: e.target.value })} />
            <input aria-label={`Retorno da pausa ${n + 1}`} type="datetime-local" step="1" value={b.end} onChange={(e) => upd(b.id, { end: e.target.value })} />
            <input aria-label={`Observação da pausa ${n + 1}`} placeholder="Obs.…" autoComplete="off" value={b.note} onChange={(e) => upd(b.id, { note: e.target.value })} />
            <button className="link danger-link" aria-label={`Remover pausa ${n + 1}`} onClick={() => (b.isNew ? setBreaks((bs) => bs.filter((x) => x.id !== b.id)) : upd(b.id, { deleted: true }))}>Remover</button>
          </div>
        ))}
        <button className="link" onClick={() => setBreaks((bs) => [...bs, { id: newId(), isNew: true, kind: 'outra', start: start.slice(0, 11) + '15:00:00', end: start.slice(0, 11) + '15:15:00', note: '', deleted: false }])}>+ Adicionar pausa</button>
        <label className="highlight">Motivo da {isNew ? 'inclusão' : 'alteração'} (obrigatório)
          <input value={reason} onChange={(e) => setReason(e.target.value)} autoComplete="off" placeholder="Ex.: esqueci de registrar a saída…" />
        </label>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="actions">
          <button className="primary" disabled={busy} aria-busy={busy} onClick={save}>{busy ? 'Salvando…' : 'Salvar'}</button>
          <button disabled={busy} onClick={requestClose}>Cancelar</button>
          {!isNew && <button className="danger" disabled={busy} onClick={remove}>Excluir</button>}
        </div>
    </Dialog>
  );
}
