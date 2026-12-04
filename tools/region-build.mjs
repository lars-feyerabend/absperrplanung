// Baut aus einem OSM-Auszug (PBF, etwa von Geofabrik) das Regionspaket der App (ADR-0005).
// osmium filtert und liefert Geometrien, dieses Skript verteilt sie auf ein Raster von Zellen
// und legt eine Übersichtsebene und einen Suchindex an.
//
// Aufruf: node tools/region-build.mjs --pbf <auszug.osm.pbf> --out <ordner> [--osmium <pfad>] [--name <Name>]
//
// Ergebnis im Ordner (alle Dateien brotli-komprimiert):
//   cells/<zeile>_<spalte>.br   Objekte je Zelle im Zeilenformat aus src/regionformat.js
//   overview.json.br            vereinfachte Hauptstraßen, Gewässer, Ortsnamen
//   search.json.br              Adressen, Straßen, Einrichtungen, Orte
//   meta.json                   Raster, Umfang, Zählungen, Laufzeiten, Zellverzeichnis mit Prüfsummen
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, appendFileSync, readdirSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as Z } from 'node:zlib';
import { tmpdir } from 'node:os';
import { FORMAT_VERSION, TAG_KEYS, encodeLine, isPolygon } from '../src/regionformat.js';

// Etwa 4,4 × 4,2 km in Aachen; muss zu src/region.js passen. Gemessen am Regierungsbezirk Köln: 10 % kleiner
// als 2 × 2 km, weil weniger lange Wege in mehreren Zellen stehen; Laden um einen Mittelpunkt 140 statt 70 ms.
export const CELL_DLAT = 0.04, CELL_DLON = 0.06;
export const cellKey = (lat, lon) => `${Math.floor(lat / CELL_DLAT)}_${Math.floor(lon / CELL_DLON)}`;

// Dieselben Merkmale wie die frühere Overpass-Abfrage (src/osm.js, query), dazu Orte für die Übersicht
// und Multipolygone für Flächen, die als Relation erfasst sind.
const FILTER = [
  'w/highway', 'w/building', 'w/landuse', 'w/natural=wood,water', 'w/leisure=park',
  'w/waterway=river,stream,canal', 'w/railway=rail,light_rail,tram',
  'n/addr:housenumber', 'n/amenity', 'n/place',
  'r/building', 'r/landuse', 'r/natural=wood,water', 'r/leisure=park',
  'w/amenity', 'r/amenity', // nur für die Suche (Krankenhaus, Schule, Kirche als Fläche), nicht für die Zellen
];
// Was in die Zellen kommt: dieselben Wege und Flächen wie bei der früheren Overpass-Abfrage
const FOR_CELLS = (t) => !!(t.highway || t.building || t.landuse || /^(wood|water)$/.test(t.natural || '') || t.leisure === 'park'
  || /^(river|stream|canal)$/.test(t.waterway || '') || /^(rail|light_rail|tram)$/.test(t.railway || ''));
// Jeder Weg genau einmal als Linie (auch geschlossene), Multipolygon-Relationen als Fläche.
const EXPORT_CONFIG = { attributes: { type: true, id: true }, linear_tags: true, area_tags: false, include_tags: TAG_KEYS };
// Vereinfachung der Umrisse in Metern: Gebäude fein, große Flächen gröber. Straßen bleiben unverändert.
const SIMPLIFY_BUILDING = 0.3, SIMPLIFY_AREA = 1;
const BROTLI = { params: { [Z.BROTLI_PARAM_QUALITY]: 9 } };

const OVERVIEW_HW = /^(motorway|trunk|primary|secondary|tertiary)$/;
const PLACE = /^(city|town|village|suburb|hamlet)$/;

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
  if (!o.pbf || !o.out) { console.error('Aufruf: node tools/region-build.mjs --pbf <auszug.osm.pbf> --out <ordner> [--osmium <pfad>] [--name <Name>]'); process.exit(2); }
  return o;
}

const q7 = (v) => Math.round(v * 1e7);
// Koordinatenliste [[lon, lat], ...] als ganzzahlige Deltas [lat0, lon0, dlat1, dlon1, ...] (Übersichtsebene)
function encode(coords) {
  const out = []; let pa = 0, po = 0;
  for (const [lon, lat] of coords) { const a = q7(lat), o = q7(lon); out.push(a - pa, o - po); pa = a; po = o; }
  return out;
}
function bbox(coords) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [lon, lat] of coords) { if (lat < a) a = lat; if (lat > c) c = lat; if (lon < b) b = lon; if (lon > d) d = lon; }
  return [a, b, c, d];
}
function cellsOf([a, b, c, d]) {
  const r0 = Math.floor(a / CELL_DLAT), r1 = Math.floor(c / CELL_DLAT), c0 = Math.floor(b / CELL_DLON), c1 = Math.floor(d / CELL_DLON), out = [];
  for (let r = r0; r <= r1; r++) for (let k = c0; k <= c1; k++) out.push(`${r}_${k}`);
  return out;
}
// Douglas-Peucker in grober lokaler Projektion (Meter); Anfang und Ende bleiben, auch bei geschlossenen Ringen
function simplify(coords, tol) {
  if (coords.length < 4) return coords;
  const k = Math.cos(coords[0][1] * Math.PI / 180) * 111320, m = 111320;
  const xy = coords.map(([lon, lat]) => [lon * k, lat * m]), keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const st = [[0, coords.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(); let best = -1, bd = tol;
    const [ax, ay] = xy[i], [bx, by] = xy[j], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    for (let n = i + 1; n < j; n++) {
      const [px, py] = xy[n]; let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy); if (d > bd) { bd = d; best = n; }
    }
    if (best >= 0) { keep[best] = 1; st.push([i, best], [best, j]); }
  }
  const out = coords.filter((_, n) => keep[n]);
  return out.length >= 4 || out.length === coords.length ? out : coords; // ein Ring braucht mindestens drei Ecken
}
// Suchindex mit Koordinaten auf 1e-5 Grad (etwa 1 m), Adressen gruppiert nach Straße, PLZ und Ort:
// { addr: [schlüssel, [hausnummer, dLat, dLon, ...], ...], streets: [[name, [[lat, lon], ...]], ...],
//   poi: [[name, art, lat, lon], ...], places: [[name, art, lat, lon], ...] }
function searchIndex(s) {
  const q5 = (v) => Math.round(v / 100), groups = new Map(), seen = new Set();
  for (const [st, hn, pc, city, a, o] of s.addr) {
    const key = `${st}|${pc}|${city}`, u = `${key}|${hn}|${q5(a)}|${q5(o)}`;
    if (seen.has(u)) continue; seen.add(u);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([hn, q5(a), q5(o)]);
  }
  const addr = [];
  for (const [key, list] of groups) {
    list.sort((x, y) => x[1] - y[1]);
    const flat = []; let pa = 0, po = 0;
    for (const [hn, a, o] of list) { flat.push(hn, a - pa, o - po); pa = a; po = o; }
    addr.push(key, flat);
  }
  return {
    addr,
    streets: [...s.streets].map(([n, l]) => [n, l.map(([a, o]) => [q5(a), q5(o)])]),
    poi: s.poi.map(([n, t, a, o]) => [n, t, q5(a), q5(o)]),
    places: s.places.map(([n, t, a, o]) => [n, t, q5(a), q5(o)]),
  };
}
const centroid = (coords) => { let x = 0, y = 0; for (const [lon, lat] of coords) { x += lon; y += lat; } return [x / coords.length, y / coords.length]; };

export async function buildRegion(options) {
  const work = mkdtempSync(join(options.workDir || tmpdir(), 'region-build-'));
  try { return await buildPackage(options, work); }
  finally { rmSync(work, { recursive: true, force: true }); }
}

async function buildPackage({ pbf, out, osmium = process.env.OSMIUM_PATH || 'osmium', name = '', onProgress = () => {} }, work) {
  const t = { start: Date.now() };
  rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'cells'), { recursive: true });
  const header = (key) => { try { return execFileSync(osmium, ['fileinfo', '-g', key, pbf], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  const source = { timestamp: header('header.option.osmosis_replication_timestamp'), sequence: Number(header('header.option.osmosis_replication_sequence_number')) || null, base_url: header('header.option.osmosis_replication_base_url') };

  onProgress({ phase: 'filtern' });
  const filtered = join(work, 'gefiltert.osm.pbf');
  execFileSync(osmium, ['tags-filter', '-O', '--no-progress', pbf, ...FILTER, '-o', filtered]);
  t.filter = Date.now();

  onProgress({ phase: 'aufbereiten' });
  const cfg = join(work, 'export.json'); writeFileSync(cfg, JSON.stringify(EXPORT_CONFIG));
  const proc = spawn(osmium, ['export', '--no-progress', '-c', cfg, '-u', 'type_id', '-f', 'geojsonseq', '-x', 'print_record_separator=false', filtered], { stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = new Promise((resolve) => proc.once('close', resolve));
  proc.once('error', (e) => { stderr += e.message; });
  let stderr = ''; proc.stderr.on('data', (d) => { stderr += d; });

  const buf = new Map(); let bufBytes = 0;
  const flush = () => { for (const [k, s] of buf) appendFileSync(join(out, 'cells', k + '.txt'), s); buf.clear(); bufBytes = 0; };
  const put = (keys, line) => { for (const k of keys) { buf.set(k, (buf.get(k) || '') + line); bufBytes += line.length; } if (bufBytes > 64e6) flush(); };

  const ov = { roads: [], water: [], places: [] };
  const search = { addr: [], streets: new Map(), poi: [], places: [] };
  const count = { lines: 0, roads: 0, buildings: 0, areas: 0, addr: 0, poi: 0, places: 0, skipped: 0, relationRings: 0 };
  let bb = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (b) => { if (b[0] < bb[0]) bb[0] = b[0]; if (b[1] < bb[1]) bb[1] = b[1]; if (b[2] > bb[2]) bb[2] = b[2]; if (b[3] > bb[3]) bb[3] = b[3]; };
  const addAddr = (tags, lon, lat) => { count.addr++; search.addr.push([tags['addr:street'] || tags['addr:place'] || '', tags['addr:housenumber'], tags['addr:postcode'] || '', tags['addr:city'] || '', q7(lat), q7(lon)]); };

  const rl = createInterface({ input: proc.stdout, crlfDelay: Infinity });
  for await (const raw of rl) {
    if (!raw) continue; count.lines++;
    const f = JSON.parse(raw), g = f.geometry, p = f.properties || {}, id = String(f.id);
    const tags = {}; for (const k of TAG_KEYS) if (p[k] !== undefined) tags[k] = p[k];
    if (g.type === 'Point') {
      const [lon, lat] = g.coordinates;
      const isAddr = !!tags['addr:housenumber'], isPoi = !!(tags.name && tags.amenity), isPlace = !!(tags.name && PLACE.test(tags.place || ''));
      if (!isAddr && !isPoi && !isPlace) { count.skipped++; continue; }
      if (isAddr || isPoi) put([cellKey(lat, lon)], encodeLine(id, tags, [g.coordinates]) + '\n');
      if (isAddr) addAddr(tags, lon, lat);
      if (isPoi) { count.poi++; search.poi.push([tags.name, tags.amenity, q7(lat), q7(lon)]); }
      if (isPlace) { count.places++; search.places.push([tags.name, tags.place, q7(lat), q7(lon)]); ov.places.push([tags.name, tags.place, q7(lat), q7(lon)]); }
      grow([lat, lon, lat, lon]);
      continue;
    }
    // Linien aus Wegen; Flächen nur aus Multipolygon-Relationen (jeder äußere Ring als eigenes Objekt)
    let rings, oid = id;
    if (g.type === 'LineString') rings = [g.coordinates];
    else if (g.type === 'Polygon') rings = [g.coordinates[0]];
    else if (g.type === 'MultiPolygon') rings = g.coordinates.map((poly) => poly[0]);
    else { count.skipped++; continue; }
    let isRel = g.type !== 'LineString';
    // Ein geschlossener Weg mit area=yes kommt von osmium nur als Fläche (Kennung a + doppelte Weg-ID).
    // Die frühere Abfrage lieferte ihn als Weg, deshalb wird er hier wieder ein Weg mit seiner eigenen Kennung.
    if (isRel && Number(id.slice(1)) % 2 === 0) { oid = 'w' + Number(id.slice(1)) / 2; rings = rings.slice(0, 1); isRel = false; }
    if (isRel && tags.highway) { count.skipped++; continue; } // Straßenflächen aus Relationen kannte die frühere Abfrage nicht
    rings.forEach((coords, n) => {
      if (coords.length < 2) return;
      const rid = isRel ? `${oid}.${n}` : oid, b = bbox(coords);
      if (tags.name && tags.amenity && n === 0) { const c = centroid(coords); count.poi++; search.poi.push([tags.name, tags.amenity, q7(c[1]), q7(c[0])]); }
      if (!FOR_CELLS(tags)) return;
      grow(b);
      // Die Adresse eines Gebäudes wird ein eigener Punkt am Schwerpunkt des vollen Umrisses (Kennung n + Weg-Kennung).
      // So verschiebt die Vereinfachung des Umrisses die Adresse nicht, und die Ortsbeschreibung bleibt wie bei Overpass.
      // Nur bei Gebäuden: Eine große Fläche mit Adresse (etwa ein Gewerbegebiet) bliebe sonst mit ihrem fernen
      // Schwerpunkt außerhalb des Umkreises, obwohl die frühere Abfrage sie über ihren Rand mitlieferte.
      let own = tags;
      if (tags['addr:housenumber'] && !tags.highway) { const c = centroid(coords); addAddr(tags, c[0], c[1]); }
      if (tags['addr:housenumber'] && tags.building && !tags.highway) {
        const c = centroid(coords), at = {}; own = {};
        for (const [k, v] of Object.entries(tags)) (k.startsWith('addr:') ? at : own)[k] = v;
        put([cellKey(c[1], c[0])], encodeLine('n' + rid, at, [c]) + '\n');
      }
      const geo = isPolygon(rid, own) ? simplify(coords, own.building ? SIMPLIFY_BUILDING : SIMPLIFY_AREA) : coords;
      put(cellsOf(b), encodeLine(rid, own, geo) + '\n');
      if (isRel) count.relationRings++;
      if (tags.highway) {
        count.roads++;
        if (OVERVIEW_HW.test(tags.highway)) ov.roads.push([tags.highway, encode(simplify(coords, 15))]);
        if (tags.name && tags.area !== 'yes') {
          const c = centroid(coords), s = search.streets.get(tags.name) || [];
          if (!s.some(([a, o]) => Math.abs(a - q7(c[1])) < 3e4 && Math.abs(o - q7(c[0])) < 4.5e4)) s.push([q7(c[1]), q7(c[0])]); // ein Eintrag je Straße und etwa 3 km
          search.streets.set(tags.name, s);
        }
      } else if (tags.building) count.buildings++;
      else count.areas++;
      if ((tags.waterway === 'river' || tags.waterway === 'canal') && !isRel) ov.water.push(['l', encode(simplify(coords, 25))]);
      if (tags.natural === 'water' && Math.abs(b[2] - b[0]) * Math.abs(b[3] - b[1]) > 4e-6) ov.water.push(['a', encode(simplify(coords, 25))]); // ab etwa 3 ha
    });
  }
  const code = await closed;
  if (code !== 0) throw new Error('osmium export: ' + stderr.trim());
  flush();
  t.export = Date.now();

  onProgress({ phase: 'packen' });
  let cellBytes = 0, cellCount = 0;
  const cellDirectory = {};
  for (const f of readdirSync(join(out, 'cells'))) {
    const p = join(out, 'cells', f), br = brotliCompressSync(readFileSync(p), BROTLI);
    writeFileSync(p.replace(/\.txt$/, '.br'), br); rmSync(p); cellBytes += br.length; cellCount++;
    cellDirectory[f.slice(0, -4)] = createHash('sha256').update(br).digest('hex');
  }
  const ovBr = brotliCompressSync(JSON.stringify(ov), { params: { [Z.BROTLI_PARAM_QUALITY]: 11 } }); // klein, die höchste Stufe kostet hier nur Sekunden
  writeFileSync(join(out, 'overview.json.br'), ovBr);
  const sBr = brotliCompressSync(JSON.stringify(searchIndex(search)), BROTLI);
  writeFileSync(join(out, 'search.json.br'), sBr);
  t.pack = Date.now();

  const meta = {
    format: FORMAT_VERSION, name, cell: { dlat: CELL_DLAT, dlon: CELL_DLON }, bbox: bb, source, count,
    bytes: { cells: cellBytes, overview: ovBr.length, search: sBr.length }, cells: cellCount, cellDirectory,
    seconds: { filter: (t.filter - t.start) / 1000, export: (t.export - t.filter) / 1000, pack: (t.pack - t.export) / 1000, total: (t.pack - t.start) / 1000 },
    built: new Date().toISOString(),
  };
  writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}

// Direkt aufgerufen (nicht importiert)? realpath, weil /tmp unter macOS ein Verweis auf /private/tmp ist.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const o = args();
  if (!existsSync(o.pbf)) { console.error('Datei fehlt: ' + o.pbf); process.exit(2); }
  const meta = await buildRegion({ pbf: o.pbf, out: o.out, osmium: o.osmium, name: o.name, onProgress: (s) => console.error('…', s.phase) });
  console.log(JSON.stringify(meta, null, 2));
}
