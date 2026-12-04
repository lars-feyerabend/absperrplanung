// Zeilenformat der Zellen eines Regionspakets (ADR-0005), gemeinsam für tools/region-build.mjs und src/region.js.
//
// Eine Zeile je Objekt: Kennung, Tab, Merkmale, Tab, Koordinaten.
// - Kennung: n<id> Knoten, w<id> Weg, r<id>.<k> äußerer Ring k einer Multipolygon-Relation.
// - Merkmale: Einträge aus Kurzbuchstabe und Wert, getrennt durch U+001F.
// - Koordinaten: ganze Zahlen, durch Komma getrennt, als Differenz zum vorigen Punkt, Breite vor Länge.
//   Straßen, Bahn, Gewässerlinien und Knoten auf 1e-7 Grad (wie OSM selbst, damit gemeinsame Knoten
//   gemeinsam bleiben), Flächen und Gebäude auf 1e-6 Grad (etwa 10 cm) und ohne den wiederholten Schlusspunkt.
export const FORMAT_VERSION = 2;
export const CELL_KEY = /^-?\d+_-?\d+$/;
export const CELL_DIGEST = /^[a-f0-9]{64}$/;
export const GENERATION_ID = /^\d{16}-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const LEGACY_GENERATION_ID = /^legacy-[a-f0-9]{64}$/;

const validRegionId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 200;

export function validGenerationRef(ref) {
  return validRegionId(ref?.id) && typeof ref.generation === 'string' &&
    (GENERATION_ID.test(ref.generation) || LEGACY_GENERATION_ID.test(ref.generation));
}

export function validSequence(sequence) {
  return Number.isSafeInteger(sequence) && sequence > 0;
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export function replicationTimestamp({ sequence, timestamp }) {
  if (!validSequence(sequence) || typeof timestamp !== 'string' || !TIMESTAMP.test(timestamp)) return null;
  const time = Date.parse(timestamp);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** Ableitbar aus den Metadaten neuer und alter Pakete und aus den Referenzen in einer Planungsdatei. */
export function mapStand(ref) {
  if (!validRegionId(ref?.id)) return null;
  const { id, sequence, sha256 } = ref, timestamp = replicationTimestamp(ref);
  if (timestamp) return { id, sequence, timestamp };
  if (typeof sha256 === 'string' && CELL_DIGEST.test(sha256)) return { id, sha256 };
  return null;
}

const KEY = {
  highway: 'h', name: 'n', ref: 'r', bridge: 'b', tunnel: 't', service: 's', area: 'a', building: 'B', landuse: 'l',
  natural: 'N', leisure: 'L', waterway: 'w', railway: 'R', 'addr:housenumber': 'H', 'addr:street': 'S', 'addr:place': 'P',
  'addr:postcode': 'Z', 'addr:city': 'C', amenity: 'A', place: 'p',
};
const NAME = Object.fromEntries(Object.entries(KEY).map(([k, v]) => [v, k]));
export const TAG_KEYS = Object.keys(KEY);
const SEP = '\u001f';
const clean = (v) => String(v).replace(/[\t\n\u001f]/g, ' ');

/** Fläche oder Gebäude (gröbere Koordinaten, kein Schlusspunkt) statt Linie oder Knoten. */
export const isPolygon = (id, tags) => id[0] !== 'n' && !tags.highway && !tags.railway && !tags.waterway;

/** coords: [[lon, lat], ...] (Knoten: ein Punkt). Liefert eine Zeile ohne Zeilenumbruch. */
export function encodeLine(id, tags, coords) {
  const poly = isPolygon(id, tags), f = poly ? 1e6 : 1e7;
  let pts = coords.map(([lon, lat]) => [Math.round(lat * f), Math.round(lon * f)]);
  if (poly && pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts = pts.slice(0, -1);
  const out = []; let pa = 0, po = 0;
  for (const [a, o] of pts) { out.push(a - pa, o - po); pa = a; po = o; }
  const t = Object.entries(tags).filter(([k]) => KEY[k]).map(([k, v]) => KEY[k] + clean(v)).join(SEP);
  return `${id}\t${t}\t${out.join(',')}`;
}

/** Liefert { id, tags, pts: [{ lat, lon }, ...] }; Flächen bekommen ihren Schlusspunkt zurück. */
export function decodeLine(line) {
  const t1 = line.indexOf('\t'), t2 = line.indexOf('\t', t1 + 1);
  const id = line.slice(0, t1), tags = {};
  if (t2 > t1 + 1) for (const e of line.slice(t1 + 1, t2).split(SEP)) tags[NAME[e[0]]] = e.slice(1);
  const nums = line.slice(t2 + 1).split(','), poly = isPolygon(id, tags), f = poly ? 1e6 : 1e7, pts = [];
  let a = 0, o = 0;
  for (let i = 0; i + 1 < nums.length; i += 2) { a += +nums[i]; o += +nums[i + 1]; pts.push({ lat: a / f, lon: o / f }); }
  if (poly && pts.length > 2) pts.push(pts[0]);
  return { id, tags, pts };
}
