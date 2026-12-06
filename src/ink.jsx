import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { uid } from './model.js';
import { Icon } from './ui.jsx';

// Handwritten notes. Prototype: kept on this device only (localStorage). Syncing them to a
// separate hub-inbox repo comes later, so nothing here touches hub-data.
const KEY = 'hub.inbox';
const W = 1000, H = 560; // strokes are stored in this fixed space so they scale to any screen

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
let notes = read();
let draft = { strokes: [], projectId: '' };
const subs = new Set();
const emit = () => subs.forEach((f) => f());
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(notes)); } catch { /* ignore */ } emit(); };

export const useInbox = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => notes);
const useDraft = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => draft);

export const draftHasInk = () => draft.strokes.length > 0;
export function saveDraft() {
  if (!draft.strokes.length) return false;
  notes = [{ id: uid(), at: new Date().toISOString(), projectId: draft.projectId, strokes: draft.strokes, text: '', archived: false }, ...notes];
  draft = { strokes: [], projectId: draft.projectId };
  persist();
  return true;
}

const when = (iso) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-SG', { weekday: 'short', day: 'numeric', month: 'short' });
  const t = d.toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase();
  return `${day}, ${t}`;
};

function Strokes({ strokes, label }) {
  return (
    <svg className="ink-thumb" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {strokes.map((s, i) => (
        <polyline key={i} points={s.map((p) => p.join(',')).join(' ')} fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

// The writing page: draw with a pen, finger or mouse. Saving happens from the + button.
export function QuickNote({ projects, saved }) {
  const d = useDraft();
  const ref = useRef(null);
  const live = useRef(null);

  const paint = () => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = Math.max(3, w / 260); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(cv).color;
    draft.strokes.forEach((s) => {
      ctx.beginPath();
      s.forEach(([x, y], i) => { const px = x / W * w, py = y / H * h; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      if (s.length === 1) ctx.lineTo(s[0][0] / W * w + 0.1, s[0][1] / H * h);
      ctx.stroke();
    });
  };
  useEffect(() => {
    const cv = ref.current;
    const fit = () => { const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; cv.width = r.width * dpr; cv.height = r.height * dpr; paint(); };
    const ro = new ResizeObserver(fit); ro.observe(cv);
    return () => ro.disconnect();
  }, []);
  useEffect(paint, [d]);

  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * W), Math.round((e.clientY - r.top) / r.height * H)]; };
  const down = (e) => { ref.current.setPointerCapture(e.pointerId); live.current = [pos(e)]; draft = { ...draft, strokes: [...draft.strokes, live.current] }; emit(); };
  const move = (e) => { if (!live.current) return; live.current.push(pos(e)); paint(); };
  const up = () => { if (live.current) { live.current = null; emit(); } };

  return (
    <section className="view quick-note" aria-label="Quick note">
      <header className="qn-head">
        <h1 className="qn-title">Quick note</h1>
        {saved && <p className="qn-saved" role="status">Saved to your inbox</p>}
      </header>
      <div className="qn-body">
        <div className="qn-pad">
          <canvas ref={ref} aria-label="Writing area" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          {!d.strokes.length && <p className="qn-hint">Write here, then tap + to save</p>}
        </div>
        <div className="qn-side">
          <p className="qn-lab">File under</p>
          <button type="button" className="chip" aria-pressed={!d.projectId} onClick={() => { draft = { ...draft, projectId: '' }; emit(); }}>No project</button>
          {projects.filter((p) => !p.archived).slice(0, 5).map((p) => (
            <button type="button" key={p.id} className="chip" aria-pressed={d.projectId === p.id} onClick={() => { draft = { ...draft, projectId: p.id }; emit(); }}>{p.name}</button>
          ))}
          <button type="button" className="chip qn-clear" disabled={!d.strokes.length} onClick={() => { draft = { ...draft, strokes: [] }; emit(); }}>Clear</button>
        </div>
      </div>
    </section>
  );
}

// Notebooks page (read-only for now): every handwritten note, newest first, filtered by project.
export function NotebooksView({ projects }) {
  const all = useInbox();
  const [folder, setFolder] = useState('all');
  const [openId, setOpenId] = useState(null);
  const proj = (id) => projects.find((p) => p.id === id);
  const open = openId && all.find((n) => n.id === openId);
  useEffect(() => { window.scrollTo(0, 0); }, [openId]);
  if (open) {
    return (
      <section className="view notebooks nb-open" aria-label="Note">
        <button type="button" className="back-home nb-back" onClick={() => setOpenId(null)}>&lt; Back to notebooks</button>
        <header className="view-head nb-open-head">
          <h1>{when(open.at)}</h1>
          {proj(open.projectId) && <span className="inbox-tag">{proj(open.projectId).name}</span>}
        </header>
        <Strokes strokes={open.strokes} label={`Handwritten note from ${when(open.at)}`} />
        {open.text && <p className="inbox-text">{open.text}</p>}
      </section>
    );
  }
  const folders = projects.filter((p) => all.some((n) => n.projectId === p.id));
  const list = folder === 'all' ? all : all.filter((n) => n.projectId === folder);
  return (
    <section className="view notebooks" aria-label="Notebooks">
      <header className="view-head"><h1>Notebooks</h1></header>
      {folders.length > 0 && (
        <div className="nb-folders" role="group" aria-label="Folders">
          <button type="button" className="chip" aria-pressed={folder === 'all'} onClick={() => setFolder('all')}>All <span className="nb-count">{all.length}</span></button>
          {folders.map((p) => (
            <button type="button" key={p.id} className="chip" aria-pressed={folder === p.id} onClick={() => setFolder(p.id)}>
              {p.name} <span className="nb-count">{all.filter((n) => n.projectId === p.id).length}</span>
            </button>
          ))}
        </div>
      )}
      {list.length ? (
        <ul className="inbox-list nb-list">
          {list.map((n) => (
            <li key={n.id}>
              <button type="button" className="inbox-note nb-note" onClick={() => setOpenId(n.id)} aria-label={`Open note from ${when(n.at)}`}>
                <Strokes strokes={n.strokes} label="" />
                <span className="inbox-meta">{when(n.at)}{proj(n.projectId) && <span className="inbox-tag">{proj(n.projectId).name}</span>}</span>
                {n.text && <span className="inbox-text">{n.text}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="nb-empty">No notes yet. Notes you write on the reMarkable will show up here.</p>
      )}
    </section>
  );
}
