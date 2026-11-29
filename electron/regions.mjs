// Verwaltung der Regionen im Hauptprozess (ADR-0005): Verzeichnis von Geofabrik, Laden, Aktualisieren,
// Löschen, Zellen lesen, Suche und Abdeckung. Netzzugriff ausschließlich auf download.geofabrik.de und, wenn Geofabrik
// dorthin weiterleitet, auf dessen Spiegel bei der GWDG.
import { app, utilityProcess } from 'electron';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, renameSync, createWriteStream, statSync, copyFileSync } from 'node:fs';
import { readFile, appendFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { get, request as httpsRequest } from 'node:https';
import { brotliDecompressSync } from 'node:zlib';
import { prepareIndex, search as searchIndex } from '../src/search.js';
import { parsePoly, coverage as coverageOf, inPoly } from '../src/coverage.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const GEOFABRIK_HOST = 'download.geofabrik.de';
// Geofabrik leitet große Auszüge (etwa ganz Deutschland) auf den Spiegel der GWDG in Göttingen um. Geprüft am 29.11.2026
// nach ADR-0003 (Betreiber GWDG mbH Göttingen, Adressen laut RIPE in Netzen der GWDG in Deutschland), erlaubt vom Maintainer.
// Der Spiegel ist nur als Ziel einer Weiterleitung von Geofabrik erlaubt und nur unterhalb seines Geofabrik-Ordners.
export const MIRRORS = [{ host: 'ftp.gwdg.de', path: '/pub/misc/openstreetmap/download.geofabrik.de/' }];
function allowed(u, viaRedirect) {
  if (u.protocol !== 'https:') return false;
  if (u.hostname === GEOFABRIK_HOST) return true;
  return viaRedirect && MIRRORS.some((m) => u.hostname === m.host && u.pathname.startsWith(m.path));
}
const INDEX_URL = `https://${GEOFABRIK_HOST}/index-v1.json`;
const MAX_DIFFS = 45; // mehr Tage Rückstand: lieber den Auszug neu laden

const root = () => { const d = join(app.getPath('userData'), 'regionen'); mkdirSync(d, { recursive: true }); return d; };
const dirOf = (id) => join(root(), id.replace(/[^a-z0-9_-]/gi, '_'));

// ---------- Netz: nur Geofabrik und, als Ziel einer Weiterleitung, dessen Spiegel ----------
function request(url, { onData, maxRedirects = 3, redirected = false } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (!allowed(u, redirected)) { reject(new Error('Adresse nicht erlaubt: ' + u.hostname)); return; }
    // Jede Anfrage ins Netz steht in netz.log im Datenordner, damit nachprüfbar bleibt, was die App geladen hat
    appendFile(join(app.getPath('userData'), 'netz.log'), `${new Date().toISOString()} ${u.href}\n`).catch(() => {});
    get(u, { headers: { 'User-Agent': `Absperrplanung/${app.getVersion()} (Electron)` } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
        res.resume(); resolve(request(new URL(res.headers.location, u).href, { onData, maxRedirects: maxRedirects - 1, redirected: true })); return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`HTTP ${res.statusCode} für ${u.pathname}`)); return; }
      resolve(res);
    }).on('error', reject);
  });
}
async function fetchText(url) { const res = await request(url); let s = ''; res.setEncoding('utf8'); for await (const c of res) s += c; return s; }
async function download(url, file, onProgress) {
  const res = await request(url), total = Number(res.headers['content-length']) || 0, hash = createHash('md5'), out = createWriteStream(file);
  let done = 0, last = 0;
  for await (const chunk of res) {
    hash.update(chunk); done += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    if (Date.now() - last > 250) { last = Date.now(); onProgress?.({ phase: 'herunterladen', done, total }); }
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  onProgress?.({ phase: 'herunterladen', done, total });
  return hash.digest('hex');
}

// ---------- Hintergrundprozess ----------
let worker = null, seq = 0; const pending = new Map();
function work(msg, onProgress) {
  if (!worker) {
    worker = utilityProcess.fork(join(HERE, 'worker.mjs'), [], { serviceName: 'Absperrplanung Aufbereitung' });
    worker.on('message', (m) => { const p = pending.get(m.id); if (!p) return; if (m.progress) p.onProgress?.(m.progress); else { pending.delete(m.id); m.error ? p.reject(new Error(m.error)) : p.resolve(m.result); } });
    worker.on('exit', () => { for (const p of pending.values()) p.reject(new Error('Hintergrundprozess beendet')); pending.clear(); worker = null; });
  }
  return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject, onProgress }); worker.postMessage({ id, ...msg }); });
}
export function osmiumPath() {
  if (process.env.OSMIUM_PATH) return process.env.OSMIUM_PATH;
  const exe = process.platform === 'win32' ? 'osmium.exe' : 'osmium';
  const bundled = join(process.resourcesPath || '', 'bin', `${process.platform}-${process.arch}`, exe);
  if (app.isPackaged && existsSync(bundled)) return bundled;
  for (const p of ['/opt/homebrew/bin/osmium', '/usr/local/bin/osmium']) if (existsSync(p)) return p;
  return exe; // aus dem Suchpfad
}

// ---------- Bestand ----------
const cache = { polys: new Map(), search: new Map(), overview: new Map(), index: null };
function readJSON(f) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }
export function list() {
  return readdirSync(root(), { withFileTypes: true }).filter((d) => d.isDirectory())
    .map((d) => readJSON(join(root(), d.name, 'region.json'))).filter((r) => r && existsSync(join(dirOf(r.id), 'paket', 'meta.json')));
}
function forget(id) { cache.polys.delete(id); cache.search.delete(id); cache.overview.delete(id); }
function poly(id) {
  if (!cache.polys.has(id)) { const f = join(dirOf(id), 'region.poly'); cache.polys.set(id, existsSync(f) ? parsePoly(readFileSync(f, 'utf8')) : null); }
  return cache.polys.get(id);
}

/** Zelltexte aller installierten Regionen: [{ id, texts: { schlüssel: text } }] */
export async function cells(keys) {
  const out = [];
  for (const r of list()) {
    const texts = {};
    await Promise.all(keys.map(async (k) => {
      if (!/^-?\d+_-?\d+$/.test(k)) return;
      const f = join(dirOf(r.id), 'paket', 'cells', k + '.br');
      if (existsSync(f)) texts[k] = brotliDecompressSync(await readFile(f)).toString('utf8');
    }));
    if (Object.keys(texts).length) out.push({ id: r.id, texts });
  }
  return out;
}
export function overview() {
  return list().map((r) => {
    if (!cache.overview.has(r.id)) cache.overview.set(r.id, JSON.parse(brotliDecompressSync(readFileSync(join(dirOf(r.id), 'paket', 'overview.json.br')))));
    const p = poly(r.id);
    return { id: r.id, name: r.name, ov: cache.overview.get(r.id), outline: p ? p.filter((x) => !x.hole).map((x) => x.pts) : [] };
  });
}
export function search(q, near) {
  const ixs = list().map((r) => {
    if (!cache.search.has(r.id)) cache.search.set(r.id, prepareIndex(JSON.parse(brotliDecompressSync(readFileSync(join(dirOf(r.id), 'paket', 'search.json.br'))))));
    return cache.search.get(r.id);
  });
  return searchIndex(ixs, q, { near });
}

/** Liegt der Umkreis ganz in den installierten Regionen? Sonst, wenn möglich, die fehlende Region. */
export async function coverage(lat, lon, r) {
  const polys = list().map((x) => poly(x.id)).filter(Boolean);
  const res = coverageOf(polys, lat, lon, r);
  if (res.covered) return { covered: true };
  let missing = null;
  try { missing = await smallestRegionFor(res.outside); } catch { /* Verzeichnis nicht auf der Platte: dann ohne Vorschlag */ }
  return { covered: false, missing };
}

// ---------- Verzeichnis von Geofabrik ----------
// online: false liest nur das zuletzt geladene Verzeichnis von der Platte. So bleibt das Planen ohne Netz;
// das Verzeichnis kommt beim Öffnen des Dialogs, beim Laden und beim Übernehmen einer Region.
async function catalogFull({ online = true } = {}) {
  if (cache.index) return cache.index;
  const f = join(root(), 'geofabrik-index.json');
  if (!online && !existsSync(f)) throw new Error('Regionsverzeichnis noch nicht geladen');
  const fresh = existsSync(f) && Date.now() - statSync(f).mtimeMs < 7 * 864e5;
  if (online && !fresh) { try { writeFileSync(f, await fetchText(INDEX_URL)); } catch (e) { if (!existsSync(f)) throw e; } }
  cache.index = JSON.parse(readFileSync(f, 'utf8')).features;
  return cache.index;
}
/** Regionsbaum für die Auswahl: [{ id, name, parent }] (nur Europa) */
export async function catalog() {
  const feats = await catalogFull(), byId = new Map(feats.map((f) => [f.properties.id, f.properties]));
  const inEurope = (p) => { for (let x = p; x; x = byId.get(x.parent)) if (x.id === 'europe') return true; return false; };
  return feats.map((f) => f.properties).filter((p) => p.urls?.pbf && inEurope(p)).map(({ id, name, parent }) => ({ id, name, parent }));
}
async function smallestRegionFor(points) {
  const feats = await catalogFull({ online: false }); let best = null; // beim Planen nie ins Netz
  for (const f of feats) {
    const g = f.geometry; if (!g || !f.properties.urls?.pbf) continue;
    const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((pl) => pl.map((ring, i) => ({ hole: i > 0, pts: ring })));
    if (!points.every((p) => polys.some((rings) => inPoly(rings, p.lon, p.lat)))) continue;
    let a = 0; for (const rings of polys) { const ring = rings[0].pts; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]); }
    if (!best || Math.abs(a) < best.a) best = { a: Math.abs(a), id: f.properties.id, name: f.properties.name, parent: f.properties.parent };
  }
  if (!best) return null;
  const parent = feats.find((f) => f.properties.id === best.parent)?.properties.name || null;
  return { id: best.id, name: best.name, parent };
}
export async function size(id) {
  const p = (await catalogFull()).find((f) => f.properties.id === id)?.properties; if (!p) return null;
  const res = await request(p.urls.pbf); res.destroy(); return Number(res.headers['content-length']) || null;
}

// Größen der Auszüge für die Liste im Dialog: HEAD-Anfragen an Geofabrik, höchstens vier zugleich, für eine Woche in
// groessen.json zwischengespeichert. Auch diese Anfragen stehen in netz.log.
let sizeCache = null;
function headSize(url, redirects = 3, redirected = false) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (!allowed(u, redirected)) { reject(new Error('Adresse nicht erlaubt: ' + u.hostname)); return; }
    appendFile(join(app.getPath('userData'), 'netz.log'), `${new Date().toISOString()} HEAD ${u.href}\n`).catch(() => {});
    const req = httpsRequest(u, { method: 'HEAD', headers: { 'User-Agent': `Absperrplanung/${app.getVersion()} (Electron)` } }, (res) => {
      res.resume();
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) { resolve(headSize(new URL(res.headers.location, u).href, redirects - 1, true)); return; }
      resolve(res.statusCode === 200 ? Number(res.headers['content-length']) || null : null);
    });
    req.on('error', reject); req.setTimeout(15000, () => req.destroy(new Error('Zeitüberschreitung'))); req.end();
  });
}
export async function sizes(ids) {
  const f = join(root(), 'groessen.json');
  if (!sizeCache) sizeCache = readJSON(f) || {};
  const byId = new Map((await catalogFull()).map((x) => [x.properties.id, x.properties])), out = {}, todo = [];
  for (const id of ids) { const c = sizeCache[id]; if (c && Date.now() - c.t < 7 * 864e5) out[id] = c.n; else if (byId.get(id)?.urls?.pbf) todo.push(id); }
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => {
    while (i < todo.length) { const id = todo[i++]; try { const n = await headSize(byId.get(id).urls.pbf); sizeCache[id] = { n, t: Date.now() }; out[id] = n; } catch { out[id] = null; } }
  }));
  if (todo.length) writeFileSync(f, JSON.stringify(sizeCache));
  return out;
}

// ---------- Laden, Aktualisieren, Löschen ----------
let busy = null;
const once = async (fn) => { if (busy) throw new Error('Es läuft schon ein Vorgang: ' + busy); try { return await fn(); } finally { busy = null; } };

async function buildInto(id, name, pbf, onProgress) {
  const d = dirOf(id), tmp = join(d, 'paket.neu');
  const meta = await work({ cmd: 'build', pbf, out: tmp, osmium: osmiumPath(), name }, onProgress);
  rmSync(join(d, 'paket.alt'), { recursive: true, force: true });
  if (existsSync(join(d, 'paket'))) renameSync(join(d, 'paket'), join(d, 'paket.alt'));
  renameSync(tmp, join(d, 'paket'));
  rmSync(join(d, 'paket.alt'), { recursive: true, force: true });
  forget(id);
  return meta;
}

/** Lädt eine Region von Geofabrik und baut ihr Paket. */
export function install(id, onProgress) {
  return once(async () => {
    busy = 'Region laden';
    const p = (await catalogFull()).find((f) => f.properties.id === id)?.properties;
    if (!p) throw new Error('Unbekannte Region ' + id);
    const d = dirOf(id); mkdirSync(d, { recursive: true });
    const tmp = join(d, 'auszug.neu.osm.pbf');
    const md5 = await download(p.urls.pbf, tmp, onProgress);
    const want = (await fetchText(p.urls.pbf + '.md5')).trim().split(/\s+/)[0];
    if (want && want !== md5) { rmSync(tmp, { force: true }); throw new Error('Prüfsumme des Auszugs stimmt nicht, bitte erneut laden.'); }
    writeFileSync(join(d, 'region.poly'), await fetchText(p.urls.poly));
    renameSync(tmp, join(d, 'auszug.osm.pbf'));
    const meta = await buildInto(id, p.name, join(d, 'auszug.osm.pbf'), onProgress);
    const region = { id, name: p.name, parent: p.parent, updates: p.urls.updates, sequence: meta.source.sequence, timestamp: meta.source.timestamp, installed: new Date().toISOString() };
    writeFileSync(join(d, 'region.json'), JSON.stringify(region, null, 2));
    return region;
  });
}

/** Holt die fehlenden Änderungsdateien, spielt sie ein und baut das Paket neu. */
export function update(id, onProgress) {
  return once(async () => {
    busy = 'Region aktualisieren';
    const d = dirOf(id), region = readJSON(join(d, 'region.json'));
    if (!region?.updates || !region.sequence) throw new Error('Für diese Region ist keine Aktualisierung möglich; bitte neu laden.');
    const state = await fetchText(region.updates + '/state.txt');
    const remote = Number(state.match(/sequenceNumber=(\d+)/)?.[1]), stamp = state.match(/timestamp=(\S+)/)?.[1]?.replace(/\\:/g, ':');
    if (!remote || remote <= region.sequence) return { ...region, upToDate: true };
    if (remote - region.sequence > MAX_DIFFS) throw new Error(`Der Stand ist ${remote - region.sequence} Tage alt. Bitte die Region neu laden.`);
    const files = [];
    for (let s = region.sequence + 1; s <= remote; s++) {
      const p = String(s).padStart(9, '0'), f = join(d, `aenderung-${s}.osc.gz`);
      onProgress?.({ phase: 'herunterladen', done: s - region.sequence - 1, total: remote - region.sequence, unit: 'Dateien' });
      await download(`${region.updates}/${p.slice(0, 3)}/${p.slice(3, 6)}/${p.slice(6)}.osc.gz`, f);
      files.push(f);
    }
    const neu = join(d, 'auszug.neu.osm.pbf');
    await work({ cmd: 'apply', osmium: osmiumPath(), pbf: join(d, 'auszug.osm.pbf'), changes: files, out: neu }, onProgress);
    await buildInto(id, region.name, neu, onProgress);
    renameSync(neu, join(d, 'auszug.osm.pbf'));
    files.forEach((f) => rmSync(f, { force: true }));
    const next = { ...region, sequence: remote, timestamp: stamp || region.timestamp, updated: new Date().toISOString() };
    writeFileSync(join(d, 'region.json'), JSON.stringify(next, null, 2));
    return next;
  });
}

export function remove(id) {
  if (busy) throw new Error('Es läuft gerade ein Vorgang: ' + busy);
  forget(id); rmSync(dirOf(id), { recursive: true, force: true });
  return true;
}

/** Nur in der Entwicklung: einen vorhandenen Auszug (mit .poly daneben) übernehmen, ohne Download. */
export function importFile(pbf, onProgress, { updates = null } = {}) {
  return once(async () => {
    busy = 'Auszug übernehmen';
    const id = basename(pbf).replace(/-latest\.osm\.pbf$|\.osm\.pbf$/, ''), d = dirOf(id); mkdirSync(d, { recursive: true });
    const polyFile = pbf.replace(/-latest\.osm\.pbf$|\.osm\.pbf$/, '.poly');
    if (!existsSync(polyFile)) throw new Error('Umriss fehlt: ' + polyFile);
    copyFileSync(polyFile, join(d, 'region.poly'));
    copyFileSync(pbf, join(d, 'auszug.osm.pbf'));
    let name = id; try { name = (await catalogFull()).find((f) => f.properties.id === id)?.properties.name || id; } catch { /* offline: Kennung als Name */ }
    const meta = await buildInto(id, name, join(d, 'auszug.osm.pbf'), onProgress);
    const region = { id, name, updates: updates || meta.source.base_url || null, sequence: meta.source.sequence, timestamp: meta.source.timestamp, installed: new Date().toISOString() };
    writeFileSync(join(d, 'region.json'), JSON.stringify(region, null, 2));
    return region;
  });
}
