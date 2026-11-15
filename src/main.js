import { loadArea, geocode, reverse } from './osm.js';
import { CATS, buildNetwork, plan, total, roadKind } from './plan.js';
import { makeDescriber } from './describe.js';
import { renderMap, paletteFromCSS, catColor } from './render.js';
import { toGoogle, toUTMREF, mapLink } from './coords.js';
import { openPrintWindow } from './print.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('de-DE');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Einstellungen ----------
const DEFAULT_CENTER = { lat: 50.7573888, lon: 6.1592696, label: 'THW OV Aachen', sub: 'Eckenerstraße 52, 52078 Aachen' };
const S = { r: 300, merge: 5, tol: 25, minPer: 2, bt: false, mode: 'r', avail: 30, cats: {}, center: DEFAULT_CENTER, withMaps: false };
const KEY = 'absperrplanung-v1';
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* leer */ }
CATS.forEach((c) => { if (S.cats[c.id]) { c.on = !!S.cats[c.id].on; c.per = +S.cats[c.id].per || 0; } });
function save() { try { S.cats = {}; CATS.forEach((c) => { S.cats[c.id] = { on: c.on, per: c.per }; }); localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* egal */ } }

const st = { data: null, net: null, describe: null, posts: [], cuts: 0, curve: null, best: null, sel: -1, loadSeq: 0 };
const opts = () => ({ tol: S.tol, merge: S.merge, minPer: S.minPer, bt: S.bt });

function status(msg, err) { const el = $('status'); el.textContent = msg || ''; el.className = 'status' + (err ? ' err' : ''); }

// ---------- Laden ----------
const when = (t) => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function loadingText(s) {
  let t = `Lade Kartendaten … ${s.elapsed} s`;
  if (s.active.length) t += `\nFrage ${s.active.join(', ')}`;
  if (s.errors.length) t += `\n${s.errors.map((e) => `${e.server}: ${e.reason}`).join('\n')}`;
  return t;
}
function showSource(meta) {
  const el = $('datasrc');
  if (!meta) { el.innerHTML = ''; return; }
  const what = meta.source === 'live' ? `Kartendaten live von ${esc(meta.server)}, ${when(meta.time)}` : `Kartendaten aus dem Zwischenspeicher vom ${when(meta.time)}`;
  el.innerHTML = `<span>${what}</span><button type="button" class="btn" id="reload">Neu laden</button>`;
  $('reload').onclick = () => { const c = S.center; setCenter(c.lat, c.lon, c.label, c.sub, { refresh: true }); };
}
function loadError(e, retry) {
  const head = e.offline ? 'Keine Internetverbindung, Kartendaten konnten nicht geladen werden.'
    : e.errors ? 'Kartendaten konnten nicht geladen werden. Alle Overpass-Server sind gerade ausgelastet oder nicht erreichbar.'
      : 'Kartendaten konnten nicht geladen werden.';
  const hint = e.offline ? 'Verbindung prüfen und erneut versuchen.' : 'Bitte in ein bis zwei Minuten erneut versuchen.';
  const details = e.errors ? `<ul class="errlist">${e.errors.map((x) => `<li>${esc(x.server)}: ${esc(x.reason)}</li>`).join('')}</ul>` : `<ul class="errlist"><li>${esc(e.message)}</li></ul>`;
  const html = `<b>${esc(head)}</b> ${esc(hint)}${e.offline ? '' : details}<button type="button" class="btn">Erneut versuchen</button>`;
  const el = $('status'); el.className = 'status err'; el.innerHTML = html;
  el.querySelector('button').onclick = retry;
  if (!st.data) { // ohne Karte bleibt die Meldung auch über der Karte stehen
    const L = $('loading'); L.classList.add('on', 'failed');
    L.innerHTML = `<div>${html}</div>`;
    L.querySelector('button').onclick = retry;
  }
}
let loadCtrl = null;
async function setCenter(lat, lon, label, sub, { refresh = false } = {}) {
  const seq = ++st.loadSeq;
  loadCtrl?.abort(); const ctrl = loadCtrl = new AbortController();
  const L = $('loading'); L.classList.remove('failed'); L.textContent = 'Lade Kartendaten …'; L.classList.add('on'); status('');
  try {
    const data = await loadArea(lat, lon, { signal: ctrl.signal, refresh, onStatus: (s) => { if (seq === st.loadSeq) L.textContent = loadingText(s); } });
    if (seq !== st.loadSeq) return;
    st.data = data; st.net = buildNetwork(data); st.describe = makeDescriber(data, st.net);
    S.center = { lat, lon, label, sub: sub || '' }; save();
    $('clabel').textContent = label; $('csub').textContent = sub || '';
    showSource(data.meta);
    if (data.meta.liveError) status(`Aktuelle Kartendaten konnten nicht geladen werden, ${data.meta.liveError.offline ? 'keine Internetverbindung' : 'alle Overpass-Server sind ausgelastet oder nicht erreichbar'}. Angezeigt wird der gespeicherte Stand vom ${when(data.meta.time)}.`, true);
    compute(true); fit();
    L.classList.remove('on');
  } catch (e) {
    if (e.name === 'AbortError' || seq !== st.loadSeq) return;
    L.classList.remove('on');
    loadError(e, () => setCenter(lat, lon, label, sub, { refresh }));
  }
}

// ---------- Berechnung ----------
function compute(full) {
  if (!st.net) return;
  if (full !== false || !st.curve) {
    const c = []; for (let r = 0; r <= 1000; r += 10) { const p = plan(st.net, r, opts()).posts; c.push({ r, total: total(p), posts: p.length }); }
    st.curve = c;
  }
  if (S.mode === 'p') {
    const c = st.curve; let best = c[0]; c.forEach((p) => { if (p.total <= S.avail) best = p; });
    st.best = { best, gaps: c.filter((p) => p.r < best.r && p.total > S.avail), next: c.find((p) => p.r > best.r) || null };
    S.r = best.r; rIn.value = S.r;
  }
  const res = plan(st.net, S.r, opts());
  st.posts = res.posts; st.cuts = res.cuts; st.sel = -1;
  st.posts.forEach((p) => { const ll = st.data.proj.toLL(p.x, p.y); p.lat = ll[0]; p.lon = ll[1]; p.desc = st.describe(p); });
  renderPanel(); renderChart(); hideInfo(); draw();
}

// ---------- Panel ----------
function buildCatTable() {
  const tb = $('cats'); tb.innerHTML = '';
  CATS.forEach((c) => {
    const tr = document.createElement('tr'); tr.id = 'cat-' + c.id; if (!c.on) tr.className = 'cat-off';
    tr.innerHTML = `<td><label><input type="checkbox" ${c.on ? 'checked' : ''}><span class="sw" style="color:var(--c-${c.id});background:var(--c-${c.id})"></span>${c.name}</label></td>`
      + `<td class="n" data-k="cnt">0</td><td class="n"><input type="number" min="0" max="20" step="1" value="${c.per}" aria-label="Kräfte je Posten für ${c.name}"></td>`;
    const cb = tr.querySelector('input[type=checkbox]'), nb = tr.querySelector('input[type=number]');
    cb.addEventListener('change', () => { c.on = cb.checked; tr.className = c.on ? '' : 'cat-off'; save(); compute(); });
    nb.addEventListener('input', () => { c.per = Math.max(0, parseInt(nb.value, 10) || 0); save(); compute(); });
    tb.appendChild(tr);
  });
}
function postTitle(p) { return p.desc ? p.desc.text : (p.names.join(' / ') || roadKind(p.lead)); }
function renderPanel() {
  const R = S.r;
  $('rv').textContent = fmt(R);
  $('umfang').textContent = 'Umfang ' + fmt(Math.round(2 * Math.PI * R)) + ' m';
  $('flaeche').textContent = 'Fläche ' + (Math.PI * R * R / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' km²';
  $('nposts').textContent = fmt(st.posts.length);
  $('ncross').textContent = fmt(st.cuts);
  $('npeople').textContent = fmt(total(st.posts));
  $('pcap').innerHTML = S.mode === 'p' ? 'Einsatzkräfte benötigt<br>von ' + fmt(S.avail) + ' verfügbar' : 'Einsatzkräfte<br>gesamt';
  renderReach();
  CATS.forEach((c) => { $('cat-' + c.id).querySelector('[data-k=cnt]').textContent = c.on ? st.posts.filter((p) => p.cat === c).length : '–'; });
  const ul = $('posts'); ul.innerHTML = '';
  $('print').disabled = !st.posts.length;
  if (!st.posts.length) { ul.innerHTML = `<li class="empty" style="cursor:default">${st.net ? (R ? 'Keine Zugänge im gewählten Radius.' : 'Radius über den Regler einstellen.') : 'Kartendaten werden geladen.'}</li>`; return; }
  st.posts.forEach((p, i) => {
    const li = document.createElement('li'); li.tabIndex = 0;
    li.innerHTML = `<span class="pnum" style="background:var(--c-${p.cat.id})">${p.n}</span><span class="pname">${esc(p.desc.text)}<small>${esc(p.desc.kinds)}${p.desc.shift ? ', ' + esc(p.desc.shift) : ''}</small></span><span class="pp">${p.per} ${p.per === 1 ? 'Kraft' : 'Kräfte'}</span>`;
    li.addEventListener('click', () => select(i, true));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i, true); } });
    ul.appendChild(li);
  });
}
function renderReach() {
  const el = $('reach'); if (S.mode !== 'p' || !st.best) { el.classList.remove('on'); return; }
  const b = st.best; let t;
  if (b.best.r >= 1000) t = `Mit ${fmt(S.avail)} Kräften lässt sich der volle Radius von <strong>1.000 m</strong> absperren.`;
  else { t = `Mit ${fmt(S.avail)} Kräften reicht es bis <strong>${fmt(b.best.r)} m</strong>.`; if (b.next) t += ` Für ${fmt(b.next.r)} m wären ${fmt(b.next.total)} Kräfte nötig.`; }
  if (b.gaps.length) { const g = b.gaps[0]; t += ` Achtung: Bei manchen kleineren Radien, etwa ${fmt(g.r)} m, liegt der Bedarf mit ${fmt(g.total)} Kräften höher.`; }
  el.innerHTML = t; el.classList.add('on');
}
const CH = { w: 356, h: 130, pl: 30, pr: 8, pt: 8, pb: 20 };
function renderChart() {
  const c = st.curve, el = $('chart'); if (!c) return;
  let mx = 10; c.forEach((p) => { mx = Math.max(mx, p.total); }); if (S.mode === 'p') mx = Math.max(mx, S.avail);
  const step = mx <= 20 ? 5 : mx <= 50 ? 10 : mx <= 100 ? 20 : mx <= 250 ? 50 : 100; mx = Math.ceil(mx / step) * step;
  const iw = CH.w - CH.pl - CH.pr, ih = CH.h - CH.pt - CH.pb;
  const X = (r) => (CH.pl + iw * r / 1000).toFixed(1), Y = (v) => (CH.pt + ih * (1 - v / mx)).toFixed(1);
  let s = '';
  for (let v = 0; v <= mx; v += step) s += `<line x1="${CH.pl}" x2="${CH.w - CH.pr}" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--line)"/><text x="${CH.pl - 5}" y="${+Y(v) + 3}" text-anchor="end">${v}</text>`;
  [0, 250, 500, 750, 1000].forEach((r) => { s += `<text x="${X(r)}" y="${CH.h - 5}" text-anchor="${r === 0 ? 'start' : r === 1000 ? 'end' : 'middle'}">${r === 1000 ? '1.000 m' : r}</text>`; });
  let d = `M${X(0)} ${Y(c[0].total)}`; for (let i = 1; i < c.length; i++) d += ` H${X(c[i].r)} V${Y(c[i].total)}`;
  s += `<path d="${d} V${Y(0)} H${X(0)} Z" style="fill:var(--thw-soft);stroke:none"/><path d="${d}" style="fill:none;stroke:var(--thw);stroke-width:2;stroke-linejoin:round"/>`;
  if (S.mode === 'p') s += `<line x1="${CH.pl}" x2="${CH.w - CH.pr}" y1="${Y(S.avail)}" y2="${Y(S.avail)}" style="stroke:var(--c-main);stroke-width:1.5;stroke-dasharray:5 3"/>`;
  const cur = c[Math.round(S.r / 10)] || c[0];
  s += `<line x1="${X(S.r)}" x2="${X(S.r)}" y1="${CH.pt}" y2="${Y(0)}" style="stroke:var(--ink);stroke-width:1;stroke-dasharray:2 2"/><circle cx="${X(S.r)}" cy="${Y(cur.total)}" r="4" style="fill:var(--thw);stroke:var(--panel);stroke-width:2"/>`;
  el.innerHTML = s;
}
function select(i, center) {
  st.sel = i;
  const lis = $('posts').children; for (let k = 0; k < lis.length; k++) lis[k].classList.toggle('sel', k === i);
  if (i < 0) { hideInfo(); draw(); return; }
  const p = st.posts[i];
  if (lis[i] && !center) lis[i].scrollIntoView({ block: 'nearest' });
  const info = $('info');
  info.innerHTML = `<button class="x" aria-label="Schließen">×</button><b>Posten ${p.n}</b><br>${esc(p.desc.text)}<br><span style="color:var(--muted)">${esc(p.desc.kinds)}${p.desc.shift ? ', ' + esc(p.desc.shift) : ''}</span><br>Besetzung: ${p.per} ${p.per === 1 ? 'Kraft' : 'Kräfte'}<br>`
    + `<span style="font-variant-numeric:tabular-nums">${toGoogle(p.lat, p.lon)}<br>UTMREF ${toUTMREF(p.lat, p.lon)}</span><br><a href="${mapLink(p.lat, p.lon)}" target="_blank" rel="noopener">Auf karte.openstreetmap.de zeigen</a>`;
  info.querySelector('.x').addEventListener('click', () => select(-1));
  info.classList.add('on');
  if (center) { view.cx = p.x; view.cy = p.y; if (view.s < 1.2) view.s = 1.5; }
  draw();
}
function hideInfo() { $('info').classList.remove('on'); }

// ---------- Karte ----------
const cv = $('map'), ctx = cv.getContext('2d'), wrap = $('mapwrap');
const view = { cx: 0, cy: 0, s: 0.5 };
let dpr = 1, W = 0, H = 0, pal = paletteFromCSS();
function resize() { dpr = window.devicePixelRatio || 1; W = wrap.clientWidth; H = wrap.clientHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); draw(); }
// Rand für die Knopfleiste rechts (40 px + 12 px Abstand), beidseitig, damit der Mittelpunkt mittig bleibt
const FIT_PAD_X = 56, FIT_PAD_Y = 12;
function fit() { const R = Math.max(S.r, 150) * 1.1 + S.tol; view.cx = 0; view.cy = 0; view.s = Math.max(0.1, Math.min(W - 2 * FIT_PAD_X, H - 2 * FIT_PAD_Y)) / (2 * R); draw(); }
function draw() {
  if (!W) return;
  renderMap(ctx, W, H, dpr, view, st.data, { pal, R: S.r, tol: S.tol, posts: st.posts, sel: st.sel, labels: true });
  const target = 110 / view.s, steps = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000]; let m = steps[0]; steps.forEach((v) => { if (v <= target) m = v; });
  $('scale').querySelector('i').style.width = (m * view.s) + 'px'; $('scale').querySelector('span').textContent = m >= 1000 ? (m / 1000) + ' km' : m + ' m';
}
let rafD = 0; const reqDraw = () => { cancelAnimationFrame(rafD); rafD = requestAnimationFrame(draw); };
const pointers = {}; let moved = 0, pinchD = 0, placing = false;
cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pointers[e.pointerId] = { x: e.clientX, y: e.clientY }; moved = 0; if (!placing) cv.classList.add('drag'); if (Object.keys(pointers).length === 2) pinchD = pdist(); });
cv.addEventListener('pointermove', (e) => {
  if (!pointers[e.pointerId]) return;
  const prev = pointers[e.pointerId], n = Object.keys(pointers).length;
  if (n === 1) { const dx = e.clientX - prev.x, dy = e.clientY - prev.y; moved += Math.abs(dx) + Math.abs(dy); view.cx -= dx / view.s; view.cy -= dy / view.s; }
  pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
  if (n === 2) { const d = pdist(); if (pinchD) { const c = pmid(); zoomAt(c.x, c.y, d / pinchD); } pinchD = d; moved += 10; }
  reqDraw();
});
cv.addEventListener('pointerup', (e) => { const tapped = Object.keys(pointers).length === 1 && moved < 6; delete pointers[e.pointerId]; pinchD = 0; cv.classList.remove('drag'); if (tapped) tap(e); });
cv.addEventListener('pointercancel', (e) => { delete pointers[e.pointerId]; pinchD = 0; cv.classList.remove('drag'); });
function pdist() { const v = Object.values(pointers); return Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y); }
function pmid() { const v = Object.values(pointers), r = cv.getBoundingClientRect(); return { x: (v[0].x + v[1].x) / 2 - r.left, y: (v[0].y + v[1].y) / 2 - r.top }; }
function zoomAt(px, py, f) { const ns = Math.min(8, Math.max(0.1, view.s * f)); const wx = (px - W / 2) / view.s + view.cx, wy = (py - H / 2) / view.s + view.cy; view.s = ns; view.cx = wx - (px - W / 2) / view.s; view.cy = wy - (py - H / 2) / view.s; }
cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015)); reqDraw(); }, { passive: false });
async function tap(e) {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (placing) {
    setPlacing(false);
    if (!st.data) return;
    const wx = (x - W / 2) / view.s + view.cx, wy = (y - H / 2) / view.s + view.cy;
    const [lat, lon] = st.data.proj.toLL(wx, wy);
    const addr = await reverse(lat, lon);
    setCenter(lat, lon, 'Gesetzter Punkt', addr ? 'bei ' + addr : toGoogle(lat, lon));
    return;
  }
  let best = -1, bd = 22 * 22;
  st.posts.forEach((p, i) => { const dx = (p.x - view.cx) * view.s + W / 2 - x, dy = (p.y - view.cy) * view.s + H / 2 - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } });
  select(best, false);
}
function setPlacing(on) { placing = on; $('place').setAttribute('aria-pressed', String(on)); $('placebar').classList.toggle('on', on); cv.classList.toggle('place', on); }
$('place').onclick = () => setPlacing(!placing);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && placing) setPlacing(false); });
$('zin').onclick = () => { zoomAt(W / 2, H / 2, 1.5); draw(); };
$('zout').onclick = () => { zoomAt(W / 2, H / 2, 1 / 1.5); draw(); };
$('fit').onclick = fit;

// ---------- Suche ----------
let results = [];
$('searchform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('q').value.trim(); if (q.length < 3) return;
  const ul = $('sugg'); ul.innerHTML = '<li style="cursor:default">Suche …</li>'; ul.classList.add('on');
  try { results = await geocode(q, S.center); } catch { results = []; ul.innerHTML = '<li style="cursor:default">Suche fehlgeschlagen. Bitte erneut versuchen.</li>'; return; }
  ul.innerHTML = '';
  if (!results.length) { ul.innerHTML = '<li style="cursor:default">Keine Treffer.</li>'; return; }
  results.forEach((r) => {
    const li = document.createElement('li'); li.setAttribute('role', 'option'); li.tabIndex = 0;
    li.innerHTML = `${esc(r.label)}<small>${esc(r.sub)}</small>`;
    const go = () => { ul.classList.remove('on'); $('q').value = ''; setCenter(r.lat, r.lon, r.label, r.sub); };
    li.addEventListener('click', go); li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
    ul.appendChild(li);
  });
});

// ---------- Bedienelemente ----------
const rIn = $('r'); rIn.value = S.r; let raf = 0;
rIn.addEventListener('input', () => { if (S.mode !== 'r') return; S.r = +rIn.value; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => compute(false)); save(); });
rIn.addEventListener('change', autoFit);
function autoFit() { const need = (Math.max(S.r, 150) * 1.15 + S.tol) * 2; if (need * view.s > Math.min(W, H) * 1.05 || need * view.s < Math.min(W, H) * 0.5 || Math.hypot(view.cx, view.cy) * view.s > Math.min(W, H) / 3) fit(); }
function applyModeUI() { const p = S.mode === 'p'; $('m-r').setAttribute('aria-pressed', String(!p)); $('m-p').setAttribute('aria-pressed', String(p)); $('budget').classList.toggle('on', p); rIn.disabled = p; $('rlabel').textContent = p ? 'Erreichbarer Radius' : 'Sperrradius'; $('chart').style.cursor = p ? 'default' : 'pointer'; }
function setMode(m) { S.mode = m; applyModeUI(); save(); compute(false); autoFit(); }
$('m-r').onclick = () => setMode('r'); $('m-p').onclick = () => setMode('p');
const availEl = $('avail'); availEl.value = S.avail;
availEl.addEventListener('input', () => { const v = parseInt(availEl.value, 10); if (isNaN(v)) return; S.avail = Math.max(0, v); save(); compute(false); autoFit(); });
$('chart').addEventListener('click', (e) => { if (S.mode !== 'r') return; const b = e.currentTarget.getBoundingClientRect(), vx = (e.clientX - b.left) / b.width * CH.w; S.r = Math.round(Math.min(1000, Math.max(0, (vx - CH.pl) / (CH.w - CH.pl - CH.pr) * 1000)) / 10) * 10; rIn.value = S.r; save(); compute(false); autoFit(); });
function bindNum(id, key, min, max) { const el = $(id); el.value = S[key]; el.addEventListener('input', () => { const v = parseFloat(el.value); if (isNaN(v)) return; S[key] = Math.min(max, Math.max(min, v)); save(); compute(); }); }
bindNum('tol', 'tol', 0, 100); bindNum('merge', 'merge', 0, 50); bindNum('minper', 'minPer', 0, 10);
$('bt').checked = !!S.bt; $('bt').addEventListener('change', (e) => { S.bt = e.target.checked; save(); compute(); });
$('bthelp').addEventListener('click', (e) => { e.preventDefault(); const t = $('bttext'), on = !t.classList.contains('on'); t.classList.toggle('on', on); e.currentTarget.setAttribute('aria-expanded', String(on)); });
$('withmaps').checked = !!S.withMaps; $('withmaps').addEventListener('change', (e) => { S.withMaps = e.target.checked; save(); });
$('print').addEventListener('click', () => {
  if (!st.posts.length) return;
  openPrintWindow({ posts: st.posts, data: st.data, center: S.center, R: S.r, tol: S.tol, withMaps: S.withMaps });
});

const mq = window.matchMedia('(prefers-color-scheme: dark)');
const onScheme = () => { pal = paletteFromCSS(); buildCatTable(); renderPanel(); draw(); };
mq.addEventListener?.('change', onScheme);
window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(wrap);

buildCatTable(); applyModeUI(); resize(); renderPanel();
$('clabel').textContent = S.center.label; $('csub').textContent = S.center.sub || '';
setCenter(S.center.lat, S.center.lon, S.center.label, S.center.sub);
document.fonts?.ready.then(draw);
export { catColor };
