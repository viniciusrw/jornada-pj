import { useState } from 'react';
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
const TABS: Array<[Tab, string, string]> = [['hoje', 'Hoje', '⏱'], ['historico', 'Histórico', '📅'], ['relatorio', 'Relatório', '📄'], ['config', 'Ajustes', '⚙']];

export default function App() {
  const m = location.hash.match(/^#\/aprovar\/([\w-]+)/);
  if (m) return <ApprovalPage token={m[1]} />;
  return <MainApp />;
}

function MainApp() {
  const app = useApp();
  const [tab, setTab] = useState<Tab>('hoje');
  const [seen, setSeen] = useState(() => localStorage.getItem('jornada-pj-versao-vista'));
  const showNews = seen !== APP_VERSION;
  const dismissNews = () => { localStorage.setItem('jornada-pj-versao-vista', APP_VERSION); setSeen(APP_VERSION); };

  if (app.user === undefined) return <div className="center muted" role="status">Carregando…</div>;
  if (app.user === null) return <Login />;

  return (
    <div className="app">
      <header className="no-print">
        <h1>Jornada PJ</h1>
        <div className="header-right">
          <span className={`sync ${app.online ? 'on' : 'off'}`} role="status">{repo.mode === 'local' ? 'modo local' : app.online ? 'sincronizado' : 'sem conexão'}</span>
          {repo.mode === 'supabase' && <button className="logout" title={app.user?.email ?? ''} onClick={() => confirm('Sair da conta neste dispositivo?') && repo.signOut()}>Sair</button>}
        </div>
      </header>
      {!app.online && <p className="warn no-print" role="status">Sem conexão: os dados exibidos podem estar desatualizados e novos registros só podem ser feitos com internet, para evitar conflitos entre dispositivos.</p>}
      {showNews && (
        <section className="info no-print news" aria-label="Novidades da versão">
          <strong>Novidades da versão {APP_VERSION}:</strong>
          <ul className="small">{CHANGELOG[0].items.map((t, i) => <li key={i}>{t}</li>)}</ul>
          <button className="link" onClick={() => { dismissNews(); setTab('config'); setTimeout(() => document.getElementById('novidades')?.scrollIntoView(), 50); }}>Ver todas</button>
          <button className="link" onClick={dismissNews}>Ok, entendi</button>
        </section>
      )}
      {app.error && <div className="banner no-print" role="alert"><span>{app.error}</span><button className="link" aria-label="Fechar aviso" onClick={() => app.setError(null)}>✕</button></div>}
      <main>
        {!app.data ? <p className="muted" role="status">Carregando dados…</p> : (
          <>
            {tab === 'hoje' && <Today app={app} />}
            {tab === 'historico' && <History app={app} />}
            {tab === 'relatorio' && <Report app={app} />}
            {tab === 'config' && <Settings app={app} />}
          </>
        )}
      </main>
      <nav className="tabs no-print" aria-label="Seções">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? 'active' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); window.scrollTo(0, 0); }}><span aria-hidden="true">{icon}</span>{label}</button>
        ))}
      </nav>
    </div>
  );
}
