// Escolha do visual do app (novo ou clássico), guardada em cada aparelho.
export type Visual = 'novo' | 'classico';
const KEY = 'jornada-pj-visual';

export function getVisual(): Visual {
  try { return localStorage.getItem(KEY) === 'classico' ? 'classico' : 'novo'; } catch { return 'novo'; }
}

export function applyVisual(v: Visual = getVisual()) {
  document.documentElement.dataset.visual = v;
  // a barra do navegador acompanha a moldura do visual
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const dark = (m.getAttribute('media') || '').includes('dark');
    m.setAttribute('content', v === 'novo' ? (dark ? '#06112A' : '#0B1B3F') : dark ? '#0f141a' : '#f4f6f8');
  });
}

export function setVisual(v: Visual) {
  try { localStorage.setItem(KEY, v); } catch { /* sem armazenamento: vale só nesta sessão */ }
  applyVisual(v);
}
