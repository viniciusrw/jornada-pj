import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource-variable/inter';
import './index.css';
import './theme-novo.css';
import { applyVisual } from './visual';

applyVisual();
import App from './App';

// Atualiza o app instalado assim que uma nova versão é publicada (sem ficar preso no cache).
const updateSW = registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
    setInterval(check, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  },
});
void updateSW;

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
