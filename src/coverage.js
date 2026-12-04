// Abdeckung durch installierte Regionen (ADR-0006, Entscheidung 5): Liegt der ganze Umkreis um einen
// Mittelpunkt in den Umrissen der geladenen Regionen? Umrisse im .poly-Format von Geofabrik.

/** Liest eine .poly-Datei: Liste von Ringen { hole, pts: [[lon, lat], ...] }. */
export function parsePoly(text, { strict = false } = {}) {
  const rings = []; let cur = null, hole = false;
  const invalid = () => { throw new Error('Der Regionsumriss ist ungültig.'); };
  let ended = false;
  for (const raw of String(text).split('\n').slice(1)) {
    const s = raw.trim(); if (!s) continue;
    if (strict && ended) invalid();
    if (s === 'END') {
      if (cur) {
        if (strict && (cur.length < 4 || cur[0].some((v, i) => v !== cur.at(-1)[i]) ||
            new Set(cur.map((p) => p.join(','))).size < 3)) invalid();
        rings.push({ hole, pts: cur }); cur = null;
      } else ended = true;
      continue;
    }
    const m = s.split(/\s+/);
    if (cur && m.length === 2 && !isNaN(+m[0]) && !isNaN(+m[1])) {
      if (strict && (Math.abs(+m[0]) > 180 || Math.abs(+m[1]) > 90)) invalid();
      cur.push([+m[0], +m[1]]);
    }
    else if (!cur) { cur = []; hole = s.startsWith('!'); }
    else if (strict) invalid();
  }
  if (strict && (!ended || cur || !rings.some((ring) => !ring.hole))) invalid();
  return rings;
}

function inRing(pts, lon, lat) {
  let k = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) k = !k;
  }
  return k;
}
/** Liegt der Punkt in einem Umriss (äußere Ringe minus Löcher)? */
export function inPoly(rings, lon, lat) {
  let inside = false;
  for (const r of rings) if (!r.hole && inRing(r.pts, lon, lat)) inside = true;
  for (const r of rings) if (r.hole && inRing(r.pts, lon, lat)) return false;
  return inside;
}

/**
 * Prüft, ob der Kreis mit Radius r (m) um lat/lon ganz in der Vereinigung der Umrisse liegt.
 * Geprüft werden Mittelpunkt und 72 Punkte auf dem Rand; eine Lücke, die schmaler als etwa 150 m ist,
 * kann dabei durchrutschen. Liefert { covered, outside: [{lat, lon}] } mit den Randpunkten außerhalb.
 */
export function coverage(polys, lat, lon, r) {
  const pts = [[lat, lon]];
  for (let k = 0; k < 72; k++) {
    const t = k * Math.PI / 36;
    pts.push([lat + r * Math.cos(t) / 111320, lon + r * Math.sin(t) / (111320 * Math.cos(lat * Math.PI / 180))]);
  }
  const outside = pts.filter(([a, o]) => !polys.some((rings) => inPoly(rings, o, a))).map(([a, o]) => ({ lat: a, lon: o }));
  return { covered: outside.length === 0, outside };
}

const METERS = 111320, TURN = 2 * Math.PI, EPS = 1e-6;
const dot = ([x, y], [u, v]) => x * u + y * v;
const cross = ([x, y], [u, v]) => x * v - y * u;
const delta = ([x, y], [u, v]) => [x - u, y - v];
const along = ({ a, d }, t) => [a[0] + t * d[0], a[1] + t * d[1]];

function edgesInCircle(polys, toXY, r, angles) {
  const edges = [];
  for (const rings of polys) for (const { pts } of rings) {
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = toXY(pts[j]), b = toXY(pts[i]);
      if ([0, 1].some((k) => Math.min(a[k], b[k]) > r || Math.max(a[k], b[k]) < -r)) continue;
      const d = delta(b, a), length2 = dot(d, d);
      if (length2 <= EPS ** 2) continue;
      const closest = -dot(a, d) / length2;
      const distance2 = cross(a, d) ** 2 / length2;
      if (distance2 > r * r) continue;
      const half = Math.sqrt((r * r - distance2) / length2);
      const edge = { a, d, length2, start: Math.max(0, closest - half), end: Math.min(1, closest + half) };
      if (edge.start > edge.end) continue;
      for (const t of [closest - half, closest + half]) if (t >= 0 && t <= 1) {
        const [x, y] = along(edge, t);
        angles.push((Math.atan2(y, x) + TURN) % TURN);
      }
      if (edge.start < edge.end) edges.push(edge);
    }
  }
  return edges;
}

function edgeCuts(edge, edges) {
  const cuts = [edge.start, edge.end];
  for (const other of edges) {
    if (other === edge) continue;
    const gap = delta(other.a, edge.a), det = cross(edge.d, other.d);
    if (Math.abs(det) > EPS ** 2) {
      const t = cross(gap, other.d) / det, u = cross(gap, edge.d) / det;
      if (t > edge.start && t < edge.end && u >= other.start && u <= other.end) cuts.push(t);
    } else if (Math.abs(cross(gap, edge.d)) <= EPS * Math.sqrt(edge.length2)) {
      for (const u of [other.start, other.end]) {
        const t = dot(delta(along(other, u), edge.a), edge.d) / edge.length2;
        if (t > edge.start && t < edge.end) cuts.push(t);
      }
    }
  }
  return cuts.sort((a, b) => a - b);
}

/** Prüft bei neuen Paketen die Vereinigung der Umrisse einschließlich Lücken ohne Kontakt zum Kreisrand. */
export function completeCoverage(polys, lat, lon, r) {
  const xScale = METERS * Math.cos(lat * Math.PI / 180);
  const toXY = ([x, y]) => [(x - lon) * xScale, (y - lat) * METERS];
  const toLL = (x, y) => ({ lon: lon + x / xScale, lat: lat + y / METERS });
  const inside = (x, y) => { const p = toLL(x, y); return polys.some((rings) => inPoly(rings, p.lon, p.lat)); };
  const angles = [0, TURN], edges = edgesInCircle(polys, toXY, r, angles);
  angles.sort((a, b) => a - b);
  const outside = [];
  // Zwischen zwei Schnitten mit dem Rand kann der Kreis nur ganz innen oder ganz außen liegen.
  for (let i = 1; i < angles.length; i++) {
    if ((angles[i] - angles[i - 1]) * r <= EPS) continue;
    const t = (angles[i] + angles[i - 1]) / 2, x = r * Math.cos(t), y = r * Math.sin(t);
    if (!inside(x, y)) outside.push(toLL(x, y));
  }
  if (outside.length) return { covered: false, outside };
  if (!inside(0, 0)) return { covered: false, interior: true };

  // Eine freiliegende Kante im Inneren begrenzt ein Loch. Geteilte Kanten und überdeckte Löcher
  // zählen nur, wenn auf einer Seite wirklich Fläche fehlt.
  for (const edge of edges) {
    const cuts = edgeCuts(edge, edges), length = Math.sqrt(edge.length2);
    for (let i = 1; i < cuts.length; i++) {
      if ((cuts[i] - cuts[i - 1]) * length <= EPS) continue;
      const point = along(edge, (cuts[i - 1] + cuts[i]) / 2);
      let step = Math.min(0.1, (r - Math.hypot(...point)) / 2);
      for (const other of edges) {
        const t = dot(delta(point, other.a), other.d) / other.length2;
        const d = Math.hypot(...delta(point, along(other, Math.min(other.end, Math.max(other.start, t)))));
        if (d > EPS) step = Math.min(step, d / 2);
      }
      if (step <= EPS / 2) continue;
      const [x, y] = point, dx = -edge.d[1] * step / length, dy = edge.d[0] * step / length;
      if (!inside(x + dx, y + dy) || !inside(x - dx, y - dy)) return { covered: false, interior: true };
    }
  }
  return { covered: true };
}
