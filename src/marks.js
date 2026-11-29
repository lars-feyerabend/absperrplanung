// Markierungen (ADR-0007): Linie, Pfeil, Fläche, Rechteck, Kreis und Text, frei gestaltet. Gespeichert in Breite
// und Länge, gezeichnet und getroffen in Metern der lokalen Projektion. Bildschirm und Druck nutzen dasselbe Zeichnen.
import { colorById, inkOf, fillPattern } from './palette.js';

export const KINDS = { linie: 'Linie', pfeil: 'Pfeil', flaeche: 'Fläche', rechteck: 'Rechteck', kreis: 'Kreis', text: 'Text', zeichen: 'Taktisches Zeichen' };
// Taktische Zeichen haben eine feste Größe auf Bildschirm und Papier (ADR-0007), in drei Stufen, in Pixeln
export const SYMBOL_PX = { s: 28, m: 40, l: 56 };
export const HAS_FILL = new Set(['flaeche', 'rechteck', 'kreis']);
const LINE_W = 3, HEAD = 14, HANDLE = 5;

/** Neue Markierung; pts in Breite und Länge, r in Metern (nur Kreis). */
export function newMark(kind, pts, { id, n = 1, r = 0, text = '', symbol = null } = {}) {
  if (kind === 'zeichen') return { id, kind, name: symbol?.name || 'Zeichen', symbol: symbol?.id, size: 'm', color: 'schwarz', fill: 'keine', line: 'voll', pts, r: 0, text: '' };
  return {
    id, kind, name: kind === 'text' ? (text || 'Text') : `${KINDS[kind]} ${n}`,
    color: kind === 'text' ? 'schwarz' : 'rot', fill: HAS_FILL.has(kind) ? 'transparent' : 'keine', line: 'voll',
    arrow: 'ende', pts, r, text: kind === 'text' ? (text || 'Text') : '',
  };
}

/** Rechnet eine Markierung in Meter um: { m, P: [[x, y], …], r }. */
export function project(m, proj) {
  return { m, P: m.pts.map(([lat, lon]) => { const p = proj.toXY(lat, lon); return [p.x, p.y]; }), r: m.r || 0 };
}
const rectOf = (P) => { const [a, b] = P; return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; };
const outline = (pm) => (pm.m.kind === 'rechteck' ? rectOf(pm.P) : pm.P);

function hexA(c, a) { return `rgba(${parseInt(c.substr(1, 2), 16)},${parseInt(c.substr(3, 2), 16)},${parseInt(c.substr(5, 2), 16)},${a})`; }

/**
 * Zeichnet Markierungen. opts: { sel (Index), gray (Schwarzweiß), labels, draft: { kind, P, cursor }, scale,
 *   symbolImage(id, gray): geladenes Bild eines taktischen Zeichens oder null }
 * sx, sy rechnen Meter in Bildschirmpunkte um, s ist Pixel je Meter. scale vergrößert Strichstärken und Schrift (Druck).
 */
export function drawMarks(ctx, list, sx, sy, s, opts = {}) {
  const k = opts.scale || 1;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  list.forEach((pm, i) => drawOne(ctx, pm, sx, sy, s, k, opts.gray, i === opts.sel, opts.symbolImage));
  if (opts.labels !== false) list.forEach((pm) => { if (pm.m.kind !== 'text') label(ctx, pm, sx, sy, s, k, opts.gray); });
  if (opts.draft) drawDraft(ctx, opts.draft, sx, sy, s);
  if (opts.sel >= 0 && list[opts.sel]) handlesOf(list[opts.sel]).forEach(([x, y]) => { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#14213D'; ctx.lineWidth = 1.5; ctx.fillRect(sx(x) - HANDLE, sy(y) - HANDLE, HANDLE * 2, HANDLE * 2); ctx.strokeRect(sx(x) - HANDLE, sy(y) - HANDLE, HANDLE * 2, HANDLE * 2); });
  ctx.restore();
}

// Kräftige Fassung eines Zeichens: die feinen Linien der Vorlage werden verbreitert (das Bild mehrfach leicht versetzt
// gezeichnet) und bekommen einen weißen Saum, damit das Zeichen neben den Markierungen mit ihren breiten Strichen
// erkennbar bleibt. Zwischengespeichert je Bild und Größe in Gerätepixeln.
const boldCache = new WeakMap();
function boldSymbol(img, px) {
  const n = Math.max(16, Math.round(px)), pad = 0.08;
  let byImg = boldCache.get(img); if (!byImg) { byImg = new Map(); boldCache.set(img, byImg); }
  if (byImg.has(n)) return byImg.get(n);
  const S = Math.round(n * (1 + 2 * pad)), o = (S - n) / 2, ring = (c, r, steps) => { for (let i = 0; i < steps; i++) { const a = (i / steps) * Math.PI * 2; c.drawImage(img, o + Math.cos(a) * r, o + Math.sin(a) * r, n, n); } c.drawImage(img, o, o, n, n); };
  const bold = document.createElement('canvas'); bold.width = bold.height = S;
  ring(bold.getContext('2d'), Math.max(0.8, n * 0.016), 12);
  const halo = document.createElement('canvas'); halo.width = halo.height = S; const h = halo.getContext('2d');
  ring(h, Math.max(1.5, n * 0.045), 16); h.globalCompositeOperation = 'source-in'; h.fillStyle = '#fff'; h.fillRect(0, 0, S, S);
  h.globalCompositeOperation = 'source-over'; h.drawImage(bold, 0, 0);
  const res = { c: halo, pad };
  if (byImg.size > 12) byImg.delete(byImg.keys().next().value);
  byImg.set(n, res); return res;
}

function drawOne(ctx, pm, sx, sy, s, k, gray, sel, symbolImage) {
  const m = pm.m, ink = inkOf(m.color, gray), P = pm.P;
  if (!P.length) return;
  if (m.kind === 'zeichen') {
    const z = SYMBOL_PX[m.size || 'm'] * k, x = sx(P[0][0]), y = sy(P[0][1]), img = symbolImage?.(m.symbol, gray);
    // Schwarzweiß: das farbige Zeichen in Graustufen. Die Druckfassung des Projekts (weiß mit farbiger Kontur) war
    // in Graustufen zu blass, um auf der Karte erkennbar zu sein.
    if (img) { const b = boldSymbol(img, z * Math.abs(ctx.getTransform().a)); if (gray) ctx.filter = 'grayscale(1) contrast(1.15)'; ctx.drawImage(b.c, x - z / 2 - b.pad * z, y - z / 2 - b.pad * z, z * (1 + 2 * b.pad), z * (1 + 2 * b.pad)); ctx.filter = 'none'; }
    else { ctx.strokeStyle = '#8A909C'; ctx.lineWidth = 1.5; ctx.strokeRect(x - z / 2, y - z / 2, z, z); }
    if (sel) { ctx.strokeStyle = '#14213D'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.strokeRect(x - z / 2 - 3, y - z / 2 - 3, z + 6, z + 6); ctx.setLineDash([]); }
    return;
  }
  ctx.setLineDash(m.line === 'gestrichelt' ? [9 * k, 6 * k] : []);
  ctx.lineWidth = (sel ? LINE_W + 1.5 : LINE_W) * k; ctx.strokeStyle = ink;
  if (m.kind === 'text') {
    ctx.setLineDash([]);
    ctx.font = `600 ${15 * k}px "Inter",sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lines = String(m.text || '').split('\n'), lh = 18 * k, y0 = sy(P[0][1]) - (lines.length - 1) * lh / 2;
    lines.forEach((t, j) => { ctx.lineWidth = 4 * k; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.strokeText(t, sx(P[0][0]), y0 + j * lh); ctx.fillStyle = ink; ctx.fillText(t, sx(P[0][0]), y0 + j * lh); });
    if (sel) { ctx.strokeStyle = '#14213D'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); const w = Math.max(...lines.map((t) => ctx.measureText(t).width)) + 10; ctx.strokeRect(sx(P[0][0]) - w / 2, y0 - lh / 2 - 2, w, lh * lines.length + 4); }
    return;
  }
  ctx.beginPath();
  if (m.kind === 'kreis') ctx.arc(sx(P[0][0]), sy(P[0][1]), pm.r * s, 0, Math.PI * 2);
  else { const O = outline(pm); ctx.moveTo(sx(O[0][0]), sy(O[0][1])); for (let j = 1; j < O.length; j++) ctx.lineTo(sx(O[j][0]), sy(O[j][1])); if (HAS_FILL.has(m.kind)) ctx.closePath(); }
  if (HAS_FILL.has(m.kind) && m.fill !== 'keine') {
    const c = colorById(m.color);
    ctx.fillStyle = m.fill === 'schraffur' ? fillPattern(ctx, gray ? c.pattern : 'schraeg', ink, Math.round(10 * k)) : gray ? fillPattern(ctx, c.pattern, ink, Math.round(10 * k)) : hexA(ink, 0.22);
    ctx.fill();
  }
  ctx.stroke(); ctx.setLineDash([]);
  if (m.kind === 'pfeil' && P.length >= 2) {
    head(ctx, P[P.length - 2], P[P.length - 1], sx, sy, ink, k);
    if (m.arrow === 'beide') head(ctx, P[1], P[0], sx, sy, ink, k);
  }
}
function head(ctx, a, b, sx, sy, ink, k) {
  const x = sx(b[0]), y = sy(b[1]), ang = Math.atan2(y - sy(a[1]), x - sx(a[0])), h = HEAD * k;
  ctx.fillStyle = ink; ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x - h * Math.cos(ang - 0.42), y - h * Math.sin(ang - 0.42)); ctx.lineTo(x - h * Math.cos(ang + 0.42), y - h * Math.sin(ang + 0.42)); ctx.closePath(); ctx.fill();
}
/** Wo der Name einer Markierung steht: Mitte der Fläche oder Mitte der Linie. */
export function labelPoint(pm) {
  const m = pm.m, P = pm.P;
  if (m.kind === 'kreis') return [P[0][0], P[0][1]];
  if (HAS_FILL.has(m.kind)) { const O = outline(pm); return [O.reduce((t, p) => t + p[0], 0) / O.length, O.reduce((t, p) => t + p[1], 0) / O.length]; }
  if (P.length === 1) return P[0];
  const i = Math.floor((P.length - 1) / 2); return [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2];
}
function label(ctx, pm, sx, sy, s, k, gray) {
  if (!pm.m.name) return;
  const [x, y] = labelPoint(pm);
  // Taktische Zeichen sprechen für sich; ihr Name steht als Tooltip in der Karte und in der Legende, nicht darunter (Maintainer)
  if (pm.m.kind === 'zeichen') return;
  ctx.font = `600 ${12 * k}px "Inter",sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3.5 * k; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.strokeText(pm.m.name, sx(x), sy(y) - (pm.m.kind === 'kreis' ? 0 : 12 * k));
  ctx.fillStyle = inkOf(pm.m.color, gray); ctx.fillText(pm.m.name, sx(x), sy(y) - (pm.m.kind === 'kreis' ? 0 : 12 * k));
}
function drawDraft(ctx, d, sx, sy, s) {
  const P = d.cursor ? [...d.P, d.cursor] : d.P;
  if (!P.length) return;
  ctx.strokeStyle = '#003399'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.beginPath();
  if (d.kind === 'kreis' && P.length >= 2) ctx.arc(sx(P[0][0]), sy(P[0][1]), Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) * s, 0, Math.PI * 2);
  else if (d.kind === 'rechteck' && P.length >= 2) { const R = rectOf(P); ctx.moveTo(sx(R[0][0]), sy(R[0][1])); R.slice(1).forEach((p) => ctx.lineTo(sx(p[0]), sy(p[1]))); ctx.closePath(); }
  else { ctx.moveTo(sx(P[0][0]), sy(P[0][1])); P.slice(1).forEach((p) => ctx.lineTo(sx(p[0]), sy(p[1]))); if (d.kind === 'flaeche' && P.length > 2) ctx.closePath(); }
  ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#003399'; d.P.forEach((p) => { ctx.beginPath(); ctx.arc(sx(p[0]), sy(p[1]), 3.5, 0, Math.PI * 2); ctx.fill(); });
}

// ---------- Treffer und Anfasser (in Metern) ----------
function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}
function inside(px, py, O) {
  let c = false;
  for (let i = 0, j = O.length - 1; i < O.length; j = i++) { const [xi, yi] = O[i], [xj, yj] = O[j]; if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) c = !c; }
  return c;
}
/** Index der obersten Markierung an der Stelle wx, wy (Meter) oder −1; tol in Metern. */
export function hitMark(list, wx, wy, tol) {
  for (let i = list.length - 1; i >= 0; i--) {
    const pm = list[i], m = pm.m, P = pm.P;
    if (m.kind === 'text') { if (Math.abs(wx - P[0][0]) < tol * 4 && Math.abs(wy - P[0][1]) < tol * 1.6) return i; continue; }
    if (m.kind === 'zeichen') { const h = SYMBOL_PX[m.size || 'm'] / 2 * tol / 8; if (Math.abs(wx - P[0][0]) < h && Math.abs(wy - P[0][1]) < h) return i; continue; } // tol entspricht 8 Pixeln
    if (m.kind === 'kreis') { const d = Math.hypot(wx - P[0][0], wy - P[0][1]); if (Math.abs(d - pm.r) < tol || (m.fill !== 'keine' && d < pm.r)) return i; continue; }
    const O = outline(pm), closed = HAS_FILL.has(m.kind);
    for (let j = 0; j + 1 < O.length + (closed ? 1 : 0); j++) if (segDist(wx, wy, O[j], O[(j + 1) % O.length]) < tol) return i;
    if (closed && m.fill !== 'keine' && inside(wx, wy, O)) return i;
  }
  return -1;
}
/** Anfasser einer Markierung in Metern: Eckpunkte; beim Kreis Mittelpunkt und Rand, beim Text der Ankerpunkt. */
export function handlesOf(pm) {
  if (pm.m.kind === 'zeichen') return [];
  if (pm.m.kind === 'kreis') return [pm.P[0], [pm.P[0][0] + pm.r, pm.P[0][1]]];
  return pm.P;
}
export function hitHandle(pm, wx, wy, tol) {
  const H = handlesOf(pm);
  for (let i = H.length - 1; i >= 0; i--) if (Math.hypot(wx - H[i][0], wy - H[i][1]) < tol) return i;
  return -1;
}
/** Setzt Anfasser hi auf x, y (Meter); m wird geändert. */
export function moveHandle(m, pm, hi, x, y, proj) {
  if (m.kind === 'kreis' && hi === 1) { m.r = Math.max(1, Math.round(Math.hypot(x - pm.P[0][0], y - pm.P[0][1]))); return; }
  m.pts[hi] = proj.toLL(x, y);
}
/** Verschiebt die ganze Markierung um dx, dy (Meter) gegenüber ihrer Lage P0 (Meter). */
export function translate(m, P0, dx, dy, proj) { m.pts = P0.map(([x, y]) => proj.toLL(x + dx, y + dy)); }
/** Fügt bei Linie, Pfeil und Fläche einen Eckpunkt auf der Kante unter wx, wy ein; true, wenn eingefügt. */
export function insertVertex(m, pm, wx, wy, tol, proj) {
  if (!['linie', 'pfeil', 'flaeche'].includes(m.kind)) return false;
  const P = pm.P, closed = m.kind === 'flaeche';
  for (let j = 0; j + 1 < P.length + (closed ? 1 : 0); j++) {
    if (segDist(wx, wy, P[j], P[(j + 1) % P.length]) < tol) { m.pts.splice(j + 1, 0, proj.toLL(wx, wy)); return true; }
  }
  return false;
}
/** Kleinste Punktzahl je Art, damit eine Markierung gültig ist. */
export const MIN_PTS = { linie: 2, pfeil: 2, flaeche: 3, rechteck: 2, kreis: 2, text: 1, zeichen: 1 };

// ---------- Messen (vorübergehend, nicht Teil der Planung) ----------
/** Länge in Metern lesbar: unter 1 km in Metern, darüber in Kilometern mit zwei Nachkommastellen. */
export const fmtLen = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2).replace('.', ',')} km`);
export function measureLength(P) { let t = 0; for (let i = 1; i < P.length; i++) t += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return t; }
/** Zeichnet eine Messung { P: [[x, y], …], cursor, done }: Linie, Punkte und die Länge jeder Teilstrecke. */
export function drawMeasure(ctx, M, sx, sy) {
  const P = M.cursor && !M.done ? [...M.P, M.cursor] : M.P;
  if (!P.length) return;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const path = () => { ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); };
  path(); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 5; ctx.stroke();
  path(); ctx.strokeStyle = '#14213D'; ctx.lineWidth = 2; ctx.setLineDash(M.done ? [] : [7, 4]); ctx.stroke(); ctx.setLineDash([]);
  ctx.font = '500 12px "IBM Plex Mono",monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 1; i < P.length; i++) {
    const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); if (!d) continue;
    const x = (sx(P[i][0]) + sx(P[i - 1][0])) / 2, y = (sy(P[i][1]) + sy(P[i - 1][1])) / 2, t = fmtLen(d), w = ctx.measureText(t).width + 8;
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(x - w / 2, y - 9, w, 18); ctx.fillStyle = '#14213D'; ctx.fillText(t, x, y + 0.5);
  }
  M.P.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(sx(x), sy(y), 4, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#14213D'; ctx.stroke(); });
  ctx.restore();
}
