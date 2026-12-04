// Misst, wie schnell die Karte beim Verschieben und Zoomen folgt: Modus „Abschätzen“, Radius 1000 m, Wuppertal-Elberfeld.
// Angelegt am 29.11.2026, als die Karte dort pro Bild eine halbe Sekunde brauchte (render.js, Gebäude).
//
// Aufruf: REGION=<…/regionen/duesseldorf-regbez> node test/karte-tempo.mjs
//   REGION ist der Ordner einer installierten Region, etwa aus dem Datenordner der
//   App unter ~/Library/Application Support/absperrplanung/regionen/. Er wird nur gelesen: Der Test klont ihn in einen
//   eigenen Datenordner. Optional: CENTER (Standard „51.2569, 7.1463“), RADIUS (1000), OUT (JSON-Datei), PROFILE=1
//   (Rechenzeit je Funktion), PORT (9336, damit ein laufendes test/app.mjs auf 9335 nicht stört), APP_ROOT (Ordner
//   eines anderen Stands der App, etwa eines zweiten Worktrees, um vorher und nachher mit demselben Skript zu messen).
// Läuft nur außerhalb der Sandbox von Claude Code, weil Electron Mach-Ports braucht.
//
// Ausgabe je Geste: Zeichenzeit der App je Bild (Median, p95, Maximum), Bilder über 50 ms, Bildrate und lange
// Aufgaben (über 50 ms) samt dem Nachladen der Zellen nach dem Loslassen. Messwerte vom 29.11.2026 (MacBook, Retina):
// vorher 528 ms je Bild, alle Bilder über 50 ms; nachher 8 ms je Bild, keines über 50 ms.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeGeneration } from '../electron/region-generations.mjs';

const ROOT = process.env.APP_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..'); // APP_ROOT: anderer Stand zum Vergleich
const SRC = process.env.REGION, PORT = +(process.env.PORT || 9336);
const CENTER = process.env.CENTER || '51.2569, 7.1463', RADIUS = +(process.env.RADIUS || 1000), OUT = process.env.OUT;
const installed = SRC ? activeGeneration(SRC) : null;
if (!installed) { console.error('REGION fehlt oder ist kein Ordner einer installierten Region.'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const p of [9335, PORT]) if (await fetch(`http://127.0.0.1:${p}/json/version`).then(() => true, () => false)) { console.error(`Port ${p} ist belegt; eine ältere Instanz läuft noch. Bitte beenden.`); process.exit(2); }

const userData = mkdtempSync(join(tmpdir(), 'absperr-tempo-'));
const rdir = join(userData, 'regionen', SRC.split('/').filter(Boolean).pop()); mkdirSync(rdir, { recursive: true });
for (const f of ['region.json', 'region.poly']) execFileSync('cp', ['-c', join(installed.dir, f), join(rdir, f)]);
execFileSync('cp', ['-cR', join(installed.dir, 'paket'), join(rdir, 'paket')]); // -c: Klon auf APFS, kostet keinen Platz
const app = spawn(join(ROOT, 'node_modules/.bin/electron'), [ROOT, `--remote-debugging-port=${PORT}`, `--user-data-dir=${userData}`], { stdio: 'ignore' });
const cleanup = () => { try { app.kill(); } catch { /* schon beendet */ } };
process.on('exit', cleanup); process.on('uncaughtException', (e) => { console.error(e); cleanup(); process.exit(1); });

let target;
for (let i = 0; i < 60 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((x) => x.type === 'page' && x.url.startsWith('app://')); } catch { /* startet noch */ } if (!target) await sleep(500); }
if (!target) throw new Error('App meldet sich nicht');
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pend = new Map(), errors = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description);
  if (pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
const until = (cond, ms = 60000) => ev(`await (async () => { for (let i = 0; i < ${ms / 100}; i++) { if (${cond}) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })()`);
await send('Runtime.enable'); await send('Page.enable');
await until(`document.readyState === 'complete'`);
await until(`document.getElementById('regbtn').textContent.includes('(1)')`);
await sleep(500);

// Ort über die Koordinaten-Eingabe setzen, ins Abschätzen wechseln, Radius setzen
await ev(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(CENTER)}; document.getElementById('searchform').requestSubmit(); return 1; })()`);
await until(`document.getElementById('ph-wahl').classList.contains('on')`);
await ev(`(document.getElementById('go-estimate').click(), 1)`);
await until(`document.getElementById('nposts').textContent !== '0'`);
await ev(`(() => { const r = document.getElementById('r'); r.value = ${RADIUS}; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); return 1; })()`);
await until(`document.getElementById('rv').textContent.replace('.', '') === '${RADIUS}'`);
const info = { dpr: await ev('devicePixelRatio'), karte: await ev(`(() => { const r = document.getElementById('map').getBoundingClientRect(); return [r.width, r.height]; })()`),
  posten: await ev(`document.getElementById('nposts').textContent`), kraefte: await ev(`document.getElementById('npeople').textContent`) };
console.log(JSON.stringify(info));
await sleep(2500); // Nachladen der Zellen im Ausschnitt abwarten

// Messung im Fenster: Zeitstempel je Bild, Dauer jedes rAF-Rückrufs der App (dort zeichnet draw), lange Aufgaben
await ev(`(() => {
  const orig = window.requestAnimationFrame.bind(window);
  window.__m = { frames: [], cb: [], long: [] };
  window.requestAnimationFrame = (cb) => orig((t) => { const a = performance.now(); cb(t); window.__m.cb.push(performance.now() - a); });
  const loop = (t) => { window.__m.frames.push(t); orig(loop); }; orig(loop);
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.long.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] });
  return 1;
})()`);
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : 0; };
async function stats(name, ms) {
  const m = await ev('window.__m'), d = [];
  for (let i = 1; i < m.frames.length; i++) d.push(m.frames[i] - m.frames[i - 1]);
  return { name, geste_ms: ms, zeichnen_median: q(m.cb, 0.5), zeichnen_p95: q(m.cb, 0.95), zeichnen_max: +Math.max(0, ...m.cb).toFixed(1),
    bilder_ueber_50ms: d.filter((x) => x > 50).length, bilder_je_s: +(1000 * (m.frames.length - 1) / (m.frames.at(-1) - m.frames[0])).toFixed(1), lange_aufgaben_ms: m.long };
}
const rect = await ev(`(() => { const r = document.getElementById('map').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const cx = Math.round(rect.x + rect.w / 2), cy = Math.round(rect.y + rect.h / 2);
const move = (x, y, buttons) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: buttons ? 'left' : 'none', buttons });
async function drag(points) {
  await move(cx, cy, 0);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
  for (const [x, y] of points) { await move(x, y, 1); await sleep(16); }
  const [x, y] = points.at(-1);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}
const pan = (steps, dx, dy) => drag(Array.from({ length: steps }, (_, i) => [cx + dx * (i + 1), cy + dy * (i + 1)]));
// gleicher Ausschnitt in jedem Bild: 60 Bewegungen um 4 px hin und her
const jitter = () => drag(Array.from({ length: 60 }, (_, i) => [cx + (i % 2 ? 0 : 4), cy]));
async function wheel(steps, delta) { for (let i = 0; i < steps; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: cx, y: cy, deltaX: 0, deltaY: delta }); await sleep(16); } }

const results = [], profiles = [];
async function run(name, fn) {
  await ev(`(() => { window.__m.frames = []; window.__m.cb = []; window.__m.long = []; return 1; })()`);
  if (process.env.PROFILE) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 200 }); await send('Profiler.start'); }
  const a = Date.now(); await fn(); const ms = Date.now() - a;
  await sleep(1500); // Nachlauf: Nachladen der Zellen nach dem Loslassen
  const r = await stats(name, ms); results.push(r); console.log(JSON.stringify(r));
  if (process.env.PROFILE) {
    const p = (await send('Profiler.stop')).result.profile, self = new Map(), byId = new Map(p.nodes.map((n) => [n.id, n]));
    p.samples.forEach((sid, i) => { const f = byId.get(sid).callFrame, k = `${f.functionName || '(anonym)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (p.timeDeltas[i] || 0) / 1000); });
    const top = [...self].filter(([k]) => !/^\((idle|program)\)/.test(k)).sort((x, y) => y[1] - x[1]).slice(0, 10).map(([k, v]) => `${v.toFixed(0).padStart(6)} ms  ${k}`);
    console.log('  ' + top.join('\n  ')); profiles.push({ name, top });
  }
}
await run('gleicher Ausschnitt', jitter);
await run('verschieben', () => pan(90, 6, 3));
await run('verschieben zurück', () => pan(90, -6, -3));
await run('hineinzoomen', () => wheel(30, -40));
await run('herauszoomen', () => wheel(45, 40));
await run('verschieben herausgezoomt', () => pan(90, -5, 4));
console.log(errors.length ? `Skriptfehler: ${JSON.stringify(errors)}` : 'keine Skriptfehler');
if (OUT) writeFileSync(OUT, JSON.stringify({ info, results, profiles, errors }, null, 1));
ws.close(); cleanup(); await sleep(1000); rmSync(userData, { recursive: true, force: true });
process.exit(errors.length ? 1 : 0);
