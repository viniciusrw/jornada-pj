import { useState } from 'react';
import { useApp } from './state/useApp';
import { repo } from './data';
import { Login } from './ui/Login';
import { Today } from './ui/Today';
import { History } from './ui/History';
import { Report } from './ui/Report';
import { Settings } from './ui/Settings';
import { ApprovalPage } from './ui/ApprovalPage';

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

  if (app.user === undefined) return <div className="center muted">Carregando…</div>;
  if (app.user === null) return <Login />;

  return (
    <div className="app">
      <header className="no-print">
        <h1>Jornada PJ</h1>
        <span className={`sync ${app.online ? 'on' : 'off'}`}>{repo.mode === 'local' ? 'modo local' : app.online ? 'sincronizado' : 'sem conexão'}</span>
      </header>
      {!app.online && <p className="warn no-print">Sem conexão: os dados exibidos podem estar desatualizados e novos registros só podem ser feitos com internet, para evitar conflitos entre dispositivos.</p>}
      {app.error && <p className="error banner no-print" onClick={() => app.setError(null)}>{app.error} <small>(tocar para fechar)</small></p>}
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
      <nav className="tabs no-print">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><span>{icon}</span>{label}</button>
        ))}
      </nav>
    </div>
  );
}
