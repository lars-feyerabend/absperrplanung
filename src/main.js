import { CATS, buildNetwork, plan, total, seal, postAt, numberPosts, toPlanPosts, fromPlanPosts } from './plan.js';
import { createHistory, newId, serialize, parse, PLAN_LIMITS } from './planung.js';
import { newMark, project, hitMark, hitHandle, moveHandle, translate, insertVertex, MIN_PTS, fmtLen, measureLength } from './marks.js';
import { gridLines } from './grid.js';
import { renderMarkList, renderMarkEditor } from './ui/markierungen.js';
import { makeDescriber } from './describe.js';
import { renderMap, paletteFromCSS, DETAIL_MIN } from './render.js';
import { toGoogle, toUTMREF, parseCoords } from './coords.js';
import { openPrintWindow } from './print.js';
import { projection } from './osm.js';
import { mapStand } from './regionformat.js';
import { loadAreaFromRegions, cellsInBox, buildCell, mergeCells, R_WAYS } from './region.js';
import { initRegions, DE } from './regions-ui.js';
import { initOptions } from './ui/optionen.js';
import { showPhase, renderPostList, renderHints, fmt, esc, kraefte, TRASH } from './ui/seite.js';
import { initTools } from './ui/werkzeuge.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- Einstellungen ----------
// Gespeichert werden nur Einstellungen, nie ein Mittelpunkt: Kein Einsatzort bleibt auf dem Gerät (ADR-0006).
const S = { r: 300, merge: 5, tol: 25, minPer: 2, bt: false, mode: 'r', avail: 30, cats: {}, withMaps: false, coords: true, sealView: false, recentSymbols: [], grid: false, printGray: false };
const KEY = 'absperrplanung-v1';
try { const saved = JSON.parse(localStorage.getItem(KEY) || '{}'); delete saved.center; Object.assign(S, saved); } catch { /* leer */ }
CATS.forEach((c) => { if (S.cats[c.id]) { c.on = !!S.cats[c.id].on; c.per = +S.cats[c.id].per || 0; } });
let planDefaults = null;
function currentSettings() {
  const { tol, merge, minPer, bt } = S;
  return { tol, merge, minPer, bt, cats: CATS.map(({ id, on, per }) => ({ id, on, per })) };
}
function applySettings({ cats = [], ...values }) {
  Object.assign(S, values);
  for (const { id, on, per } of cats) {
    const category = CATS.find((c) => c.id === id);
    if (category) Object.assign(category, { on, per });
  }
}
function save() {
  const { cats, ...defaults } = planDefaults || currentSettings();
  try { localStorage.setItem(KEY, JSON.stringify({ ...S, ...defaults, cats: Object.fromEntries(cats.map(({ id, on, per }) => [id, { on, per }])) })); } catch { /* egal */ }
}
save(); // überschreibt einen älteren Eintrag, der noch einen Mittelpunkt enthielt

const API = window.absperr || null; // Schnittstelle der Electron-App (electron/preload.cjs)
let regionsUI = null;
let center = null; // { lat, lon, label, sub }, nur solange die App läuft
const st = { data: null, net: null, describe: null, preview: [], cuts: 0, curve: null, best: null, sel: -1, loadSeq: 0, loading: false, proj: projection(51.1657, 10.4515), ovRaw: [], ov: null, seal: null, msel: -1 };
const opts = () => ({ tol: S.tol, merge: S.merge, minPer: S.minPer, bt: S.bt });

// ---------- Modus und Planung (ADR-0007) ----------
// leer: kein Ort oder keine Daten · wahl: Ort steht · abschaetzen: Was-wäre-wenn mit Live-Vorschau · planen
let ui = 'leer', searching = false, folded = false;
// Die Planung selbst. basis hält die Einstellungen fest, mit denen die Posten berechnet wurden; weichen die
// aktuellen davon ab, meldet die Hinweiszeile das. edited wird gesetzt, sobald Posten von Hand geändert sind.
const pl = { radius: 300, posts: [], marks: [], basis: null, priorStand: null, planned: false, edited: false, dirty: false };
let fileName = null; // Name der geöffneten oder gespeicherten Datei, nur solange die App läuft
const settingsKey = () => JSON.stringify({ ...opts(), cats: CATS.map((c) => [c.id, c.on, c.per]), r: pl.radius });
const stale = () => !!pl.basis && pl.posts.length > 0 && pl.basis !== settingsKey();
const shown = () => (ui === 'planen' ? pl.posts : ui === 'abschaetzen' ? st.preview : []);
const shownR = () => (ui === 'planen' ? pl.radius : ui === 'abschaetzen' || ui === 'wahl' ? S.r : 0);

function setPhase(next, preparedSeal) {
  ui = next; st.sel = -1; hideInfo(); if (ui !== 'planen') setTool('select');
  if (ui === 'planen') Object.assign(st, preparedSeal || planSeal(st.net, pl.posts, pl.radius, S.tol, S.bt));
  renderSide(); draw();
}
/** Lücken-Prüfung der Planung (seal in plan.js) samt Strecken für das Overlay „Gesperrter Bereich“. */
function checkSeal() {
  Object.assign(st, planSeal(ui === 'planen' ? st.net : null, pl.posts, pl.radius, S.tol, S.bt));
}
// Die Warnzeile bietet dazu „Neu berechnen“ und „Posten behalten und prüfen“ an (planHints).
const STAND_WARNING = 'Die Planung wurde mit einem anderen Kartenstand berechnet.';
// Auf Papier lässt sich nicht neu berechnen; dort steht nur, was für die Planung gilt.
const STAND_WARNING_PAPER = 'Die Planung beruht auf einem anderen Kartenstand und wurde nicht neu berechnet.';
function planSeal(net, posts, radius, tol, bt, issue = st.mapIssue, priorStand = pl.priorStand) {
  const result = net ? (issue ? { unchecked: true, reason: issue } : seal(net, posts, radius, tol, { bt })) : null;
  if (result && priorStand) {
    result.unchecked = true;
    result.paperReason = [STAND_WARNING_PAPER, result.reason].filter(Boolean).join(' ');
    result.reason = [STAND_WARNING, result.reason].filter(Boolean).join(' ');
  }
  // Bei einer Lücke erreicht die Flutung von innen die halbe Karte. Blau bleibt auf die Linie begrenzt.
  const line = posts.reduce((d, p) => Math.max(d, Math.hypot(p.x, p.y)), radius + tol) + 20;
  return { seal: result, sealGeo: result && !result.unchecked ? { inside: segCoords(net, result.inside, line), leak: segCoords(net, result.leak, Infinity) } : null };
}
function segCoords(n, set, maxD) {
  const out = [];
  for (const k of set) { const a = n.sa[k], b = n.sb[k]; if (n.d[a] > maxD && n.d[b] > maxD) continue; out.push(n.vx[a], n.vy[a], n.vx[b], n.vy[b]); }
  return out;
}
function decorate(posts, origin, { data, describe } = st) {
  posts.forEach((p) => {
    const ll = data.proj.toLL(p.x, p.y); p.lat = ll[0]; p.lon = ll[1];
    p.desc = p.members.length ? describe(p) : freeDesc(p, data);
    if (p.lost) p.desc = { ...p.desc, kinds: p.desc.kinds + ', passt nicht mehr zu den Kartendaten' };
    if (origin) p.origin = origin;
    if (!p.id) p.id = newId('p');
  });
  return posts;
}
// Ein freier Posten sperrt keinen Weg; beschrieben wird er über die nächste Hausnummer oder seine Koordinate.
function freeDesc(p, data) {
  let best = null, bd = 80;
  for (const a of data.addr) { const d = Math.hypot(a.x - p.x, a.y - p.y); if (d < bd && a.street) { bd = d; best = a; } }
  return { text: best ? `Bei ${best.street} ${best.hn}` : `Freier Punkt, UTMREF ${toUTMREF(p.lat, p.lon, 4)}`, kinds: 'freier Posten, sperrt keinen Weg', shift: '' };
}
function resetPlan() { Object.assign(pl, { posts: [], marks: [], basis: null, priorStand: null, planned: false, edited: false }); setDirty(false); }

function status(msg, err) { const el = $('status'); el.textContent = msg || ''; el.className = 'status' + (err ? ' err' : ''); }

// ---------- Laden aus den Regionspaketen ----------
// Der Kartenstand steht als gewöhnliches Datum mit Uhrzeit in Ortszeit. Die Datum-Zeit-Gruppe des THW
// (TThhmmMMMJJ) bleibt einsatzbezogenen Zeitangaben vorbehalten (Maintainer, 08.12.2026).
const STAND_TIME = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
const dateOf = (t) => {
  const time = t ? Date.parse(t) : NaN;
  return Number.isFinite(time) ? new Date(time).toLocaleString('de-DE', STAND_TIME) : 'unbekannt';
};
function showSource(text) { $('datasrc').textContent = text ? 'Kartendaten: ' + text : 'Noch keine Kartendaten'; }
const standLabel = (name, timestamp) => `${name}, Stand ${dateOf(timestamp)}`;
function regionNames(regions) {
  return regions.map((r) => standLabel(r.name, r.timestamp)).join('; ');
}
// Den Vergleich liest die planende Person am Rechner (Maintainer, 08.12.2026). Sequenz und SHA-256 bleiben in der
// Datei; ein über die SHA-256-Summe erkannter Stand stammt aus einem übernommenen Auszug ohne Replikationsangaben.
const ownExtract = (stand) => (stand?.sha256 ? ' (eigener Auszug)' : '');
function priorStandText({ map, daten = [] }) {
  // Namen und Zeitpunkte stehen in „daten“ in derselben Reihenfolge wie die Kartenstände in „map“.
  const named = daten.length === map.length;
  return map.map((stand, i) => standLabel((named && daten[i].region) || stand.id,
    stand.timestamp || (named ? daten[i].stand : null)) + ownExtract(stand)).join('; ');
}
function currentStandText(regions) {
  return regions.map((r) => standLabel(r.name, r.timestamp) + ownExtract(mapStand(r))).join('; ');
}
function standComparison(prior, regions) {
  return [`Gespeichert: ${priorStandText(prior)}`, `Vorhanden: ${currentStandText(regions)}`];
}
function nearestAddress(data, max = 60) {
  let best = null, bd = max;
  for (const a of data.addr) { const d = Math.hypot(a.x, a.y); if (d < bd && a.street) { bd = d; best = a; } }
  return best ? `${best.street} ${best.hn}` : '';
}
function coverageError(missing) {
  const el = $('status'); el.className = 'status err';
  if (missing?.parent && missing.parent !== 'Europe') missing = { ...missing, name: `${missing.name} (${DE[missing.parent] || missing.parent})` };
  el.innerHTML = '<b>Hier rechnet die App nicht.</b> Der Umkreis um diesen Punkt reicht über die geladenen Regionen hinaus; am Rand würden Wege und damit Posten fehlen. '
    + (missing ? `Es fehlt die Region „${esc(missing.name)}“.` : 'Bitte die angrenzende Region laden.')
    + `<button type="button" class="btn">${missing ? `Region „${esc(missing.name)}“ laden` : 'Regionen öffnen'}</button>`;
  el.querySelector('button').onclick = () => regionsUI.open({ select: missing?.id });
}
/** Ein neuer Ort beginnt eine neue Planung; vorhandene Posten oder Markierungen gehen nur nach Rückfrage verloren. */
function newCenter(lat, lon, label, sub, o) {
  if (savingPlan) { flash('Die Planung wird gerade gespeichert.'); return; }
  if (pl.dirty && (pl.posts.length || pl.marks.length) && !confirm('Die Planung hat ungespeicherte Änderungen. Ein neuer Ort beginnt eine neue Planung, und die Änderungen gehen dabei verloren. Fortfahren?')) return;
  documentVersion++;
  if (planDefaults) { applySettings(planDefaults); planDefaults = null; options.sync(); rIn.value = S.r; }
  resetPlan(); hist.clear(); searching = false; $('q').blur(); finishCandidate(); fileName = null; API?.newPlan(); updateTitle();
  setCenter(lat, lon, label, sub, o);
}
async function loadCenterArea(lat, lon, refs) {
  const { outside, missing, unavailable, issue, packs, regions } = await API.area(lat, lon, refs);
  if (outside || unavailable) return { outside, missing, unavailable };
  const mapRefs = regions.map(({ id, generation }) => ({ id, generation }));
  const data = await loadAreaFromRegions(lat, lon, packs.map((p) => async (k) => p.texts[k] || null), { regions: regionNames(regions) });
  const net = buildNetwork(data);
  const ovRaw = await readOverview(mapRefs);
  return { data, net, describe: makeDescriber(data, net), mapRefs, mapIssue: issue, mapRegions: regions, ovRaw,
    details: cellContext(mapRefs, data.proj) };
}
/** Setzt den Mittelpunkt und lädt die Kartendaten darum aus den Regionspaketen. */
async function setCenter(lat, lon, label, sub, { reverse = false } = {}) {
  const seq = ++st.loadSeq;
  center = { lat, lon, label, sub: sub || '' };
  st.proj = projection(lat, lon); st.ovRaw = latestOverview; projectOverview();
  Object.assign(st, { data: null, net: null, mapRefs: null, mapIssue: '', details: null, describe: null,
    preview: [], cuts: 0, curve: null, best: null, sel: -1, loading: true, seal: null });
  $('clabel').textContent = label; $('csub').textContent = sub || ''; status(''); setPlacing(false);
  showSource(regionNames(regionsUI.regions()));
  setPhase('leer'); fit();
  const L = $('loading'); L.className = 'loading on'; L.textContent = 'Lade Kartendaten …';
  try {
    const area = await loadCenterArea(lat, lon);
    if (seq !== st.loadSeq) return;
    if (area.outside || area.mapIssue) {
      L.className = 'loading'; st.loading = false;
      if (area.outside) coverageError(area.missing);
      else status('Dichtheit nicht prüfbar. ' + area.mapIssue, true);
      renderSide(); draw(); return;
    }
    Object.assign(st, area, { loading: false, proj: area.data.proj });
    projectOverview();
    if (reverse) { const a = nearestAddress(area.data); center.sub = a ? `bei ${a}` : toGoogle(lat, lon); $('csub').textContent = center.sub; }
    showSource(regionNames(area.mapRegions));
    setPhase(pl.planned ? 'planen' : 'wahl'); fit();
    L.className = 'loading';
  } catch (e) {
    if (seq !== st.loadSeq) return;
    st.loading = false; L.className = 'loading'; status('Die Kartendaten ließen sich nicht lesen: ' + String(e.message || e), true); renderSide();
  }
}

// ---------- Übersichtsebene (ADR-0006) ----------
// Koordinaten liegen als Breite/Länge vor und werden bei jedem neuen Mittelpunkt in dessen Meter umgerechnet.
function decode(enc) { const out = new Float64Array(enc.length); let a = 0, o = 0; for (let i = 0; i < enc.length; i += 2) { a += enc[i]; o += enc[i + 1]; out[i] = a / 1e7; out[i + 1] = o / 1e7; } return out; }
let latestOverview = [];
async function readOverview(refs) {
  const list = await API.overview(refs);
  return list.map(({ ov, outline }) => ({
    roads: ov.roads.map(([hw, e]) => ({ hw, ll: decode(e) })),
    water: ov.water.map(([k, e]) => ({ k, ll: decode(e) })),
    places: ov.places.map(([name, kind, a, o]) => ({ name, kind, lat: a / 1e7, lon: o / 1e7 })),
    outlines: outline.map((ring) => { const ll = new Float64Array(ring.length * 2); ring.forEach(([lon, lat], i) => { ll[i * 2] = lat; ll[i * 2 + 1] = lon; }); return { ll }; }),
  }));
}
function projectOverview() {
  if (!st.ovRaw.length) { st.ov = null; return; }
  const P = st.proj, pr = (ll) => { const p = new Float64Array(ll.length); for (let i = 0; i < ll.length; i += 2) { const v = P.toXY(ll[i], ll[i + 1]); p[i] = v.x; p[i + 1] = v.y; } return p; };
  const ov = { roads: [], water: [], places: [], outlines: [] };
  for (const r of st.ovRaw) {
    r.roads.forEach((x) => ov.roads.push({ hw: x.hw, p: pr(x.ll) }));
    r.water.forEach((x) => ov.water.push({ k: x.k, p: pr(x.ll) }));
    r.places.forEach((x) => { const v = P.toXY(x.lat, x.lon); ov.places.push({ name: x.name, kind: x.kind, x: v.x, y: v.y }); });
    r.outlines.forEach((x) => ov.outlines.push({ p: pr(x.ll) }));
  }
  const rank = { city: 0, town: 1, suburb: 2, village: 3 };
  ov.places.sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9));
  st.ov = ov;
}
function overviewCenter() {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const r of st.ovRaw) for (const o of r.outlines) for (let i = 0; i < o.ll.length; i += 2) { a = Math.min(a, o.ll[i]); c = Math.max(c, o.ll[i]); b = Math.min(b, o.ll[i + 1]); d = Math.max(d, o.ll[i + 1]); }
  return Number.isFinite(a) ? { lat: (a + c) / 2, lon: (b + d) / 2 } : { lat: 51.1657, lon: 10.4515 };
}

// ---------- Abschätzen: Berechnung mit Live-Vorschau ----------
function compute(full) {
  if (!st.net || st.mapIssue || ui !== 'abschaetzen') return;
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
  st.preview = decorate(res.posts); st.cuts = res.cuts; st.sel = -1;
  st.previewReason = S.r > 0 ? seal(st.net, st.preview, S.r, S.tol, { bt: S.bt }).reason : '';
  renderSide(); renderChart(); hideInfo(); draw();
}
function renderEstimate() {
  const R = S.r, posts = st.preview;
  $('rv').textContent = fmt(R);
  $('umfang').textContent = 'Umfang ' + fmt(Math.round(2 * Math.PI * R)) + ' m';
  $('flaeche').textContent = 'Fläche ' + (Math.PI * R * R / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' km²';
  $('nposts').textContent = fmt(posts.length);
  $('ncross').textContent = fmt(st.cuts);
  $('npeople').textContent = fmt(total(posts));
  $('pcap').innerHTML = S.mode === 'p' ? 'Einsatzkräfte benötigt<br>von ' + fmt(S.avail) + ' verfügbar' : 'Einsatzkräfte<br>gesamt';
  $('take').disabled = !st.net || S.r < 10; // ohne Radius gibt es nichts zu planen
  renderReach();
}
function renderReach() {
  const el = $('reach');
  if (st.previewReason) { el.textContent = `Dichtheit nicht prüfbar. ${st.previewReason}`; el.classList.add('on'); return; }
  if (S.mode !== 'p' || !st.best) { el.classList.remove('on'); return; }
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

// ---------- Planen ----------
function recalc() {
  if (!st.net || st.mapIssue) return;
  if (pl.edited && !confirm('„Neu berechnen“ ersetzt alle Posten, auch die von Hand gesetzten oder verschobenen. Die Markierungen bleiben. Fortfahren?')) return;
  record();
  pl.posts = decorate(plan(st.net, pl.radius, opts()).posts, 'berechnet');
  pl.basis = settingsKey(); pl.priorStand = null; pl.edited = false; st.sel = -1; hideInfo();
  checkSeal(); renderSide(); draw();
}
// Behält alle Posten und bindet die Planung an den vorhandenen Kartenstand. Danach gilt das Ergebnis der
// Dichtheitsprüfung auf diesem Stand; „Neu berechnen“ ersetzt dagegen alle Posten (Maintainer, 08.12.2026).
function keepPosts() {
  if (!st.net || st.mapIssue || !pl.priorStand) return;
  record();
  pl.priorStand = null;
  checkSeal(); renderSide(); draw();
  flash('Die Posten bleiben. Die Planung gilt jetzt für den vorhandenen Kartenstand.');
}
function planHints() {
  const h = [], sl = st.seal;
  if (!pl.posts.length) h.push({ text: 'Noch keine Posten. Die Berechnung setzt sie nach den Einstellungen.' });
  if (stale()) h.push({ text: 'Die Posten passen nicht mehr zu den Einstellungen.', warn: true, action: { label: 'Neu berechnen', fn: recalc } });
  if (sl?.unchecked) {
    const blocked = !!st.mapIssue;
    h.push({ text: `Dichtheit nicht prüfbar. ${sl.reason}`, warn: true, actions: pl.priorStand ? [
      { label: 'Neu berechnen', fn: recalc, disabled: blocked },
      { label: 'Posten behalten und prüfen', fn: keepPosts, disabled: blocked }] : null });
  }
  if (pl.priorStand) for (const text of standComparison(pl.priorStand, st.mapRegions)) h.push({ text });
  if (sl?.open && pl.posts.length) h.push({ text: `${fmt(sl.open)} ${sl.open === 1 ? 'Zugang ist' : 'Zugänge sind'} nicht gesperrt.`, warn: true, action: { label: 'Zeigen', fn: showEntrance } });
  return h;
}

// ---------- Seitenbereich ----------
function renderSide() {
  showPhase(ui, { hasRegions: !!regionsUI?.regions().length, hasCenter: !!center, searching, planned: pl.planned, folded, canPrint: ui === 'planen' && pl.posts.length > 0, radiusLocked: ui === 'abschaetzen' && S.mode === 'p' });
  $('plantools').hidden = ui !== 'planen';
  $('leernote').textContent = st.loading ? 'Lade Kartendaten …' : '';
  if (document.activeElement !== $('ortr')) $('ortr').value = ui === 'planen' ? pl.radius : S.r;
  if (ui === 'abschaetzen') renderEstimate();
  if (ui === 'planen') {
    { const t = pl.posts.length ? 'Neu berechnen' : 'Posten berechnen'; $('recalc').title = t; $('recalc').setAttribute('aria-label', t); }
    $('recalc').disabled = $('reestimate').disabled = !!st.mapIssue;
    $('undo').disabled = !hist.canUndo; $('redo').disabled = !hist.canRedo;
    renderHints($('hintline'), planHints());
    renderPostList($('posts'), pl.posts, st.sel, (i) => select(i, true), '', deletePost); // ohne Posten sagt es die Hinweiszeile
    renderMarkList($('marks'), pl.marks, st.msel, (i) => selectMark(i, true), deleteMark);
    renderMarkEditor($('markedit'), pl.marks[st.msel], { onChange: markChange, onDelete: () => deleteMark(st.msel), onSymbol: () => openSymbols(st.msel) });
  }
  options.counts(shown());
  renderStatus();
}
/** Statuszeile links: Posten, Kräfte und Lücken der Planung, im Abschätzen die Vorschau. */
function renderStatus() {
  const el = $('sum'), posts = shown();
  if (ui === 'abschaetzen') { el.textContent = `Vorschau: ${fmt(posts.length)} Posten, ${kraefte(total(posts))}`; return; }
  if (ui !== 'planen' || !posts.length) { el.textContent = ui === 'planen' ? 'Noch keine Posten' : ''; return; }
  const sl = st.seal;
  const gap = !sl ? '' : sl.unchecked ? ', <span class="warn">Dichtheit nicht prüfbar</span>' : sl.open ? `, <span class="warn">${fmt(sl.open)} ${sl.open === 1 ? 'Zugang' : 'Zugänge'} offen</span>` : ', alle Zugänge gesperrt';
  el.innerHTML = `${fmt(posts.length)} Posten, ${kraefte(total(posts))}${gap}`;
}
function select(i, focus) {
  if (i >= 0 && st.msel >= 0) { st.msel = -1; renderSide(); }
  st.sel = i;
  const lis = $('posts').children; for (let k = 0; k < lis.length; k++) lis[k].classList.toggle('sel', k === i);
  if (i < 0) { hideInfo(); draw(); return; }
  const p = shown()[i];
  if (lis[i] && !focus) lis[i].scrollIntoView({ block: 'nearest' });
  const info = $('info');
  const origin = p.origin === 'hand' ? 'von Hand' : p.origin ? 'berechnet' : '';
  const utm = toUTMREF(p.lat, p.lon), dec = toGoogle(p.lat, p.lon);
  // Kopf: Nummer und Herkunft; Kräfte nur in der Planung und dort direkt änderbar (Maintainer)
  info.innerHTML = `<div class="ihead"><span class="pnum${p.cat ? '' : ' free'}" aria-label="Posten ${p.n}">${p.n}</span>${origin ? `<span class="ibadge">${origin}</span>` : ''}<span class="grow"></span>`
    + (ui === 'planen' ? `<button class="iconbtn del" data-a="del" type="button" aria-label="Posten löschen" title="Löschen (Entf)">${TRASH}</button>` : '')
    + `<button class="iconbtn" data-a="x" type="button" aria-label="Schließen" title="Schließen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`
    + `<div class="ibody"><div class="ititle">${esc(p.desc.text)}</div><div class="imeta">${esc([p.desc.kinds, p.desc.shift].filter(Boolean).join(', '))}</div></div>`
    + (ui === 'planen' ? `<div class="iper"><span>Einsatzkräfte</span><span class="stepper"><button type="button" data-a="minus" aria-label="Eine Kraft weniger"${p.per <= 1 ? ' disabled' : ''}>−</button><output aria-live="polite">${p.per}</output><button type="button" data-a="plus" aria-label="Eine Kraft mehr"${p.per >= PLAN_LIMITS.peoplePerPost ? ' disabled' : ''}>+</button></span></div>` : '')
    + `<div class="icoords"><button class="copy" type="button" data-copy="${utm}" title="UTMREF kopieren"><span class="v">${utm}</span>${COPY}</button>`
    + `<button class="copy sec" type="button" data-copy="${dec}" title="Dezimalgrad kopieren"><span class="v">${dec}</span>${COPY}</button></div>`;
  info.querySelector('[data-a=x]').addEventListener('click', () => select(-1));
  info.querySelector('[data-a=del]')?.addEventListener('click', () => deletePost(st.sel));
  info.querySelector('[data-a=minus]')?.addEventListener('click', () => setPer(st.sel, -1));
  info.querySelector('[data-a=plus]')?.addEventListener('click', () => setPer(st.sel, 1));
  info.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => { copyText(b.dataset.copy); b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200); }));
  info.classList.add('on');
  if (focus) { if (view.s < 1.2) view.s = 1.5; view.cx = p.x + (W / 2 - visArea().cx) / view.s; view.cy = p.y; }
  draw();
}
function hideInfo() { $('info').classList.remove('on'); }

// ---------- Karte ----------
const cv = $('map'), ctx = cv.getContext('2d'), wrap = $('mapwrap');
const view = { cx: 0, cy: 0, s: 0.5 };

// ---------- Kartendetails nach Ausschnitt (ADR-0007) ----------
// Ab dem Detailmaßstab lädt die Karte die Zellen des sichtbaren Ausschnitts nach, damit Markierungen auch weit
// außerhalb der Absperrung auf einer echten Karte liegen. Zellen bleiben in einem kleinen Zwischenspeicher: als Text
// und, für die Projektion des aktuellen Mittelpunkts, fertig aufbereitet. So liest das
// Verschieben und Zoomen jede Zelle nur einmal; vorher kostete jeder neue Satz von Zellen bis zu 0,1 s. Aufbereitet
// braucht eine dicht bebaute Zelle etwa 7 MB; 16 Zellen sind so viel, wie der Ausschnitt vorher allein belegte.
const VIEW_CELLS_MAX = 16, CELL_CACHE_MAX = 40, CELL_BUILT_MAX = 16;
const viewDetail = { key: '', data: null, context: null, timer: 0, busy: false };
function cellContext(refs, proj) {
  return { refs, proj, texts: new Map(), built: new Map() };
}
/** Die Zellen gehören zum Kartenstand und zur Projektion der jeweiligen Planung. */
async function cellsData(keys, { refs, proj, texts, built }) {
  const missing = keys.filter((k) => !texts.has(k));
  const batch = new Map(keys.map((k) => [k, texts.get(k)]));
  if (missing.length) {
    const { packs, issue } = await API.cells(missing, refs);
    if (issue) return { issue };
    for (const k of missing) batch.set(k, packs.map((p) => p.texts[k]).filter(Boolean).join('\n'));
  }
  const cells = keys.map((k) => {
    const text = batch.get(k);
    const cell = built.has(k) ? built.get(k) : text ? buildCell(proj.lat0, proj.lon0, text) : null;
    texts.delete(k); texts.set(k, text);
    built.delete(k); built.set(k, cell);
    return cell;
  });
  // Erst nach dem Aufbereiten kürzen, damit ein großer Druckausschnitt vollständig bleibt.
  while (texts.size > Math.max(CELL_CACHE_MAX, keys.length)) texts.delete(texts.keys().next().value);
  while (built.size > Math.max(CELL_BUILT_MAX, keys.length)) built.delete(built.keys().next().value);
  return { data: mergeCells(proj.lat0, proj.lon0, cells) };
}
function scheduleViewDetail() { clearTimeout(viewDetail.timer); viewDetail.timer = setTimeout(loadViewDetail, 180); }
async function loadViewDetail() {
  const context = st.details;
  if (!context || !W || view.s < DETAIL_MIN) return;
  if (viewDetail.busy) { viewDetail.again = true; return; } // nach dem laufenden Laden noch einmal
  const [la1, lo1] = st.proj.toLL(view.cx - W / 2 / view.s, view.cy - H / 2 / view.s);
  const [la2, lo2] = st.proj.toLL(view.cx + W / 2 / view.s, view.cy + H / 2 / view.s);
  const keys = cellsInBox(la1, lo1, la2, lo2, VIEW_CELLS_MAX);
  if (!keys) return;
  const key = keys.join(' ');
  if (context === viewDetail.context && key === viewDetail.key) return;
  viewDetail.busy = true;
  try {
    const { data, issue } = await cellsData(keys, context);
    if (context !== st.details) return;
    Object.assign(viewDetail, { key, data, context });
    if (issue) status('Kartendetails nicht vollständig. ' + issue, true);
    draw();
  } catch (e) {
    if (context === st.details) status('Die Kartendetails ließen sich nicht lesen: ' + e.message, true);
  } finally { viewDetail.busy = false; if (viewDetail.again) { viewDetail.again = false; scheduleViewDetail(); } }
}
let dpr = 1, W = 0, H = 0, pal = paletteFromCSS();
function resize() { dpr = window.devicePixelRatio || 1; W = wrap.clientWidth; H = wrap.clientHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); draw(); }
// Sichtbarer Teil der Karte: links die Knopfleiste, rechts der Seitenbereich, solange er offen ist.
// Zentriert wird auf diesen Teil, damit der Umkreis nicht unter dem Seitenbereich liegt.
const FIT_PAD_Y = 12;
// Werkzeugleiste links und Ansichtsknöpfe rechts belegen je etwa 60 px; die Seitenleiste liegt neben der Karte
const TOOLBAR_W = 60;
function visArea() { const x0 = TOOLBAR_W, x1 = W - TOOLBAR_W; return { x0, x1, cx: (x0 + x1) / 2, w: Math.max(120, x1 - x0) }; }
function fit() {
  const a = visArea();
  if (center) { const R = Math.max(shownR() || 300, 150) * 1.1 + S.tol; view.s = Math.max(0.1, Math.min(a.w, H - 2 * FIT_PAD_Y)) / (2 * R); view.cx = (W / 2 - a.cx) / view.s; view.cy = 0; }
  else if (st.ov?.outlines.length && W) { // ohne Mittelpunkt: alle geladenen Regionen
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const o of st.ov.outlines) for (let i = 0; i < o.p.length; i += 2) { x1 = Math.min(x1, o.p[i]); x2 = Math.max(x2, o.p[i]); y1 = Math.min(y1, o.p[i + 1]); y2 = Math.max(y2, o.p[i + 1]); }
    view.s = Math.max(0.002, Math.min(a.w / (x2 - x1), (H - 2 * FIT_PAD_Y) / (y2 - y1)));
    view.cx = (x1 + x2) / 2 + (W / 2 - a.cx) / view.s; view.cy = (y1 + y2) / 2;
  }
  draw();
}
function draw() {
  if (!W) return;
  // Grundkarte aus dem geladenen Ausschnitt, sonst aus den Daten um den Mittelpunkt (ADR-0007)
  const base = viewDetail.data && viewDetail.context === st.details ? viewDetail.data : st.data;
  renderMap(ctx, W, H, dpr, view, base, { pal, R: shownR(), tol: S.tol, posts: shown(), sel: st.sel, labels: true, overview: st.ov, center: !!center,
    sealGeo: ui === 'planen' && S.sealView ? st.sealGeo : null, entrances: ui === 'planen' && pl.posts.length ? st.seal?.entrances : null,
    marks: pl.marks.length ? projMarks() : null, msel: ui === 'planen' ? st.msel : -1, draft, symbolImage,
    grid: S.grid ? gridLines(st.proj, [view.cx - W / 2 / view.s, view.cy - H / 2 / view.s, view.cx + W / 2 / view.s, view.cy + H / 2 / view.s], view.s) : null,
    gridLeft: TOOLBAR_W, gridTop: 0, measure: ui === 'planen' ? measure : null });
  if (ghostAt && ui === 'planen' && tool === 'post' && st.net) drawGhost();
  scheduleViewDetail();
  const target = 110 / view.s, steps = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000]; let m = steps[0]; steps.forEach((v) => { if (v <= target) m = v; });
  $('scale').querySelector('i').style.width = (m * view.s) + 'px'; $('scale').querySelector('span').textContent = m >= 1000 ? (m / 1000) + ' km' : m + ' m';
}
let rafD = 0; const reqDraw = () => { cancelAnimationFrame(rafD); rafD = requestAnimationFrame(draw); };
// Werkzeug „Posten setzen“: gestrichelter Posten dort, wo er mit dem Einrasten am Weg landen würde (Maintainer)
let ghostAt = null;
function drawGhost() {
  const g = postAt(st.net, ghostAt[0], ghostAt[1], { minPer: S.minPer, R: pl.radius });
  const sx = (v) => (v - view.cx) * view.s + W / 2, sy = (v) => (v - view.cy) * view.s + H / 2;
  const x = sx(g.x), y = sy(g.y), cx = sx(ghostAt[0]), cy = sy(ghostAt[1]), col = g.cat ? pal.post : '#8A909C';
  ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (Math.hypot(x - cx, y - cy) > 6) { ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke(); }
  if (g.members.length > 1) { ctx.fillStyle = col; ctx.globalAlpha = 0.6; g.members.forEach((m) => { ctx.beginPath(); ctx.arc(sx(m.x), sy(m.y), 3, 0, Math.PI * 2); ctx.fill(); }); ctx.globalAlpha = 1; }
  ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.fillStyle = col; ctx.globalAlpha = 0.22; ctx.fill(); ctx.globalAlpha = 1;
  ctx.setLineDash([4, 3]); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
  ctx.restore();
}
const pointers = {}; let moved = 0, pinchD = 0, placing = false, drag = null, draft = null, measure = null;
const projMarks = () => pl.marks.map((m) => project(m, st.proj));
const localXY = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const toWorld = (x, y) => [(x - W / 2) / view.s + view.cx, (y - H / 2) / view.s + view.cy];
/** Index des angezeigten Postens unter der Bildschirmstelle x, y (bis 22 px) oder −1. */
function hitPost(x, y) {
  let best = -1, bd = 22 * 22;
  shown().forEach((p, i) => { const dx = (p.x - view.cx) * view.s + W / 2 - x, dy = (p.y - view.cy) * view.s + H / 2 - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } });
  return best;
}
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId); pointers[e.pointerId] = { x: e.clientX, y: e.clientY }; moved = 0; drag = null;
  if (Object.keys(pointers).length === 2) { pinchD = pdist(); return; }
  // In der Planung zieht das Auswahlwerkzeug einen Posten, einen Anfasser oder eine Markierung statt der Karte
  if (ui === 'planen' && tool === 'select' && !placing) {
    const [x, y] = localXY(e), [wx, wy] = toWorld(x, y), tol = 8 / view.s, i = hitPost(x, y);
    if (i >= 0) { const p = pl.posts[i]; drag = { kind: 'post', p, snap: snapshot(), ox: p.x, oy: p.y }; return; }
    const PM = projMarks();
    const hi = st.msel >= 0 ? hitHandle(PM[st.msel], wx, wy, tol * 1.3) : -1;
    if (hi >= 0) { drag = { kind: 'handle', m: pl.marks[st.msel], hi, snap: snapshot(), orig: JSON.stringify(pl.marks[st.msel]) }; return; }
    const mi = hitMark(PM, wx, wy, tol);
    if (mi >= 0) { drag = { kind: 'mark', m: pl.marks[mi], mi, P0: PM[mi].P, w0: [wx, wy], snap: snapshot(), orig: JSON.stringify(pl.marks[mi]) }; return; }
  }
  // Im Abschätzen sind die Posten eine Vorschau; wer einen ziehen will, bekommt den Hinweis statt einer verschobenen Karte
  if (ui === 'abschaetzen' && !placing && hitPost(...localXY(e)) >= 0) flash('Zum Verschieben erst „Radius übernehmen“.');
  if (!placing) cv.classList.add('drag');
});
cv.addEventListener('pointermove', (e) => {
  if (!pointers[e.pointerId]) return;
  const prev = pointers[e.pointerId], n = Object.keys(pointers).length, dx = e.clientX - prev.x, dy = e.clientY - prev.y;
  pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
  if (drag && n === 1) {
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved >= 6) {
      const [wx, wy] = toWorld(...localXY(e));
      if (drag.kind === 'post') { drag.p.x = wx; drag.p.y = wy; }
      else if (drag.kind === 'handle') moveHandle(drag.m, project(drag.m, st.proj), drag.hi, wx, wy, st.proj);
      else { translate(drag.m, drag.P0, wx - drag.w0[0], wy - drag.w0[1], st.proj); if (st.msel !== drag.mi) { st.msel = drag.mi; st.sel = -1; hideInfo(); } }
      cv.classList.add('moving'); reqDraw();
    }
    return;
  }
  if (n === 1) { moved += Math.abs(dx) + Math.abs(dy); view.cx -= dx / view.s; view.cy -= dy / view.s; }
  if (n === 2) { const d = pdist(); if (pinchD) { const c = pmid(); zoomAt(c.x, c.y, d / pinchD); } pinchD = d; moved += 10; }
  reqDraw();
});
cv.addEventListener('pointerup', (e) => {
  const single = Object.keys(pointers).length === 1; delete pointers[e.pointerId]; pinchD = 0; cv.classList.remove('drag', 'moving');
  if (drag) {
    const d = drag; drag = null;
    if (d.kind === 'post') { d.p.x = d.ox; d.p.y = d.oy; if (single && moved >= 6) { movePost(d.p, ...toWorld(...localXY(e)), d.snap); return; } }
    else if (moved >= 6) { record(d.snap); markEdited(); renderSide(); draw(); return; }
  }
  if (single && moved < 6) tap(e);
});
cv.addEventListener('pointercancel', (e) => {
  delete pointers[e.pointerId]; pinchD = 0; cv.classList.remove('drag', 'moving');
  if (drag) { if (drag.kind === 'post') { drag.p.x = drag.ox; drag.p.y = drag.oy; } else Object.assign(drag.m, JSON.parse(drag.orig)); drag = null; draw(); }
});
function pdist() { const v = Object.values(pointers); return Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y); }
function pmid() { const v = Object.values(pointers), r = cv.getBoundingClientRect(); return { x: (v[0].x + v[1].x) / 2 - r.left, y: (v[0].y + v[1].y) / 2 - r.top }; }
function zoomAt(px, py, f) { const ns = Math.min(8, Math.max(0.002, view.s * f)); const wx = (px - W / 2) / view.s + view.cx, wy = (py - H / 2) / view.s + view.cy; view.s = ns; view.cx = wx - (px - W / 2) / view.s; view.cy = wy - (py - H / 2) / view.s; }
cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015)); reqDraw(); }, { passive: false });
async function tap(e) {
  const [x, y] = localXY(e);
  if (placing) {
    if (!st.ov && !st.data) return;
    setPlacing(false);
    const wx = (x - W / 2) / view.s + view.cx, wy = (y - H / 2) / view.s + view.cy;
    const [lat, lon] = st.proj.toLL(wx, wy);
    newCenter(lat, lon, 'Gesetzter Punkt', '', { reverse: true });
    return;
  }
  if (ui === 'planen' && tool === 'post') { if (st.net) addPostAt(...toWorld(x, y)); return; }
  if (ui === 'planen' && DRAW.has(tool)) { drawTap(...toWorld(x, y)); return; }
  if (ui === 'planen' && tool === 'messen') { if (!measure || measure.done) measure = { P: [] }; measure.P.push(toWorld(x, y)); updateMeasure(); return; }
  const i = hitPost(x, y);
  if (ui === 'planen' && i < 0) { const [wx, wy] = toWorld(x, y); const mi = hitMark(projMarks(), wx, wy, 8 / view.s); select(-1); selectMark(mi); return; }
  select(i, false);
}
function setPlacing(on) { placing = on; $('placebtn').setAttribute('aria-pressed', String(on)); updateHintbar(); }
/** Hinweis unten in der Karte und Mauszeiger je nach laufender Aktion. */
const TOOL_HINT = {
  post: 'Auf die Karte klicken, um einen Posten zu setzen. Esc beendet.',
  linie: 'Punkte der Linie klicken, Doppelklick oder Eingabe beendet, Rücktaste nimmt den letzten zurück.',
  pfeil: 'Punkte des Pfeils klicken, Doppelklick oder Eingabe beendet; die Spitze sitzt am letzten Punkt.',
  flaeche: 'Eckpunkte der Fläche klicken, Doppelklick oder Eingabe schließt sie.',
  rechteck: 'Erste Ecke klicken, dann die gegenüberliegende.',
  kreis: 'Mittelpunkt klicken, dann einen Punkt auf dem Rand.',
  text: 'Auf die Karte klicken, wo der Text stehen soll.',
};
TOOL_HINT.messen = 'Punkte klicken, um zu messen. Doppelklick oder Eingabe beendet, Esc löscht.';
const toolHint = (t) => (t === 'zeichen' ? `Auf die Karte klicken, um „${pendingSymbol?.name || 'Zeichen'}“ zu setzen. Esc beendet.` : TOOL_HINT[t]);
function updateHintbar() {
  const t = ui === 'planen' && !(tool === 'messen' && measure) && toolHint(tool);
  $('placebar').textContent = placing ? 'Adresse oben suchen oder auf die Karte tippen, um den Mittelpunkt zu setzen' : t || '';
  $('placebar').classList.toggle('on', !!(placing || t)); cv.classList.toggle('place', !!(placing || t));
}
$('placebtn').onclick = () => setPlacing(!placing);
document.addEventListener('keydown', (e) => {
  // Tasten der Karte nur, wenn kein sichtbares Eingabefeld den Fokus hat und kein Dialog offen ist
  const ae = document.activeElement, typing = (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.offsetParent !== null) || document.querySelector('dialog[open]');
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  // In der App kommen ⌘ Z und ⇧ ⌘ Z über das Menü „Bearbeiten“ (siehe onMenu); hier nur Strg Y und der Weg ohne App
  if (mod && !typing && (k === 'y' || (k === 'z' && !API))) { e.preventDefault(); (k === 'y' || e.shiftKey ? redo : undo)(); return; }
  if (draft && !typing && e.key === 'Enter') { e.preventDefault(); finishDraft(); return; }
  if (measure && !measure.done && !typing && e.key === 'Enter') { e.preventDefault(); finishMeasure(); return; }
  if (measure && !measure.done && !typing && e.key === 'Backspace') { e.preventDefault(); measure.P.pop(); if (!measure.P.length) measure = null; updateMeasure(); return; }
  if (draft && !typing && e.key === 'Backspace') { e.preventDefault(); draft.P.pop(); if (!draft.P.length) draft = null; draw(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && ui === 'planen' && st.sel >= 0) { e.preventDefault(); deletePost(st.sel); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && ui === 'planen' && st.msel >= 0) { e.preventDefault(); deleteMark(st.msel); return; }
  if (e.key !== 'Escape') return;
  if (draft) { draft = null; draw(); return; }
  if (measure) { measure = null; updateMeasure(); return; }
  setMenu(false); $('sugg').classList.remove('on');
  if (placing) setPlacing(false);
  if (searching) { searching = false; $('sugg').classList.remove('on'); renderSide(); }
  if (tool !== 'select') setTool('select'); else if (st.sel >= 0) select(-1); else if (st.msel >= 0) selectMark(-1);
});

// ---------- Posten von Hand (ADR-0007) ----------
// Gesetzte und verschobene Posten rasten am nächsten Kreuzungsbereich oder Weg ein (postAt in plan.js); weiter weg
// werden sie freie Posten ohne Sperrwirkung. Jede Änderung prüft die Lücken neu. Rückgängig und Wiederholen halten
// Momentaufnahmen in der Speicherform (toPlanPosts), dieselbe, die später in die Datei geht.
let tool = 'select';
const DRAW = new Set(['linie', 'pfeil', 'flaeche', 'rechteck', 'kreis', 'text', 'zeichen']);
const hist = createHistory();
function snapshot() { return { radius: pl.radius, basis: pl.basis, priorStand: pl.priorStand, edited: pl.edited, marks: pl.marks, posts: st.net ? toPlanPosts(pl.posts, st.net, st.data.proj) : [] }; }
function restore(sn) {
  setDirty(true);
  Object.assign(pl, { radius: sn.radius, basis: sn.basis, priorStand: sn.priorStand, edited: sn.edited, marks: sn.marks || [] }); st.msel = -1; draft = null;
  pl.posts = numberPosts(decorate(fromPlanPosts(sn.posts, st.net, st.data.proj, { minPer: S.minPer, R: sn.radius })));
  st.sel = -1; hideInfo(); checkSeal(); renderSide(); draw();
}
function record(sn = snapshot()) { hist.record(sn); setDirty(true); }
function undo() { if (ui !== 'planen') return; const sn = hist.undo(snapshot()); if (sn) restore(sn); }
function redo() { if (ui !== 'planen') return; const sn = hist.redo(snapshot()); if (sn) restore(sn); }
/** Nach jeder Änderung von Hand: neu nummerieren (im Uhrzeigersinn ab Norden), Lücken prüfen, Auswahl halten. */
function changed(selObj) {
  pl.edited = true; numberPosts(pl.posts); checkSeal(); renderSide();
  const i = selObj ? pl.posts.indexOf(selObj) : -1;
  if (i >= 0) select(i, false); else { st.sel = -1; hideInfo(); draw(); }
}
const snapAt = (wx, wy) => decorate([postAt(st.net, wx, wy, { minPer: S.minPer, R: pl.radius })], 'hand')[0];
function addPostAt(wx, wy) { record(); const p = snapAt(wx, wy); pl.posts.push(p); changed(p); }
function movePost(p, wx, wy, snap) { record(snap); const q = snapAt(wx, wy); q.id = p.id; if (p.perSet) { q.per = p.per; q.perSet = true; } pl.posts[pl.posts.indexOf(p)] = q; changed(q); }
function deletePost(i) { if (i < 0 || i >= pl.posts.length) return; record(); pl.posts.splice(i, 1); changed(null); }
/** Einsatzkräfte eines Postens von Hand ändern (1 bis 20); bleibt beim Verschieben erhalten, „Neu berechnen“ setzt zurück. */
function setPer(i, d) {
  const p = pl.posts[i]; if (!p) return;
  const v = Math.min(PLAN_LIMITS.peoplePerPost, Math.max(1, p.per + d)); if (v === p.per) return;
  record(); p.per = v; p.perSet = true; pl.edited = true; renderSide(); select(i, false);
}
function setTool(t) {
  tool = t;
  if (tool !== 'post' && ghostAt) { ghostAt = null; reqDraw(); }
  tools.mark(tool);
  if (tool !== 'messen' && measure) { measure = null; $('measbar').hidden = true; }
  if (tool !== 'zeichen') pendingSymbol = null;
  if (draft && draft.kind !== tool) { draft = null; draw(); }
  updateHintbar();
}
// Ein zweiter Klick auf das aktive Werkzeug führt zurück zum Auswählen; „Taktisches Zeichen“ öffnet die Auswahl
const tools = initTools($('plantools'), $('flyout'), {
  onPick: (t) => { if (t === 'zeichen') { if (tool === 'zeichen') setTool('select'); else openSymbols(-1); return; } setTool(tool === t && t !== 'select' ? 'select' : t); },
});
$('undo').onclick = undo; $('redo').onclick = redo;
function applySealView() { $('t-seal').setAttribute('aria-pressed', String(!!S.sealView)); }
$('t-seal').onclick = () => { S.sealView = !S.sealView; save(); applySealView(); draw(); };
let entIdx = 0;
/** Springt der Reihe nach zu den offenen Zugängen. */
function showEntrance() {
  const es = st.seal?.entrances || []; if (!es.length) return;
  const e = es[entIdx++ % es.length];
  if (view.s < 1.5) view.s = 1.5; view.cx = e.x + (W / 2 - visArea().cx) / view.s; view.cy = e.y; draw();
}
$('zin').onclick = () => { zoomAt(W / 2, H / 2, 1.5); draw(); };
$('zout').onclick = () => { zoomAt(W / 2, H / 2, 1 / 1.5); draw(); };
$('fit').onclick = fit;

// ---------- Ort: Suche (offline im Suchindex, ADR-0006), Punkt setzen, Ändern ----------
let results = [];
// Bleistift: anderen Mittelpunkt suchen; das Kreuz in der Suchleiste bricht ab
$('cbtn').onclick = () => { searching = true; renderSide(); $('q').focus(); };
$('searchcancel').onclick = () => { searching = false; $('sugg').classList.remove('on'); $('q').value = ''; setPlacing(false); renderSide(); };
$('searchform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = $('q').value.trim(); if (q.length < 2) return;
  const ul = $('sugg');
  const c = parseCoords(q);
  if (c) { ul.classList.remove('on'); $('q').value = ''; newCenter(c.lat, c.lon, 'Koordinaten', `${toUTMREF(c.lat, c.lon)} · ${toGoogle(c.lat, c.lon)}`); return; }
  ul.classList.add('on');
  if (!API || !regionsUI.regions().length) { ul.innerHTML = '<li style="cursor:default">Für die Suche zuerst eine Region laden.</li>'; return; }
  ul.innerHTML = '<li style="cursor:default">Suche …</li>';
  const near = center || (() => { const [lat, lon] = st.proj.toLL(view.cx, view.cy); return { lat, lon }; })();
  try { results = await API.search(q, { lat: near.lat, lon: near.lon }); } catch { results = []; ul.innerHTML = '<li style="cursor:default">Die Suche hat nicht geklappt. Bitte erneut versuchen.</li>'; return; }
  ul.innerHTML = '';
  if (!results.length) { ul.innerHTML = '<li style="cursor:default">Keine Treffer in den geladenen Regionen.</li>'; return; }
  results.forEach((r) => {
    const li = document.createElement('li'); li.setAttribute('role', 'option'); li.tabIndex = 0;
    li.innerHTML = `${esc(r.label)}<small>${esc(r.sub)}</small>`;
    const go = () => { ul.classList.remove('on'); $('q').value = ''; newCenter(r.lat, r.lon, r.label, r.sub); };
    li.addEventListener('click', go); li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
    ul.appendChild(li);
  });
});

// ---------- Bedienelemente der Modi ----------
const options = initOptions({ S, save, onChange: settingsChanged });
/** Einstellungen geändert: im Abschätzen live rechnen, in der Planung nur prüfen und melden (ADR-0007). */
function settingsChanged() {
  if (ui === 'abschaetzen') compute();
  else if (ui === 'planen') { setDirty(true); checkSeal(); renderSide(); draw(); }
}
$('go-estimate').onclick = () => { setPhase('abschaetzen'); compute(true); fit(); };
$('go-manual').onclick = () => {
  Object.assign(pl, { radius: clamp(S.r, 10, 1000), posts: [], basis: null, planned: true, edited: false }); setDirty(true);
  setPhase('planen'); fit();
};
$('take').onclick = () => {
  if (st.mapIssue) return;
  if (pl.edited && !confirm('„Radius übernehmen“ ersetzt alle Posten, auch die von Hand gesetzten oder verschobenen. Die Markierungen bleiben. Fortfahren?')) return;
  if (pl.planned) record();
  pl.radius = S.r; pl.posts = st.preview.map((p) => ({ ...p, origin: 'berechnet', id: newId('p') }));
  pl.basis = settingsKey(); pl.priorStand = null; pl.planned = true; pl.edited = false; setDirty(true);
  setPhase('planen');
};
$('backplan').onclick = () => { setPhase('planen'); autoFit(); };
$('reestimate').onclick = () => { S.r = pl.radius; rIn.value = S.r; save(); setPhase('abschaetzen'); compute(true); autoFit(); };
$('recalc').onclick = recalc;
// Der Radius in der Kopfleiste ist der eine Radius: in der Planung der der Planung, davor der des Abschätzens,
// den auch der Regler bewegt. Im Rechenweg „Radius für Personal“ ergibt er sich und ist gesperrt.
$('ortr').addEventListener('input', () => {
  const v = parseInt($('ortr').value, 10); if (isNaN(v) || v < 10) return;
  const r = clamp(v, 10, 1000);
  if (ui === 'planen') { pl.radius = r; setDirty(true); checkSeal(); renderSide(); draw(); return; }
  S.r = r; rIn.value = r; save();
  if (ui === 'abschaetzen') compute(false); else draw();
});
$('ortr').addEventListener('change', () => { $('ortr').value = ui === 'planen' ? pl.radius : S.r; autoFit(); });
// Beim Klick ins Radiusfeld erscheint darunter ein Regler von 0 bis 1 000 m
const radpop = $('radpop'), ortslider = $('ortslider');
function openRadpop() { if ($('ortr').disabled) return; ortslider.value = $('ortr').value; radpop.hidden = false; }
$('ortr').addEventListener('focus', openRadpop); $('ortr').addEventListener('click', openRadpop);
ortslider.addEventListener('input', () => { $('ortr').value = ortslider.value; $('ortr').dispatchEvent(new Event('input')); });
ortslider.addEventListener('change', () => autoFit());
document.addEventListener('pointerdown', (e) => { if (!radpop.hidden && !e.target.closest('.radwrap')) radpop.hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !radpop.hidden) { radpop.hidden = true; $('ortr').blur(); } });

const rIn = $('r'); rIn.value = S.r; let raf = 0;
rIn.addEventListener('input', () => { if (S.mode !== 'r') return; S.r = +rIn.value; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => compute(false)); save(); });
rIn.addEventListener('change', autoFit);
function autoFit() {
  const a = visArea(), m = Math.min(a.w, H), need = (Math.max(shownR(), 150) * 1.15 + S.tol) * 2;
  const off = Math.hypot(W / 2 - view.cx * view.s - a.cx, view.cy * view.s);
  if (need * view.s > m * 1.05 || need * view.s < m * 0.5 || off > m / 3) fit();
}
function applyModeUI() { const p = S.mode === 'p'; $('m-r').setAttribute('aria-pressed', String(!p)); $('m-p').setAttribute('aria-pressed', String(p)); $('budget').classList.toggle('on', p); rIn.disabled = p; $('rlabel').textContent = p ? 'Erreichbarer Radius' : 'Sperrradius'; $('chart').style.cursor = p ? 'default' : 'pointer'; }
function setMode(m) { S.mode = m; applyModeUI(); save(); compute(false); autoFit(); }
$('m-r').onclick = () => setMode('r'); $('m-p').onclick = () => setMode('p');
const availEl = $('avail'); availEl.value = S.avail;
availEl.addEventListener('input', () => { const v = parseInt(availEl.value, 10); if (isNaN(v)) return; S.avail = Math.max(0, v); save(); compute(false); autoFit(); });
$('chart').addEventListener('click', (e) => { if (S.mode !== 'r') return; const b = e.currentTarget.getBoundingClientRect(), vx = (e.clientX - b.left) / b.width * CH.w; S.r = Math.round(clamp((vx - CH.pl) / (CH.w - CH.pl - CH.pr) * 1000, 0, 1000) / 10) * 10; rIn.value = S.r; save(); compute(false); autoFit(); });
$('withmaps').checked = !!S.withMaps; $('withmaps').addEventListener('change', (e) => { S.withMaps = e.target.checked; save(); });
// „Postenliste erzeugen …“ fragt die Optionen des Ausdrucks ab und warnt dort vor offenen Zugängen
$('print').addEventListener('click', () => {
  if (ui !== 'planen' || !pl.posts.length) return;
  $('withmaps').checked = !!S.withMaps; $('bw').checked = !!S.printGray;
  const sl = st.seal, w = $('printwarn');
  const msg = sl?.unchecked ? `Dichtheit nicht prüfbar. ${sl.reason}`
    : sl?.open ? `Achtung: ${fmt(sl.open)} ${sl.open === 1 ? 'Zugang ist' : 'Zugänge sind'} nicht gesperrt.` : '';
  w.textContent = msg; w.hidden = !msg;
  $('printdlg').showModal();
});
$('printgo').onclick = () => { S.printGray = $('bw').checked; save(); $('printdlg').close(); startPrint(); };
/** Druck: Zeichen in der passenden Fassung vorab laden, Kartendaten für den Ausschnitt der Übersicht bereitstellen. */
function startPrint() {
  const gray = !!S.printGray, detail = st.details, base = st.data, proj = st.proj;
  openPrintWindow({
    savePdf: API?.savePdf,
    posts: pl.posts, center, R: pl.radius, tol: S.tol, withMaps: S.withMaps, gray, open: st.seal?.open,
    reason: st.seal?.paperReason || st.seal?.reason,
    daten: $('datasrc').textContent.replace(/^Kartendaten: /, ''), marks: projMarks(), symbolImage: (id) => symbolImage(id, gray), entrances: pl.posts.length ? st.seal?.entrances : null,
    gridFor: S.grid ? (v, w, h) => gridLines(proj, [v.cx - w / 2 / v.s, v.cy - h / 2 / v.s, v.cx + w / 2 / v.s, v.cy + h / 2 / v.s], v.s, 90) : null,
    prepare: async (box) => { await loadSymbols(); return printData(box, detail, base); },
  });
}
async function loadSymbols() {
  // Auf das Laden warten statt auf decode(): decode() wartet, solange das Hauptfenster hinter dem Druckfenster liegt
  await Promise.all(pl.marks.filter((m) => m.kind === 'zeichen').map((m) => new Promise((res) => {
    symbolImage(m.symbol); const im = symImg.get('farbe/' + m.symbol);
    if (im.complete) { res(); return; }
    im.addEventListener('load', res, { once: true }); im.addEventListener('error', res, { once: true }); setTimeout(res, 4000);
  })));
}
// Reicht der Ausschnitt über die Daten um den Mittelpunkt (1,7 km) hinaus, lädt der Druck die Zellen dafür nach
async function printData([x1, y1, x2, y2], detail, base) {
  if (Math.max(Math.abs(x1), Math.abs(x2), Math.abs(y1), Math.abs(y2)) <= R_WAYS - 50) return { data: base };
  const [la1, lo1] = detail.proj.toLL(x1, y1), [la2, lo2] = detail.proj.toLL(x2, y2);
  const keys = cellsInBox(la1, lo1, la2, lo2, PLAN_LIMITS.printCells);
  if (!keys) return { data: base }; // Sehr große Ausschnitte verwenden die Daten um den Mittelpunkt.
  const { data, issue } = await cellsData(keys, detail);
  return { data: data || base, issue };
}
$('printcancel').onclick = $('printclose').onclick = () => $('printdlg').close();

// ---------- Menü, Seitenbereich einklappen, Koordinaten ----------
const menu = $('menu'), menubtn = $('menubtn');
function setMenu(on) { menu.hidden = !on; menubtn.setAttribute('aria-expanded', String(on)); }
menubtn.onclick = (e) => { e.stopPropagation(); setMenu(menu.hidden); };
document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) setMenu(false); });
/** Blendet die Seitenleiste ein oder aus; die Karte wird breiter, der Mittelpunkt des Ausschnitts bleibt. */
function setFolded(on) { folded = on; renderSide(); }
$('sidetoggle').onclick = () => setFolded(!folded);
// ohne Kartendaten gibt es nichts, worüber der Mauszeiger Koordinaten zeigen könnte
function applyCoords() { $('m-coords').setAttribute('aria-checked', String(!!S.coords)); $('coordbox').hidden = !S.coords || !st.ov; }
$('m-coords').onclick = () => { S.coords = !S.coords; save(); applyCoords(); setMenu(false); };
$('m-grid').onclick = () => { S.grid = !S.grid; save(); applyGrid(); draw(); setMenu(false); };
// ---------- Koordinaten kopieren ----------
// UTMREF ist die erste Angabe, Dezimalgrad wie bei Google Maps die zweite. ⌘ C über der Karte kopiert den Punkt unter
// dem Mauszeiger als Dezimalgrad; in der Infokarte kopiert ein Klick die jeweilige Angabe.
const COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>';
async function copyText(t) {
  try { if (API?.copy) await API.copy(t); else await navigator.clipboard.writeText(t); flash(`Kopiert: ${t}`); }
  catch { flash('Kopieren hat nicht geklappt.'); }
}
let cursorLL = null, overMap = false;
// Der Hinweis auf ⌘ C steht in der Statuszeile, solange der Mauszeiger über der Karte ist
const copyHint = (on) => { $('copyhint').hidden = !(on && S.coords && center); };
if (!/Mac/.test(navigator.platform)) $('copyhint').querySelector('kbd').textContent = 'Strg+C';
cv.addEventListener('pointerenter', () => { overMap = true; copyHint(true); });
cv.addEventListener('pointerleave', () => { overMap = false; copyHint(false); });
function copyCursor() { if (overMap && cursorLL) copyText(toGoogle(...cursorLL)); }
/** Koordinaten unter dem Mauszeiger; die Stellenzahl folgt dem Maßstab (unter 1 m je Pixel fünf Ziffern je Achse). */
function showCoords(x, y) {
  const [lat, lon] = st.proj.toLL((x - W / 2) / view.s + view.cx, (y - H / 2) / view.s + view.cy);
  const mpp = 1 / view.s, digits = mpp < 1 ? 5 : mpp < 10 ? 4 : mpp < 100 ? 3 : 2;
  const f = (v) => Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  cursorLL = [lat, lon];
  $('cutm').textContent = toUTMREF(lat, lon, digits);
  $('cdeg').textContent = `${lat.toFixed(digits)}, ${lon.toFixed(digits)}`;
}
cv.addEventListener('pointermove', (e) => {
  const [x, y] = localXY(e);
  if (S.coords && W) showCoords(x, y);
  if (draft) { draft.cursor = toWorld(x, y); reqDraw(); }
  if (measure && !measure.done) { measure.cursor = toWorld(x, y); updateMeasure(); }
  if (ui === 'planen' && tool === 'post' && st.net) { ghostAt = toWorld(x, y); reqDraw(); } else if (ghostAt) { ghostAt = null; reqDraw(); }
  symbolTip(x, y);
});
cv.addEventListener('pointerleave', () => { if (ghostAt) { ghostAt = null; reqDraw(); } $('maptip').hidden = true; });
/** Name eines taktischen Zeichens als Tooltip am Mauszeiger; auf der Karte selbst steht er nicht (Maintainer). */
function symbolTip(x, y) {
  const tip = $('maptip');
  const mi = pl.marks.length && !Object.keys(pointers).length ? hitMark(projMarks(), ...toWorld(x, y), 8 / view.s) : -1;
  const m = mi >= 0 ? pl.marks[mi] : null;
  if (!m || m.kind !== 'zeichen' || !m.name) { tip.hidden = true; return; }
  tip.textContent = m.name; tip.style.left = (x + 14) + 'px'; tip.style.top = (y + 16) + 'px'; tip.hidden = false;
}
// ---------- Messen (ADR-0007) ----------
// Vorübergehend: Die Messung gehört nicht zur Planung und landet weder im Rückgängig noch in der Datei, außer man
// übernimmt sie als Linie.
function updateMeasure() {
  const bar = $('measbar');
  if (!measure || !measure.P.length) { bar.hidden = true; updateHintbar(); draw(); return; }
  const P = measure.done || !measure.cursor ? measure.P : [...measure.P, measure.cursor], n = P.length - 1;
  $('meastext').textContent = `${fmtLen(measureLength(P))}${n > 1 ? `, ${n} Teilstrecken` : ''}${measure.done ? '' : ' · Doppelklick beendet'}`;
  $('meastake').hidden = $('measclear').hidden = !measure.done;
  bar.hidden = false; updateHintbar(); draw();
}
function finishMeasure() {
  if (!measure) return;
  measure.P = measure.P.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) * view.s > 4);
  measure.done = measure.P.length >= 2; if (!measure.done) measure = null;
  updateMeasure();
}
$('meastake').onclick = () => { if (!measure) return; const P = measure.P; measure = null; updateMeasure(); createMark('linie', P); };
$('measclear').onclick = () => { measure = null; updateMeasure(); };
function applyGrid() { $('m-grid').setAttribute('aria-checked', String(!!S.grid)); }
cv.addEventListener('dblclick', (e) => {
  if (ui !== 'planen') return;
  if (draft && ['linie', 'pfeil', 'flaeche'].includes(draft.kind)) { finishDraft(); return; }
  if (measure && !measure.done) { finishMeasure(); return; }
  if (tool === 'select' && st.msel >= 0) {
    const [wx, wy] = toWorld(...localXY(e)), m = pl.marks[st.msel], sn = snapshot();
    if (insertVertex(m, project(m, st.proj), wx, wy, 8 / view.s, st.proj)) { record(sn); markEdited(); renderSide(); draw(); }
  }
});

// ---------- Markierungen (ADR-0007) ----------
function drawTap(wx, wy) {
  if (tool === 'text') { createMark('text', [[wx, wy]]); return; }
  if (tool === 'zeichen') { if (pendingSymbol) createMark('zeichen', [[wx, wy]], 0, pendingSymbol); return; }
  if (!draft) draft = { kind: tool, P: [] };
  draft.P.push([wx, wy]);
  if ((tool === 'rechteck' || tool === 'kreis') && draft.P.length === 2) finishDraft(); else draw();
}
function finishDraft() {
  if (!draft) return;
  const d = draft; draft = null;
  // Ein Doppelklick setzt zwei Punkte an dieselbe Stelle; der doppelte fällt weg
  const P = d.P.filter((p, i) => i === 0 || Math.hypot(p[0] - d.P[i - 1][0], p[1] - d.P[i - 1][1]) * view.s > 4);
  if (P.length < MIN_PTS[d.kind]) { draw(); return; }
  if (d.kind === 'kreis') createMark('kreis', [P[0]], Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]));
  else createMark(d.kind, d.kind === 'rechteck' ? P.slice(0, 2) : P);
}
function createMark(kind, P, r = 0, symbol = null) {
  record();
  const n = pl.marks.filter((m) => m.kind === kind).length + 1;
  pl.marks.push(newMark(kind, P.map(([x, y]) => st.proj.toLL(x, y)), { id: newId('m'), n, r: Math.round(r), symbol }));
  markEdited(); setTool('select'); selectMark(pl.marks.length - 1);
  if (kind === 'text') setTimeout(() => { const t = $('mtext'); if (t) { t.focus(); t.select(); } }, 0);
}
function markEdited() { /* Platz für „ungespeicherte Änderungen“ (Schritt 7) */ }

// ---------- Taktische Zeichen (ADR-0007) ----------
// Die Zeichen liegen als PNG in assets/zeichen/ (tools/zeichen-import.mjs), farbig und als Druckfassung. Bilder werden
// beim ersten Zeichnen geladen; ist eines fertig, zeichnet die Karte neu.
let symbols = null, pendingSymbol = null, symbolTarget = -1;
const symImg = new Map();
function symbolImage(id) { // Schwarzweiß macht drawMarks per Filter aus dem farbigen Zeichen
  const key = 'farbe/' + id; let im = symImg.get(key);
  if (!im) { im = new Image(); im.onload = () => reqDraw(); im.src = `assets/zeichen/${key}.png`; symImg.set(key, im); }
  return im.complete && im.naturalWidth ? im : null;
}
const zbtn = (z) => `<button type="button" data-id="${z.id}" title="${esc(z.group)}: ${esc(z.name)}"><img src="assets/zeichen/farbe/${z.id}.png" alt="" loading="lazy">${esc(z.name)}</button>`;
// Gruppen als Abschnitte mit haftender Überschrift; „Zuletzt verwendet“ steht vorn. Die Auswahl oben springt nur an
// den Abschnitt, die Suche blendet nicht passende Zeichen und leere Abschnitte aus. Die Höhe des Dialogs bleibt fest.
function renderSymbolGrid() {
  const words = $('zq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const match = (z) => words.every((w) => (z.name + ' ' + z.group).toLowerCase().includes(w));
  const recent = words.length ? [] : (S.recentSymbols || []).map((id) => symbols.find((z) => z.id === id)).filter(Boolean);
  const groups = new Map(); for (const z of symbols) if (match(z)) { if (!groups.has(z.group)) groups.set(z.group, []); groups.get(z.group).push(z); }
  const sec = (id, title, list) => `<section class="zsec" data-g="${esc(id)}"><h3>${esc(title)}</h3><div class="zgrid">${list.map(zbtn).join('')}</div></section>`;
  const html = (recent.length ? sec('', 'Zuletzt verwendet', recent) : '') + [...groups].map(([g, list]) => sec(g, `${g} (${list.length})`, list)).join('');
  $('zlist').innerHTML = html || '<p class="zempty">Kein Zeichen passt zur Suche.</p>';
  $('zgroup').innerHTML = '<option value="">Zu Gruppe springen …</option>' + [...groups.keys()].map((g) => `<option>${esc(g)}</option>`).join('');
  $('zlist').scrollTop = 0;
}
/** Öffnet die Auswahl; target ≥ 0 ersetzt das Zeichen dieser Markierung, sonst wird danach eines gesetzt. */
async function openSymbols(target) {
  if (!symbols) {
    try { symbols = (await (await fetch('assets/zeichen/index.json')).json()).symbols; } catch { alert('Die taktischen Zeichen ließen sich nicht laden.'); return; }
  }
  symbolTarget = target; $('zq').value = ''; renderSymbolGrid(); $('zdlg').showModal(); $('zq').focus();
}
function pickSymbol(id) {
  const z = symbols.find((x) => x.id === id); if (!z) return;
  $('zdlg').close();
  S.recentSymbols = [id, ...(S.recentSymbols || []).filter((x) => x !== id)].slice(0, 12); save();
  const m = pl.marks[symbolTarget];
  if (symbolTarget >= 0 && m?.kind === 'zeichen') {
    record(); const wasDefault = !m.name || symbols.some((x) => x.id === m.symbol && x.name === m.name);
    m.symbol = id; if (wasDefault) m.name = z.name; markEdited(); renderSide(); draw(); return;
  }
  pendingSymbol = z; setTool('zeichen');
}
$('zq').addEventListener('input', renderSymbolGrid);
$('zgroup').addEventListener('change', (e) => {
  const sec = [...$('zlist').querySelectorAll('.zsec')].find((x) => x.dataset.g === e.target.value);
  if (sec) $('zlist').scrollTo({ top: sec.offsetTop - $('zlist').offsetTop, behavior: 'smooth' });
  e.target.value = '';
});
$('zlist').addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) pickSymbol(b.dataset.id); });
$('zclose').onclick = () => $('zdlg').close();
function selectMark(i, focus) {
  st.msel = i;
  if (i >= 0) { st.sel = -1; hideInfo(); }
  if (focus && i >= 0) { const pm = project(pl.marks[i], st.proj), p = pm.P[0]; view.cx = p[0] + (W / 2 - visArea().cx) / view.s; view.cy = p[1]; }
  renderSide(); draw();
}
function deleteMark(i) { if (i < 0 || i >= pl.marks.length) return; record(); pl.marks.splice(i, 1); st.msel = -1; markEdited(); renderSide(); draw(); }
let editRec = false; // ein Schritt zum Rückgängigmachen je Bearbeitung eines Textfelds
$('markedit').addEventListener('focusin', () => { editRec = false; });
function markChange(field, value, discrete) {
  const m = pl.marks[st.msel]; if (!m) return;
  if (discrete || !editRec) { record(); editRec = !discrete; }
  m[field] = value;
  if (field === 'text') m.name = value.split('\n')[0] || 'Text';
  markEdited();
  if (discrete) renderSide(); else renderMarkList($('marks'), pl.marks, st.msel, (i) => selectMark(i, true), deleteMark);
  draw();
}

const mq = window.matchMedia('(prefers-color-scheme: dark)');
const onScheme = () => { pal = paletteFromCSS(); options.rebuild(); renderSide(); draw(); };
mq.addEventListener?.('change', onScheme);
window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(wrap);

// ---------- Planung öffnen und speichern (ADR-0006, Nachtrag; ADR-0007) ----------
// Nur als Datei auf ausdrücklichen Wunsch; die App selbst behält nichts. Gespeichert werden Mittelpunkt, Radius,
// Posten mit dem, was sie sperren, Markierungen, die Einstellungen der Berechnung und der Datenstand.
let documentVersion = 0, revision = 0, savingPlan = false, candidate = null;
let fileTask = Promise.resolve();
// Dateibefehle aus Menü, Tastatur und Regionswechsel werden in ihrer Reihenfolge abgearbeitet.
function runFileTask(fn) {
  fileTask = fileTask.then(fn).catch((e) => alert(String(e.message || e)));
}
function finishCandidate(accepted = false) {
  if (candidate) API.finishOpen(candidate.id, accepted);
  candidate = null;
  $('pendingfile').hidden = true;
  for (const id of ['pendingregions', 'pendinguse', 'pendingwait']) $(id).onclick = null;
}
function setDirty(v) { revision++; pl.dirty = !!v; API?.setDirty(pl.dirty); updateTitle(); }
function updateTitle() {
  const name = fileName || 'Neue Planung';
  document.title = center ? `${pl.dirty ? '• ' : ''}${name} – Absperrplanung` : 'Absperrplanung';
  if (!$('pendingfile').hidden) $('pendingactive').textContent = center ? `Aktiv bleibt „${name}“.` : 'Es ist keine Planung geöffnet.';
}
let flashTimer = 0;
function flash(text) { $('flash').textContent = text; clearTimeout(flashTimer); flashTimer = setTimeout(() => { $('flash').textContent = ''; }, 4000); }
function requestSave(as) {
  const version = documentVersion;
  runFileTask(() => { if (version === documentVersion) return savePlanUI(as); });
}
async function savePlanUI(as) {
  if (!API || ui !== 'planen' || !st.net) { flash('Gespeichert wird eine Planung; dafür zuerst einen Ort wählen und planen.'); return; }
  const stands = st.mapRegions.map(mapStand);
  const map = pl.priorStand?.map ?? (stands.every(Boolean) ? stands : undefined);
  const daten = pl.priorStand?.daten ?? st.mapRegions.map((r) => ({ region: r.name, stand: r.timestamp || null }));
  const text = serialize({ center, radius: pl.radius, phase: 'planen', posts: toPlanPosts(pl.posts, st.net, st.data.proj), marks: pl.marks },
    currentSettings(), daten, map);
  const savedRevision = revision;
  savingPlan = true;
  try {
    const r = await API.savePlan(text, as);
    if (!r) return;
    fileName = r.name;
    if (revision === savedRevision) setDirty(false); else updateTitle();
    flash(`Gespeichert als „${r.name}“`);
  } catch (e) { alert('Die Planung ließ sich nicht speichern: ' + String(e.message || e)); }
  finally { savingPlan = false; }
}
async function openPlanUI() {
  if (!API) return;
  const version = documentVersion;
  const r = await API.openPlan();
  if (!r) return;
  if (version !== documentVersion) { API.finishOpen(r.id, false); return; }
  finishCandidate();
  candidate = { id: r.id, name: r.name };
  try {
    Object.assign(candidate, parse(r.text));
    if (!candidate.plan.center) throw new Error('Die Planung enthält keinen Mittelpunkt.');
  } catch (e) { finishCandidate(); throw e; }
  await tryCandidate();
}
function waitForCandidate(text, missing, offer) {
  $('pendingmessage').textContent = text;
  $('pendingregions').onclick = () => regionsUI.open({ select: missing?.id });
  $('pendinguse').hidden = $('pendingwait').hidden = !offer;
  $('pendinguse').onclick = offer?.use || null;
  $('pendingwait').onclick = offer?.wait || null;
  $('pendingfile').hidden = false; updateTitle();
  if (welcome.open) welcome.close();
}
async function tryCandidate(accepted = null) {
  const next = candidate;
  if (!next) return;
  let waiting = false;
  try {
    const { lat, lon } = next.plan.center;
    let area = await loadCenterArea(lat, lon, next.map);
    if (candidate !== next) return;
    const priorStand = area.unavailable ? { map: next.map, daten: next.daten } : null;
    if (priorStand) area = await loadCenterArea(lat, lon);
    if (candidate !== next) return;
    if (area.outside) {
      const waitFor = area.missing ? 'die Region „' + area.missing.name + '“' : 'Kartendaten für diesen Umkreis';
      waiting = true;
      waitForCandidate(`„${next.name}“ wartet auf ${waitFor}.`, area.missing);
      return;
    }
    if (priorStand) {
      // Zustimmung gilt für die angezeigte Auswahl. Nach einem Regionswechsel wird sie neu angeboten.
      const offered = JSON.stringify(area.mapRefs);
      if (offered !== accepted) {
        const waitingText = `„${next.name}“ wartet auf den gespeicherten Kartenstand.`;
        const compare = standComparison(priorStand, area.mapRegions).join('. ');
        const offer = next.declined === offered ? null : {
          use: () => runFileTask(() => { if (candidate === next) return tryCandidate(offered); }),
          wait: () => { next.declined = offered; waitForCandidate(waitingText); },
        };
        waiting = true;
        waitForCandidate(offer ? `Für „${next.name}“ fehlt der gespeicherte Kartenstand. ${compare}.` : waitingText,
          null, offer);
        return;
      }
    }
    const { plan, settings } = next;
    if (pl.dirty && !confirm('Die Planung hat ungespeicherte Änderungen. Verwerfen und eine andere öffnen?')) return;

    // Das Wegenetz verweist auf die gemeinsamen Wegearten. Scheitert die Zuordnung, gelten wieder die Werte von A.
    const previous = { r: S.r, ...currentSettings() }, defaults = planDefaults || previous;
    let posts, preparedSeal;
    try {
      applySettings(defaults);
      if (settings) applySettings(settings);
      posts = numberPosts(decorate(fromPlanPosts(plan.posts, area.net, area.data.proj, { minPer: S.minPer, R: plan.radius }), null, area));
      preparedSeal = planSeal(area.net, posts, plan.radius, S.tol, S.bt, area.mapIssue, priorStand);
    } catch (e) {
      applySettings(previous);
      throw e;
    }
    planDefaults = defaults;
    options.sync(); rIn.value = S.r;
    ++st.loadSeq; documentVersion++;
    center = plan.center;
    Object.assign(st, area, { proj: area.data.proj, preview: [], cuts: 0, curve: null, best: null, loading: false, msel: -1 });
    Object.assign(pl, { radius: plan.radius, marks: plan.marks, posts, priorStand, planned: true, edited: posts.some((p) => p.origin === 'hand'), basis: null, dirty: false });
    fileName = next.name;
    hist.clear(); searching = false; drag = null; setTool('select'); setPlacing(false);
    $('clabel').textContent = center.label; $('csub').textContent = center.sub;
    $('loading').className = 'loading'; status(''); showSource(regionNames(area.mapRegions));
    projectOverview(); updateTitle(); setPhase('planen', preparedSeal); fit();
    finishCandidate(true);
    const lost = posts.filter((p) => p.lost).length;
    flash(`„${fileName}“ geöffnet${lost ? `, ${lost} Posten passen nicht mehr zu den Kartendaten` : ''}`);
  } finally {
    if (candidate === next && !waiting) finishCandidate();
  }
}
$('openbtn').onclick = () => { setMenu(false); runFileTask(openPlanUI); };
$('savebtn').onclick = () => { setMenu(false); requestSave(false); };
$('saveasbtn').onclick = () => { setMenu(false); requestSave(true); };
const editable = () => { const a = document.activeElement; return a && (/^(INPUT|TEXTAREA)$/.test(a.tagName) || a.isContentEditable) && a.offsetParent !== null; };
API?.onMenu((cmd) => {
  if (cmd === 'open') runFileTask(openPlanUI);
  else if (cmd === 'save') requestSave(false);
  else if (cmd === 'saveAs') requestSave(true);
  else if (cmd === 'undo') { if (editable()) document.execCommand('undo'); else undo(); }
  else if (cmd === 'redo') { if (editable()) document.execCommand('redo'); else redo(); }
  else if (cmd === 'copy') { if (editable() || String(getSelection())) document.execCommand('copy'); else copyCursor(); }
});

// ---------- Start: ohne vorbelegten Ort (ADR-0006) ----------
// Ohne Region: Willkommensdialog über der abgedunkelten Oberfläche, mit einem klaren nächsten Schritt
const welcome = $('welcome');
welcome.addEventListener('cancel', (e) => e.preventDefault()); // bleibt, bis eine Region geladen ist
$('welcomego').onclick = () => regionsUI.open();
function startHint() {
  $('loading').className = 'loading';
  if (!regionsUI.regions().length) { if (!candidate && !welcome.open) welcome.showModal(); return; }
  if (welcome.open) welcome.close();
  if (!center) { setPlacing(true); $('q').focus(); }
}
async function regionsChanged() {
  latestOverview = await readOverview();
  const regs = regionsUI.regions();
  if (!st.mapRefs) { st.ovRaw = latestOverview; projectOverview(); }
  else if (st.mapRefs.some(({ id }) => !regs.some((r) => r.id === id))) {
    st.mapIssue = 'Ein Kartenstand dieser Planung fehlt.';
    checkSeal();
  }
  applyCoords();
  renderSide();
  if (!center) {
    showSource(regionNames(regs));
    st.proj = projection(...Object.values(overviewCenter()));
    st.details = cellContext(undefined, st.proj);
    projectOverview(); fit(); startHint();
  } else if (!st.data && !st.loading) setCenter(center.lat, center.lon, center.label, center.sub);
  else if (!st.loading) { $('loading').className = 'loading'; draw(); }
  if (regs.length && welcome.open) welcome.close();
  if (candidate) runFileTask(tryCandidate);
}

applyModeUI(); applyCoords(); applySealView(); applyGrid(); resize();
$('clabel').textContent = 'Kein Mittelpunkt'; $('csub').textContent = '';
setPhase('leer');
if (!API) {
  const L = $('loading'); L.className = 'loading on failed';
  L.innerHTML = '<div><b>Die Absperrplanung läuft als App.</b> Ohne die App hat diese Seite keine Kartendaten. Wie man sie startet, steht im README.</div>';
} else {
  regionsUI = initRegions({ api: API, onChange: regionsChanged });
  $('regbtn').onclick = () => { setMenu(false); regionsUI.open(); };
  regionsUI.refresh().then(regionsChanged);
  API.onChanged(() => regionsUI.refresh().then(regionsChanged));
}
document.fonts?.ready.then(draw);
