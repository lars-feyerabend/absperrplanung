// Prüft die Electron-App von außen (ADR-0005, ADR-0006): Start ohne Region, Auszug übernehmen, Übersicht,
// Suche, Posten, Sperre am Regionsrand, Koordinaten, Druckfenster und Netz.
//
// Aufruf: REGION_PBF=<auszug.osm.pbf> npm run test:app
//   Neben dem Auszug muss sein Umriss liegen (koeln-regbez-latest.osm.pbf → koeln-regbez.poly).
//   Optional: ADRESSE (Standard „Eckenerstraße 52 Aachen“), RAND (Punkt nahe der Regionsgrenze, Standard
//   „50.7700, 6.0300“ bei Vaals), UTMREF (Standard Kölner Dom).
// Läuft nur außerhalb der Sandbox von Claude Code, weil Electron Mach-Ports und lsof Prozessdaten braucht.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookup } from 'node:dns/promises';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PBF = process.env.REGION_PBF, ADRESSE = process.env.ADRESSE || 'Eckenerstraße 52 Aachen';
const RAND = process.env.RAND || '50.7700, 6.0300', UTMREF = process.env.UTMREF || '32U LB 56554 45270';
if (!PBF || !existsSync(PBF)) { console.error('REGION_PBF fehlt oder zeigt auf keine Datei.'); process.exit(2); }

const PORT = 9335;
// Läuft schon eine App auf dem Port (etwa von einem abgebrochenen Lauf), würde der Test sie statt der neuen prüfen
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) { console.error(`Port ${PORT} ist belegt; eine ältere Test-Instanz läuft noch. Bitte beenden.`); process.exit(2); }
const userData = mkdtempSync(join(tmpdir(), 'absperr-test-'));
const app = spawn(join(ROOT, 'node_modules/.bin/electron'), [ROOT, `--remote-debugging-port=${PORT}`, `--user-data-dir=${userData}`], { stdio: 'ignore' });
// Die App immer beenden, auch wenn der Test abbricht
const cleanup = () => { try { app.kill(); } catch { /* schon beendet */ } };
process.on('exit', cleanup); process.on('uncaughtException', (e) => { console.error(e); cleanup(); process.exit(1); });
let fail = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok    ' : 'FEHLER') + ' ' + msg); if (!cond) fail++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Netzverbindungen der App-Prozesse auf Systemebene mitschreiben
const remotes = new Set();
const sample = () => {
  try {
    const out = execFileSync('lsof', ['-w', '-a', '-i', '-n', '-P', '-c', 'Electron'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const m of out.matchAll(/->(?:\[([0-9a-f:]+)\]|([0-9.]+)):(\d+)/gi)) remotes.add(m[1] || m[2]);
  } catch { /* keine Verbindung offen */ }
};
const sampler = setInterval(sample, 300);

async function connect() {
  for (let i = 0; i < 60; i++) {
    try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const t = list.find((x) => x.type === 'page' && x.url.startsWith('app://')); if (t) return t; } catch { /* startet noch */ }
    await sleep(500);
  }
  throw new Error('App meldet sich nicht');
}
const target = await connect();
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map(), errors = [];
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description); if (pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
const until = (cond, ms = 15000) => ev(`await (async () => { for (let i = 0; i < ${ms / 100}; i++) { if (${cond}) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
await send('Runtime.enable');
await until(`document.readyState === 'complete'`);
await sleep(800);

ok(await ev(`document.getElementById('loading').innerText.includes('Willkommen')`), 'Erststart ohne Region zeigt die Willkommenskarte mit „Region laden“');
ok(await ev(`document.getElementById('clabel').textContent === 'Kein Mittelpunkt'`), 'kein vorbelegter Mittelpunkt');

const t0 = Date.now();
if (process.env.DEBUG) await ev(`(() => { window.__changed = 0; window.absperr.onChanged(() => { window.__changed++; }); return 1; })()`);
const region = await ev(`await window.absperr.importFile(${JSON.stringify(PBF)})`);
if (process.env.DEBUG) { await sleep(1500); console.log('Meldung angekommen:', await ev('window.__changed'), 'Bestand:', JSON.stringify(await ev('await window.absperr.regions()'))); }
ok(region?.id, `Auszug übernommen in ${Math.round((Date.now() - t0) / 1000)} s (${region?.name})`);
await until(`document.getElementById('regbtn').textContent.includes('(1)')`);
if (process.env.DEBUG) console.log('Zustand nach Übernahme:', JSON.stringify(await ev(`({ btn: document.getElementById('regbtn').textContent, loading: document.getElementById('loading').className, bar: document.getElementById('placebar').className })`)), errors);
await until(`document.getElementById('placebar').classList.contains('on')`);
ok(await ev(`document.getElementById('placebar').classList.contains('on') && !document.getElementById('loading').classList.contains('on')`), 'Übersichtskarte mit Hinweis „Punkt setzen“');

await ev(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(ADRESSE)}; document.getElementById('searchform').requestSubmit(); return 1; })()`);
await until(`document.querySelector('#sugg li[role=option]')`);
const hit = await ev(`document.querySelector('#sugg li[role=option]')?.innerText.replace(/\\n/g, ' | ')`);
ok(!!hit, `Suche „${ADRESSE}“: ${hit}`);
await ev(`(() => { document.querySelector('#sugg li[role=option]').click(); return 1; })()`);
await until(`document.getElementById('ph-wahl').classList.contains('on')`);
await ev(`(document.getElementById('go-estimate').click(), 1)`);
await until(`document.getElementById('nposts').textContent !== '0'`);
const posts = +(await ev(`document.getElementById('nposts').textContent`));
ok(posts > 0, `Posten bei 300 m: ${posts}, Einsatzkräfte ${await ev(`document.getElementById('npeople').textContent`)}`);
ok(await ev(`document.getElementById('datasrc').textContent.startsWith('Kartendaten: ')`), 'Herkunft und Stand der Daten angezeigt');

const netLog = () => (existsSync(join(userData, 'netz.log')) ? readFileSync(join(userData, 'netz.log'), 'utf8').trim().split('\n').filter(Boolean) : []);
const before = netLog().length;
await ev(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(RAND)}; document.getElementById('searchform').requestSubmit(); return 1; })()`);
await until(`document.getElementById('status').className.includes('err')`, 20000);
const rand = await ev(`({ status: document.getElementById('status').innerText.replace(/\\n/g, ' | '), leer: document.getElementById('ph-leer').classList.contains('on') })`);
ok(rand.status.includes('Hier rechnet die App nicht') && rand.leer, `Regionsrand bei ${RAND}: ${rand.status}`);
ok(netLog().length === before, `Planen am Regionsrand ohne Anfrage ins Netz (${netLog().length - before} neue Einträge in netz.log)`);

await ev(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(UTMREF)}; document.getElementById('searchform').requestSubmit(); return 1; })()`);
await until(`document.getElementById('csub').textContent.includes('UTMREF') && document.getElementById('ph-wahl').classList.contains('on')`);
await ev(`(document.getElementById('go-estimate').click(), 1)`);
ok(await ev(`document.getElementById('csub').textContent.includes(${JSON.stringify(UTMREF)})`), `UTMREF ${UTMREF} gesetzt, ${await ev(`document.getElementById('nposts').textContent`)} Posten`);

// Druckfenster mit Handkarten
await ev(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(ADRESSE)}; document.getElementById('searchform').requestSubmit(); return 1; })()`);
await until(`document.querySelector('#sugg li[role=option]')`);
await ev(`(() => { document.querySelector('#sugg li[role=option]').click(); return 1; })()`);
await until(`document.getElementById('ph-wahl').classList.contains('on')`);
await ev(`(document.getElementById('go-estimate').click(), 1)`);
await until(`document.getElementById('nposts').textContent === '${posts}' && document.getElementById('datasrc').textContent`);
await ev(`(document.getElementById('take').click(), 1)`);
await until(`document.getElementById('ph-planen').classList.contains('on')`);
ok(await ev(`document.getElementById('posts').children.length === ${posts} && document.getElementById('sum').textContent.includes('alle Zugänge gesperrt')`), `Radius übernommen: ${await ev(`document.getElementById('sum').textContent`)}`);
await ev(`(document.getElementById('print').click(), 1)`);
ok(await ev(`document.getElementById('printdlg').open`), 'Dialog „Postenliste erzeugen“ geöffnet');
await ev(`(() => { const m = document.getElementById('withmaps'); if (!m.checked) m.click(); document.getElementById('printgo').click(); return 1; })()`);
let pop; for (let i = 0; i < 40 && !pop; i++) { await sleep(250); pop = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((x) => x.type === 'page' && !x.url.startsWith('app://') && !x.url.startsWith('devtools')); }
ok(!!pop, 'Druckfenster geöffnet');
if (pop) {
  const pw = new WebSocket(pop.webSocketDebuggerUrl); await new Promise((r) => pw.addEventListener('open', r));
  let pid = 0; const pp = new Map(); pw.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (pp.has(d.id)) { pp.get(d.id)(d); pp.delete(d.id); } });
  const ps = (method, params = {}) => new Promise((r) => { const i = ++pid; pp.set(i, r); pw.send(JSON.stringify({ id: i, method, params })); });
  const pev = async (expr) => (await ps('Runtime.evaluate', { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true })).result?.result?.value;
  for (let i = 0; i < 60; i++) { await sleep(300); const t = await pev('document.title'); if (t?.startsWith('Postenliste ') && !t.includes('wird erstellt')) break; }
  await ps('Emulation.setEmulatedMedia', { media: 'print' });
  const d = await pev(`(async () => { await document.fonts.ready; const cs = [...document.querySelectorAll('.card')]; return { cards: cs.length, rows: document.querySelectorAll('table.list tbody tr').length, over: cs.filter((c) => c.scrollHeight > c.clientHeight + 1).length, mm: cs.length ? +(cs[0].getBoundingClientRect().height / 3.7795).toFixed(0) : 0, fonts: [...document.fonts].filter((f) => f.status === 'loaded').length }; })()`);
  ok(d.cards === posts && d.rows === posts, `Postenliste mit ${d.rows} Zeilen und ${d.cards} Handkarten`);
  ok(d.over === 0 && d.mm > 250 && d.mm <= 297, `jede Handkarte passt auf eine A4-Seite (${d.mm} mm hoch, ${d.over} übervoll)`);
  ok(d.fonts >= 3, `Schriften im Druckfenster geladen (${d.fonts})`);
  await pev(`(() => { const a = document.querySelector('input[data-k]'); if (!a) return 0; a.value = '12:30'; a.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  const synced = await pev(`(() => { const a = document.querySelector('input[data-k]'); return a ? [...document.querySelectorAll('[data-k="' + a.getAttribute('data-k') + '"]')].every((x) => x.value === '12:30') : true; })()`);
  ok(synced, 'Eingaben im Druckfenster gleichen sich ab (Verhalten ohne eingebettetes Skript)');
  await pev('window.close()'); pw.close();
}

// Netz: Die Oberfläche hat nichts versucht, und auf Systemebene gab es nur Verbindungen zu Geofabrik
clearInterval(sampler); sample();
const log = join(userData, 'netzsperre.log');
ok(!existsSync(log) || !readFileSync(log, 'utf8').trim(), `Netzsperre musste nichts abfangen${existsSync(log) ? ': ' + readFileSync(log, 'utf8').trim().split('\n').slice(0, 3).join(' · ') : ''}`);
const geofabrik = new Set((await lookup('download.geofabrik.de', { all: true })).map((a) => a.address));
const foreign = [...remotes].filter((ip) => !geofabrik.has(ip) && !/^(127\.|::1$|::ffff:127\.)/.test(ip));
ok(foreign.length === 0, `Verbindungen der App: ${[...remotes].join(', ') || 'keine'}${foreign.length ? ' – fremd: ' + foreign.join(', ') : ''}`);
ok(netLog().every((l) => l.includes('https://download.geofabrik.de/')), `netz.log: ${netLog().length} Anfragen, alle an download.geofabrik.de`);
ok(errors.length === 0, `keine Skriptfehler in der Oberfläche${errors.length ? ': ' + errors.join(' | ') : ''}`);

await Promise.race([send('Browser.close'), sleep(1000)]); // die Verbindung endet mit dem Schließen, eine Antwort kommt nicht immer
ws.close(); setTimeout(() => app.kill(), 1500);
await sleep(1600); rmSync(userData, { recursive: true, force: true });
console.log(fail ? `${fail} Fehler.` : 'App: alle Prüfungen bestanden.');
process.exit(fail ? 1 : 0);
