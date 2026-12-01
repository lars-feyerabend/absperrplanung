// Prüft mit gespeicherten Overpass-Daten, ob jede berechnete Absperrlinie dicht ist:
// Von jedem Knoten innen darf über nicht gesperrte Wege kein Knoten weit außen erreichbar sein.
// Die Prüfung ist seal() aus src/plan.js, dieselbe, die die App für die Lücken-Prüfung nutzt (ADR-0007).
// Aufruf: npm test   (Daten: test/daten/thw-ov-aachen.json.gz, Stand 15.11.2026, © OpenStreetMap-Mitwirkende, ODbL)
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildArea } from '../src/osm.js';
import { buildNetwork, plan, total, seal, blockedBy, POCKET_MAX } from '../src/plan.js';
import { makeDescriber } from '../src/describe.js';

const json = JSON.parse(gunzipSync(readFileSync(new URL('./daten/thw-ov-aachen.json.gz', import.meta.url))).toString('utf8'));
const data = buildArea(50.7573888, 6.1592696, json, {});
const net = buildNetwork(data);
const describe = makeDescriber(data, net);

let cases = 0, leaks = 0, empty = 0, unchecked = 0, wrongStatus = 0;
for (const tol of [0, 10, 25, 50]) for (const bt of [false, true]) for (let R = 50; R <= 1000; R += 10) {
  const { posts } = plan(net, R, { tol, merge: 5, minPer: 2, bt });
  posts.forEach((p) => { if (!describe(p).text) empty++; });
  const s = seal(net, posts, R, tol, { bt });
  cases++;
  // Zusätzlich die strenge Prüfung der Berechnung selbst: Auch keine Ausbuchtung, die mehr als POCKET_MAX
  // über R + tol hinausreicht, darf von innen erreichbar sein. seal() lässt Sackgassen jenseits der Linie zu,
  // die Berechnung sperrt sie trotzdem; diese Prüfung hält das fest.
  const { segs, nodes } = blockedBy(posts), lo = Math.max(0, R - tol), hi = R + tol;
  const usable = (k) => { const r = net.roads[net.sr[k]]; return r.cat.on && !(bt && (r.bridge || r.tunnel)); };
  const seen = new Uint8Array(net.vx.length), st = [];
  for (let v = 0; v < net.vx.length; v++) if (net.d[v] < lo && !nodes.has(v)) { seen[v] = 1; st.push(v); }
  let strict = false;
  while (st.length && !strict) {
    const v = st.pop(); if (net.d[v] > hi + POCKET_MAX) { strict = true; break; }
    for (const k of net.adj[v]) { if (!usable(k) || segs.has(k)) continue; const w = net.sa[k] === v ? net.sb[k] : net.sa[k]; if (!seen[w] && !nodes.has(w)) { seen[w] = 1; st.push(w); } }
  }
  if (strict) { leaks++; console.log(`Streng: Radius ${R} m, Verschiebung ${tol} m, Brücken ${bt ? 'ausgenommen' : 'gezählt'}: Ausbuchtung von innen erreichbar`); }
  if (s.unchecked) unchecked++;
  // Bei 50 m Radius und 50 m Verschiebung hat die Prüfung keinen Innenbereich.
  if (s.unchecked !== (R === tol)) wrongStatus++;
  if (s.open) { leaks++; console.log(`Leck: Radius ${R} m, Verschiebung ${tol} m, Brücken ${bt ? 'ausgenommen' : 'gezählt'}: ${s.open} offene Zugänge`); }
}
const r300 = plan(net, 300, { tol: 25, merge: 5, minPer: 2, bt: false }).posts;
console.log(`${cases} Fälle geprüft, ${leaks} mit Leck, ${empty} Posten ohne Beschreibung, ${unchecked} nicht prüfbar. Bei 300 m: ${r300.length} Posten, ${total(r300)} Kräfte.`);
process.exit(leaks || empty || wrongStatus ? 1 : 0);
