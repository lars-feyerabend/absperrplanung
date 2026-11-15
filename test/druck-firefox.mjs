// Druckansicht mit kopflosem Firefox (WebDriver BiDi) als PDF erzeugen, Overpass-Antwort aus test/daten.
// Vorschau muss laufen (npm run dev). Aufruf: node test/druck-firefox.mjs [ausgabe.pdf]; prüfen mit pdfinfo und pdffonts.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
const [out = (process.env.TMPDIR || '/tmp') + '/druck-firefox.pdf'] = process.argv.slice(2);
const fixtureText = gunzipSync(readFileSync(new URL('./daten/thw-ov-aachen.json.gz', import.meta.url))).toString('utf8');
const text = fixtureText;
const port = 9334, prof = mkdtempSync(tmpdir() + '/ff-');
writeFileSync(prof + '/user.js', ['dom.disable_open_during_load', 'browser.shell.checkDefaultBrowser', 'datareporting.policy.dataSubmissionEnabled', 'toolkit.telemetry.enabled', 'app.update.enabled'].map((k) => `user_pref("${k}", false);`).join('\n'));
const proc = spawn('/Applications/Firefox.app/Contents/MacOS/firefox', ['--headless', '--no-remote', '--profile', prof, `--remote-debugging-port=${port}`, '--width=1280', '--height=900'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 60 && !ws; i++) { await sleep(500); try { const w = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((res, rej) => { w.addEventListener('open', res); w.addEventListener('error', rej); }); ws = w; } catch { /* noch nicht bereit */ } }
let id = 0; const pend = new Map(), created = [];
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
ws.addEventListener('message', async (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pend.has(msg.id)) { const { res, rej } = pend.get(msg.id); pend.delete(msg.id); msg.type === 'error' ? rej(new Error(msg.error + ': ' + msg.message)) : res(msg.result); return; }
  if (msg.method === 'browsingContext.contextCreated') created.push(msg.params);
  if (msg.method === 'network.beforeRequestSent' && msg.params.isBlocked) {
    const str = (v) => ({ type: 'string', value: v });
    await send('network.provideResponse', { request: msg.params.request.request, statusCode: 200, reasonPhrase: 'OK', headers: [{ name: 'Content-Type', value: str('application/json') }, { name: 'Access-Control-Allow-Origin', value: str('*') }], body: str(text) }).catch((e) => console.log('Antwort fehlgeschlagen:', e.message));
  }
});
await send('session.new', { capabilities: {} });
await send('session.subscribe', { events: ['browsingContext.contextCreated', 'network.beforeRequestSent'] });
await send('network.addIntercept', { phases: ['beforeRequestSent'], urlPatterns: ['z.overpass-api.de', 'lz4.overpass-api.de', 'overpass.private.coffee'].map((h) => ({ type: 'pattern', protocol: 'https', hostname: h })) });
const tree = await send('browsingContext.getTree', {});
const ctx = tree.contexts[0].context;
const ev = async (context, expression, userActivation = false) => {
  const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true, userActivation, resultOwnership: 'none' });
  return r.result?.value;
};
await send('browsingContext.navigate', { context: ctx, url: 'http://localhost:5173/', wait: 'complete' });
for (let i = 0; i < 100; i++) { await sleep(300); const n = await ev(ctx, "document.getElementById('nposts')?.textContent"); if (n && n !== '0') break; }
const before = created.length;
console.log('Posten:', await ev(ctx, "(async () => { await document.fonts.ready; if (!document.getElementById('withmaps').checked) document.getElementById('withmaps').click(); document.getElementById('print').click(); return document.getElementById('nposts').textContent; })()", true));
let pop; for (let i = 0; i < 100 && !pop; i++) { await sleep(300); pop = created.slice(before).find((c) => !c.parent)?.context; }
if (!pop) { console.log('kein Druckfenster'); proc.kill(); process.exit(1); }
for (let i = 0; i < 100; i++) { await sleep(300); const t = await ev(pop, 'document.title').catch(() => ''); if (t && t.startsWith('Postenliste ') && !t.includes('wird erstellt')) break; }
console.log('Druckfenster:', JSON.stringify(await ev(pop, "(async () => { await document.fonts.ready; return { loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family + ' ' + f.weight), cards: document.querySelectorAll('.card').length, rows: document.querySelectorAll('table.list tbody tr').length }; })()")));
const pdf = await send('browsingContext.print', { context: pop, background: true, page: { width: 21, height: 29.7 }, margin: { top: 1.2, bottom: 1.2, left: 1.2, right: 1.2 }, shrinkToFit: false });
writeFileSync(out, Buffer.from(pdf.data, 'base64'));
console.log('PDF:', out);
await send('session.end').catch(() => {});
proc.kill(); process.exit(0);
