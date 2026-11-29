// Kartendarstellung auf Canvas (Bildschirm und Druck).
import { drawMarks, drawMeasure } from './marks.js';
import { gridLabel } from './grid.js';
export const LIGHT = {
  bg: '#F2F1EC', bld: '#D9D5CC', bldEdge: '#C8C3B8', forest: '#DCE8D2', green: '#E4EDD8', res: '#ECE9E3', ind: '#E6E1EA',
  water: '#BFD6EA', road: '#FFFFFF', casing: '#BDB7AC', minor: '#A9A397', rail: '#8A8A8A', label: '#2E333D', thw: '#003399', ink: '#14213D',
  main: '#C8102E', ramp: '#7A1F5C', minor_c: '#E07A00', service: '#8A6F3A', track: '#4E8A3E', foot: '#1F8A8A', mw: '#555B66',
  post: '#E8710A', safe: '#1E9E4A',
};
// Graustufen für den Schwarzweiß-Druck (ADR-0007): Karte hell und grau, Absperrung und Posten schwarz
export const GRAY = {
  bg: '#F6F6F6', bld: '#DCDCDC', bldEdge: '#C4C4C4', forest: '#EBEBEB', green: '#EFEFEF', res: '#F1F1F1', ind: '#ECECEC',
  water: '#D2D2D2', road: '#FFFFFF', casing: '#B4B4B4', minor: '#9C9C9C', rail: '#808080', label: '#222222', thw: '#000000', ink: '#000000',
  main: '#333333', ramp: '#333333', minor_c: '#333333', service: '#333333', track: '#333333', foot: '#333333', mw: '#333333',
  post: '#333333', safe: '#555555',
};
export function paletteFromCSS() {
  const v = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  return {
    bg: v('--map-bg'), bld: v('--map-bld'), bldEdge: v('--map-bld-edge'), forest: v('--map-forest'), green: v('--map-green'), res: v('--map-res'), ind: v('--map-ind'),
    water: v('--map-water'), road: v('--map-road'), casing: v('--map-casing'), minor: v('--map-minor'), rail: v('--map-rail'), label: v('--map-label'), thw: v('--thw'), ink: v('--ink'),
    main: v('--c-main'), ramp: v('--c-ramp'), minor_c: v('--c-minor'), service: v('--c-service'), track: v('--c-track'), foot: v('--c-foot'), mw: v('--c-mw'),
    post: v('--post'), safe: v('--safe'),
  };
}
export function catColor(pal, id) { return id === 'minor' ? pal.minor_c : pal[id]; }

const AREA = { forest: 'forest', wood: 'forest', meadow: 'green', grass: 'green', farmland: 'green', park: 'green', cemetery: 'green', allotments: 'green', residential: 'res', commercial: 'ind', retail: 'ind', industrial: 'ind' };
const ROAD_W = { motorway: 9, motorway_link: 6, trunk: 8, trunk_link: 6, primary: 8, primary_link: 6, secondary: 7, secondary_link: 5, tertiary: 6.5, tertiary_link: 5, residential: 5, unclassified: 5, living_street: 4.5, road: 4.5, pedestrian: 4, service: 3, track: 2.5 };
const FOOT = { footway: 1, path: 1, cycleway: 1, steps: 1, bridleway: 1, corridor: 1 };
const ORDER = ['track', 'service', 'pedestrian', 'living_street', 'road', 'unclassified', 'residential', 'tertiary_link', 'tertiary', 'secondary_link', 'secondary', 'primary_link', 'primary', 'trunk_link', 'trunk', 'motorway_link', 'motorway'];

function bb(f) {
  if (f.bb) return f.bb; const p = f.p; let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) { if (p[i] < a) a = p[i]; if (p[i] > c) c = p[i]; if (p[i + 1] < b) b = p[i + 1]; if (p[i + 1] > d) d = p[i + 1]; }
  return (f.bb = [a, b, c, d]);
}
function hexA(c, a) { if (!c || c[0] !== '#') return c; return `rgba(${parseInt(c.substr(1, 2), 16)},${parseInt(c.substr(3, 2), 16)},${parseInt(c.substr(5, 2), 16)},${a})`; }
function mix(c1, c2, t) {
  if (!c1 || !c2 || c1[0] !== '#' || c2[0] !== '#') return c2;
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.substr(i, 2), 16)); const a = p(c1), b = p(c2);
  return `rgb(${a.map((v, i) => Math.round(v * (1 - t) + b[i] * t)).join(',')})`;
}

// Unterhalb dieses Maßstabs (Pixel je Meter) zeichnet die Karte die Übersichtsebene der Regionen statt der
// Detaildaten um den Mittelpunkt; 0,15 heißt 1 km auf 150 Pixel.
export const DETAIL_MIN = 0.15;
const OV_W = { motorway: 3.2, trunk: 2.8, primary: 2.4, secondary: 1.8, tertiary: 1.3 };
const PLACE_FONT = { city: 16, town: 13.5, suburb: 11.5, village: 11.5 };
const PLACE_MIN_S = { city: 0, town: 0.008, suburb: 0.04, village: 0.03 };

// Übersichtsebene (ADR-0006): Umrisse der Regionen, Hauptstraßen, Gewässer, Ortsnamen
function drawOverview(ctx, ov, sx, sy, s, W, H, pal, vis, path) {
  for (const w of ov.water) { if (!vis(w)) continue; if (w.k === 'a') { ctx.fillStyle = pal.water; path(w.p, true); ctx.fill(); } else { ctx.strokeStyle = pal.water; ctx.lineWidth = 2; path(w.p, false); ctx.stroke(); } }
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const bigCol = mix(pal.main, pal.road, 0.72);
  for (const pass of [0, 1]) for (const hw of ['tertiary', 'secondary', 'primary', 'trunk', 'motorway']) {
    if (hw === 'tertiary' && s < 0.02) continue;
    const w = OV_W[hw] * Math.max(1, Math.min(2.2, s * 40));
    for (const r of ov.roads) {
      if (r.hw !== hw || !vis(r)) continue;
      ctx.strokeStyle = pass ? (hw === 'tertiary' ? pal.road : bigCol) : pal.casing; ctx.lineWidth = pass ? w : w + 1.6;
      path(r.p, false); ctx.stroke();
    }
  }
  ctx.setLineDash([8, 5]); ctx.strokeStyle = pal.thw; ctx.lineWidth = 1.6;
  for (const o of ov.outlines) { if (vis(o)) { path(o.p, true); ctx.stroke(); } }
  ctx.setLineDash([]);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.strokeStyle = pal.bg; ctx.fillStyle = pal.label;
  const taken = [];
  for (const p of ov.places) {
    if (s < (PLACE_MIN_S[p.kind] ?? 1)) continue;
    const x = sx(p.x), y = sy(p.y); if (x < -60 || y < -20 || x > W + 60 || y > H + 20) continue;
    const size = PLACE_FONT[p.kind] || 11; ctx.font = `${p.kind === 'city' || p.kind === 'town' ? 600 : 500} ${size}px "Inter",sans-serif`;
    const w = ctx.measureText(p.name).width / 2 + 4, h = size / 2 + 3;
    if (taken.some((t) => Math.abs(t.x - x) < t.w + w && Math.abs(t.y - y) < t.h + h)) continue;
    taken.push({ x, y, w, h }); ctx.strokeText(p.name, x, y); ctx.fillText(p.name, x, y);
  }
}

/**
 * view: {cx, cy, s} (Weltkoordinaten in m, s = px je m)
 * opts: {pal, R, tol, posts, sel, focus, labels, labelSize, dim, overview, center, sealGeo, entrances}
 *   sealGeo: { inside, leak } als Strecken [x1, y1, x2, y2, …] für das Overlay „Gesperrter Bereich“ (ADR-0007)
 *   entrances: offene Zugänge [{ x, y }], rot markiert
 *   marks: projizierte Markierungen (marks.js, project), msel: gewählte, draft: Markierung im Entstehen, gray: Schwarzweiß
 *   grid: UTMREF-Gitter aus grid.js (gridLines), gridLeft/gridTop: Rand für die Beschriftung; measure: laufende Messung
 *   markScale: Vergrößerung von Markierungen und Zeichen (Druck: Pixel je Millimeter durch 4, damit Zeichen 7, 10 und 14 mm groß werden)
 *   overview: projizierte Übersichtsebene { roads, water, places, outlines } oder null
 *   center: false, solange kein Mittelpunkt gesetzt ist (dann weder Kreis noch Markierung)
 */
export function renderMap(ctx, W, H, dpr, view, data, opts) {
  const pal = opts.pal, s = view.s;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, W, H);
  if (!data && !opts.overview) return;
  const sx = (x) => (x - view.cx) * s + W / 2, sy = (y) => (y - view.cy) * s + H / 2;
  const vb = [view.cx - W / 2 / s - 30, view.cy - H / 2 / s - 30, view.cx + W / 2 / s + 30, view.cy + H / 2 / s + 30];
  const vis = (f) => { const b = bb(f); return b[2] >= vb[0] && b[0] <= vb[2] && b[3] >= vb[1] && b[1] <= vb[3]; };
  const path = (p, close) => { ctx.beginPath(); ctx.moveTo(sx(p[0]), sy(p[1])); for (let i = 2; i < p.length; i += 2) ctx.lineTo(sx(p[i]), sy(p[i + 1])); if (close) ctx.closePath(); };
  if (opts.overview && (!data || s < DETAIL_MIN)) drawOverview(ctx, opts.overview, sx, sy, s, W, H, pal, vis, path);
  if (!data || s < DETAIL_MIN) { drawGrid(ctx, opts.grid, sx, sy, W, H, { left: opts.gridLeft, top: opts.gridTop }); drawCenter(ctx, sx, sy, s, W, H, pal, opts, []); return; }

  for (const a of data.area) { const k = AREA[a.k]; if (!k || !vis(a)) continue; ctx.fillStyle = pal[k]; path(a.p, true); ctx.fill(); }
  for (const w of data.water) { if (!vis(w)) continue; if (w.k === 'a') { ctx.fillStyle = pal.water; path(w.p, true); ctx.fill(); } else { ctx.strokeStyle = pal.water; ctx.lineWidth = Math.max(1.5, 3 * s); path(w.p, false); ctx.stroke(); } }
  if (s >= 0.2) {
    // Alle Gebäude bilden einen Pfad, damit gemeinsame Wände ohne Naht bleiben. closePath wird in Chromium mit der
    // Länge des Pfads langsamer; bei 12 700 Gebäuden in Wuppertal kostete das 0,5 s je Bild (gemessen 29.11.2026).
    // Deshalb entstehen die Umrisse in Teilpfaden zu je 50 Gebäuden, die addPath zu einem Pfad zusammenfügt; das Bild
    // bleibt pixelgleich, ein Bild dauert dort 8 statt 530 ms.
    ctx.fillStyle = pal.bld; ctx.strokeStyle = pal.bldEdge; ctx.lineWidth = 0.6;
    const all = new Path2D(); let part = new Path2D(), n = 0;
    for (const b of data.bld) {
      if (!vis(b)) continue; const p = b.p;
      part.moveTo(sx(p[0]), sy(p[1])); for (let k = 2; k < p.length; k += 2) part.lineTo(sx(p[k]), sy(p[k + 1])); part.closePath();
      if (++n === 50) { all.addPath(part); part = new Path2D(); n = 0; }
    }
    all.addPath(part);
    ctx.fill(all); if (s > 0.6) ctx.stroke(all);
  }
  ctx.setLineDash([6, 4]); ctx.strokeStyle = pal.rail; ctx.lineWidth = 2;
  for (const r of data.rail) { if (vis(r)) { path(r.p, false); ctx.stroke(); } } ctx.setLineDash([]);

  const roads = data.roads.filter(vis);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.fillStyle = pal.road; ctx.strokeStyle = pal.casing; ctx.lineWidth = 1;
  for (const r of roads) if (r.area) { path(r.p, true); ctx.fill(); ctx.stroke(); }
  if (s >= 0.3) {
    ctx.strokeStyle = pal.minor; ctx.lineWidth = Math.max(1, 1.2 * Math.min(s, 2)); ctx.setLineDash([3, 3]);
    for (const r of roads) if (FOOT[r.hw] && !r.area) { path(r.p, false); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  const buckets = {};
  for (const r of roads) { if (FOOT[r.hw] || r.area) continue; if (s < 0.25 && (r.hw === 'service' || r.hw === 'track')) continue; (buckets[r.hw] = buckets[r.hw] || []).push(r); }
  const wpx = (hw) => Math.max(hw === 'track' || hw === 'service' ? 1.2 : 2, (ROAD_W[hw] || 3) * s * 1.6);
  ctx.strokeStyle = pal.casing;
  for (const hw of ORDER) for (const r of buckets[hw] || []) if (!r.tunnel) { ctx.lineWidth = wpx(hw) + 2; path(r.p, false); ctx.stroke(); }
  const bigCol = mix(pal.main, pal.road, 0.72);
  for (const hw of ORDER) {
    const big = /motorway|trunk|primary|secondary/.test(hw);
    for (const r of buckets[hw] || []) {
      ctx.strokeStyle = big ? bigCol : pal.road;
      if (r.tunnel) { ctx.setLineDash([5, 4]); ctx.strokeStyle = pal.minor; }
      ctx.lineWidth = wpx(hw); path(r.p, false); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  drawGrid(ctx, opts.grid, sx, sy, W, H, { left: opts.gridLeft, top: opts.gridTop });
  drawCenter(ctx, sx, sy, s, W, H, pal, opts, roads);
}

/** UTMREF-Gitter mit Beschriftung: Ostwerte am oberen, Nordwerte am linken Rand (ab left, top). */
export function drawGrid(ctx, g, sx, sy, W, H, o = {}) {
  if (!g) return;
  const k = o.scale || 1, left = o.left ?? 0, top = o.top ?? 0;
  ctx.save(); ctx.lineWidth = k;
  for (const l of g.lines) {
    ctx.strokeStyle = l.kind === 'Z' ? 'rgba(20,33,61,.8)' : 'rgba(20,33,61,.4)'; ctx.setLineDash(l.kind === 'Z' ? [8 * k, 5 * k] : []);
    ctx.beginPath(); l.pts.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
  }
  ctx.setLineDash([]); ctx.font = `500 ${11 * k}px "IBM Plex Mono",monospace`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  const cross = (P, ax, v) => { for (let i = 1; i < P.length; i++) { const a = P[i - 1][ax], b = P[i][ax]; if (a !== b && (a - v) * (b - v) <= 0) { const t = (v - a) / (b - a); return [P[i - 1][0] + t * (P[i][0] - P[i - 1][0]), P[i - 1][1] + t * (P[i][1] - P[i - 1][1])]; } } return null; };
  for (const l of g.lines) {
    if (l.kind === 'Z') continue;
    const P = l.pts.map(([x, y]) => [sx(x), sy(y)]), hit = l.kind === 'E' ? cross(P, 1, top + 10 * k) : cross(P, 0, left + 14 * k);
    if (!hit || hit[0] < left || hit[0] > W || hit[1] < top || hit[1] > H) continue;
    const t = gridLabel(l.value, g.step), w = ctx.measureText(t).width + 6 * k;
    ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillRect(hit[0] - w / 2, hit[1] - 7 * k, w, 14 * k);
    ctx.fillStyle = '#14213D'; ctx.fillText(t, hit[0], hit[1] + 0.5);
  }
  ctx.restore();
}

// Kreis, Straßennamen, Mittelpunkt und Posten (im Übersichtsmaßstab ohne Straßennamen)
function drawCenter(ctx, sx, sy, s, W, H, pal, opts, roads) {
  if (opts.center === false) return;
  const R = opts.R, cx = sx(0), cy = sy(0);
  if (R > 0) {
    if (opts.tol > 0) {
      ctx.beginPath(); ctx.arc(cx, cy, (R + opts.tol) * s, 0, Math.PI * 2); ctx.arc(cx, cy, Math.max(0, R - opts.tol) * s, 0, Math.PI * 2, true);
      ctx.fillStyle = hexA(pal.thw, 0.10); ctx.fill('evenodd');
    }
    ctx.beginPath(); ctx.arc(cx, cy, R * s, 0, Math.PI * 2); ctx.fillStyle = hexA(pal.thw, 0.06); ctx.fill();
    if (opts.ringStrong) {
      // Ausdruck: kräftige Linie mit hellem Saum, damit der Sperrradius auf jeder Karte unmissverständlich ist
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
      ctx.lineWidth = 4.5; ctx.strokeStyle = pal.thw; ctx.setLineDash([18, 8]); ctx.stroke(); ctx.setLineDash([]);
    } else { ctx.lineWidth = 2.5; ctx.strokeStyle = pal.thw; ctx.setLineDash([10, 6]); ctx.stroke(); ctx.setLineDash([]); }
  }
  if (opts.labels && s > 0.9) drawLabels(ctx, roads, sx, sy, s, W, H, pal, opts.labelSize || 12);

  // Overlay „Gesperrter Bereich“: abgeschirmte Wege innerhalb der Linie grün, Wege nach außen rot (Ampellogik, Maintainer)
  const segs = (a, color, w) => { if (!a || !a.length) return; ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); for (let i = 0; i < a.length; i += 4) { ctx.moveTo(sx(a[i]), sy(a[i + 1])); ctx.lineTo(sx(a[i + 2]), sy(a[i + 3])); } ctx.stroke(); };
  if (opts.sealGeo) { const w = Math.max(3, 5 * Math.min(s, 2)); segs(opts.sealGeo.inside, hexA(pal.safe, 0.6), w); segs(opts.sealGeo.leak, pal.main, w + 1); }
  if (opts.marks || opts.draft) drawMarks(ctx, opts.marks || [], sx, sy, s, { sel: opts.msel ?? -1, gray: opts.gray, draft: opts.draft, symbolImage: opts.symbolImage, scale: opts.markScale || 1 });
  if (opts.measure) drawMeasure(ctx, opts.measure, sx, sy);
  ctx.fillStyle = pal.thw; ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI * 2); ctx.fill();

  const posts = opts.posts || [];
  posts.forEach((p, i) => {
    const x = sx(p.x), y = sy(p.y);
    if (x < -30 || y < -30 || x > W + 30 || y > H + 30) return;
    const focus = opts.focus === i, sel = opts.sel === i, other = opts.focus != null && !focus;
    const ps = opts.postScale || 1, r = (focus ? 20 : sel ? 15 : other ? 9 : 11) * ps;
    if (p.members.length > 1 && !other) p.members.forEach((m) => { ctx.fillStyle = pal.post; ctx.beginPath(); ctx.arc(sx(m.x), sy(m.y), focus ? 4 : 3, 0, Math.PI * 2); ctx.fill(); });
    if (focus) { ctx.beginPath(); ctx.arc(x, y, r + 10, 0, Math.PI * 2); ctx.strokeStyle = pal.ink; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]); }
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = other || !p.cat ? '#8A909C' : pal.post; ctx.fill(); // einheitlich orange (Maintainer); ohne Weg: freier Posten, grau
    ctx.lineWidth = sel || focus ? 3.5 : 2; ctx.strokeStyle = sel ? pal.ink : '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `600 ${(focus ? 17 : sel ? 12.5 : other ? 9 : 11) * ps}px "IBM Plex Mono",monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(p.n), x, y + 0.5);
  });
  // Offene Zugänge: roter Ring mit Ausrufezeichen
  for (const e of opts.entrances || []) {
    const x = sx(e.x), y = sy(e.y);
    if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
    ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = pal.main; ctx.stroke();
    ctx.fillStyle = pal.main; ctx.font = '800 15px "Inter",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', x, y + 1);
  }
}

function drawLabels(ctx, roads, sx, sy, s, W, H, pal, size) {
  ctx.font = `500 ${size}px "Inter",sans-serif`; ctx.fillStyle = pal.label; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3; ctx.strokeStyle = pal.bg; const seen = {};
  for (const r of roads) {
    if (!r.name || FOOT[r.hw] || r.hw === 'track' || r.area || (r.hw === 'service' && s < 2)) continue;
    const p = r.p; let best = -1, bl = 0;
    for (let i = 0; i + 3 < p.length; i += 2) { const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); if (l > bl) { bl = l; best = i; } }
    if (bl * s < ctx.measureText(r.name).width + 16) continue;
    const mx = (p[best] + p[best + 2]) / 2, my = (p[best + 1] + p[best + 3]) / 2;
    const key = r.name + '|' + Math.round(mx * s / 220) + '|' + Math.round(my * s / 220);
    if (seen[key]) continue; seen[key] = 1;
    const x = sx(mx), y = sy(my); if (x < -50 || y < -50 || x > W + 50 || y > H + 50) continue;
    let a = Math.atan2(p[best + 3] - p[best + 1], p[best + 2] - p[best]); if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.strokeText(r.name, 0, 0); ctx.fillText(r.name, 0, 0); ctx.restore();
  }
}

// Rendert eine Karte als PNG-Daten-URL (für den Druck)
export function renderToDataURL(data, view, W, H, opts, dpr = 2) {
  const c = document.createElement('canvas'); c.width = W * dpr; c.height = H * dpr;
  const ctx = c.getContext('2d');
  renderMap(ctx, W, H, dpr, view, data, { ...opts, pal: opts.gray ? GRAY : LIGHT, labels: true });
  decor(ctx, W, H, view.s);
  return c.toDataURL('image/png');
}

// Nordpfeil und Maßstabsleiste
function decor(ctx, W, H, s) {
  const target = 160 / s, steps = [10, 20, 25, 50, 100, 200, 250, 500, 1000]; let m = steps[0]; steps.forEach((v) => { if (v <= target) m = v; });
  const len = m * s, x0 = 18, y0 = H - 22;
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(x0 - 8, y0 - 24, len + 16, 34);
  ctx.strokeStyle = '#14213D'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x0, y0 - 6); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0); ctx.lineTo(x0 + len, y0 - 6); ctx.stroke();
  ctx.fillStyle = '#14213D'; ctx.font = '500 13px "IBM Plex Mono",monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(m >= 1000 ? (m / 1000) + ' km' : m + ' m', x0 + len / 2, y0 - 8);
  const nx = W - 34, ny = 40;
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(nx, ny, 24, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#14213D'; ctx.beginPath(); ctx.moveTo(nx, ny - 18); ctx.lineTo(nx + 8, ny + 6); ctx.lineTo(nx, ny + 1); ctx.lineTo(nx - 8, ny + 6); ctx.closePath(); ctx.fill();
  ctx.font = '700 12px "Inter",sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', nx, ny + 19);
}
