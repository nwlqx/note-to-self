// The reMarkable Paper Pro Move app, served at /eink/. Ported from the design prototype
// (prototypes/rppm). It reads your projects and calendar from hub-data with a read-only
// token and never writes there. Handwritten notes stay on the device for now; syncing them
// to the private hub-inbox repo comes later.
import { createClient } from '../github.js';
import { buildEntries, sortEntries, isOpenTask, todayKey, addDays, sectionOf, hueOf, fallbackHue } from '../model.js';
import { demoData } from '../demo.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- data ----------
const DEMO = typeof __PREVIEW__ !== 'undefined' && __PREVIEW__ || new URLSearchParams(location.search).has('demo');
const CONN = 'eink.connection', CACHE = 'eink.cache', NOTES = 'eink.notes', FOLDERS = 'eink.folders';
let conn = DEMO ? null : load(CONN, null);
let hub = DEMO ? (({ items, settings, calendar }) => ({ items, settings, calendar }))(demoData()) : load(CACHE, null);
let sync = { state: hub ? 'cached' : 'none' };
let notes = load(NOTES, []);
let folders = load(FOLDERS, []);
const saveNotes = () => store(NOTES, notes);
const saveFolders = () => store(FOLDERS, folders);

async function pull() {
  if (!conn || DEMO) return;
  if (navigator.onLine === false) { sync = { state: 'offline' }; render(); return; }
  sync = { state: 'syncing' }; renderSettingsStatus();
  try {
    const c = createClient(conn);
    const [items, settings, cal] = await Promise.all([c.read('items.json'), c.read('settings.json'), c.readRaw('calendar/events.json')]);
    let calendar = hub?.calendar || { events: [] };
    if (cal) { try { calendar = JSON.parse(cal); } catch { /* keep the previous calendar */ } }
    hub = { items: items?.data || { items: [] }, settings: settings?.data || { areas: [], projects: [] }, calendar, pulledAt: new Date().toISOString() };
    store(CACHE, hub);
    sync = { state: 'synced' };
  } catch (e) {
    sync = { state: 'error', message: e.message };
  }
  render();
}

// Muted colours, matching the main app's light theme.
const HEX = { pink: '#E8CCD7', pistachio: '#CFC9DD', yellow: '#EBE1D8', snow: '#DEE5ED', rose: '#F0DDE4', lavender: '#DAD6E7', peach: '#E2D5D1', aqua: '#D8E2DE', lilac: '#E5D6E3', sand: '#E9E0CF' };
const FOLDER_HUES = ['snow', 'pink', 'yellow', 'aqua', 'lavender', 'sand'];
const projects = () => (hub?.settings?.projects || []).filter((p) => !p.deleted && !p.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const areaOf = (p) => (hub?.settings?.areas || []).find((a) => a.id === p.area);
const projectHex = (p) => HEX[p.color ? hueOf(p.color) : fallbackHue(p.id)] || HEX.snow;
const areaHex = (areaId) => { const a = (hub?.settings?.areas || []).find((x) => x.id === areaId); return a ? HEX[hueOf(a.color)] || HEX.snow : HEX.snow; };
const folderHex = (f) => { const p = f.projectId && projects().find((x) => x.id === f.projectId); return p ? projectHex(p) : HEX[f.hue] || HEX.snow; };
const folderById = (id) => folders.find((f) => f.id === id);

// ---------- dates ----------
const when = (iso) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-SG', { weekday: 'short', day: 'numeric', month: 'short' });
  const t = d.toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase();
  return `${day}, ${t}`;
};
const time12 = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'am' : 'pm'}`; };
const shortDate = (k) => new Date(k + 'T12:00').toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });

// ---------- icons ----------
const ICONS = {
  home: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M12.5 8h3M12.5 11.5h3"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  note: '<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>',
  proj: '<rect x="4" y="4" width="7" height="16" rx="1.5"/><rect x="13" y="4" width="7" height="9" rx="1.5"/>',
  arrow: '<path d="M7 17L17 7M9 7h8v8"/>',
  hl: '<path d="M9 4l7 7-6 6H6l-1-3z"/><path d="M4 20h9"/>',
  eraser: '<path d="M7 20h12M5 15l9-9 5 5-7 7H8z"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>',
};
const svgI = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

// ---------- state ----------
const TABS = [['home', 'Notebooks'], ['cal', 'Calendar'], ['proj', 'Projects']];
const W = 1000, H = 560;
const S = { tab: 'home', folder: '', bf: null, open: null, proj: null, strokes: [], redo: [], tool: 'pen', size: 1, color: '#2E2E2C', fmenu: false, fedit: null, settings: false };

// ---------- rail ----------
function renderRail() {
  const back = (S.tab === 'proj' && S.proj) || (S.tab === 'home' && (S.open || S.settings));
  $('#rail').innerHTML = `${back ? '<button class="rback" id="rback"><span aria-hidden="true">←</span> Back</button>' : ''}<div class="pill">${TABS.map(([k, l]) => `<button data-tab="${k}" aria-label="${l}" ${S.tab === k ? 'aria-current="page"' : ''}>${svgI(k)}</button>`).join('')}</div><div class="addwrap"><button class="add" aria-label="New note" ${S.tab === 'note' ? 'aria-current="page"' : ''}>${svgI('note')}</button></div>`;
  if (back) $('#rback').onclick = () => { S.proj = null; S.open = null; S.settings = false; render(); };
  $('#rail .add').onclick = () => { S.tab = 'note'; S.open = null; S.proj = null; S.settings = false; render(); };
  $('#rail').querySelectorAll('.pill button').forEach((b) => (b.onclick = () => {
    if (S.tab === 'note' && S.strokes.length && b.dataset.tab !== 'note') saveNote();
    S.tab = b.dataset.tab; S.open = null; S.proj = null; S.settings = false; render();
  }));
}

function render() { renderRail(); renderMain(); }

function renderMain() {
  const m = $('#emain');
  if (S.tab === 'note') return renderNote(m);
  if (S.tab === 'home') return S.settings ? renderSettings(m) : renderBooks(m);
  if (S.tab === 'proj') return renderProjects(m);
  return renderCalendar(m);
}

// A friendly card when there's no data to show yet.
const connectCard = () => `<div class="connect"><p>${conn ? (sync.state === 'syncing' ? 'Loading your data…' : sync.state === 'error' ? esc(sync.message) : 'Waiting for your data.') : 'Connect your data to see your calendar and projects here. This device can only read it, never change it.'}</p><button class="ebtn solid" id="goset">${conn ? 'Settings' : 'Connect'}</button></div>`;
const wireConnect = () => { const b = $('#goset'); if (b) b.onclick = () => { S.tab = 'home'; S.settings = true; render(); }; };

// ---------- new note ----------
function renderNote(m) {
  const fs = folders;
  m.innerHTML = `<div class="top ntop"><h2>New note</h2></div>
  <div class="write"><div class="toolcol">${toolsHTML()}</div><div class="padcol"><div class="fbar ntabs" role="group" aria-label="Folder">${fs.map((f) => `<button class="fchip" data-hue style="--fc:${folderHex(f)}" data-folder="${f.id}" aria-pressed="${S.folder === f.id}">${esc(f.name)}</button>`).join('')}<div class="nacts"><button class="ebtn tclr" id="clr">Clear</button><button class="ebtn tclr solid" id="nsave" aria-live="polite">Save</button></div></div><div class="pad" id="pad"><canvas id="cv" aria-label="Writing area"></canvas><div class="hint" id="hint">Write here</div></div></div></div>`;
  m.querySelectorAll('[data-folder]').forEach((b) => (b.onclick = () => {
    S.folder = S.folder === b.dataset.folder ? '' : b.dataset.folder;
    m.querySelectorAll('[data-folder]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.folder === S.folder));
  }));
  $('#clr').onclick = () => { S.strokes = []; S.redo = []; draw(); };
  $('#nsave').onclick = () => {
    const b = $('#nsave');
    const say = (t, ms) => { b.textContent = t; if (ms) setTimeout(() => { if (b.isConnected) b.textContent = 'Save'; }, ms); };
    if (!S.strokes.length) { say('Nothing yet', 1500); return; }
    saveNote(); say('Saved', 1500);
  };
  setupPad(); setupTools(m);
}

function saveNote() {
  if (!S.strokes.length) return;
  notes = [{ id: uid(), at: new Date().toISOString(), folder: S.folder, strokes: S.strokes }, ...notes];
  saveNotes();
  S.strokes = []; S.redo = []; draw();
}

const ERASE = [14, 28, 60], SIZES = [0.6, 1, 1.8];
const COLORS = ['#2E2E2C', '#E8CCD7', '#CFC9DD', '#EBE1D8', '#DEE5ED', '#D8E2DE'];
const COLNAME = { '#2E2E2C': 'Black', '#E8CCD7': 'Pink', '#CFC9DD': 'Purple', '#EBE1D8': 'Linen', '#DEE5ED': 'Snow', '#D8E2DE': 'Aqua' };
let erasing = false;
function eraseAt(p) {
  const n = S.strokes.length;
  S.strokes = S.strokes.filter((s) => !s.p.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < ERASE[S.size]));
  if (S.strokes.length !== n) draw();
}
function toolsHTML() {
  const b = (attr, label, inner, on) => `<button class="tl" ${attr} aria-label="${label}" aria-pressed="${on}">${inner}</button>`;
  const dot = (r) => `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="${r}" fill="currentColor"/></svg>`;
  return '<div class="tools" role="toolbar" aria-label="Writing tools">'
    + b('data-tool="pen"', 'Pen', svgI('note'), S.tool === 'pen') + b('data-tool="hl"', 'Highlighter', svgI('hl'), S.tool === 'hl') + b('data-tool="eraser"', 'Eraser', svgI('eraser'), S.tool === 'eraser')
    + '<span class="sep"></span>'
    + [2.5, 4.5, 7].map((r, i) => b(`data-size="${i}"`, ['Thin', 'Medium', 'Thick'][i] + ' line', dot(r), S.size === i)).join('')
    + '<span class="sep"></span>'
    + COLORS.map((c) => b(`data-color="${c}"`, COLNAME[c] + ' ink', `<span class="sw" style="background:${c}"></span>`, S.color === c)).join('')
    + '<span class="sep"></span>'
    + b('data-undo', 'Undo', svgI('undo'), false) + b('data-redo', 'Redo', svgI('redo'), false) + '</div>';
}
function setupTools(m) {
  const sel = (attr, val) => m.querySelectorAll('[' + attr + ']').forEach((x) => x.setAttribute('aria-pressed', x.getAttribute(attr) == val));
  m.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => { S.tool = b.dataset.tool; sel('data-tool', S.tool); }));
  m.querySelectorAll('[data-size]').forEach((b) => (b.onclick = () => { S.size = +b.dataset.size; sel('data-size', S.size); }));
  m.querySelectorAll('[data-color]').forEach((b) => (b.onclick = () => { S.color = b.dataset.color; if (S.tool === 'eraser') S.tool = 'pen'; sel('data-color', S.color); sel('data-tool', S.tool); }));
  m.querySelector('[data-undo]').onclick = () => { if (S.strokes.length) { S.redo.push(S.strokes.pop()); draw(); } };
  m.querySelector('[data-redo]').onclick = () => { if (S.redo.length) { S.strokes.push(S.redo.pop()); draw(); } };
}

// Strokes are stored as { p: [[x, y], ...], c: colour, w: size index, t: 'pen' | 'hl' } in a fixed 1000 x 560 space.
let cv, ctx, drawing = null;
function setupPad() {
  cv = $('#cv'); ctx = cv.getContext('2d');
  const fit = () => { const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1; cv.width = r.width * d; cv.height = r.height * d; draw(); };
  new ResizeObserver(fit).observe(cv);
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * W), Math.round((e.clientY - r.top) / r.height * H)]; };
  let penSeen = false, raf = 0, active = null;
  const sched = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  cv.oncontextmenu = (e) => e.preventDefault();
  cv.onpointerdown = (e) => {
    if (e.pointerType === 'pen') penSeen = true;
    if (e.pointerType === 'touch' && penSeen) return; // palm rejection: once the Marker is in use, fingers don't draw
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    active = e.pointerId;
    const p = pos(e);
    if (S.tool === 'eraser' || (e.buttons & 32)) { erasing = true; eraseAt(p); return; } // 32: the Marker's eraser end
    S.redo = [];
    drawing = { p: [p], c: S.color, w: S.size, t: S.tool === 'hl' ? 'hl' : 'pen' };
    S.strokes.push(drawing); sched();
  };
  cv.onpointermove = (e) => {
    if (e.pointerId !== active) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    (evs.length ? evs : [e]).forEach((ev) => { const q = pos(ev); if (erasing) eraseAt(q); else if (drawing) drawing.p.push(q); });
    if (drawing) sched();
  };
  cv.onpointerup = cv.onpointercancel = (e) => { if (e.pointerId !== active) return; active = null; drawing = null; erasing = false; };
}
function draw() {
  if (!ctx) return;
  const w = cv.width, h = cv.height;
  ctx.clearRect(0, 0, w, h); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  S.strokes.forEach((s) => {
    const hl = s.t === 'hl';
    ctx.globalCompositeOperation = hl ? 'multiply' : 'source-over';
    ctx.lineWidth = Math.max(3, w / 260) * SIZES[s.w] * (hl ? 4.5 : 1);
    ctx.strokeStyle = s.c;
    ctx.beginPath();
    s.p.forEach(([x, y], i) => { const px = x / W * w, py = y / H * h; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    if (s.p.length === 1) ctx.lineTo(s.p[0][0] / W * w + 0.1, s.p[0][1] / H * h);
    ctx.stroke();
  });
  ctx.globalCompositeOperation = 'source-over';
  const hint = $('#hint'); if (hint) hint.style.display = S.strokes.length ? 'none' : 'block';
}
const thumb = (n, label = 'Handwritten note') => `<svg viewBox="0 0 ${W} ${H}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${n.strokes.map((s) => `<polyline points="${s.p.map((q) => q.join(',')).join(' ')}" fill="none" stroke="${s.c}" stroke-width="${6 * SIZES[s.w] * (s.t === 'hl' ? 4.5 : 1)}" ${s.t === 'hl' ? 'style="mix-blend-mode:multiply"' : ''} stroke-linecap="round" stroke-linejoin="round"/>`).join('')}</svg>`;

// ---------- notebooks ----------
function renderBooks(m) {
  const n = S.open && notes.find((x) => x.id === S.open);
  if (n) {
    m.innerHTML = `<div class="bk-open"><div class="bk-bar"><span>${when(n.at)}</span><span class="sp"></span><span class="mv">Folder</span><button class="fchip" data-mv="" aria-pressed="${!n.folder}">Unfiled</button>${folders.map((f) => `<button class="fchip" data-hue style="--fc:${folderHex(f)}" data-mv="${f.id}" aria-pressed="${n.folder === f.id}">${esc(f.name)}</button>`).join('')}</div><div class="bk-page">${thumb(n)}</div></div>`;
    m.querySelectorAll('[data-mv]').forEach((b) => (b.onclick = () => { n.folder = b.dataset.mv; saveNotes(); renderMain(); }));
    return;
  }
  const f = S.bf;
  if (f && !folderById(f)) S.bf = null;
  const cnt = (id) => notes.filter((x) => id == null || x.folder === id).length;
  const list = notes.filter((x) => f == null || x.folder === f);
  const free = projects().filter((p) => !folders.some((x) => x.projectId === p.id));
  m.innerHTML = `<div class="top pjtop"><h2>Notebooks</h2><button class="toplink" id="opset">Settings</button></div><div class="fbar nbbar" role="group" aria-label="Folders"><button class="fchip" data-f="all" aria-pressed="${f == null}">All <small>${cnt()}</small></button>${folders.map((x) => `<button class="fchip" data-hue style="--fc:${folderHex(x)}" data-f="${x.id}" aria-pressed="${f === x.id}">${esc(x.name)} <small>${cnt(x.id)}</small></button>`).join('')}<span class="fwrap"><button class="fchip fadd" id="fnew" aria-expanded="${S.fmenu}">+ New folder</button>${S.fmenu ? `<div class="fmenu" role="menu">${free.map((p) => `<button role="menuitem" data-fp="${p.id}"><span class="dot" style="background:${projectHex(p)}"></span>${esc(p.name)}</button>`).join('')}<button role="menuitem" id="fcreate">Create new…</button></div>` : ''}</span></div>${S.fedit ? `<form class="fform" id="fform"><label for="fname">${S.fedit.mode === 'ren' ? 'Edit folder name' : 'Name your folder'}</label><input id="fname" autocomplete="off" value="${S.fedit.mode === 'ren' ? esc(folderById(S.fedit.id)?.name) : ''}" placeholder="Folder name"><button class="ebtn solid" type="submit">Save</button>${S.fedit.mode === 'ren' ? '<button class="ebtn" type="button" id="fdel">Delete folder</button>' : ''}<button class="ebtn" type="button" id="fcan">Cancel</button></form>` : ''}
  <div class="fpanel"><div class="bk-grid"><div class="bk new two"><button id="bkn"><span class="plus">+</span>New note</button>${f ? `<button id="frn"><span class="plus">${svgI('note')}</span>Edit folder</button>` : ''}</div>${list.map((x) => { const fo = folderById(x.folder); return `<button class="bk" data-id="${x.id}" aria-label="Open note from ${when(x.at)}">${thumb(x, '')}<span class="m"><span>${when(x.at)}</span>${fo ? `<span class="tg" style="background:${folderHex(fo)}">${esc(fo.name)}</span>` : ''}</span></button>`; }).join('')}${list.length ? '' : `<div class="bk ghost">${thumb({ strokes: [] }, '')}<span class="m" aria-hidden="true"><span>&nbsp;</span><span class="tg">&nbsp;</span></span><p class="pj-empty">${f ? 'No notes in this folder yet.' : 'No notes yet.'}</p></div>`}</div></div>`;
  $('#opset').onclick = () => { S.settings = true; render(); };
  m.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { S.bf = b.dataset.f === 'all' ? null : b.dataset.f; S.fedit = null; renderMain(); }));
  $('#fnew').onclick = (e) => { e.stopPropagation(); S.fmenu = !S.fmenu; S.fedit = null; renderMain(); };
  m.querySelectorAll('[data-fp]').forEach((b) => (b.onclick = () => {
    const p = projects().find((x) => x.id === b.dataset.fp);
    const nf = { id: uid(), name: p.name, projectId: p.id };
    folders = [...folders, nf]; saveFolders(); S.bf = nf.id; S.fmenu = false; renderMain();
  }));
  if ($('#fcreate')) $('#fcreate').onclick = () => { S.fmenu = false; S.fedit = { mode: 'new' }; renderMain(); };
  if ($('#frn')) $('#frn').onclick = () => { S.fedit = { mode: 'ren', id: f }; renderMain(); };
  if (S.fedit) {
    const inp = $('#fname'); inp.focus(); inp.select();
    $('#fcan').onclick = () => { S.fedit = null; renderMain(); };
    if ($('#fdel')) $('#fdel').onclick = () => {
      const id = S.fedit.id;
      folders = folders.filter((x) => x.id !== id); notes.forEach((x) => { if (x.folder === id) x.folder = ''; });
      saveFolders(); saveNotes(); S.fedit = null; S.bf = null; if (S.folder === id) S.folder = ''; renderMain();
    };
    $('#fform').onsubmit = (e) => {
      e.preventDefault();
      const name = inp.value.trim(); if (!name) return;
      if (S.fedit.mode === 'new') {
        const nf = { id: uid(), name, hue: FOLDER_HUES[folders.length % FOLDER_HUES.length] };
        folders = [...folders, nf]; S.bf = nf.id;
      } else {
        folders = folders.map((x) => (x.id === S.fedit.id ? { ...x, name } : x));
      }
      saveFolders(); S.fedit = null; renderMain();
    };
  }
  $('#bkn').onclick = () => { S.folder = f || ''; S.tab = 'note'; render(); };
  m.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => { S.open = b.dataset.id; render(); }));
}

// ---------- settings ----------
const syncText = () => DEMO ? 'Showing sample data.' : !conn ? 'Not connected.'
  : { syncing: 'Syncing…', synced: 'Up to date.', offline: 'Offline. Showing what was last loaded.', error: sync.message || 'Could not sync.', cached: 'Showing what was last loaded.', none: 'Not loaded yet.' }[sync.state]
    + (hub?.pulledAt ? ` Last loaded ${when(hub.pulledAt)}.` : '');
function renderSettingsStatus() { const s = $('#syncst'); if (s) s.textContent = syncText(); }
function renderSettings(m) {
  if (DEMO) {
    m.innerHTML = '<div class="top pjtop"><h2>Settings</h2></div><div class="set"><p>This is the sample-data preview, so it can\'t connect to your data. Open the real app at /eink/ to connect.</p></div>';
    return;
  }
  m.innerHTML = `<div class="top pjtop"><h2>Settings</h2></div><form class="set" id="setf">
  <p>This device reads your calendar and projects from your data repo. Use a token that can only read it, so nothing here can change your data.</p>
  <label>Repo owner<input id="sowner" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(conn?.owner || '')}" placeholder="GitHub username"></label>
  <label>Repo name<input id="srepo" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(conn?.repo || '')}" placeholder="hub-data"></label>
  <label>Read-only token<input id="stoken" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${conn ? 'Saved. Paste a new one to replace it' : 'Paste the token'}"></label>
  <div class="row"><button class="ebtn solid" type="submit">${conn ? 'Save' : 'Connect'}</button>${conn ? '<button class="ebtn" type="button" id="ssync">Sync now</button><button class="ebtn" type="button" id="sdis">Disconnect</button>' : ''}</div>
  <p class="st" id="syncst" role="status">${esc(syncText())}</p></form>`;
  $('#setf').onsubmit = (e) => {
    e.preventDefault();
    const owner = $('#sowner').value.trim(), repo = $('#srepo').value.trim(), token = $('#stoken').value.trim() || conn?.token;
    if (!owner || !repo || !token) { $('#syncst').textContent = 'Fill in all three.'; return; }
    conn = { owner, repo, token }; store(CONN, conn); pull();
  };
  if ($('#ssync')) $('#ssync').onclick = () => pull();
  if ($('#sdis')) $('#sdis').onclick = () => { conn = null; hub = null; localStorage.removeItem(CONN); localStorage.removeItem(CACHE); sync = { state: 'none' }; renderMain(); };
}

// ---------- calendar ----------
function renderCalendar(m) {
  if (!hub) { m.innerHTML = `<div class="top pjtop"><h2>Calendar</h2></div>${connectCard()}`; wireConnect(); return; }
  const today = todayKey();
  const entries = buildEntries(hub.items?.items, hub.calendar?.events, hub.settings);
  const todays = sortEntries(entries.filter((e) => e.kind === 'event' && (e.endDate ? e.date <= today && today <= e.endDate : e.date === today)));
  const due = sortEntries(entries.filter((e) => e.source === 'item' && isOpenTask(e) && e.date && e.date <= today));
  const weekEnd = addDays(today, 6);
  const week = entries.filter((e) => e.source === 'item' && isOpenTask(e) && e.date && e.date <= weekEnd);
  const overdue = week.filter((e) => e.date < today).length;
  const d = new Date();
  m.innerHTML = `<div class="top pjtop"><h2>Calendar</h2></div>
  <div class="roview"><section class="roc"><header class="rh"><span class="big">${d.getDate()}</span><span class="rd"><b>${d.toLocaleDateString('en-SG', { weekday: 'long' })}</b><i>${d.toLocaleDateString('en-SG', { month: 'long' })}</i></span></header>
  <div class="evs">${todays.length ? todays.map((e) => `<p class="ev" style="background:${areaHex(e.area)}"><small>${e.time ? time12(e.time) : 'All day'}</small>${esc(e.title)}</p>`).join('') : '<p class="pj-empty">Nothing on today.</p>'}</div></section>
  <section class="roc"><header class="rh"><span class="rt">Due today</span></header>
  ${due.length ? `<ul>${due.map((e) => `<li>${esc(e.title)}${e.date < today ? `<span class="od">Overdue, ${shortDate(e.date)}</span>` : e.project ? `<small>${esc(e.project)}</small>` : ''}</li>`).join('')}</ul>` : '<p class="pj-empty">Nothing due.</p>'}
  <p class="wk"><span class="big">${week.length}</span><span>due this week${overdue ? `<small>${overdue} overdue</small>` : ''}</span></p></section></div>`;
}

// ---------- projects ----------
function projectCols(p) {
  const cards = (hub.items?.items || []).filter((c) => !c.deleted && c.projectId === p.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return (p.sections || []).map((s) => ({ ...s, cards: cards.filter((c) => sectionOf(c, p) === s.id) }));
}
function pstat(p) {
  const cols = projectCols(p);
  const t = cols.reduce((n, c) => n + c.cards.length, 0), d = cols.filter((c) => c.done).reduce((n, c) => n + c.cards.length, 0);
  const open = cols.filter((c) => !c.done && c.cards.length);
  const next = open.length ? open[open.length > 1 ? 1 : 0].cards[0].title : 'All done';
  return { t, d, pct: t ? Math.round(d / t * 100) : 0, next };
}
// The project's checklists, read-only: tick them off in the main app.
function checklistsHTML(p) {
  const lists = (hub.settings?.lists || []).filter((l) => !l.deleted && l.projectId === p.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (!lists.length) return '';
  return `<section class="pj-lists" aria-label="Checklists"><h3 class="pj-lh">Checklists</h3><div class="pj-lgrid">${lists.map((l) => {
    const all = l.items || [], items = all.filter((i) => !i.heading), done = items.filter((i) => i.done).length;
    const row = (i, c = '') => { const k = [i.done && 'done', c].filter(Boolean).join(' '); return `<li${k ? ` class="${k}"` : ''}><span class="ck" aria-hidden="true">${i.done ? '✓' : ''}</span><span>${esc(i.text)}</span>${i.done ? '<span class="sr">, done</span>' : ''}</li>`; };
    const head = `<h4>${esc(l.name)} <small>${done} of ${items.length} done</small></h4>`;
    if (!items.length && !all.length) return `<section class="pj-list">${head}<p class="pj-empty">Nothing on this list</p></section>`;
    // With subtitles (Clothes, Devices…), each subtitle and its items form a block.
    if (all.some((i) => i.heading)) {
      const groups = [];
      all.forEach((i) => { if (i.heading) groups.push({ name: i.text, items: [] }); else { if (!groups.length) groups.push({ name: '', items: [] }); groups[groups.length - 1].items.push(i); } });
      // one column per sub-list (in portrait, at most 3 across, then they wrap)
      return `<section class="pj-list has-groups">${head}<div class="pj-groups" style="--n:${groups.length};--np:${Math.min(groups.length, 3)}">${groups.map((g) => `<section class="pj-group">${g.name ? `<h5>${esc(g.name)}</h5>` : ''}${g.items.length ? `<ul>${g.items.map((i) => row(i)).join('')}</ul>` : ''}</section>`).join('')}</div></section>`;
    }
    // A lone list flows into 3 columns (2 in portrait): mark where each column ends, so it can break there and drop the last line.
    const r3 = Math.ceil(items.length / 3), r2 = Math.ceil(items.length / 2);
    const cls = (k) => [lists.length === 1 && (k + 1) % r3 === 0 && 'e3', lists.length === 1 && (k + 1) % r2 === 0 && 'e2'].filter(Boolean).join(' ');
    return `<section class="pj-list">${head}<ul>${items.map((i, k) => row(i, cls(k))).join('')}</ul></section>`;
  }).join('')}</div></section>`;
}

function renderProjects(m) {
  if (!hub) { m.innerHTML = `<div class="top pjtop"><h2>Projects</h2></div>${connectCard()}`; wireConnect(); return; }
  const p = S.proj && projects().find((x) => x.id === S.proj);
  if (p) {
    const hex = projectHex(p);
    m.innerHTML = `<div class="bk-open"><div class="bk-bar"><h2 class="pjt">${esc(p.name)}</h2></div>
    <div class="pj-cols">${projectCols(p).map((c) => `<section class="pj-col"><h3>${esc(c.name)} <small>${c.cards.length}</small></h3>${c.cards.length ? c.cards.map((x) => `<p class="pj-t" style="background:${hex}">${esc(x.title)}</p>`).join('') : '<p class="pj-empty">Nothing here</p>'}</section>`).join('')}</div>${checklistsHTML(p)}</div>`;
    return;
  }
  const ps = projects();
  m.innerHTML = `<div class="top pjtop"><h2>Projects</h2></div>${ps.length ? `<div class="pj-grid">${ps.map((x) => { const s = pstat(x), a = areaOf(x); return `<button class="pj" data-id="${x.id}">${a ? `<span class="bk-tag" style="background:${HEX[hueOf(a.color)] || HEX.snow}">${esc(a.name)}</span>` : ''}<h3>${esc(x.name)}</h3><span class="bar"><i style="width:${s.pct}%"></i></span><span class="pm">${s.d} of ${s.t} done</span><span class="pn"><small>Next up</small>${esc(s.next)}</span></button>`; }).join('')}</div>` : '<p class="pj-empty">No projects yet.</p>'}`;
  m.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => { S.proj = b.dataset.id; render(); }));
}

// ---------- start ----------
const portrait = matchMedia('(orientation: portrait)');
const orient = () => $('#device').classList.toggle('portrait', portrait.matches);
portrait.addEventListener?.('change', orient);
orient();
document.addEventListener('click', (e) => { if (S.fmenu && !e.target.closest('.fwrap')) { S.fmenu = false; renderMain(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });
render();
pull();
