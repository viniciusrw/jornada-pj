import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useApp } from './state/useApp';
import { repo } from './data';
import { Login } from './ui/Login';
import { Today } from './ui/Today';
import { History } from './ui/History';
import { Report } from './ui/Report';
import { Settings } from './ui/Settings';
import { ApprovalPage } from './ui/ApprovalPage';
import { APP_VERSION, CHANGELOG } from './changelog';

type Tab = 'hoje' | 'historico' | 'relatorio' | 'config';
const tabFromHash = (): Tab => { const h = location.hash.replace(/^#\/?/, ''); return (['hoje', 'historico', 'relatorio', 'config'] as Tab[]).includes(h as Tab) ? (h as Tab) : 'hoje'; };
const TABS: Array<[Tab, string, string]> = [['hoje', 'Hoje', '⏱'], ['historico', 'Histórico', '📅'], ['relatorio', 'Relatório', '📄'], ['config', 'Ajustes', '⚙']];

export default function App() {
  const m = location.hash.match(/^#\/aprovar\/([\w-]+)/);
  if (m) return <ApprovalPage token={m[1]} />;
  return <MainApp />;
}

function MainApp() {
  const app = useApp();
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  const setTab = (t: Tab) => { setTabState(t); if (location.hash !== `#/${t}`) history.replaceState(null, '', `#/${t}`); };
  useEffect(() => { const on = () => setTabState(tabFromHash()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  const [seen, setSeen] = useState(() => localStorage.getItem('jornada-pj-versao-vista'));
  const showNews = seen !== APP_VERSION;
  const dismissNews = () => { localStorage.setItem('jornada-pj-versao-vista', APP_VERSION); setSeen(APP_VERSION); };

  if (app.user === undefined) return <div className="center muted">Carregando…</div>;
  if (app.user === null) return <Login />;

  return (
    <div className="app">
      <header className="no-print">
        <h1>Jornada PJ</h1>
        <div className="header-right">
          <span className={`sync ${app.online ? 'on' : 'off'}`}>{repo.mode === 'local' ? 'modo local' : app.online ? 'sincronizado' : 'sem conexão'}</span>
          {repo.mode === 'supabase' && <button className="logout" title={app.user?.email ?? ''} onClick={() => confirm('Sair da conta neste dispositivo?') && repo.signOut()}>Sair</button>}
        </div>
      </header>
      {!app.online && <p className="warn no-print">Sem conexão: os dados exibidos podem estar desatualizados e novos registros só podem ser feitos com internet, para evitar conflitos entre dispositivos.</p>}
      {showNews && (
        <div className="info no-print news">
          <strong>Novidades da versão {APP_VERSION}:</strong>
          <ul className="small">{CHANGELOG[0].items.map((t, i) => <li key={i}>{t}</li>)}</ul>
          <button className="link" onClick={() => { dismissNews(); setTab('config'); setTimeout(() => document.getElementById('novidades')?.scrollIntoView(), 50); }}>ver todas</button>
          <button className="link" onClick={dismissNews}>ok, entendi</button>
        </div>
      )}
      {app.error && <p className="error banner no-print" role="alert">{app.error} <button className="link banner-close" aria-label="Fechar aviso" onClick={() => app.setError(null)}>✕</button></p>}
      <main>
        {!app.data ? <p className="muted">Carregando dados…</p> : (
          <>
            {tab === 'hoje' && <Today app={app} />}
            {tab === 'historico' && <History app={app} />}
            {tab === 'relatorio' && <Report app={app} />}
            {tab === 'config' && <Settings app={app} />}
          </>
        )}
      </main>
      <nav className="tabs no-print" aria-label="Abas">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? 'active' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}><span aria-hidden="true" className="ico"><span className="ico-emoji">{icon}</span><TabIcon id={id} /></span>{label}</button>
        ))}
      </nav>
    </div>
  );
}

/** Ícones de traço usados no visual novo (no clássico ficam os emojis). */
function TabIcon({ id }: { id: Tab }) {
  const path: Record<Tab, ReactNode> = {
    hoje: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5M9.5 2.5h5" /></>,
    historico: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
    relatorio: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
    config: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  };
  return <svg className="ico-svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{path[id]}</svg>;
}
