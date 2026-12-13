import { useState } from 'react';
import { repo } from '../data';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'entrar' | 'criar'>('entrar');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { mode === 'entrar' ? await repo.signIn(email, password) : await repo.signUp(email, password); }
    catch (err) { setMsg(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  return (
    <div className="login">
      <h1>Jornada PJ</h1>
      <p className="muted">Registro de jornada e horas adicionais</p>
      <form onSubmit={submit} className="card">
        <label>E-mail<input type="email" name="email" autoComplete="email" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Senha<input type="password" name="password" autoComplete={mode === 'entrar' ? 'current-password' : 'new-password'} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="primary" disabled={busy} aria-busy={busy}>{busy ? 'Aguarde…' : mode === 'entrar' ? 'Entrar' : 'Criar conta'}</button>
        {msg && <p className="error" role="alert">{msg}</p>}
        <button type="button" className="link" onClick={() => setMode(mode === 'entrar' ? 'criar' : 'entrar')}>
          {mode === 'entrar' ? 'Primeiro acesso? Criar conta' : 'Já tenho conta'}
        </button>
      </form>
    </div>
  );
}
