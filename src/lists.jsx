// Project lists: packing lists, documents to bring, software to install. Simple
// checklists that belong to the whole project rather than to one card.
import React, { useEffect, useRef, useState } from 'react';
import { uid, listsOf } from './model.js';
import { useDragSort } from './drag.js';
import { Icon, ConfirmButton, projectStyle, areaStyle, ProjectIcon } from './ui.jsx';
import { DragGhost } from './projects.jsx';

const COLLAPSE_KEY = 'hub.listsCollapsed';
const loadCollapsed = () => { try { return JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}'); } catch { return {}; } };

// "Add checklist" sits under "Add section" on the project page; the checklists column only
// appears once there is one.
export function addChecklist(hub, project, name) {
  const lists = listsOf(hub.data.settings, project.id);
  hub.saveList({ id: 'l-' + uid(), projectId: project.id, name, items: [], order: lists.length ? Math.max(...lists.map((l) => l.order ?? 0)) + 1 : 0 });
}

export function ProjectLists({ hub, project, onOpenCard }) {
  const lists = listsOf(hub.data.settings, project.id);
  const [collapsed, setCollapsedState] = useState(loadCollapsed);
  const setCollapsed = (id, v) => {
    const next = { ...collapsed, [id]: v };
    setCollapsedState(next);
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const addNew = () => {
    const name = newName.trim();
    setAdding(false);
    setNewName('');
    if (name) addChecklist(hub, project, name);
  };

  const listsRef = useRef(lists);
  listsRef.current = lists;
  // Drag items within a list or across lists. Zones are "list:<id>".
  const { drag, onPointerDown, rowsFor } = useDragSort({
    onDrop: ({ id, zone, index }) => {
      if (!zone?.startsWith('list:')) return;
      const all = listsRef.current;
      const from = all.find((l) => (l.items || []).some((i) => i.id === id));
      const to = all.find((l) => l.id === zone.slice(5));
      if (!from || !to) return;
      const item = from.items.find((i) => i.id === id);
      if (from.id === to.id) {
        const rest = from.items.filter((i) => i.id !== id);
        rest.splice(index, 0, item);
        hub.saveList({ ...from, items: rest });
      } else {
        const toItems = [...(to.items || [])];
        toItems.splice(index, 0, item);
        hub.saveList({ ...from, items: from.items.filter((i) => i.id !== id) });
        hub.saveList({ ...to, items: toItems });
      }
    },
  });

  return (
    <section className="plists" aria-labelledby={`plists-${project.id}`}>
      <div className="plists-head">
        <h2 id={`plists-${project.id}`} className="plists-title"><span className="hl-text">Checklists</span></h2>
        <button className="text-btn small" onClick={() => setAdding(true)}><Icon name="plus" size={14} />New Checklist</button>
      </div>
      {adding && (
        <div className="inline-add-form">
          <input autoFocus value={newName} placeholder="Checklist name, e.g. Packing" aria-label="New checklist name"
            onChange={(e) => setNewName(e.target.value)} onBlur={addNew}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addNew(); } if (e.key === 'Escape') { e.stopPropagation(); setNewName(''); setAdding(false); } }} />
        </div>
      )}
      {lists.map((l) => (
        <ListBlock key={l.id} hub={hub} list={l} collapsed={!!collapsed[l.id]} onCollapse={(v) => setCollapsed(l.id, v)}
          drag={drag} onPointerDown={onPointerDown} rowsFor={rowsFor} onOpenCard={onOpenCard} />
      ))}
      <DragGhost drag={drag} />
    </section>
  );
}

// One checklist: how far along it is and the next few things on it, which can be ticked off in place.
function GlanceList({ l, p, tick, onOpenProject }) {
  const items = (l.items || []).filter((i) => !i.heading);
  const done = items.filter((i) => i.done).length;
  const next = items.filter((i) => !i.done);
  return (
    <div className="glance-list" data-complete={items.length && !next.length ? '' : undefined}>
      <div className="glance-head">
        <span className="glance-name">{l.name}</span>
        <span className="glance-count" aria-label={`${done} of ${items.length} done`}>{done}/{items.length}</span>
      </div>
      {items.length > 0 && <span className="plist-bar" aria-hidden="true"><span style={{ width: `${(done / items.length) * 100}%` }} /></span>}
      {next.length ? (
        <ul className="glance-items">
          {next.slice(0, 3).map((i) => (
            <li key={i.id}>
              <button className="glance-item" onClick={() => tick(l, i.id)} aria-label={`Tick off ${i.text}`}>
                <span className="glance-box" aria-hidden="true" />{i.text}
              </button>
            </li>
          ))}
          {next.length > 3 && (
            <li><button className="glance-more" onClick={() => onOpenProject?.(p.id)} aria-label={`${next.length - 3} more in ${l.name}: open ${p.name}`}>+{next.length - 3} more</button></li>
          )}
        </ul>
      ) : (
        <p className="glance-empty">{items.length ? 'All ticked off' : 'Nothing on it yet'}</p>
      )}
    </div>
  );
}

// The To-do page shows every project's checklists at a glance: on wide screens as a card beside
// Today and Due today (`card`, scrolls when there are many), otherwise as a section above the matrix.
// The section groups by area (Work, Study, Travel...), in the order the areas are set; the card
// groups by project.
export function ChecklistGlance({ hub, projects, areas = [], project = '', hiddenAreas, onOpenProject, onOpenProjects, card = false }) {
  if (project === 'none') return null;
  const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
  const lists = (hub.data.settings?.lists || [])
    .filter((l) => !l.deleted && byId[l.projectId] && !byId[l.projectId].archived && !hiddenAreas?.has(byId[l.projectId].area || 'none'))
    .filter((l) => !project || l.projectId === project)
    .sort((a, b) => projects.indexOf(byId[a.projectId]) - projects.indexOf(byId[b.projectId]) || (a.order ?? 0) - (b.order ?? 0));
  if (!lists.length) return null;
  const tick = (list, id) => hub.saveList({ ...list, items: list.items.map((i) => (i.id === id ? { ...i, done: !i.done } : i)) });
  if (card) {
    return (
      <div className="tile tile-lists">
        <button className="due-head" onClick={() => onOpenProjects?.()}>
          <span className="tile-label">Checklists</span>
          <span className="tile-arrow" aria-hidden="true"><Icon name="arrow" size={18} /></span>
        </button>
        <div className="lists-body" role="region" aria-label="All checklists" tabIndex={0}>
          {[...new Set(lists.map((l) => l.projectId))].map((pid) => {
            const p = byId[pid];
            return (
              <section key={pid} className="lists-proj-group" style={projectStyle(p)}>
                <button className="glance-proj" onClick={() => onOpenProject?.(p.id)} aria-label={`${p.name}: open project`}>
                  <ProjectIcon project={p} size={13} />{p.name}
                </button>
                {lists.filter((l) => l.projectId === pid).map((l) => <GlanceList key={l.id} l={l} p={p} tick={tick} onOpenProject={onOpenProject} />)}
              </section>
            );
          })}
        </div>
      </div>
    );
  }
  const areaOf = (l) => byId[l.projectId].area || 'none';
  const order = [...areas.map((a) => a.id), 'none'];
  const groups = [...new Set(lists.map(areaOf))]
    .sort((a, b) => (order.indexOf(a) + 1 || order.length + 1) - (order.indexOf(b) + 1 || order.length + 1))
    .map((id) => ({ id, area: areas.find((a) => a.id === id), lists: lists.filter((l) => areaOf(l) === id) }));
  return (
    <section className="glance" aria-labelledby="glance-title">
      <h2 id="glance-title" className="glance-title">Checklists</h2>
      <div className="glance-row">
        {groups.map((g) => (
          <div key={g.id} className="glance-group" role="group" aria-label={g.area?.name || 'No area'} style={areaStyle(g.area)}>
            <h3 className="glance-area area-tab">{g.area?.name || 'No area'}</h3>
            <ul className="glance-tiles">
              {/* one card per project; its checklists sit side by side, split by a line */}
              {[...new Set(g.lists.map((l) => l.projectId))].map((pid) => {
                const p = byId[pid];
                return (
                  // tapping anywhere on the card opens the project; ticking an item stays here
                  <li key={pid} className="glance-tile" style={projectStyle(p)}
                    onClick={(e) => !e.target.closest('button') && onOpenProject?.(p.id)}>
                    <button className="glance-proj" onClick={() => onOpenProject?.(p.id)} aria-label={`${p.name}: open project`}>
                      <ProjectIcon project={p} size={13} />{p.name}
                    </button>
                    <div className="glance-lists">
                      {g.lists.filter((l) => l.projectId === pid).map((l) => <GlanceList key={l.id} l={l} p={p} tick={tick} onOpenProject={onOpenProject} />)}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function ListBlock({ hub, list, collapsed, onCollapse, drag, onPointerDown, rowsFor, onOpenCard }) {
  const items = list.items || [];
  // Subtitles (heading: true) sit in the same list so they keep their place, but aren't things to tick.
  const tasks = items.filter((i) => !i.heading);
  const done = tasks.filter((i) => i.done).length;
  const [text, setText] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(list.name);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  const zone = 'list:' + list.id;
  const { rows, lineAtEnd } = rowsFor(items, zone);

  useEffect(() => {
    if (!menu) return undefined;
    const off = (e) => { if (!menuRef.current?.contains(e.target)) setMenu(false); };
    const esc = (e) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [menu]);

  const save = (patch) => hub.saveList({ ...list, ...patch });
  const setItems = (next) => save({ items: next });
  const add = () => {
    const t = text.trim();
    if (!t) return;
    setItems([...items, { id: uid(), text: t, done: false }]);
    setText('');
  };
  // A sub-list is a heading row (e.g. Clothes); items added after it fall under it.
  const [subAdding, setSubAdding] = useState(false);
  const [subName, setSubName] = useState('');
  const addSub = () => {
    const t = subName.trim();
    setSubAdding(false);
    setSubName('');
    if (t) setItems([...items, { id: uid(), text: t, heading: true }]);
  };
  const commitName = () => {
    const n = name.trim();
    setRenaming(false);
    if (n && n !== list.name) save({ name: n });
    else setName(list.name);
  };

  return (
    <div className="plist" data-collapsed={collapsed || undefined}>
      <div className="plist-head" ref={menuRef}>
        <button className="plist-toggle" aria-expanded={!collapsed} aria-label={`${collapsed ? 'Show' : 'Hide'} ${list.name}`} onClick={() => onCollapse(!collapsed)}>
          <Icon name={collapsed ? 'right' : 'down'} size={16} />
        </button>
        {renaming ? (
          <input className="plist-name-input" autoFocus value={name} aria-label="List name"
            onChange={(e) => setName(e.target.value)} onBlur={commitName}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitName(); } if (e.key === 'Escape') { setName(list.name); setRenaming(false); } }} />
        ) : (
          <button className="plist-name" onClick={() => onCollapse(!collapsed)}>{list.name}</button>
        )}
        <span className="plist-count" aria-label={`${done} of ${tasks.length} done`}>{done}/{tasks.length}</span>
        <button className="icon-btn plist-more" aria-label={`${list.name} options`} aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Icon name="more" size={16} /></button>
        {menu && (
          <div className="section-menu" role="menu">
            <button role="menuitem" onClick={() => { setMenu(false); setName(list.name); setRenaming(true); }}>Rename</button>
            <button role="menuitem" onClick={() => { setMenu(false); onCollapse(false); setSubAdding(true); }}>Add sub-list</button>
            {done > 0 && <button role="menuitem" onClick={() => { setMenu(false); setItems(items.map((i) => ({ ...i, done: false }))); }}>Untick all</button>}
            {done > 0 && <button role="menuitem" onClick={() => { setMenu(false); setItems(items.filter((i) => !i.done)); }}>Clear ticked items</button>}
            <ConfirmButton className="danger-item" role="menuitem" confirmText={items.length ? `Delete ${items.length} item${items.length === 1 ? '' : 's'} too` : 'Tap again to delete'}
              onConfirm={() => { setMenu(false); hub.deleteList(list.id); }}>Delete list</ConfirmButton>
          </div>
        )}
      </div>
      {tasks.length > 0 && <span className="plist-bar" aria-hidden="true"><span style={{ width: `${(done / tasks.length) * 100}%` }} /></span>}

      {!collapsed && (
        <>
          <ul className="plist-items" data-drop={zone}>
            {rows.map(({ c: it, dragging, lineBefore }) => (
              <React.Fragment key={it.id}>
                {lineBefore && <li className="drop-line" style={{ height: drag.h }} />}
                {it.heading ? (
                  <li hidden={dragging || undefined} data-drag-id={it.id} className="plist-sub"
                    onPointerDown={(e) => onPointerDown(e, { id: it.id, title: it.text, zone, mark: '#' })}
                    onContextMenu={(e) => e.preventDefault()}>
                    <span className="plist-grip" aria-hidden="true" title="Drag to reorder"><Icon name="grip" size={14} /></span>
                    <ItemText value={it.text} label="Sub-list name" className="plist-sub-text" onChange={(t) => setItems(items.map((x) => (x.id === it.id ? { ...x, text: t } : x)))} />
                    <span className="plist-actions no-drag">
                      <button className="icon-btn" aria-label={`Remove the ${it.text} heading (its items stay)`} onClick={() => setItems(items.filter((x) => x.id !== it.id))}><Icon name="close" size={15} /></button>
                    </span>
                  </li>
                ) : (
                <li hidden={dragging || undefined} data-drag-id={it.id} data-done={it.done || undefined}
                  onPointerDown={(e) => onPointerDown(e, { id: it.id, title: it.text, zone, mark: it.done ? '✓' : '○' })}
                  onContextMenu={(e) => e.preventDefault()}>
                  <span className="plist-grip" aria-hidden="true" title="Drag to reorder"><Icon name="grip" size={14} /></span>
                  <button className="check no-drag" aria-pressed={!!it.done} aria-label={it.done ? `Untick ${it.text}` : `Tick ${it.text}`}
                    onClick={() => setItems(items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))}>
                    {it.done && <Icon name="check" size={14} />}
                  </button>
                  <ItemText value={it.text} onChange={(t) => setItems(items.map((x) => (x.id === it.id ? { ...x, text: t } : x)))} />
                  <span className="plist-actions no-drag">
                    <button className="icon-btn" aria-label={`Make "${it.text}" a card`} title="Make it a card"
                      onClick={() => { const id = hub.promoteListItem(list, it.id); if (id) onOpenCard?.(id); }}><Icon name="arrow" size={15} /></button>
                    <button className="icon-btn" aria-label={`Remove ${it.text}`} onClick={() => setItems(items.filter((x) => x.id !== it.id))}><Icon name="close" size={15} /></button>
                  </span>
                </li>
                )}
              </React.Fragment>
            ))}
            {lineAtEnd && <li className="drop-line" style={{ height: drag.h }} />}
          </ul>
          {subAdding && (
            <div className="plist-sub-add">
              <input autoFocus className="plist-sub-text" value={subName} placeholder="Sub-list name, e.g. Clothes" aria-label={`New sub-list in ${list.name}`}
                onChange={(e) => setSubName(e.target.value)} onBlur={addSub}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } if (e.key === 'Escape') { e.stopPropagation(); setSubName(''); setSubAdding(false); } }} />
            </div>
          )}
          <div className="check-add plist-add">
            <span className="check-add-mark" aria-hidden="true"><Icon name="plus" size={16} /></span>
            <input value={text} placeholder="Add an item" aria-label={`Add to ${list.name}`}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          </div>
        </>
      )}
    </div>
  );
}

// Item text edits in place and saves when you leave the field.
function ItemText({ value, onChange, label = 'List item', className = '' }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input className={`plist-text no-drag ${className}`} value={v} aria-label={label}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { const t = v.trim(); if (t && t !== value) onChange(t); else setV(value); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}
