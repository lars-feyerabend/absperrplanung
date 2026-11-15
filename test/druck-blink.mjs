// Druckansicht mit kopflosem Edge (Blink) als PDF erzeugen, Overpass-Antwort aus test/daten.
// Chrome statt Edge: CHROME=/Pfad/zu/Chrome. Vorschau muss laufen (npm run dev). Aufruf: node test/druck-blink.mjs [ausgabe.pdf]; prüfen mit pdfinfo und pdffonts.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
const [out = (process.env.TMPDIR || '/tmp') + '/druck-blink.pdf', withMaps = '1'] = process.argv.slice(2);
const fixtureText = gunzipSync(readFileSync(new URL('./daten/thw-ov-aachen.json.gz', import.meta.url))).toString('utf8');
const body = Buffer.from(fixtureText).toString('base64');
const port = 9333, prof = mkdtempSync(tmpdir() + '/edge-');
const proc = spawn(process.env.CHROME || '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--no-first-run', '--disable-popup-blocking', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver; for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map(), handlers = [];
ws.addEventListener('message', (m) => { const msg = JSON.parse(m.data); if (msg.id && pend.has(msg.id)) { const { res, rej } = pend.get(msg.id); pend.delete(msg.id); msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result); } else handlers.forEach((h) => h(msg)); });
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const evalIn = async (sid, expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }, sid)).result.value;

const sessions = [];
handlers.push(async (msg) => {
  if (msg.method === 'Target.attachedToTarget') { sessions.push(msg.params); await send('Runtime.runIfWaitingForDebugger', {}, msg.params.sessionId).catch(() => {}); }
  if (msg.method === 'Fetch.requestPaused') {
    const sid = msg.sessionId;
    await send('Fetch.fulfillRequest', { requestId: msg.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body }, sid);
  }
});
await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
await send('Target.setDiscoverTargets', { discover: true });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId: sid } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sid);
await send('Fetch.enable', { patterns: [{ urlPattern: '*overpass*' }] }, sid);
await send('Page.enable', {}, sid);
await send('Page.navigate', { url: 'http://localhost:5173/' }, sid);
for (let i = 0; i < 100; i++) { await sleep(300); const n = await evalIn(sid, "document.getElementById('nposts')?.textContent"); if (n && n !== '0') break; }
const info = await evalIn(sid, `(async () => { await document.fonts.ready; if (${withMaps === '1'} !== document.getElementById('withmaps').checked) document.getElementById('withmaps').click(); document.getElementById('print').click(); return document.getElementById('nposts').textContent; })()`);
console.log('Posten:', info);
let pop; for (let i = 0; i < 100 && !pop; i++) { await sleep(300); pop = sessions.find((s) => s.targetInfo.type === 'page' && s.targetInfo.openerId === targetId); }
if (!pop) { console.log('kein Druckfenster', JSON.stringify(sessions.map((s) => s.targetInfo))); proc.kill(); process.exit(1); }
for (let i = 0; i < 100; i++) { await sleep(300); const t = await evalIn(pop.sessionId, 'document.title').catch(() => ''); if (t.startsWith('Postenliste ') && !t.includes('wird erstellt')) break; }
const fontInfo = await evalIn(pop.sessionId, `(async () => { await document.fonts.ready; return { loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight), cards: [...document.querySelectorAll('.card')].length, cardH: [...document.querySelectorAll('.card')].slice(0,1).map(c => c.getBoundingClientRect().height), rows: document.querySelectorAll('table.list tbody tr').length }; })()`);
console.log('Druckfenster:', JSON.stringify(fontInfo));
await send('Emulation.setEmulatedMedia', { media: 'print' }, pop.sessionId);
const geo = await evalIn(pop.sessionId, `(() => { const c = document.querySelector('.card'); return c ? { cardH_mm: c.getBoundingClientRect().height / 3.7795, scrollH: c.scrollHeight, clientH: c.clientHeight } : null; })()`);
console.log('Druckmaße:', JSON.stringify(geo));
const pdf = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true }, pop.sessionId);
writeFileSync(out, Buffer.from(pdf.data, 'base64'));
console.log('PDF:', out);
proc.kill(); process.exit(0);
