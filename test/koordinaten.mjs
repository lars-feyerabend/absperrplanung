// Prüft die Koordinaten-Eingabe (ADR-0006): UTMREF hin und zurück, Dezimalgrad, Fehleingaben.
// Aufruf: node test/koordinaten.mjs (läuft mit npm test)
import { toUTM, fromUTM, toUTMREF, fromUTMREF, parseCoords } from '../src/coords.js';
import { gridLines, gridLabel } from '../src/grid.js';
import { projection } from '../src/osm.js';

let fail = 0;
const ok = (cond, msg) => { if (!cond) { fail++; console.log('FEHLER: ' + msg); } };
const dist = (a, b) => { const k = 111320, dx = (a.lon - b.lon) * k * Math.cos(a.lat * Math.PI / 180), dy = (a.lat - b.lat) * k; return Math.hypot(dx, dy); };

const PUNKTE = [
  ['THW OV Aachen', 50.7573888, 6.1592696], ['Kölner Dom', 50.941278, 6.958281], ['Selfkant (Zone 31)', 51.0468, 5.8676],
  ['Berlin (Zone 33)', 52.5163, 13.3777], ['München', 48.1374, 11.5755], ['Flensburg', 54.7937, 9.4469], ['Zugspitze', 47.4211, 10.9853],
];
for (const [name, lat, lon] of PUNKTE) {
  const u = toUTM(lat, lon), back = fromUTM(u.zone, u.E, u.N, lat < 0);
  ok(dist({ lat, lon }, back) < 0.01, `${name}: UTM hin und zurück weicht ${dist({ lat, lon }, back).toFixed(3)} m ab`);
  for (const digits of [5, 4]) {
    const ref = toUTMREF(lat, lon, digits), p = fromUTMREF(ref), tol = digits === 5 ? 1.2 : 12;
    ok(p && dist({ lat, lon }, p) < tol, `${name}: ${ref} ergibt ${p ? dist({ lat, lon }, p).toFixed(2) + ' m Abweichung' : 'nichts'}`);
    const compact = ref.replace(/ /g, ''), q = fromUTMREF(compact);
    ok(q && dist(p, q) < 0.01, `${name}: ${compact} ohne Leerzeichen nicht erkannt`);
  }
}

const D = parseCoords('50.757389, 6.159270');
ok(D && D.kind === 'dezimal' && Math.abs(D.lat - 50.757389) < 1e-9 && Math.abs(D.lon - 6.15927) < 1e-9, 'Dezimalgrad mit Punkt und Komma');
const D2 = parseCoords('50,757389 6,159270');
ok(D2 && Math.abs(D2.lat - 50.757389) < 1e-9, 'Dezimalgrad mit Dezimalkomma');
ok(parseCoords('50.757389 6.159270'), 'Dezimalgrad mit Leerzeichen');
ok(parseCoords('50.7574°, 6.1593°'), 'Dezimalgrad mit Gradzeichen');
const U = parseCoords(toUTMREF(50.7573888, 6.1592696));
ok(U && U.kind === 'utmref' && dist(U, { lat: 50.7573888, lon: 6.1592696 }) < 1.2, 'UTMREF über parseCoords');
for (const t of ['Eckenerstraße 52', 'Aachen', '52078', '12 34', '95.1, 6.2', '50.7, 200.1', '32U LB 1234 567', '']) ok(!parseCoords(t), `„${t}“ fälschlich als Koordinaten erkannt`);

// UTMREF-Gitter bei Aachen über die Zonengrenze 31/32 (6° Ost) hinweg
{
  const P = projection(50.77, 6.0), g = gridLines(P, [-4000, -3000, 4000, 3000], 0.1);
  ok(g && g.step === 1000, `Gitterstufe bei 0,1 px/m: ${g?.step}`);
  ok(g.lines.some((l) => l.kind === 'Z') && g.lines.some((l) => l.zone === 31) && g.lines.some((l) => l.zone === 32), 'Gitter beider Zonen samt Grenze');
  const bad = g.lines.filter((l) => l.kind !== 'Z').some((l) => l.pts.some(([x, y]) => { const [, lon] = P.toLL(x, y); return l.zone === 31 ? lon > 6 + 1e-6 : lon < 6 - 1e-6; }));
  ok(!bad, 'Gitterlinien enden an der Zonengrenze');
  const e = g.lines.find((l) => l.kind === 'E' && l.zone === 32), mid = e.pts[Math.floor(e.pts.length / 2)], [la, lo] = P.toLL(mid[0], mid[1]);
  ok(Math.abs(toUTM(la, lo).E - e.value) < 0.5, 'Ostlinie liegt auf ihrem Ostwert');
  ok(gridLabel(299000, 1000) === '99' && gridLabel(299500, 100) === '995', 'Beschriftung nach UTMREF');
  ok(gridLines(P, [-4000, -3000, 4000, 3000], 0.002) === null, 'Kein Gitter im Übersichtsmaßstab');
}

console.log(fail ? `${fail} Fehler.` : 'Koordinaten: alle Prüfungen bestanden.');
process.exit(fail ? 1 : 0);
