// Prüft die Electron-App von außen (ADR-0005, ADR-0006, ADR-0007): Start ohne Region, Auszug übernehmen, Übersicht,
// Suche, Posten, Sperre am Regionsrand, Koordinaten, Planung von Hand (Löschen, Lücke, Setzen, Overlay), Markierungen,
// taktische Zeichen, Speichern und Öffnen als Datei ohne Spur im Datenordner, Druckfenster und Netz.
//
// Aufruf: REGION_PBF=<auszug.osm.pbf> npm run test:app
//   Neben dem Auszug muss sein Umriss liegen (koeln-regbez-latest.osm.pbf → koeln-regbez.poly).
//   Optional: ADRESSE (Standard „Eckenerstraße 52 Aachen“), RAND (Punkt nahe der Regionsgrenze, Standard
//   „50.7700, 6.0300“ bei Vaals), UTMREF (Standard Kölner Dom).
// Läuft nur außerhalb der Sandbox von Claude Code, weil Electron Mach-Ports und lsof Prozessdaten braucht.
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellsAround } from '../src/region.js';
import { mapStand } from '../src/regionformat.js';
import { regionFolderName } from '../electron/region-operations.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PBF = process.env.REGION_PBF, ADRESSE = process.env.ADRESSE || 'Eckenerstraße 52 Aachen';
const RAND = process.env.RAND || '50.7700, 6.0300', UTMREF = process.env.UTMREF || '32U LB 56554 45270';
if (!PBF || !existsSync(PBF)) { console.error('REGION_PBF fehlt oder zeigt auf keine Datei.'); process.exit(2); }

const PORT = 9335;
// Läuft schon eine App auf dem Port (etwa von einem abgebrochenen Lauf), würde der Test sie statt der neuen prüfen
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) { console.error(`Port ${PORT} ist belegt; eine ältere Test-Instanz läuft noch. Bitte beenden.`); process.exit(2); }
const userData = mkdtempSync(join(tmpdir(), 'absperr-test-'));
// Der lokale Katalog genügt für den Dateiimport. Kein App-Test braucht einen Download.
mkdirSync(join(userData, 'regionen'));
writeFileSync(join(userData, 'regionen', 'geofabrik-index.json'), JSON.stringify({ features: [] }));
// Planungsdatei außerhalb des Datenordners; ABSPERR_TEST_PLANFILE ersetzt in der Entwicklung die Dialoge
const planDir = mkdtempSync(join(tmpdir(), 'absperr-plan-'));
const PLANFILE = join(planDir, 'A.absperrplanung'), SECOND_PLAN = join(planDir, 'B.absperrplanung');
const pdfA = join(planDir, 'A.pdf'), pdfB = join(planDir, 'B.pdf'), pdfAgain = join(planDir, 'A2.pdf');
const pdfFallback = join(planDir, 'Vergleich.pdf'), pdfKept = join(planDir, 'Behalten.pdf'), pdfRecalculated = join(planDir, 'Neuberechnung.pdf');
const closeWarning = join(planDir, 'schliesswarnung');
const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, `--user-data-dir=${userData}`], {
  stdio: 'ignore',
  env: { ...process.env, ABSPERR_TEST_PLANFILE: PLANFILE, ABSPERR_TEST_OPENFILE: SECOND_PLAN,
    ABSPERR_TEST_PDFFILES: JSON.stringify([pdfB, pdfA, pdfAgain, pdfFallback, pdfKept, pdfRecalculated]), ABSPERR_TEST_CLOSE_WARNING: closeWarning },
});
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
    if (app.exitCode !== null || app.signalCode) throw new Error(`Electron endete beim Start (${app.signalCode || app.exitCode}).`);
    try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const t = list.find((x) => x.type === 'page' && x.url.startsWith('app://')); if (t) return t; } catch { /* startet noch */ }
    await sleep(500);
  }
  throw new Error('App meldet sich nicht');
}
const target = await connect();
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map(), errors = [], dialogs = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description);
  if (d.method === 'Page.javascriptDialogOpening') {
    dialogs.push(d.params.message);
    ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
  }
  if (pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
const until = (cond, ms = 15000) => ev(`await (async () => { for (let i = 0; i < ${ms / 100}; i++) { if (${cond}) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
await send('Runtime.enable'); await send('Page.enable');
const click = async (x, y, n = 1) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: n }); };
const key = async (k, code, vk, mods = 0) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers: mods }); };
const sumText = () => ev(`document.getElementById('sum').textContent`);
const markNames = () => ev(`[...document.querySelectorAll('#marks li .mname')].map((m) => m.firstChild.textContent)`);
// Mitte des sichtbaren Kartenteils, dorthin springen „Zeigen“ und die Auswahl aus der Liste
const visMid = () => ev(`(() => { const r = document.getElementById('map').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); // Seitenleiste liegt neben der Karte, Werkzeugleisten links und rechts sind gleich breit
await until(`document.readyState === 'complete'`);
await sleep(800);

ok(await ev(`document.getElementById('welcome').open && !document.getElementById('searchform').offsetParent`), 'Erststart ohne Region zeigt den Willkommensdialog und blendet die Suche aus');
ok(await ev(`document.getElementById('clabel').textContent === 'Kein Mittelpunkt'`), 'kein vorbelegter Mittelpunkt');
ok(await ev(`document.documentElement.scrollHeight === innerHeight`), 'Fenster ohne Bildlauf (geschlossene Dialoge belegen keinen Platz)');

// Die wartende Planung verwendet denselben Auszug wie der übrige Test. Eine Installation genügt.
writeFileSync(SECOND_PLAN, JSON.stringify({ app: 'absperrplanung', format: 1, center: { lat: 50.9413, lon: 6.9583, label: 'Regionsprobe' } }));
const openFile = () => ev(`(document.getElementById('openbtn').click(), 1)`);
const saveFile = () => ev(`(document.getElementById('savebtn').click(), 1)`);
await openFile();
ok(await until(`!document.getElementById('pendingfile').hidden`) && await ev(`document.getElementById('pendingactive').textContent.includes('keine Planung')`), 'Vor der ersten Region wartet die gewählte Datei, während kein Dokument aktiv ist.');
// Die Übersicht erscheint nach der Installation, bevor die wartende Datei ihren Mittelpunkt einsetzt.
await ev(`(() => {
  const bar = document.getElementById('placebar');
  const observer = new MutationObserver(() => {
    if (bar.classList.contains('on') && !document.getElementById('welcome').open && document.getElementById('searchform').offsetParent) {
      window.__sawOverview = true; observer.disconnect();
    }
  });
  observer.observe(bar, { attributes: true });
  return 1;
})()`);
const t0 = Date.now();
if (process.env.DEBUG) await ev(`(() => { window.__changed = 0; window.absperr.onChanged(() => { window.__changed++; }); return 1; })()`);
const region = await ev(`await window.absperr.importFile(${JSON.stringify(PBF)})`);
if (process.env.DEBUG) { await sleep(1500); console.log('Meldung angekommen:', await ev('window.__changed'), 'Bestand:', JSON.stringify(await ev('await window.absperr.regions()'))); }
ok(region?.id, `Auszug übernommen in ${Math.round((Date.now() - t0) / 1000)} s (${region?.name})`);
await until(`document.getElementById('regbtn').textContent.includes('(1)')`);
if (process.env.DEBUG) console.log('Zustand nach Übernahme:', JSON.stringify(await ev(`({ btn: document.getElementById('regbtn').textContent, loading: document.getElementById('loading').className, bar: document.getElementById('placebar').className })`)), errors);
ok(await until(`document.title.startsWith('B.absperrplanung') && document.getElementById('clabel').textContent === 'Regionsprobe'`, 20000), 'Nach der Installation öffnet die wartende Datei automatisch.');
ok(await ev('window.__sawOverview'), 'Nach der Installation erscheint die Übersicht, der Willkommensdialog schließt und die Suche ist sichtbar.');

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
// Kopieren aus der Infokarte über den Hauptprozess (schreibt in die echte Zwischenablage des Rechners)
await ev(`(document.querySelectorAll('#posts li')[0].click(), 1)`); await sleep(200);
await ev(`(document.querySelector('#info .copy.sec').click(), 1)`); await sleep(300);
const copied = await ev(`document.getElementById('flash').textContent`);
ok(/^Kopiert: \d+\.\d+, \d+\.\d+$/.test(copied), `Koordinate aus der Infokarte kopiert (${copied})`);
// Einsatzkräfte in der Infokarte ändern: die Summe in der Statuszeile folgt, danach wieder zurück
const kr = async () => +(await sumText()).match(/(\d+) Kräfte/)[1];
const k0 = await kr(); await ev(`(document.querySelector('#info [data-a=plus]').click(), 1)`); await sleep(150);
const k1 = await kr(), shownPer = await ev(`document.querySelector('#info output').textContent`);
await ev(`(document.querySelector('#info [data-a=minus]').click(), 1)`); await sleep(150);
ok(k1 === k0 + 1 && await kr() === k0 && shownPer, `Einsatzkräfte in der Infokarte geändert (${k0} → ${k1} → ${await kr()})`);
await key('Escape', 'Escape', 27);

// Planung von Hand (ADR-0007): Posten löschen öffnet eine Lücke, ein Posten von Hand an der Lücke schließt sie
await ev(`(document.querySelectorAll('#posts li')[2].click(), 1)`); await key('Delete', 'Delete', 46); await sleep(300);
ok((await sumText()).includes('offen') && (await ev(`document.getElementById('hintline').textContent`)).includes('nicht gesperrt'), `Posten gelöscht, Lücke gemeldet: ${await sumText()}`);
await ev(`([...document.querySelectorAll('#hintline button')].find((b) => b.textContent === 'Zeigen').click(), document.getElementById('t-seal').click(), document.querySelector('#plantools button[data-group=post]').click(), 1)`);
let mid = await visMid(); await click(mid.x, mid.y); await sleep(400); await key('Escape', 'Escape', 27); await key('Escape', 'Escape', 27); // Werkzeug beenden, Auswahl aufheben
ok((await sumText()).includes('alle Zugänge gesperrt') && await ev(`[...document.querySelectorAll('#posts li')].some((l) => l.innerText.includes('von Hand'))`), `Posten von Hand an der Lücke: ${await sumText()}`);
ok(await ev(`document.getElementById('t-seal').getAttribute('aria-pressed') === 'true'`), 'Overlay „Gesperrter Bereich“ eingeschaltet');
const nPosts = await ev(`document.querySelectorAll('#posts li').length`);

// Markierung und taktisches Zeichen über die Werkzeuge
const mr = await ev(`(() => { const r = document.getElementById('map').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; })()`);
const at = (fx, fy) => [mr.l + mr.w * fx, mr.t + mr.h * fy];
await ev(`(document.querySelector('#plantools button[data-group=flaeche]').click(), 1)`);
for (const [fx, fy] of [[0.3, 0.55], [0.45, 0.5], [0.45, 0.7]]) await click(...at(fx, fy));
await key('Enter', 'Enter', 13);
await ev(`(() => { const i = document.getElementById('mname'); i.value = 'Bereitstellungsraum'; i.dispatchEvent(new Event('input')); return 1; })()`);
await ev(`(document.querySelector('#plantools button[data-group=zeichen]').click(), 1)`); await until(`document.querySelectorAll('#zlist button').length > 100`);
const nSym = await ev(`document.querySelectorAll('#zlist button').length`);
await ev(`(() => { const q = document.getElementById('zq'); q.value = 'Zugtrupp'; q.dispatchEvent(new Event('input')); return 1; })()`); await sleep(300);
await ev(`(document.querySelector('#zlist button').click(), 1)`); await click(...at(0.35, 0.8)); await sleep(500);
const names = await markNames();
ok(names.includes('Bereitstellungsraum') && names.includes('Zugtrupp'), `Markierungen angelegt (${names.join(', ')}), ${nSym} Zeichen in der Auswahl`);

// Werkzeuggruppe: Rechtsklick öffnet die Auswahl daneben, die Wahl ersetzt das Symbol des Knopfs
await ev(`(document.querySelector('#plantools button[data-group=flaeche]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), 1)`); await sleep(200);
const fly = await ev(`[...document.querySelectorAll('#flyout button')].map((b) => b.textContent)`);
await ev(`([...document.querySelectorAll('#flyout button')].find((b) => b.textContent === 'Kreis').click(), 1)`); await sleep(100);
ok(fly?.join() === 'Fläche,Rechteck,Kreis' && await ev(`document.querySelector('#plantools button[data-group=flaeche]').getAttribute('aria-label') === 'Kreis' && document.getElementById('flyout').hidden`), `Werkzeuggruppe: ${fly?.join(', ')}, gewählt: Kreis`);
await key('Escape', 'Escape', 27);
// UTMREF-Gitter über das Menü
await ev(`(document.getElementById('menubtn').click(), document.getElementById('m-grid').click(), 1)`); await sleep(200);
const gridOn = await ev(`document.getElementById('m-grid').getAttribute('aria-checked') === 'true'`);
await ev(`(document.getElementById('menubtn').click(), document.getElementById('m-grid').click(), 1)`); await sleep(200);
ok(gridOn && await ev(`document.getElementById('m-grid').getAttribute('aria-checked') === 'false'`), 'UTMREF-Gitter über das Menü ein- und ausgeschaltet');

// Speichern und Öffnen als Datei
await ev(`(document.getElementById('savebtn').click(), 1)`); await until(`document.getElementById('flash').textContent.includes('Gespeichert')`);
const file = existsSync(PLANFILE) ? JSON.parse(readFileSync(PLANFILE, 'utf8')) : null;
ok(file && file.app === 'absperrplanung' && file.posts.length === nPosts && file.marks.length === 2, `Planung gespeichert: ${file ? `${file.posts.length} Posten, ${file.marks.length} Markierungen` : 'keine Datei'}`);
const firstStand = mapStand(region);
ok(file?.format === 2 && file.map.some((stand) => JSON.stringify(stand) === JSON.stringify(firstStand)),
  'Die Planungsdatei enthält den aus den Kartendaten gebildeten Kartenstand.');
await ev(`(document.querySelectorAll('#marks li')[0].click(), 1)`); await key('Delete', 'Delete', 46); await sleep(200);
ok((await ev('document.title')).startsWith('•'), `Ungespeicherte Änderung im Fenstertitel: ${await ev('document.title')}`);
const invalid = 'Diese Datei enthält keine Planung.';
writeFileSync(SECOND_PLAN, invalid);
await openFile();
for (let i = 0; i < 100 && !dialogs.includes('Die Datei ist keine Planung der Absperrplanung.'); i++) await sleep(100);
ok(dialogs.includes('Die Datei ist keine Planung der Absperrplanung.') && (await ev('document.title')).startsWith('• A.absperrplanung') && (await markNames()).length === 1, 'Nach abgewiesenem Öffnen zeigt das Fenster weiterhin die bearbeitete Planung A.');
// Der Entwicklungsdialog antwortet beim tatsächlichen Schließversuch mit „Abbrechen“ und quittiert den Aufruf.
app.kill('SIGUSR2');
for (let i = 0; i < 100 && !existsSync(closeWarning); i++) await sleep(100);
if (!existsSync(closeWarning)) throw new Error('Die Schließwarnung für Planung A fehlt.');
ok(readFileSync(closeWarning, 'utf8') === 'Die Planung hat ungespeicherte Änderungen.', 'Beim Schließen warnt die App vor den Änderungen an A.');
await saveFile();
await until(`!document.title.startsWith('•')`);
const savedA = readFileSync(PLANFILE, 'utf8');
ok(JSON.parse(savedA).marks.length === 1 && readFileSync(SECOND_PLAN, 'utf8') === invalid, 'Speichern übernimmt die Änderung in A und erhält B bytegenau.');

const defaults = () => ev(`JSON.parse(localStorage.getItem('absperrplanung-v1'))`);
const beforeImport = await defaults();
const other = { ...file, center: { ...file.center, label: 'Übung B' }, settings: { ...file.settings, merge: 17 } };
writeFileSync(SECOND_PLAN, JSON.stringify({ ...other, posts: [{ ...file.posts[0], per: -1 }] }));
await openFile();
for (let i = 0; i < 100 && !dialogs.some((s) => s.includes('„Kräfte je Posten“')); i++) await sleep(100);
ok(dialogs.some((s) => s.includes('„Kräfte je Posten“')) && (await ev('document.title')).startsWith('A.absperrplanung')
  && (await markNames()).length === 1 && await ev(`+document.getElementById('merge').value`) === beforeImport.merge
  && (await defaults()).merge === beforeImport.merge, 'Die Mengenprüfung lässt die aktive Planung und ihre Standardwerte unverändert.');
writeFileSync(SECOND_PLAN, JSON.stringify({ ...other, center: { ...other.center, lat: 0, lon: 0 } }));
await openFile();
ok(await until(`!document.getElementById('pendingfile').hidden`) && (await ev('document.title')).startsWith('A.absperrplanung') && (await markNames()).length === 1, 'Beim Warten auf die Region von B bleibt A aktiv.');

writeFileSync(SECOND_PLAN, JSON.stringify(other));
await openFile();
ok(await until(`document.title.startsWith('B.absperrplanung')`, 20000) && await ev(`document.getElementById('clabel').textContent === 'Übung B' && document.getElementById('pendingfile').hidden`) && (await markNames()).length === 2 && await ev(`document.querySelectorAll('#posts li').length`) === nPosts && (await sumText()).includes('alle Zugänge gesperrt'), 'Die gültige Planung B öffnet mit ihrem Mittelpunkt, ihren Posten und beiden Markierungen.');
ok(await ev(`+document.getElementById('merge').value`) === 17 && (await defaults()).merge === beforeImport.merge, 'Der Abstand aus der Datei gilt nur für die geöffnete Planung.');
await ev(`(document.querySelectorAll('#posts li')[0].click(), document.querySelector('#info [data-a=plus]').click(), 1)`);
await saveFile();
await until(`!document.title.startsWith('•')`);
const savedB = JSON.parse(readFileSync(SECOND_PLAN, 'utf8'));
ok(savedB.center.label === 'Übung B' && savedB.posts[0].per === file.posts[0].per + 1 && readFileSync(PLANFILE, 'utf8') === savedA, 'Nach dem Wechsel speichert die App die bearbeitete Planung B und erhält A bytegenau.');
const grepNo = (args) => { try { return execFileSync('grep', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
const traces = grepNo( ['-rl', '--exclude-dir=regionen', '-e', 'Eckenerstra', '-e', file ? String(file.center.lat).slice(0, 7) : 'x', userData]).trim().split('\n').filter(Boolean);
ok(traces.length === 0, `Keine Spur der Planung im Datenordner der App${traces.length ? ': ' + traces.join(', ') : ''}`);
await ev(`(document.getElementById('print').click(), 1)`);
ok(await ev(`document.getElementById('printdlg').open`), 'Dialog „Postenliste erzeugen“ geöffnet');
await ev(`(() => { const m = document.getElementById('withmaps'); if (!m.checked) m.click(); const b = document.getElementById('bw'); if (!b.checked) b.click(); document.getElementById('printgo').click(); return 1; })()`);
async function connectPreview(exclude) {
  let pop;
  for (let i = 0; i < 40 && !pop; i++) {
    await sleep(250);
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    pop = list.find((x) => x.type === 'page' && x.id !== exclude && !x.url.startsWith('app://') && !x.url.startsWith('devtools'));
  }
  if (!pop) throw new Error('Das Druckfenster fehlt.');
  const pw = new WebSocket(pop.webSocketDebuggerUrl); await new Promise((r) => pw.addEventListener('open', r));
  let pid = 0; const pp = new Map(); pw.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (pp.has(d.id)) { pp.get(d.id)(d); pp.delete(d.id); } });
  const ps = (method, params = {}) => new Promise((r) => { const i = ++pid; pp.set(i, r); pw.send(JSON.stringify({ id: i, method, params })); });
  const pev = async (expr) => {
    const { result } = await ps('Runtime.evaluate', { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
    return result?.result?.value;
  };
  for (let i = 0; i < 200; i++) {
    if (await pev(`!!document.getElementById('dopdf')`)) return { id: pop.id, pw, ps, pev };
    await sleep(300);
  }
  throw new Error('Die Druckvorschau wurde nicht fertig.');
}
{
  const a = await connectPreview();
  const { pw, ps, pev } = a;
  const q = await pev(`(() => { const s = document.querySelector('.sheet.quer'); return s ? { page: getComputedStyle(s).page, legend: s.innerText } : null; })()`);
  ok(q && q.page === 'quer' && q.legend.includes('Bereitstellungsraum') && q.legend.includes('Zugtrupp') && q.legend.includes('Jonas Köritz'), `Übersicht quer mit Legende${q ? '' : ': fehlt'}`);
  await ps('Emulation.setEmulatedMedia', { media: 'print' });
  const d = await pev(`(async () => { await document.fonts.ready; const cs = [...document.querySelectorAll('.card')]; return { head: cs[0]?.querySelector('.chead')?.innerText || '', notes: document.querySelectorAll('.note-lines').length, cards: cs.length, rows: document.querySelectorAll('table.list tbody tr').length, over: cs.filter((c) => c.scrollHeight > c.clientHeight + 1).length, mm: cs.length ? +(cs[0].getBoundingClientRect().height / 3.7795).toFixed(0) : 0, fonts: [...document.fonts].filter((f) => f.status === 'loaded').length }; })()`);
  ok(d.cards === nPosts && d.rows === nPosts, `Postenliste mit ${d.rows} Zeilen und ${d.cards} Handkarten`);
  // Druckbereich A4 quer: 210 mm minus 2 × 12 mm Rand = 186 mm; das Kartenbild darf nicht auf eine zweite Seite rutschen
  const qmm = await pev(`Math.round(document.querySelector('.sheet.quer').getBoundingClientRect().height / 3.7795)`);
  ok(qmm > 150 && qmm <= 186, `Übersicht passt auf eine Seite A4 quer (${qmm} mm hoch)`);
  ok(d.over === 0 && d.mm > 250 && d.mm <= 297, `jede Handkarte passt auf eine A4-Seite (${d.mm} mm hoch, ${d.over} übervoll)`);
  ok(d.fonts >= 3, `Schriften im Druckfenster geladen (${d.fonts})`);
  ok(/Funkrufname/.test(d.head) && /Ankunft gemeldet/.test(d.head) && d.notes === 0, 'Handkarte: Funkrufname und Ankunft im Kopf, kein Notizenblock');
  // Das Kartenbild der Handkarte entsteht nach dem Satz im Seitenverhältnis seines Felds und füllt es ohne Leerstreifen
  // gemessen in der Bildschirmansicht: Die Druckansicht im schmalen Fenster hätte eine andere Breite als das Papier
  await ps('Emulation.setEmulatedMedia', { media: '' }); await sleep(300);
  for (let i = 0; i < 50 && !(await pev(`(() => { const ims = [...document.querySelectorAll('.cmap img')]; return ims.length > 0 && ims.length === document.querySelectorAll('.cmap').length && ims.every((im) => im.complete && im.naturalWidth > 0); })()`)); i++) await sleep(200);
  const fill = await pev(`[...document.querySelectorAll('.cmap')].map((b) => { const im = b.querySelector('img'); return Math.abs(im.naturalWidth / im.naturalHeight - b.clientWidth / b.clientHeight); })`);
  ok(fill.length === nPosts && fill.every((x) => x < 0.03), `Karten der Handkarten füllen ihr Feld (größte Abweichung im Seitenverhältnis ${Math.max(...fill).toFixed(3)})`);
  await pev(`(() => { const a = document.querySelector('input[data-k]'); if (!a) return 0; a.value = '12:30'; a.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  const synced = await pev(`(() => { const a = document.querySelector('input[data-k]'); return a ? [...document.querySelectorAll('[data-k="' + a.getAttribute('data-k') + '"]')].every((x) => x.value === '12:30') : true; })()`);
  ok(synced, 'Eingaben im Druckfenster gleichen sich ab (Verhalten ohne eingebettetes Skript)');
  ok((await defaults()).merge === beforeImport.merge && savedB.settings.merge === 17, 'Auch nach dem Drucken steht der Datei-Abstand nur in der gespeicherten Planung.');
  // Ohne eingeschaltete Wegeart bleibt die Planung sichtbar und jede gedruckte Handkarte trägt den Prüfbedarf.
  const disabled = savedB.settings.cats.map((c) => ({ ...c, on: false }));
  writeFileSync(SECOND_PLAN, JSON.stringify({ ...savedB, settings: { cats: disabled }, center: { ...savedB.center, label: 'Übung C' } }));
  await openFile();
  if (!await until(`document.getElementById('clabel').textContent === 'Übung C'`, 20000)) throw new Error('Die Planung für die zweite Vorschau fehlt.');
  ok((await sumText()).includes('Dichtheit nicht prüfbar') && await ev(`+document.getElementById('merge').value`) === beforeImport.merge, 'Die neue Datei verwendet den ursprünglichen Standardabstand und meldet das unbrauchbare Netz.');
  await ev(`(document.getElementById('print').click(), 1)`);
  ok(await ev(`document.getElementById('printwarn').textContent.includes('Dichtheit nicht prüfbar')`), 'Der Druckdialog meldet den Prüfbedarf.');
  await ev(`(document.getElementById('printgo').click(), 1)`);
  const b = await connectPreview(a.id);
  ok(await b.pev(`[...document.querySelectorAll('.sheet')].every((page) => page.querySelector('.warnbox')?.textContent.includes('Dichtheit nicht prüfbar'))`), 'Übersicht, Postenliste und alle Handkarten nennen den Prüfbedarf.');
  ok((await pev('document.title')).includes('Übung B') && (await b.pev('document.title')).includes('Übung C'), 'Die Vorschauen zeigen zwei unterschiedliche Planungstitel.');
  async function fillPreview(view, title, name) {
    await view.pev(`(() => {
      for (const [key, value] of [['einsatz', ${JSON.stringify(title)}], ['p1-n0', ${JSON.stringify(name)}]]) {
        const input = document.querySelector('[data-k="' + key + '"]');
        input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return true;
    })()`);
  }
  async function exportPreview(view, path, title, name, otherTitle, otherName) {
    await view.pev(`(document.getElementById('dopdf').click(), 1)`);
    for (let i = 0; i < 300 && !(await view.pev(`!document.getElementById('dopdf').disabled`)); i++) await sleep(100);
    const body = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
    ok(body.includes('Dichtheit nicht prüfbar') === (view === b), 'Der Prüfhinweis im PDF gehört zur gewählten Planung.');
    ok(body.includes(title) && body.includes(name) && !body.includes(otherTitle) && !body.includes(otherName), `Im PDF stehen Einsatz und Name der gewählten Vorschau: ${title}, ${name}.`);
  }
  await fillPreview(a, 'ÜbungAlpha', 'Nora');
  await fillPreview(b, 'ÜbungBravo', 'Lutz');
  await exportPreview(b, pdfB, 'ÜbungBravo', 'Lutz', 'ÜbungAlpha', 'Nora');
  await exportPreview(a, pdfA, 'ÜbungAlpha', 'Nora', 'ÜbungBravo', 'Lutz');
  const boxes = [...readFileSync(pdfA, 'latin1').matchAll(/\/MediaBox\s*\[\s*[\d.]+\s+[\d.]+\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [Math.round(+m[1]), Math.round(+m[2])]);
  ok(boxes.length >= nPosts + 2 && boxes[0][0] > boxes[0][1] && boxes.slice(1).every(([w, h]) => h > w), `PDF gespeichert: ${boxes.length} Seiten, erste quer, übrige hochkant.`);
  const closed = new Promise((resolve) => b.pw.addEventListener('close', resolve, { once: true }));
  void b.pev('window.close()');
  await Promise.race([closed, sleep(5000)]);
  if (b.pw.readyState !== WebSocket.CLOSED) throw new Error('Vorschau B ist noch offen.');
  await exportPreview(a, pdfAgain, 'ÜbungAlpha', 'Nora', 'ÜbungBravo', 'Lutz');
  void pev('window.close()'); pw.close();
}

const shifted = structuredClone(other);
shifted.center.label = 'Übung Wegzuordnung';
const assigned = shifted.posts.find((p) => p.blocks.nodes.length || p.blocks.segs.length);
assigned.lat += 0.02;
writeFileSync(SECOND_PLAN, JSON.stringify(shifted));
await openFile();
ok(await until(`document.getElementById('clabel').textContent === 'Übung Wegzuordnung'`, 20000)
  && (await sumText()).includes('Dichtheit nicht prüfbar') && await ev(`document.getElementById('hintline').textContent.includes('Wegzuordnung')`), 'Eine widersprüchliche Wegzuordnung öffnet mit Prüfhinweis.');
await ev(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(UTMREF)}; document.getElementById('searchform').requestSubmit(); return 1; })()`);
ok(await until(`document.getElementById('ph-wahl').classList.contains('on')`)
  && await ev(`+document.getElementById('merge').value`) === beforeImport.merge
  && JSON.stringify((await defaults()).cats) === JSON.stringify(beforeImport.cats), 'Ein neuer Mittelpunkt verwendet wieder die persönlichen Berechnungseinstellungen.');

const pinned = { ...file, center: { ...file.center, label: 'Gespeicherter Kartenstand' } };
writeFileSync(SECOND_PLAN, JSON.stringify(pinned));
await openFile();
const atPinned = `document.getElementById('clabel').textContent === 'Gespeicherter Kartenstand'`;
if (!await until(atPinned)) throw new Error('Die Planung für den Kartenwechsel fehlt.');
const source = await ev(`document.getElementById('datasrc').textContent`);
const replacement = join(planDir, region.id + '.osm.pbf');
copyFileSync(join(ROOT, 'test', 'fixtures', 'aachen.osm.pbf'), replacement);
copyFileSync(join(ROOT, 'test', 'fixtures', 'aachen.poly'), join(planDir, region.id + '.poly'));
const newer = await ev(`await window.absperr.importFile(${JSON.stringify(replacement)})`);
ok(newer.generation !== region.generation && await ev(atPinned)
  && await ev(`document.getElementById('datasrc').textContent`) === source
  && (await sumText()).includes('alle Zugänge gesperrt'), 'Ein neuer Kartenstand ändert die offene Planung und ihren Dichtheitsnachweis nicht.');
writeFileSync(SECOND_PLAN, JSON.stringify({ ...pinned, center: { ...pinned.center, label: 'Frühere Generation' } }));
await openFile();
ok(await until(`document.getElementById('clabel').textContent === 'Frühere Generation'`)
  && await ev(`document.getElementById('datasrc').textContent`) === source, 'Die Datei öffnet mit der gespeicherten Generation.');

const pkg = join(userData, 'regionen', regionFolderName(region.id), 'generationen', region.generation, 'paket');
const manifest = JSON.parse(readFileSync(join(pkg, 'meta.json'), 'utf8')).cellDirectory;
const expectedCell = cellsAround(file.center.lat, file.center.lon).find((key) => manifest[key]);
if (!expectedCell) throw new Error('In der Testregion fehlt eine erwartete Zellkennung.');
rmSync(join(pkg, 'cells', expectedCell + '.br'));
writeFileSync(SECOND_PLAN, JSON.stringify({ ...pinned, center: { ...pinned.center, label: 'Fehlende Kartenzelle' } }));
await openFile();
ok(await until(`document.getElementById('clabel').textContent === 'Fehlende Kartenzelle'`)
  && (await sumText()).includes('Dichtheit nicht prüfbar')
  && await ev(`document.getElementById('hintline').textContent.includes('erwartete Kartenzelle')`), 'Eine erwartete fehlende Zelle erscheint als Prüfbedarf.');

// Die Tests löschen nur Regionen im eigenen temporären Datenordner.
const removeTestRegion = () => ev(`window.absperr.remove(${JSON.stringify(region.id)})`);
ok(await removeTestRegion(), 'Installierte Region über die App gelöscht.');
ok((await ev('window.absperr.regions()')).length === 0 &&
  !existsSync(join(userData, 'regionen', regionFolderName(region.id))),
  'Nach dem Löschen fehlt die Region im Bestand und auf der Platte.');
const fallbackLabel = 'Planung für einen anderen Kartenstand';
const waitLabel = 'Planung nach erneutem Übernehmen';
writeFileSync(SECOND_PLAN, JSON.stringify({ ...pinned, center: { ...pinned.center, label: waitLabel } }));
await openFile();
const offerVisible = `!document.getElementById('pendingfile').hidden && !document.getElementById('pendinguse').hidden`;
if (!await until(`!document.getElementById('pendingfile').hidden`)) throw new Error('Die Planung müsste auf Kartendaten warten.');
ok(!await ev(offerVisible), 'Fehlt die Gebietsabdeckung, wartet die Datei auf Kartendaten.');
const dialogCount = dialogs.length;
const reimported = await ev(`await window.absperr.importFile(${JSON.stringify(PBF)})`);
ok(reimported.generation !== region.generation && JSON.stringify(mapStand(reimported)) === JSON.stringify(firstStand)
  && await until(`document.getElementById('clabel').textContent === ${JSON.stringify(waitLabel)}`)
  && (await sumText()).includes('alle Zugänge gesperrt') && !await ev(offerVisible) && dialogs.length === dialogCount,
  'Nach Löschen und erneutem Übernehmen desselben Auszugs öffnet die Datei gebunden und ohne Rückfrage.');

await removeTestRegion();
writeFileSync(SECOND_PLAN, JSON.stringify({ ...pinned, center: { ...pinned.center, label: fallbackLabel } }));
await openFile();
const available = await ev(`await window.absperr.importFile(${JSON.stringify(replacement)})`);
const currentStand = mapStand(available);
// Der Vergleich nennt Region und Datum mit Uhrzeit, ohne Sequenz und SHA-256 (Maintainer, 08.12.2026).
const STAND_TIME = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
const standLine = (r, stand) => `${r.name}, Stand ${r.timestamp ? new Date(r.timestamp).toLocaleString('de-DE', STAND_TIME) : 'unbekannt'}`
  + (stand?.sha256 ? ' (eigener Auszug)' : '');
const savedLine = `Gespeichert: ${standLine(region, firstStand)}`, presentLine = `Vorhanden: ${standLine(available, currentStand)}`;
const showsBoth = (text) => text.includes(savedLine) && text.includes(presentLine) && !/Sequenz|SHA-256/.test(text);
if (!await until(offerVisible)) throw new Error('Das Angebot für einen anderen Kartenstand fehlt.');
ok(showsBoth(await ev(`document.getElementById('pendingmessage').textContent`)), 'Das Angebot nennt den gespeicherten und den vorhandenen Kartenstand.');
await ev(`(document.getElementById('pendingwait').click(), 1)`);
ok(await ev(`!document.getElementById('pendingfile').hidden && document.getElementById('pendinguse').hidden && document.getElementById('clabel').textContent === ${JSON.stringify(waitLabel)}`),
  'Wer auf den gespeicherten Stand wartet, behält die bisherige Planung.');
await openFile();
if (!await until(offerVisible)) throw new Error('Das erneute Angebot fehlt.');
await ev(`(document.getElementById('pendinguse').click(), 1)`);
if (!await until(`document.getElementById('clabel').textContent === ${JSON.stringify(fallbackLabel)}`)) throw new Error('Die Planung mit Ersatzstand fehlt.');
const hint = () => ev(`document.getElementById('hintline').textContent`);
const needsRecalculation = (text) => text.includes('Dichtheit nicht prüfbar') && text.includes('mit einem anderen Kartenstand berechnet');
ok(needsRecalculation(await hint()) && showsBoth(await hint()), 'Nach bestätigtem Rückfall stehen der Hinweis und beide Kartenstände auf dem Bildschirm.');
await ev(`(document.getElementById('flash').textContent = '', 1)`);
await saveFile();
if (!await until(`document.getElementById('flash').textContent.includes('Gespeichert als')`)) {
  throw new Error('Die Planung mit Ersatzstand wurde nicht gespeichert.');
}
const stillBound = JSON.parse(readFileSync(SECOND_PLAN, 'utf8'));
ok(JSON.stringify(stillBound.map) === JSON.stringify(file.map), 'Speichern vor Neuberechnung behält den ursprünglichen Kartenstand.');

async function exportStandPdf(path) {
  await ev(`(document.getElementById('print').click(), document.getElementById('printgo').click(), 1)`);
  const preview = await connectPreview();
  await preview.pev(`(document.getElementById('dopdf').click(), 1)`);
  for (let i = 0; i < 300 && (!existsSync(path) || await preview.pev(`document.getElementById('dopdf').disabled`)); i++) await sleep(100);
  const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' ');
  const closed = new Promise((resolve) => preview.pw.addEventListener('close', resolve, { once: true }));
  void preview.pev('window.close()');
  await Promise.race([closed, sleep(5000)]);
  if (preview.pw.readyState !== WebSocket.CLOSED) throw new Error('Die Druckvorschau ist noch offen.');
  return text;
}
const comparisonPdf = await exportStandPdf(pdfFallback);
const paperWarning = 'Dichtheit nicht prüfbar. Die Planung beruht auf einem anderen Kartenstand und wurde nicht neu berechnet.';
ok(comparisonPdf.split(paperWarning).length > 2 && !comparisonPdf.includes('Gespeichert:') && !comparisonPdf.includes('Bitte neu berechnen'),
  'Das PDF trägt den Prüfhinweis auf jedem Blatt und keinen Vergleich der Kartenstände.');

// Posten behalten (Maintainer, 08.12.2026): Die Posten bleiben, die Planung gilt für den vorhandenen Kartenstand, und
// die Dichtheitsprüfung zeigt ihr Ergebnis auf diesem Stand.
const hintButtons = () => ev(`[...document.querySelectorAll('#hintline button')].map((b) => b.textContent)`);
const fallbackButtons = await hintButtons();
ok(fallbackButtons.includes('Neu berechnen') && fallbackButtons.includes('Posten behalten und prüfen'),
  'Die Warnzeile bietet „Neu berechnen“ und „Posten behalten und prüfen“ an.');
await ev(`([...document.querySelectorAll('#hintline button')].find((b) => b.textContent === 'Posten behalten und prüfen').click(), 1)`);
const kept = `!document.getElementById('hintline').textContent.includes('mit einem anderen Kartenstand berechnet')`;
ok(await until(kept) && !(await sumText()).includes('Dichtheit nicht prüfbar'),
  'Posten behalten beendet den Standhinweis und zeigt das Ergebnis der Dichtheitsprüfung.');
await ev(`(document.getElementById('flash').textContent = '', 1)`);
await saveFile();
if (!await until(`document.getElementById('flash').textContent.includes('Gespeichert als')`)) {
  throw new Error('Die Planung mit behaltenen Posten wurde nicht gespeichert.');
}
const keptFile = JSON.parse(readFileSync(SECOND_PLAN, 'utf8'));
ok(JSON.stringify(keptFile.map) === JSON.stringify([currentStand]) && keptFile.posts.length > 0
  && JSON.stringify(keptFile.posts) === JSON.stringify(stillBound.posts),
  'Nach „Posten behalten“ trägt die Datei den vorhandenen Kartenstand und dieselben Posten.');
const keptPdf = await exportStandPdf(pdfKept);
ok(!keptPdf.includes('beruht auf einem anderen Kartenstand'), 'Das PDF nach „Posten behalten“ trägt keinen Standhinweis.');
await ev(`(document.getElementById('undo').click(), 1)`);
ok(needsRecalculation(await hint()) && showsBoth(await hint()), 'Rückgängig stellt nach „Posten behalten“ den Standhinweis wieder her.');

await ev(`(document.getElementById('recalc').click(), 1)`);
const reassessed = `!document.getElementById('hintline').textContent.includes('mit einem anderen Kartenstand berechnet')`;
ok(await until(reassessed), 'Neuberechnen beendet den Hinweis auf den abweichenden Kartenstand.');
await ev(`(document.getElementById('undo').click(), 1)`);
ok(needsRecalculation(await hint()) && showsBoth(await hint()), 'Rückgängig stellt die alte Bindung samt Prüfhinweis wieder her.');
await ev(`(document.getElementById('redo').click(), 1)`);
await saveFile();
if (!await until(`!document.title.startsWith('•')`)) throw new Error('Die Neuberechnung wurde nicht gespeichert.');
const recalculated = JSON.parse(readFileSync(SECOND_PLAN, 'utf8'));
const afterPdf = await exportStandPdf(pdfRecalculated);
ok(JSON.stringify(recalculated.map) === JSON.stringify([currentStand]) && !afterPdf.includes('beruht auf einem anderen Kartenstand'),
  'Nach Neuberechnung ist die Datei an den vorhandenen Stand gebunden, und das neue PDF trägt keinen Hinweis auf den anderen Kartenstand mehr.');

// Netz: Die Oberfläche hat nichts versucht, und auf Systemebene gab es nur lokale Verbindungen
clearInterval(sampler); sample();
const log = join(userData, 'netzsperre.log');
ok(!existsSync(log) || !readFileSync(log, 'utf8').trim(), `Netzsperre musste nichts abfangen${existsSync(log) ? ': ' + readFileSync(log, 'utf8').trim().split('\n').slice(0, 3).join(' · ') : ''}`);
const foreign = [...remotes].filter((ip) => !/^(127\.|::1$|::ffff:127\.)/.test(ip));
ok(foreign.length === 0, 'Der Dateiimport und die Planung verwenden nur lokale Verbindungen.');
ok(netLog().length === 0, 'Beim Betrieb mit lokalen Regionsdaten bleibt das Netzprotokoll leer.');
ok(errors.length === 0, `keine Skriptfehler in der Oberfläche${errors.length ? ': ' + errors.join(' | ') : ''}`);

await Promise.race([send('Browser.close'), sleep(1000)]); // die Verbindung endet mit dem Schließen, eine Antwort kommt nicht immer
ws.close(); setTimeout(() => app.kill(), 1500);
await sleep(1600); rmSync(userData, { recursive: true, force: true }); rmSync(planDir, { recursive: true, force: true });
console.log(fail ? `${fail} Fehler.` : 'App: alle Prüfungen bestanden.');
process.exit(fail ? 1 : 0);
