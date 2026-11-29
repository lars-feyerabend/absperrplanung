// Baut aus einem OSM-Auszug (PBF, etwa von Geofabrik) das Regionspaket der App (ADR-0005).
// osmium filtert und liefert Geometrien, dieses Skript verteilt sie auf ein Raster von Zellen
// und legt eine Übersichtsebene und einen Suchindex an.
//
// Aufruf: node tools/region-build.mjs --pbf <auszug.osm.pbf> --out <ordner> [--osmium <pfad>] [--name <Name>]
//
// Ergebnis im Ordner:
//   cells/<zeile>_<spalte>.json.gz   Objekte je Zelle, eine JSON-Zeile je Objekt: [id, tags, koordinaten]
//   overview.json.gz                 vereinfachte Hauptstraßen, Gewässer, Ortsnamen
//   search.json.gz                   Adressen, Straßen, Einrichtungen, Orte
//   meta.json                        Raster, Umfang, Zählungen, Laufzeiten
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, rmSync, writeFileSync, appendFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';

export const FORMAT_VERSION = 1;
export const CELL_DLAT = 0.02, CELL_DLON = 0.03; // etwa 2,2 × 2,1 km in Aachen
export const cellKey = (lat, lon) => `${Math.floor(lat / CELL_DLAT)}_${Math.floor(lon / CELL_DLON)}`;

// Dieselben Merkmale wie die frühere Overpass-Abfrage (src/osm.js, query), dazu Orte für die Übersicht
// und Multipolygone für Flächen, die als Relation erfasst sind.
const FILTER = [
  'w/highway', 'w/building', 'w/landuse', 'w/natural=wood,water', 'w/leisure=park',
  'w/waterway=river,stream,canal', 'w/railway=rail,light_rail,tram',
  'n/addr:housenumber', 'n/amenity', 'n/place',
  'r/building', 'r/landuse', 'r/natural=wood,water', 'r/leisure=park',
];
const KEEP_TAGS = ['highway', 'name', 'ref', 'bridge', 'tunnel', 'service', 'area', 'building', 'landuse', 'natural', 'leisure',
  'waterway', 'railway', 'addr:housenumber', 'addr:street', 'addr:place', 'addr:postcode', 'addr:city', 'amenity', 'place'];
// Jeder Weg genau einmal als Linie (auch geschlossene), Multipolygon-Relationen als Fläche.
const EXPORT_CONFIG = { attributes: { type: true, id: true }, linear_tags: true, area_tags: false, include_tags: KEEP_TAGS };

const OVERVIEW_HW = /^(motorway|trunk|primary|secondary|tertiary)$/;
const PLACE = /^(city|town|village|suburb|hamlet)$/;
const WATERWAY = /^(river|stream|canal)$/;
const RAIL = /^(rail|light_rail|tram)$/;
const NATURAL = /^(wood|water)$/;

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
  if (!o.pbf || !o.out) { console.error('Aufruf: node tools/region-build.mjs --pbf <auszug.osm.pbf> --out <ordner> [--osmium <pfad>] [--name <Name>]'); process.exit(2); }
  return o;
}

const q7 = (v) => Math.round(v * 1e7);
// Koordinatenliste [[lon, lat], ...] als ganzzahlige Deltas [lat0, lon0, dlat1, dlon1, ...]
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
// Douglas-Peucker in grober lokaler Projektion (Meter), für die Übersichtsebene
function simplify(coords, tol) {
  if (coords.length < 3) return coords;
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
  return coords.filter((_, n) => keep[n]);
}
const centroid = (coords) => { let x = 0, y = 0; for (const [lon, lat] of coords) { x += lon; y += lat; } return [x / coords.length, y / coords.length]; };

export async function buildRegion({ pbf, out, osmium = process.env.OSMIUM_PATH || 'osmium', name = '', onProgress = () => {} }) {
  const t = { start: Date.now() };
  const work = join(tmpdir(), `region-build-${process.pid}-${Date.now()}`); mkdirSync(work, { recursive: true });
  rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'cells'), { recursive: true });
  const header = (key) => { try { return execFileSync(osmium, ['fileinfo', '-g', key, pbf], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  const source = { file: pbf, timestamp: header('header.option.osmosis_replication_timestamp'), sequence: Number(header('header.option.osmosis_replication_sequence_number')) || null, base_url: header('header.option.osmosis_replication_base_url') };

  onProgress({ phase: 'filtern' });
  const filtered = join(work, 'gefiltert.osm.pbf');
  execFileSync(osmium, ['tags-filter', '-O', '--no-progress', pbf, ...FILTER, '-o', filtered]);
  t.filter = Date.now();

  onProgress({ phase: 'aufbereiten' });
  const cfg = join(work, 'export.json'); writeFileSync(cfg, JSON.stringify(EXPORT_CONFIG));
  const proc = spawn(osmium, ['export', '--no-progress', '-c', cfg, '-u', 'type_id', '-f', 'geojsonseq', '-x', 'print_record_separator=false', filtered], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = ''; proc.stderr.on('data', (d) => { stderr += d; });

  const buf = new Map(); let bufBytes = 0;
  const flush = () => { for (const [k, s] of buf) appendFileSync(join(out, 'cells', k + '.jsonl'), s); buf.clear(); bufBytes = 0; };
  const put = (keys, line) => { for (const k of keys) { buf.set(k, (buf.get(k) || '') + line); bufBytes += line.length; } if (bufBytes > 64e6) flush(); };

  const ov = { roads: [], water: [], places: [] };
  const search = { addr: [], streets: new Map(), poi: [], places: [] };
  const count = { lines: 0, roads: 0, buildings: 0, areas: 0, addr: 0, poi: 0, places: 0, skipped: 0, relationRings: 0 };
  let bb = [Infinity, Infinity, -Infinity, -Infinity];

  const rl = createInterface({ input: proc.stdout, crlfDelay: Infinity });
  for await (const raw of rl) {
    if (!raw) continue; count.lines++;
    const f = JSON.parse(raw), g = f.geometry, p = f.properties || {}, id = String(f.id);
    const tags = {}; for (const k of KEEP_TAGS) if (p[k] !== undefined) tags[k] = p[k];
    if (g.type === 'Point') {
      const [lon, lat] = g.coordinates;
      const isAddr = !!tags['addr:housenumber'], isPoi = !!(tags.name && tags.amenity), isPlace = !!(tags.name && PLACE.test(tags.place || ''));
      if (!isAddr && !isPoi && !isPlace) { count.skipped++; continue; }
      if (isAddr || isPoi) put([cellKey(lat, lon)], JSON.stringify([id, tags, [q7(lat), q7(lon)]]) + '\n');
      if (isAddr) { count.addr++; search.addr.push([tags['addr:street'] || tags['addr:place'] || '', tags['addr:housenumber'], tags['addr:postcode'] || '', tags['addr:city'] || '', q7(lat), q7(lon)]); }
      if (isPoi) { count.poi++; search.poi.push([tags.name, tags.amenity, q7(lat), q7(lon)]); }
      if (isPlace) { count.places++; search.places.push([tags.name, tags.place, q7(lat), q7(lon)]); ov.places.push([tags.name, tags.place, q7(lat), q7(lon)]); }
      if (lat < bb[0]) bb[0] = lat; if (lon < bb[1]) bb[1] = lon; if (lat > bb[2]) bb[2] = lat; if (lon > bb[3]) bb[3] = lon;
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
      if (b[0] < bb[0]) bb[0] = b[0]; if (b[1] < bb[1]) bb[1] = b[1]; if (b[2] > bb[2]) bb[2] = b[2]; if (b[3] > bb[3]) bb[3] = b[3];
      put(cellsOf(b), JSON.stringify([rid, tags, encode(coords)]) + '\n');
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
      if (tags['addr:housenumber'] && !tags.highway) {
        const c = centroid(coords); count.addr++;
        search.addr.push([tags['addr:street'] || tags['addr:place'] || '', tags['addr:housenumber'], tags['addr:postcode'] || '', tags['addr:city'] || '', q7(c[1]), q7(c[0])]);
      }
      if ((tags.waterway === 'river' || tags.waterway === 'canal') && !isRel) ov.water.push(['l', encode(simplify(coords, 25))]);
      if (tags.natural === 'water' && Math.abs(b[2] - b[0]) * Math.abs(b[3] - b[1]) > 4e-6) ov.water.push(['a', encode(simplify(coords, 25))]); // ab etwa 3 ha
    });
  }
  const code = await new Promise((r) => proc.on('close', r));
  if (code !== 0) throw new Error('osmium export: ' + stderr.trim());
  flush();
  t.export = Date.now();

  onProgress({ phase: 'packen' });
  let cellBytes = 0, cellCount = 0;
  for (const f of readdirSync(join(out, 'cells'))) {
    const p = join(out, 'cells', f), gz = gzipSync(readFileSync(p), { level: 6 });
    writeFileSync(p.replace(/\.jsonl$/, '.json.gz'), gz); rmSync(p); cellBytes += gz.length; cellCount++;
  }
  const ovGz = gzipSync(JSON.stringify(ov), { level: 9 });
  writeFileSync(join(out, 'overview.json.gz'), ovGz);
  const sGz = gzipSync(JSON.stringify({ addr: search.addr, streets: [...search.streets], poi: search.poi, places: search.places }), { level: 9 });
  writeFileSync(join(out, 'search.json.gz'), sGz);
  t.pack = Date.now();
  rmSync(work, { recursive: true, force: true });

  const meta = {
    format: FORMAT_VERSION, name, cell: { dlat: CELL_DLAT, dlon: CELL_DLON }, bbox: bb, source, count,
    bytes: { cells: cellBytes, overview: ovGz.length, search: sGz.length }, cells: cellCount,
    seconds: { filter: (t.filter - t.start) / 1000, export: (t.export - t.filter) / 1000, pack: (t.pack - t.export) / 1000, total: (t.pack - t.start) / 1000 },
    built: new Date().toISOString(),
  };
  writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2));
  return meta;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const o = args();
  if (!existsSync(o.pbf)) { console.error('Datei fehlt: ' + o.pbf); process.exit(2); }
  const meta = await buildRegion({ pbf: o.pbf, out: o.out, osmium: o.osmium, name: o.name, onProgress: (s) => console.error('…', s.phase) });
  console.log(JSON.stringify(meta, null, 2));
}
