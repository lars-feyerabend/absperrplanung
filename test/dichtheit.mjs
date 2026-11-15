// Prüft mit gespeicherten Overpass-Daten, ob jede berechnete Absperrlinie dicht ist:
// Von jedem Knoten innen darf über nicht gesperrte Wege kein Knoten weit außen erreichbar sein.
// Aufruf: npm test   (Daten: test/daten/thw-ov-aachen.json.gz, Stand 15.11.2026, © OpenStreetMap-Mitwirkende, ODbL)
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildArea } from '../src/osm.js';
import { buildNetwork, plan, total, POCKET_MAX } from '../src/plan.js';
import { makeDescriber } from '../src/describe.js';

const json = JSON.parse(gunzipSync(readFileSync(new URL('./daten/thw-ov-aachen.json.gz', import.meta.url))).toString('utf8'));
const data = buildArea(50.7573888, 6.1592696, json, {});
const net = buildNetwork(data);
const describe = makeDescriber(data, net);

let cases = 0, leaks = 0, empty = 0;
for (const tol of [0, 10, 25, 50]) for (const bt of [false, true]) for (let R = 50; R <= 1000; R += 10) {
  const opts = { tol, merge: 5, minPer: 2, bt };
  const { posts } = plan(net, R, opts);
  posts.forEach((p) => { if (!describe(p).text) empty++; });
  const lo = Math.max(0, R - tol), hi = R + tol;
  const blockedSeg = new Set(), blockedV = new Set();
  for (const p of posts) for (const m of p.members) { if (m.node) m.node.forEach((v) => blockedV.add(v)); else blockedSeg.add(m.seg); }
  const usable = (k) => { const r = net.roads[net.sr[k]]; return r.cat.on && !(bt && (r.bridge || r.tunnel)); };
  const seen = new Uint8Array(net.vx.length), st = [];
  for (let v = 0; v < net.vx.length; v++) if (net.d[v] < lo && !blockedV.has(v)) { seen[v] = 1; st.push(v); }
  let leak = -1;
  while (st.length && leak < 0) {
    const v = st.pop();
    if (net.d[v] > hi + POCKET_MAX) { leak = v; break; }
    for (const k of net.adj[v]) {
      if (!usable(k) || blockedSeg.has(k)) continue;
      const w = net.sa[k] === v ? net.sb[k] : net.sa[k];
      if (!seen[w] && !blockedV.has(w)) { seen[w] = 1; st.push(w); }
    }
  }
  cases++;
  if (leak >= 0) { leaks++; console.log(`Leck: Radius ${R} m, Verschiebung ${tol} m, Brücken ${bt ? 'ausgenommen' : 'gezählt'}: Knoten bei ${net.d[leak].toFixed(0)} m erreichbar`); }
}
const r300 = plan(net, 300, { tol: 25, merge: 5, minPer: 2, bt: false }).posts;
console.log(`${cases} Fälle geprüft, ${leaks} mit Leck, ${empty} Posten ohne Beschreibung. Bei 300 m: ${r300.length} Posten, ${total(r300)} Kräfte.`);
process.exit(leaks || empty ? 1 : 0);
