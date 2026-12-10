import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { repo } from '../data';
import { RepoError, newId } from '../data/repo';
import type { AppData, AuthUser } from '../data/repo';
import { DEFAULT_SETTINGS } from '../domain/types';
import type { BreakKind, SettingsVersion } from '../domain/types';
import { currentState, toSec } from '../domain/calc';
import { DEFAULT_HOLIDAYS, holidayMap } from '../domain/holidays';

const CACHE = 'jornada-pj-cache-v1';

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => toSec(Date.now()));
  useEffect(() => { const t = setInterval(() => setNow(toSec(Date.now())), intervalMs); return () => clearInterval(t); }, [intervalMs]);
  return now;
}

export function useApp() {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  const [data, setData] = useState<AppData | null>(() => {
    try { const c = localStorage.getItem(CACHE); return c ? { approvals: [], bankAdjustments: [], ...JSON.parse(c) } : null; } catch { return null; }
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const seeded = useRef(false);

  useEffect(() => {
    repo.currentUser().then(setUser);
    const off = repo.onAuthChange((u) => setUser(u));
    const on = () => setOnline(true), offl = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', offl);
    return () => { off(); window.removeEventListener('online', on); window.removeEventListener('offline', offl); };
  }, []);

  const reload = useCallback(async () => {
    try {
      const d = await repo.load();
      if (!d.settings.length && !seeded.current) {
        seeded.current = true;
        try { await repo.addSettings(DEFAULT_SETTINGS); } catch { /* outro dispositivo pode ter criado */ }
        d.settings = (await repo.load()).settings;
      }
      setData(d);
      localStorage.setItem(CACHE, JSON.stringify(d));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    reload();
    return repo.subscribe(() => reload());
  }, [user, reload]);

  const versions: SettingsVersion[] = useMemo(() => {
    const base = data?.settings.length ? data.settings : [DEFAULT_SETTINGS];
    const y = new Date().getFullYear();
    const holidays = holidayMap(data?.profile.holidayConfig ?? DEFAULT_HOLIDAYS, 2020, y + 2);
    return base.map((v) => ({ ...v, holidays }));
  }, [data]);
  const sessions = data?.sessions ?? [];

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); await reload(); return true; }
    catch (e) { setError(e instanceof RepoError || e instanceof Error ? e.message : String(e)); await reload(); return false; }
    finally { setBusy(false); }
  }, [reload]);

  const actions = useMemo(() => ({
    startSession: (kind: 'jornada' | 'adicional', note: string) => run(async () => {
      await repo.insertSession({ id: newId(), kind, start: toSec(Date.now()), end: null, note: note.trim() || undefined, isManual: false, reason: null });
    }),
    startBreak: (kind: BreakKind, note: string) => run(async () => {
      const st = currentState(sessions);
      if (st.state !== 'trabalhando' || !st.session) throw new RepoError('Não há sessão em andamento.');
      await repo.insertBreak({ id: newId(), sessionId: st.session.id, kind, start: toSec(Date.now()), end: null, note: note.trim() || undefined, isManual: false, reason: null });
    }),
    endBreak: () => run(async () => {
      const st = currentState(sessions);
      if (!st.openBreak) throw new RepoError('Não há pausa em andamento.');
      await repo.updateBreak(st.openBreak.id, { end: toSec(Date.now()) }, null);
    }),
    endSession: (note: string) => run(async () => {
      const st = currentState(sessions);
      if (!st.session) throw new RepoError('Não há sessão em andamento.');
      const t = toSec(Date.now());
      if (st.openBreak) await repo.updateBreak(st.openBreak.id, { end: t }, null);
      const n = note.trim();
      await repo.updateSession(st.session.id, { end: t, ...(n ? { note: [st.session.note, n].filter(Boolean).join(' | ') } : {}) }, null);
    }),
    run,
  }), [run, sessions]);

  return { user, data, versions, sessions, error, setError, busy, online, reload, actions };
}

export type AppApi = ReturnType<typeof useApp>;
