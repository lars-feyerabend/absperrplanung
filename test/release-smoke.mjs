// Prüft das gebaute Programm mit seinem osmium und einem einmaligen Datenordner.
// Aufruf mit Node 22: node test/release-smoke.mjs <Programm> <osmium aus demselben Paket>
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { publishGeneration } from '../electron/region-generations.mjs';
import { buildGeneration } from '../electron/worker.mjs';

const [exe, osmium] = process.argv.slice(2).map(p => resolve(p));
assert.ok(exe && osmium && existsSync(exe) && existsSync(osmium), 'Programm und osmium aus dem Paket angeben.');
const fixture = file => new URL('./fixtures/' + file, import.meta.url);
const expected = JSON.parse(readFileSync(fixture('sollwerte.json')));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const profile = mkdtempSync(join(tmpdir(), 'absperr-rauchtest-'));
const errors = [];
let app, stopped, port;

async function waitFor(label, check) {
  const end = Date.now() + 30000;
  do {
    if (app.exitCode !== null || app.signalCode) throw new Error('App vorzeitig beendet: ' + (app.signalCode || app.exitCode));
    assert.deepEqual(errors, [], 'Unbehandelte Ausnahme: ' + errors.join('\n'));
    const value = await check();
    if (value) return value;
    await sleep(150);
  } while (Date.now() < end);
  throw new Error('Zeitüberschreitung: ' + label);
}

async function targets() {
  const reply = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) });
  return (await reply.json()).filter(t => t.type === 'page');
}

const sockets = [];
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  sockets.push(ws);
  await once(ws, 'open', { signal: AbortSignal.timeout(10000) });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') {
      const e = msg.params.exceptionDetails;
      errors.push(e.exception?.description || e.text);
    }
    pending.get(msg.id)?.(msg);
  });
  async function send(method, params = {}) {
    const id = ++seq;
    const signal = AbortSignal.timeout(15000);
    try {
      const reply = await new Promise((ok, fail) => {
        signal.addEventListener('abort', () => fail(new Error('Keine Antwort auf ' + method)), { once: true });
        pending.set(id, ok);
        ws.send(JSON.stringify({ id, method, params }));
      });
      if (reply.error) throw new Error(reply.error.message);
      return reply.result;
    } finally { pending.delete(id); }
  }
  await send('Runtime.enable');
  return async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
}

try {
  // Bestand wie in den Versionen 1.0.x: Auszug, Umriss und Paket liegen direkt im Ordner der Region.
  const regions = join(profile, 'regionen'), region = join(regions, 'aachen');
  const extract = dir => join(dir, 'auszug.osm.pbf');
  const fill = dir => {
    copyFileSync(fixture('aachen.osm.pbf'), extract(dir));
    copyFileSync(fixture('aachen.poly'), join(dir, 'region.poly'));
  };
  mkdirSync(region, { recursive: true });
  fill(region);
  console.log('Bereite Aachen im alten Layout auf mit', osmium);
  await buildGeneration({ dir: region, osmium, name: 'Aachen' });
  writeFileSync(join(region, 'region.json'), JSON.stringify({ id: 'aachen', name: 'Aachen' }));

  // Darüber eine neue Generation wie bei einer Aktualisierung nach dem Wechsel auf das neue Layout. Das Paket bietet
  // ohne Netz keinen Weg dorthin; deshalb laufen derselbe Bau und dieselbe Freischaltung hier im Node des Tests,
  // auf demselben Betriebssystem und Dateisystem. Fehler beim Entfernen bleiben dort still, daher die Prüfungen danach.
  console.log('Schalte eine neue Generation frei');
  const published = await publishGeneration(regions, 'aachen', async stage => {
    fill(stage);
    const source = await buildGeneration({ dir: stage, osmium, name: 'Aachen' });
    return { id: 'aachen', name: 'Aachen', sequence: source.sequence, timestamp: source.timestamp, sha256: source.sha256, installed: new Date().toISOString() };
  });
  const generation = join(region, 'generationen', published.generation);
  assert.ok(existsSync(join(generation, 'paket', 'meta.json')), 'Das Paket der neuen Generation fehlt.');
  assert.ok(existsSync(extract(generation)), 'Der Auszug der neuen Generation fehlt.');
  assert.ok(!existsSync(extract(region)), 'Der abgelöste Auszug im alten Layout wurde nicht entfernt.');
  assert.ok(existsSync(join(region, 'paket', 'meta.json')), 'Das alte Paket muss lesbar bleiben.');

  // Reste eines unterbrochenen Laufs, die die App beim Start selbst entfernen muss.
  const stage = join(region, 'generationen', '.neu-' + randomUUID());
  mkdirSync(join(stage, 'paket'), { recursive: true });
  copyFileSync(fixture('aachen.osm.pbf'), extract(stage));
  copyFileSync(fixture('aachen.osm.pbf'), extract(region));
  assert.ok(existsSync(stage) && existsSync(extract(region)), 'Die Reste für die Startbereinigung fehlen.');

  app = spawn(exe, ['--remote-debugging-port=0', '--user-data-dir=' + profile], { stdio: ['ignore', 'inherit', 'pipe'] });
  stopped = once(app, 'close');
  await once(app, 'spawn');
  createInterface({ input: app.stderr }).on('line', line => {
    const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(line);
    if (match) port = Number(match[1]);
    if (/Uncaught Exception|UnhandledPromiseRejection|uncaughtException/i.test(line)) errors.push(line);
    console.error(line);
  });
  await waitFor('Fernsteuerung', () => port);
  const main = await waitFor('Hauptfenster', async () => (await targets()).find(t => t.url === 'app://absperrplanung/index.html'));
  const evaluate = await connect(main);
  const until = expression => waitFor(expression, () => evaluate(expression));
  await until("document.getElementById('regbtn')?.textContent.includes('(1)')");
  assert.deepEqual(await evaluate('window.absperr.info()'), { dev: false, version });
  assert.deepEqual(await evaluate('window.absperr.regions().then(rs => rs.map(r => [r.id, r.generation]))'), [['aachen', published.generation]]);
  assert.ok(!existsSync(stage), 'Die App hat die unfertige Generation beim Start nicht entfernt.');
  assert.ok(!existsSync(extract(region)), 'Die App hat den abgelösten Auszug beim Start nicht entfernt.');
  assert.ok(existsSync(extract(generation)), 'Die App hat den Auszug der aktiven Generation entfernt.');
  console.log('Generation', published.generation, 'aktiv, Reste beim Start entfernt.');
  const hits = await evaluate("window.absperr.search('Eckenerstraße 52 Aachen')");
  assert.equal(hits[0]?.label, 'Eckenerstraße 52');
  console.log(main.url, 'Version', version, 'gefunden:', hits[0].label);

  await evaluate(`document.getElementById('q').value = ${JSON.stringify(expected.center.join(', '))}; document.getElementById('searchform').requestSubmit()`);
  await until("document.getElementById('ph-wahl').classList.contains('on')");
  await evaluate("document.getElementById('go-estimate').click()");
  await evaluate(`document.getElementById('r').value = ${expected.radius}; document.getElementById('r').dispatchEvent(new Event('input'))`);
  await until("Number(document.getElementById('nposts').textContent) > 0");
  assert.equal(await evaluate("Number(document.getElementById('rv').textContent)"), expected.radius);
  await evaluate("document.getElementById('take').click()");
  await until("document.getElementById('ph-planen').classList.contains('on')");
  const posts = await evaluate("document.querySelectorAll('#posts li').length");
  const summary = await evaluate("document.getElementById('sum').textContent");
  console.log(expected.center.join(', '), expected.radius + ' m:', summary);
  assert.equal(posts, expected.posts, 'Postenzahl weicht vom Sollwert ab.');
  assert.equal(summary.split(', ').at(-1), expected.seal, 'Dichtheit weicht vom Sollwert ab.');

  await evaluate("document.getElementById('print').click(); document.getElementById('printgo').click()");
  const preview = await waitFor('Druckfenster', async () => (await targets()).find(t => t.id !== main.id && t.url === 'about:blank'));
  const print = await connect(preview);
  await waitFor('Druckansicht', () => print("Boolean(document.getElementById('doprint'))"));
  console.log('Druckfenster:', await print('document.title'));
} finally {
  for (const ws of sockets) ws.close();
  if (app?.pid && app.exitCode === null && !app.signalCode) {
    app.kill('SIGKILL');
    await stopped;
  }
  try {
    for (const name of ['netz.log', 'netzsperre.log']) {
      const file = join(profile, name);
      assert.equal(existsSync(file) ? readFileSync(file, 'utf8') : '', '', name + ' enthält Einträge.');
    }
    assert.deepEqual(errors, [], 'Unbehandelte Ausnahme: ' + errors.join('\n'));
  } finally { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}
console.log('Paket-Rauchtest bestanden. Beide Netzprotokolle sind leer.');
