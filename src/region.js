// Liest Kartendaten um einen Mittelpunkt aus installierten Regionspaketen (ADR-0005).
// Ein Paket besteht aus Zellen (siehe tools/region-build.mjs). Geladen werden alle Zellen, die den
// Umkreis berühren; daraus entstehen dieselben Elemente, die früher die Overpass-Abfrage lieferte,
// im selben Umkreis. buildArea in osm.js macht daraus die Datenstruktur der App.
import { buildArea, projection } from './osm.js';
import { decodeLine } from './regionformat.js';

export const CELL_DLAT = 0.04, CELL_DLON = 0.06; // muss zu tools/region-build.mjs passen
// Umkreise der früheren Abfrage (osm.js, query): Wege 1,7 km, Gebäude und Adresspunkte 1,4 km.
// Overpass misst auf der Kugel, die App in einer lokalen Projektion, die um etwa 0,1 % längere Strecken
// ergibt. Der Zuschlag sorgt dafür, dass am Rand kein Weg fehlt, den die frühere Abfrage geliefert hätte.
export const R_WAYS = 1700, R_NEAR = 1400, R_MARGIN = 10;
const NATURAL = /^(wood|water)$/, WATERWAY = /^(river|stream|canal)$/, RAIL = /^(rail|light_rail|tram)$/;

// Adresspunkte von Gebäuden (Kennung nw…/nr…) liegen am Schwerpunkt. Die frühere Abfrage nahm ein Gebäude
// schon, wenn sein Umriss den Umkreis berührte; der Zuschlag deckt Gebäude bis etwa 200 m Ausdehnung ab.
const R_BUILDING_ADDR = 100;

// Radius, bis zu dem ein Objekt mit diesen Merkmalen aufgenommen wird; 0 heißt gar nicht.
function radiusFor(tags, isNode, id) {
  if (isNode) return tags['addr:housenumber'] || (tags.name && tags.amenity) ? R_NEAR + (/^n[wr]/.test(id) ? R_BUILDING_ADDR : 0) : 0;
  let r = 0;
  if (tags.building) r = R_NEAR;
  if (tags.highway || tags.landuse || NATURAL.test(tags.natural || '') || tags.leisure === 'park' || WATERWAY.test(tags.waterway || '') || RAIL.test(tags.railway || '')) r = R_WAYS;
  return r;
}

/** Schlüssel aller Zellen, die einen Kreis mit Radius r (m) um lat/lon berühren. */
export function cellsAround(lat, lon, r = R_WAYS + R_MARGIN) {
  const dLat = r / 111320, dLon = r / (111320 * Math.cos(lat * Math.PI / 180)), out = [];
  for (let a = Math.floor((lat - dLat) / CELL_DLAT); a <= Math.floor((lat + dLat) / CELL_DLAT); a++)
    for (let o = Math.floor((lon - dLon) / CELL_DLON); o <= Math.floor((lon + dLon) / CELL_DLON); o++) out.push(`${a}_${o}`);
  return out;
}

function segDist2(ax, ay, bx, by) { // Quadrat des Abstands des Ursprungs zur Strecke a–b
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? -(ax * dx + ay * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx, y = ay + t * dy; return x * x + y * y;
}

/**
 * Sammelt die Elemente um lat/lon aus Zelltexten.
 * readers: Liste von Funktionen (eine je installierter Region), die zu einem Zellschlüssel den
 * entpackten Text liefern oder null.
 */
export async function collectElements(lat, lon, readers) {
  const P = projection(lat, lon), keys = cellsAround(lat, lon), seen = new Set(), elements = [];
  for (const read of readers) {
    const texts = await Promise.all(keys.map((k) => read(k)));
    for (const text of texts) {
      if (!text) continue;
      for (const line of text.split('\n')) {
        if (!line) continue;
        const id = line.slice(0, line.indexOf('\t'));
        if (seen.has(id)) continue;
        const { tags, pts: geometry } = decodeLine(line);
        const isNode = id[0] === 'n', r = radiusFor(tags, isNode, id);
        if (!r || !geometry.length) continue;
        const r2 = (r + R_MARGIN) ** 2;
        if (isNode) {
          const { lat: a, lon: o } = geometry[0], p = P.toXY(a, o);
          if (p.x * p.x + p.y * p.y > r2) continue;
          seen.add(id); elements.push({ type: 'node', id, lat: a, lon: o, tags });
          continue;
        }
        let near = false, prev = P.toXY(geometry[0].lat, geometry[0].lon);
        if (geometry.length === 1) near = prev.x * prev.x + prev.y * prev.y <= r2;
        for (let i = 1; i < geometry.length && !near; i++) {
          const q = P.toXY(geometry[i].lat, geometry[i].lon);
          if (segDist2(prev.x, prev.y, q.x, q.y) <= r2) near = true;
          prev = q;
        }
        if (!near) continue;
        seen.add(id); elements.push({ type: 'way', id, tags, geometry });
      }
    }
  }
  return elements;
}

/** Schlüssel aller Zellen, die ein Rechteck in Breite und Länge berühren. */
export function cellsInBox(lat1, lon1, lat2, lon2, limit = Infinity) {
  const a1 = Math.floor(Math.min(lat1, lat2) / CELL_DLAT), a2 = Math.floor(Math.max(lat1, lat2) / CELL_DLAT);
  const o1 = Math.floor(Math.min(lon1, lon2) / CELL_DLON), o2 = Math.floor(Math.max(lon1, lon2) / CELL_DLON);
  if (![a1, a2, o1, o2].every(Number.isSafeInteger) || (a2 - a1 + 1) * (o2 - o1 + 1) > limit) return null;
  const out = [];
  for (let a = a1; a <= a2; a++)
    for (let o = o1; o <= o2; o++) out.push(`${a}_${o}`);
  return out;
}

/**
 * Kartendetails einer Zelle (ADR-0007): alle Objekte der Zelle, ohne Umkreis, in der Projektion um lat0/lon0, jedes
 * mit seiner Kennung. Nur zum Zeichnen; gerechnet wird weiter mit den Daten um den Mittelpunkt. Die App hält das
 * Ergebnis je Zelle vor (main.js), damit beim Verschieben und Zoomen keine Zelle zweimal gelesen wird.
 */
export function buildCell(lat0, lon0, text) {
  const elements = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const { id, tags, pts } = decodeLine(line);
    if (!pts.length) continue;
    if (id[0] === 'n') elements.push({ type: 'node', id, lat: pts[0].lat, lon: pts[0].lon, tags });
    else elements.push({ type: 'way', id, tags, geometry: pts });
  }
  return buildArea(lat0, lon0, { elements }, { source: 'ansicht', view: true });
}

const LISTS = ['roads', 'bld', 'area', 'water', 'rail', 'addr', 'poi'];
/**
 * Fügt die Kartendetails mehrerer Zellen (buildCell, null für eine fehlende Zelle) zu einem Ausschnitt zusammen.
 * Ein Weg, der in mehreren Zellen steht, kommt nur einmal vor, und zwar an der Stelle seines ersten Vorkommens.
 */
export function mergeCells(lat0, lon0, cells) {
  const data = { proj: projection(lat0, lon0), meta: { source: 'ansicht', view: true } };
  for (const list of LISTS) {
    const seen = new Set(), out = (data[list] = []);
    for (const c of cells) if (c) for (const o of c[list]) { if (seen.has(o.id)) continue; seen.add(o.id); out.push(o); }
  }
  return data;
}

/** Lädt die Daten um einen Mittelpunkt aus den Regionspaketen; meta beschreibt Herkunft und Stand. */
export async function loadAreaFromRegions(lat, lon, readers, meta = {}) {
  const elements = await collectElements(lat, lon, readers);
  return buildArea(lat, lon, { elements }, { source: 'region', ...meta });
}
