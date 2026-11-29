// Abdeckung durch installierte Regionen (ADR-0006, Entscheidung 5): Liegt der ganze Umkreis um einen
// Mittelpunkt in den Umrissen der geladenen Regionen? Umrisse im .poly-Format von Geofabrik.

/** Liest eine .poly-Datei: Liste von Ringen { hole, pts: [[lon, lat], ...] }. */
export function parsePoly(text) {
  const rings = []; let cur = null, hole = false;
  for (const raw of String(text).split('\n').slice(1)) {
    const s = raw.trim(); if (!s) continue;
    if (s === 'END') { if (cur) { rings.push({ hole, pts: cur }); cur = null; } continue; }
    const m = s.split(/\s+/);
    if (cur && m.length === 2 && !isNaN(+m[0]) && !isNaN(+m[1])) cur.push([+m[0], +m[1]]);
    else if (!cur) { cur = []; hole = s.startsWith('!'); }
  }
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
