// Prüft Zeilenformat, Lader und Suche der Regionspakete (ADR-0005) ohne osmium:
// Die gespeicherte Overpass-Antwort um den OV Aachen wird in Zellen geschrieben und wieder gelesen.
// Erwartet: dieselben Posten über alle Radien und dieselben Ortsbeschreibungen wie direkt aus der Antwort.
// Mit REGION_DIR=<Ordner eines gebauten Pakets> läuft zusätzlich der Abgleich gegen echte Paketdaten.
// Aufruf: node test/region.mjs (läuft mit npm test)
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildArea } from '../src/osm.js';
import { buildNetwork, plan, total } from '../src/plan.js';
import { makeDescriber } from '../src/describe.js';
import { encodeLine, decodeLine, isPolygon } from '../src/regionformat.js';
import { loadAreaFromRegions, cellsAround, CELL_DLAT, CELL_DLON } from '../src/region.js';
import { cellDirectory, readRegionCells } from '../electron/region-package.mjs';
import { prepareIndex, search, norm } from '../src/search.js';

const LAT = 50.7573888, LON = 6.1592696, OPTS = { tol: 25, merge: 5, minPer: 2, bt: false };
let fail = 0;
const ok = (cond, msg) => { if (!cond) { fail++; console.log('FEHLER: ' + msg); } };
const json = JSON.parse(gunzipSync(readFileSync(new URL('./daten/thw-ov-aachen.json.gz', import.meta.url))).toString('utf8'));

// 1. Zeilenformat: Knoten und Straßen verlustfrei auf 1e-7, Flächen auf 1e-6 mit Schlusspunkt
{
  const road = encodeLine('w1', { highway: 'residential', name: 'Eckener\tstraße' }, [[6.1592696, 50.7573888], [6.1600001, 50.7580002]]);
  const d = decodeLine(road);
  ok(d.tags.name === 'Eckener straße' && d.tags.highway === 'residential', 'Merkmale einer Straße');
  ok(d.pts[1].lat.toFixed(7) === '50.7580002' && d.pts[1].lon.toFixed(7) === '6.1600001', 'Straße verlustfrei auf 1e-7');
  const ring = [[6.1, 50.1], [6.1001, 50.1], [6.1001, 50.1001], [6.1, 50.1]];
  const p = decodeLine(encodeLine('w2', { building: 'yes' }, ring));
  ok(isPolygon('w2', { building: 'yes' }) && p.pts.length === 4 && p.pts[0] === p.pts[3], 'Gebäude bekommt seinen Schlusspunkt zurück');
}

// 2. Overpass-Antwort in Zellen schreiben (wie tools/region-build.mjs, ohne Vereinfachung) und wieder laden
const cells = new Map();
const cellsOf = (pts) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [lon, lat] of pts) { a = Math.min(a, lat); c = Math.max(c, lat); b = Math.min(b, lon); d = Math.max(d, lon); }
  const out = [];
  for (let r = Math.floor(a / CELL_DLAT); r <= Math.floor(c / CELL_DLAT); r++) for (let k = Math.floor(b / CELL_DLON); k <= Math.floor(d / CELL_DLON); k++) out.push(`${r}_${k}`);
  return out;
};
for (const e of json.elements) {
  const tags = e.tags || {};
  if (e.type === 'node') { const k = cellsOf([[e.lon, e.lat]]); k.forEach((x) => cells.set(x, (cells.get(x) || '') + encodeLine('n' + e.id, tags, [[e.lon, e.lat]]) + '\n')); continue; }
  const pts = e.geometry.map((g) => [g.lon, g.lat]);
  // Gebäudeadresse als eigener Punkt wie im Bauskript
  let own = tags;
  if (tags['addr:housenumber'] && tags.building && !tags.highway) {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length, at = {}; own = {};
    for (const [k, v] of Object.entries(tags)) (k.startsWith('addr:') ? at : own)[k] = v;
    cellsOf([[cx, cy]]).forEach((x) => cells.set(x, (cells.get(x) || '') + encodeLine('nw' + e.id, at, [[cx, cy]]) + '\n'));
  }
  cellsOf(pts).forEach((x) => cells.set(x, (cells.get(x) || '') + encodeLine('w' + e.id, own, pts) + '\n'));
}
const A = buildArea(LAT, LON, json, {});
const B = await loadAreaFromRegions(LAT, LON, [async (k) => cells.get(k) || null]);
ok(B.roads.length === A.roads.length, `Straßen: ${A.roads.length} direkt, ${B.roads.length} aus Zellen`);
ok(B.addr.length === A.addr.length, `Adressen: ${A.addr.length} direkt, ${B.addr.length} aus Zellen`);
const nA = buildNetwork(A), nB = buildNetwork(B), dA = makeDescriber(A, nA), dB = makeDescriber(B, nB);
let radii = 0, texts = 0, textsSame = 0;
for (let r = 0; r <= 1000; r += 10) {
  const pa = plan(nA, r, OPTS).posts, pb = plan(nB, r, OPTS).posts;
  if (pa.length === pb.length && total(pa) === total(pb)) radii++;
  if (r % 250 === 0) pa.forEach((p, i) => { texts++; if (pb[i] && dA(p).text === dB(pb[i]).text) textsSame++; });
}
ok(radii === 101, `Posten aus Zellen bei ${101 - radii} von 101 Radien anders`);
ok(textsSame === texts, `Ortsbeschreibungen aus Zellen: ${texts - textsSame} von ${texts} anders`);

// 3. Suche auf einem kleinen Index
{
  const ix = prepareIndex({
    addr: ['Eckenerstraße|52078|Aachen', ['52', 5075738, 615929, '54', 3, 2], 'Theaterplatz|52062|Aachen', ['1', 5077248, 608732]],
    streets: [['Eckenerstraße', [[5075700, 615900]]]], poi: [['Aachener Dom', 'place_of_worship', 5077474, 608396]], places: [['Aachen', 'city', 5077585, 608386]],
  });
  const r1 = search([ix], 'eckenerstr. 52, aachen');
  ok(r1[0]?.label === 'Eckenerstraße 52' && Math.abs(r1[0].lat - 50.75738) < 1e-6, 'Adresse mit Abkürzung und Ort');
  ok(search([ix], 'Eckenerstrasse 54')[0]?.label === 'Eckenerstraße 54', 'zweite Hausnummer über Differenzen');
  ok(search([ix], 'Aachener Dom')[0]?.sub === 'Kirche', 'Einrichtung mit deutscher Art');
  ok(search([ix], 'Aachen')[0]?.sub === 'Ort', 'Ort vor Straßen');
  ok(search([ix], 'Hauptstraße 1').length === 0, 'unbekannte Straße liefert nichts');
  ok(norm('Große Straße') === 'grosse strasse', 'Vereinheitlichung von ß');
}

// 4. Optional: echtes Paket (REGION_DIR) gegen die Overpass-Antwort vom 15.11.2026
if (process.env.REGION_DIR) {
  const dir = process.env.REGION_DIR;
  const meta = JSON.parse(readFileSync(dir + '/meta.json', 'utf8'));
  const region = { name: meta.name || dir };
  const directory = cellDirectory({ meta, region });
  ok(!!directory, 'Das Abgleichpaket besitzt ein Zellverzeichnis.');
  const { packs: [pack], issue } = await readRegionCells([{ packageDir: dir, region, directory }], cellsAround(LAT, LON));
  ok(!issue, issue);
  const R = await loadAreaFromRegions(LAT, LON, [async (k) => pack.texts[k] || null]);
  const nR = buildNetwork(R); let same = 0;
  for (let r = 0; r <= 1000; r += 10) { const pa = plan(nA, r, OPTS).posts, pr = plan(nR, r, OPTS).posts; if (pa.length === pr.length && total(pa) === total(pr)) same++; }
  ok(same === 101, `echtes Paket: Posten bei ${101 - same} von 101 Radien anders als am 15.11.`);
  console.log(`Echtes Paket ${dir}: ${same} von 101 Radien gleich.`);
}

console.log(fail ? `${fail} Fehler.` : 'Regionspaket: alle Prüfungen bestanden.');
process.exit(fail ? 1 : 0);
