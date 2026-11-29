// Prüft den Rechenkern der Planung von Hand (ADR-0007): Einrasten, Lücken-Prüfung, Übernahme und Speichern.
// Daten: gespeicherte Overpass-Antwort um den OV Aachen (test/daten/, Stand 15.11.2026, © OpenStreetMap-Mitwirkende, ODbL).
// Aufruf: node test/planung.mjs (läuft mit npm test)
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildArea } from '../src/osm.js';
import { buildNetwork, plan, seal, postAt, toPlanPosts, fromPlanPosts, numberPosts } from '../src/plan.js';
import { emptyPlan, createHistory, serialize, parse } from '../src/planung.js';
import { newMark, project, hitMark, hitHandle, insertVertex } from '../src/marks.js';

const LAT = 50.7573888, LON = 6.1592696;
const data = buildArea(LAT, LON, JSON.parse(gunzipSync(readFileSync(new URL('./daten/thw-ov-aachen.json.gz', import.meta.url))).toString('utf8')), {});
const net = buildNetwork(data), P = data.proj;
let fail = 0;
const ok = (cond, msg) => { if (!cond) { fail++; console.log('FEHLER: ' + msg); } };
const OPTS = { tol: 25, merge: 5, minPer: 2, bt: false };

// Rückgängig und Wiederholen
{
  const h = createHistory(), a = emptyPlan(); a.radius = 300;
  h.record(a); const b = { ...a, radius: 400 };
  const u = h.undo(b); ok(u && u.radius === 300, 'Rückgängig liefert den vorigen Stand');
  const r = h.redo(u); ok(r && r.radius === 400, 'Wiederholen liefert den späteren Stand');
  ok(!h.canRedo && h.canUndo, 'Stapel nach Wiederholen');
}

// Übernahme und Speichern halten die Linie dicht
let lostSeal = 0, roundTrip = 0;
for (let R = 50; R <= 1000; R += 50) {
  const posts = plan(net, R, OPTS).posts;
  const back = fromPlanPosts(toPlanPosts(posts, net, P), net, P, { minPer: 2, R });
  if (seal(net, back, R, OPTS.tol).open) lostSeal++;
  const file = serialize({ ...emptyPlan(), center: { lat: LAT, lon: LON, label: 'Test' }, radius: R, posts: toPlanPosts(posts, net, P) }, OPTS);
  const reopened = fromPlanPosts(parse(file).plan.posts, net, P, { minPer: 2, R });
  if (seal(net, reopened, R, OPTS.tol).open) roundTrip++;
}
ok(lostSeal === 0, `Übernahme berechneter Posten: bei ${lostSeal} Radien offene Zugänge`);
ok(roundTrip === 0, `Speichern und Öffnen: bei ${roundTrip} Radien offene Zugänge`);

// Linie nicht auf dem Kreis, etwa von der Polizei vorgegeben: Posten für einen anderen Radius berechnet,
// geprüft mit dem Radius der Planung. Die Linie ist geschlossen und muss als dicht gelten.
for (const [R2, R] of [[500, 300], [700, 400], [400, 250], [200, 300]]) {
  const posts = plan(net, R2, OPTS).posts;
  const s = seal(net, posts, R, OPTS.tol);
  ok(!s.open && !s.unchecked, `Linie bei ${R2} m, Radius ${R} m gilt als undicht (${s.open} offen)`);
}

// Löschen öffnet, Ersatz von Hand schließt
{
  const R = 300, posts = plan(net, R, OPTS).posts;
  let notOpened = 0, notClosed = 0, tried = 0;
  posts.forEach((p, i) => {
    const rest = posts.filter((_, j) => j !== i);
    const s = seal(net, rest, R, OPTS.tol);
    if (!s.open) notOpened++;
    if (p.members.length === 1 || p.junction?.size) {
      tried++;
      const repl = postAt(net, p.x, p.y, { minPer: 2, R });
      if (seal(net, [...rest, repl], R, OPTS.tol).open) notClosed++;
    }
  });
  ok(notOpened === 0, `Löschen eines Postens: ${notOpened} von ${posts.length} öffnen keine Lücke`);
  ok(tried > 0 && notClosed === 0, `Ersatz von Hand: ${notClosed} von ${tried} schließen die Lücke nicht`);
  const s = seal(net, posts.slice(1), R, OPTS.tol);
  ok(s.entrances.every((e) => Math.abs(Math.hypot(e.x, e.y) - R) < 60), 'Offene Zugänge liegen an der Kreislinie');
}

// Einrasten
{
  const posts = plan(net, 300, OPTS).posts, p = posts.find((q) => q.members.length === 1 && q.lead.name);
  const snapped = postAt(net, p.x + 5, p.y + 5, { minPer: 2, R: 300 });
  ok(snapped.lead && snapped.lead.name === p.lead.name, `Einrasten an „${p.lead.name}“ ergibt „${snapped.lead?.name}“`);
  const free = postAt(net, 5000, 5000, { minPer: 2, R: 300 });
  ok(free.free && !free.members.length, 'Weit weg vom Netz entsteht ein freier Posten');
  ok(numberPosts([snapped, free]).every((q, i) => q.n === i + 1), 'Nummerierung');
}

// Fehlender Knoten nach einer Aktualisierung
{
  const R = 300, posts = plan(net, R, OPTS).posts, pp = toPlanPosts(posts, net, P);
  const i = pp.findIndex((q) => q.blocks.segs.length && !q.blocks.nodes.length);
  pp[i] = { ...pp[i], blocks: { segs: pp[i].blocks.segs.map(() => ['0.0000000,0.0000000', '0.0000001,0.0000001']), nodes: [] } };
  const back = fromPlanPosts(pp, net, P, { minPer: 2, R });
  ok(back[i].lost, 'Posten mit fehlendem Knoten ist als verloren markiert');
  ok(seal(net, back, R, OPTS.tol).open >= 1, 'Verlorener Posten ergibt eine offene Lücke');
}

// Markierungen: Treffer, Anfasser, Eckpunkt einfügen
{
  const ll = (x, y) => P.toLL(x, y);
  const fl = newMark('flaeche', [ll(0, 0), ll(100, 0), ll(100, 100), ll(0, 100)], { id: 'm1' });
  const kr = newMark('kreis', [ll(300, 0)], { id: 'm2', r: 50 });
  const li = newMark('linie', [ll(-200, 0), ll(-100, 0)], { id: 'm3' });
  const PM = [fl, kr, li].map((m) => project(m, P));
  ok(hitMark(PM, 50, 50, 3) === 0, 'Treffer in einer gefüllten Fläche');
  ok(hitMark(PM, 350, 0, 3) === 1 && hitMark(PM, 300, 0, 3) === 1, 'Treffer am Rand und im Innern eines gefüllten Kreises');
  ok(hitMark(PM, -150, 2, 3) === 2 && hitMark(PM, -150, 10, 3) === -1, 'Treffer an einer Linie nur nahe daran');
  ok(hitHandle(PM[1], 350, 0, 3) === 1, 'Randanfasser des Kreises');
  ok(insertVertex(li, PM[2], -150, 1, 3, P) && li.pts.length === 3, 'Eckpunkt auf einer Linie eingefügt');
  ok(newMark('text', [ll(0, 0)], { text: 'Zufahrt' }).name === 'Zufahrt', 'Text heißt wie sein Inhalt');
}

// Dateiformat
{
  ok((() => { try { parse('{"app":"anderes"}'); return false; } catch { return true; } })(), 'Fremde Datei wird abgelehnt');
  const p = parse(serialize({ ...emptyPlan(), center: { lat: LAT, lon: LON, label: 'X' }, radius: 1200, marks: [{ id: 'm1', kind: 'flaeche', pts: [[50.75, 6.15], [50.76, 6.16], [50.75, 6.17]] }] }, OPTS));
  ok(p.plan.radius === 1000 && p.plan.marks.length === 1 && p.settings.tol === 25, 'Dateiformat hin und zurück, Radius auf 1 000 m begrenzt');
  // Beschädigte oder fremde Markierungen fallen beim Öffnen heraus
  const bad = parse(JSON.stringify({ app: 'absperrplanung', format: 1, center: { lat: LAT, lon: LON }, radius: 300, posts: [], marks: [
    { kind: 'rechteck', pts: [[50.75, 6.15]] }, { kind: 'unbekannt', pts: [[50.75, 6.15]] }, { kind: 'zeichen', symbol: '"><img onerror=x>', pts: [[50.75, 6.15]] },
    { kind: 'kreis', pts: [[50.75, 6.15]], r: 'x', color: 'lila', name: 'Sammelplatz' }, { kind: 'zeichen', symbol: 'thw-einheiten/zugtrupp', size: 'riesig', pts: [[50.75, 6.15]] },
  ] }));
  ok(bad.plan.marks.length === 2 && bad.plan.marks[0].color === 'rot' && bad.plan.marks[0].r === 0 && bad.plan.marks[1].size === 'm', `Beschädigte Markierungen beim Öffnen verworfen oder berichtigt (${bad.plan.marks.length} übrig)`);
}

console.log(fail ? `${fail} Fehler.` : 'Planung: alle Prüfungen bestanden.');
process.exit(fail ? 1 : 0);
