import { useModal } from './useModal';
import { Fragment, useMemo } from 'react';
import type { ReactNode } from 'react';
import manual from '../../docs/MANUAL.md?raw';

type Block =
  | { t: 'h'; level: 1 | 2 | 3; text: string; id: string }
  | { t: 'p'; lines: string[] }
  | { t: 'ul' | 'ol'; items: string[] };

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Markdown simples do manual: títulos, parágrafos, listas e **negrito**. */
export function parseManual(md: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  let list: { t: 'ul' | 'ol'; items: string[] } | null = null;
  const flush = () => { if (para.length) out.push({ t: 'p', lines: para }); para = []; if (list) out.push(list); list = null; };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    const ul = line.match(/^-\s+(.*)$/);
    const ol = line.match(/^\d+\.\s+(.*)$/);
    if (!line.trim()) { flush(); continue; }
    if (h) { flush(); out.push({ t: 'h', level: h[1].length as 1 | 2 | 3, text: h[2], id: slug(h[2]) }); continue; }
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (para.length) { out.push({ t: 'p', lines: para }); para = []; }
      if (!list || list.t !== kind) { if (list) out.push(list); list = { t: kind, items: [] }; }
      list.items.push((ul ?? ol)![1]);
      continue;
    }
    if (list) { out.push(list); list = null; }
    para.push(line);
  }
  flush();
  return out;
}

function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
}

export function Manual({ onClose }: { onClose: () => void }) {
  useModal(onClose);
  const blocks = useMemo(() => parseManual(manual), []);
  const toc = blocks.filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h' && b.level === 2);
  const go = (id: string) => document.getElementById(`manual-${id}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  return (
    <div className="modal manual-modal" role="dialog" aria-modal="true" aria-label="Manual do aplicativo">
      <div className="modal-body wide">
        <article className="card manual">
          <div className="row-between manual-top">
            <strong>Manual</strong>
            <button className="primary" onClick={onClose}>Fechar manual</button>
          </div>
          {blocks.map((b, i) => {
            if (b.t === 'h') {
              const Tag = (`h${b.level + 1}`) as 'h2' | 'h3' | 'h4';
              return (
                <Fragment key={i}>
                  <Tag id={`manual-${b.id}`}>{b.text}</Tag>
                  {b.level === 1 && (
                    <nav className="manual-toc" aria-label="Índice">
                      {toc.map((x) => <button key={x.id} className="link" onClick={() => go(x.id)}>{x.text}</button>)}
                    </nav>
                  )}
                </Fragment>
              );
            }
            if (b.t === 'p') return <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>;
            const List = b.t;
            return <List key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</List>;
          })}
          <div className="actions"><button className="primary" onClick={onClose}>Fechar manual</button></div>
        </article>
      </div>
    </div>
  );
}
