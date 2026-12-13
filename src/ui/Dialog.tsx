import { useEffect, useId, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/**
 * Diálogo modal acessível: nome pelo título (aria-labelledby), Esc fecha,
 * foco preso dentro enquanto aberto e devolvido ao elemento de origem ao fechar.
 * titleHidden: o conteúdo já tem cabeçalho visível; o título vira só o nome acessível.
 */
export function Dialog({ title, onClose, children, className = '', bodyClassName = 'modal-body card', titleHidden = false }: {
  title: string; onClose: () => void; children: ReactNode; className?: string; bodyClassName?: string; titleHidden?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const box = ref.current!;
    const first = box.querySelector<HTMLElement>('input:not([disabled]):not([readonly]), select, textarea') ?? box;
    first.focus({ preventScroll: true });
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const a = items[0], z = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === a || document.activeElement === box)) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; prev?.focus?.({ preventScroll: true }); };
  }, []);

  return (
    <div className={`modal ${className}`}>
      <div ref={ref} className={bodyClassName} role="dialog" aria-modal="true" tabIndex={-1}
        {...(titleHidden ? { 'aria-label': title } : { 'aria-labelledby': titleId })}>
        {!titleHidden && <h3 id={titleId}>{title}</h3>}
        {children}
      </div>
    </div>
  );
}
