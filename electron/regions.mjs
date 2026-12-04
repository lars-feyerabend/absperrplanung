// Verwaltung der Regionen im Hauptprozess (ADR-0005): Verzeichnis von Geofabrik, Laden, Aktualisieren,
// Löschen, Zellen lesen, Suche und Abdeckung. Netzzugriff ausschließlich auf download.geofabrik.de und, wenn Geofabrik
// dorthin weiterleitet, auf dessen Spiegel bei der GWDG.
import { app, utilityProcess } from 'electron';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fs from 'node:fs';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync, copyFileSync } from 'node:fs';
import { get } from 'node:https';
import { cellDirectory, cellPath, readRegionCells, readPackedText, PACKED_LIMIT } from './region-package.mjs';
import { activeGeneration, activeGenerations, discardUnfinishedGenerations, findGeneration, findMapStand, publishGeneration } from './region-generations.mjs';
import { createRegionTransfer, GEOFABRIK_HOST, LIMIT, verifyPbf } from './region-transfer.mjs';
import { networkLog } from './network-log.mjs';
import { prepareIndex, search as searchIndex } from '../src/search.js';
import { parsePoly, coverage as coverageOf, completeCoverage, inPoly } from '../src/coverage.js';
import { cellsAround, R_WAYS, R_MARGIN } from '../src/region.js';
import { PLAN_LIMITS } from '../src/planung.js';
import { readJSON, readReplicationState, regionFolderName, removeInstalledRegion, resolveOsmiumPath, validSequence } from './region-operations.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const INDEX_URL = `https://${GEOFABRIK_HOST}/index-v1.json`;
const MAX_DIFFS = 45; // mehr Tage Rückstand: lieber den Auszug neu laden

const root = () => { const d = join(app.getPath('userData'), 'regionen'); mkdirSync(d, { recursive: true }); return d; };
const dirOf = (id) => join(root(), regionFolderName(id));

// ---------- Netz: nur Geofabrik und, als Ziel einer Weiterleitung, dessen Spiegel ----------
let transfer;
export function initRegions() {
  discardUnfinishedGenerations(root());
  transfer = createRegionTransfer({
    get, userAgent: `Absperrplanung/${app.getVersion()} (Electron)`,
    log: networkLog(join(app.getPath('userData'), 'netz.log')),
  });
}

// ---------- Hintergrundprozess ----------
let worker = null, seq = 0; const pending = new Map();
function work(msg, onProgress) {
  if (!worker) {
    worker = utilityProcess.fork(join(HERE, 'worker.mjs'), [], { serviceName: 'Absperrplanung Aufbereitung' });
    worker.on('message', (m) => { const p = pending.get(m.id); if (!p) return; if (m.progress) p.onProgress?.(m.progress); else { pending.delete(m.id); m.error ? p.reject(new Error(m.error)) : p.resolve(m.result); } });
    worker.on('exit', () => { for (const p of pending.values()) p.reject(new Error('Hintergrundprozess beendet')); pending.clear(); worker = null; });
  }
  return new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject, onProgress });
    try { worker.postMessage({ id, ...msg }); }
    catch (e) { pending.delete(id); reject(e); }
  });
}
function osmiumPath() {
  return resolveOsmiumPath({
    isPackaged: app.isPackaged, resourcesPath: process.resourcesPath,
    platform: process.platform, arch: process.arch, override: process.env.OSMIUM_PATH,
  });
}

// ---------- Bestand ----------
const cache = { polys: new Map(), search: new Map(), overview: new Map(), index: null };
export function list() { return activeGenerations(root()).map(({ region }) => region); }

function forget() { cache.polys.clear(); cache.search.clear(); cache.overview.clear(); }

function outline({ dir }) {
  if (!cache.polys.has(dir)) {
    const file = join(dir, 'region.poly');
    const rings = existsSync(file) ? parsePoly(readFileSync(file, 'utf8')) : [];
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { pts } of rings) for (const [x, y] of pts) {
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    cache.polys.set(dir, { rings, box });
  }
  return cache.polys.get(dir);
}

function entries(refs, find = findGeneration) {
  if (refs === undefined) return activeGenerations(root());
  if (!Array.isArray(refs) || !refs.length || refs.length > PLAN_LIMITS.regions) return null;
  const dir = root(), result = refs.map((ref) => find(dir, ref));
  if (!result.every(Boolean) || new Set(refs.map(({ id }) => id)).size !== refs.length) return null;
  return [...new Map(result.map((entry) => [entry.region.id, entry])).values()];
}

function readDirectory({ dir, region, meta }) {
  const packageDir = join(dir, 'paket');
  try { return { region, packageDir, directory: cellDirectory({ meta, region }) }; }
  catch { return { region, packageDir, directory: {}, issue: 'Das Zellverzeichnis der Region „' + region.name + '“ ist nicht lesbar.' }; }
}

export async function cells(keys, refs) {
  const snapshot = entries(refs);
  if (!snapshot) return { packs: [], issue: 'Ein Kartenstand dieser Planung fehlt.' };
  const maps = snapshot.map(readDirectory), result = await readRegionCells(maps, keys);
  return { ...result, issue: maps.find((entry) => entry.issue)?.issue || result.issue };
}

export function overview(refs) {
  return (entries(refs) || []).map((entry) => {
    const { dir, region } = entry;
    if (!cache.overview.has(dir)) cache.overview.set(dir, JSON.parse(readPackedText(join(dir, 'paket', 'overview.json.br'), PACKED_LIMIT.overview)));
    return { ov: cache.overview.get(dir), outline: outline(entry).rings.filter((x) => !x.hole).map((x) => x.pts) };
  });
}
export function search(q, near) {
  const ixs = activeGenerations(root()).map(({ dir }) => {
    if (!cache.search.has(dir)) cache.search.set(dir, prepareIndex(JSON.parse(readPackedText(join(dir, 'paket', 'search.json.br'), PACKED_LIMIT.search))));
    return cache.search.get(dir);
  });
  return searchIndex(ixs, q, { near });
}

/** Abdeckung und Zellen stammen aus derselben Auswahl, auch wenn während des Lesens ein Update fertig wird. */
export async function area(lat, lon, refs) {
  const snapshot = entries(refs, findMapStand);
  if (!snapshot) return { unavailable: true };
  const r = R_WAYS + R_MARGIN;
  const dy = r / 111320, dx = dy / Math.cos(lat * Math.PI / 180);
  const keys = cellsAround(lat, lon);
  if (!keys) return { outside: true, missing: null };
  const maps = snapshot.map((entry) => ({ ...readDirectory(entry), ...outline(entry) })).filter(({ packageDir, directory, box }) =>
    refs !== undefined || (box[0] <= lon + dx && box[2] >= lon - dx && box[1] <= lat + dy && box[3] >= lat - dy) ||
    keys.some((key) => directory ? directory[key] : existsSync(cellPath(packageDir, key))));
  const polys = maps.map(({ rings }) => rings).filter((rings) => rings.length);
  const cov = maps.some(({ directory }) => directory) ? completeCoverage(polys, lat, lon, r) : coverageOf(polys, lat, lon, R_WAYS);
  if (!cov.covered && !cov.interior) {
    let missing = null;
    try { missing = await smallestRegionFor(cov.outside); } catch { /* Verzeichnis nicht auf der Platte: dann ohne Vorschlag */ }
    return { outside: true, missing };
  }
  if (maps.length > PLAN_LIMITS.regions) throw new Error('Zu viele Regionen decken den Umkreis ab.');
  const result = await readRegionCells(maps, keys);
  const issue = maps.find((entry) => entry.issue)?.issue || result.issue ||
    (cov.interior ? 'Im Umkreis liegt eine Lücke zwischen oder innerhalb der Regionsumrisse.' : '');
  return { packs: result.packs, regions: maps.map(({ region }) => region), issue };
}

// ---------- Verzeichnis von Geofabrik ----------
// online: false liest nur das zuletzt geladene Verzeichnis von der Platte. So bleibt das Planen ohne Netz;
// das Verzeichnis kommt beim Öffnen des Dialogs, beim Laden und beim Übernehmen einer Region.
async function catalogFull({ online = true } = {}) {
  if (cache.index) return cache.index;
  const f = join(root(), 'geofabrik-index.json');
  if (!online && !existsSync(f)) throw new Error('Regionsverzeichnis noch nicht geladen');
  const fresh = existsSync(f) && Date.now() - statSync(f).mtimeMs < 7 * 864e5;
  if (online && !fresh) { try { await transfer.file(INDEX_URL, f, LIMIT.catalog); } catch (e) { if (!existsSync(f)) throw e; } }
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
  return transfer.head(p.urls.pbf);
}

// Größen der Auszüge für die Liste im Dialog: HEAD-Anfragen an Geofabrik, höchstens vier zugleich, für eine Woche in
// groessen.json zwischengespeichert. Auch diese Anfragen stehen in netz.log.
let sizeCache = null;
export async function sizes(ids) {
  const f = join(root(), 'groessen.json');
  if (!sizeCache) sizeCache = readJSON(f) || {};
  const byId = new Map((await catalogFull()).map((x) => [x.properties.id, x.properties])), out = {}, todo = [];
  for (const id of ids) { const c = sizeCache[id]; if (c && Date.now() - c.t < 7 * 864e5) out[id] = c.n; else if (byId.get(id)?.urls?.pbf) todo.push(id); }
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => {
    while (i < todo.length) { const id = todo[i++]; try { const n = await transfer.head(byId.get(id).urls.pbf); sizeCache[id] = { n, t: Date.now() }; out[id] = n; } catch { out[id] = null; } }
  }));
  if (todo.length) writeFileSync(f, JSON.stringify(sizeCache));
  return out;
}

// ---------- Laden, Aktualisieren, Löschen ----------
let busy = null;
const once = async (fn) => { if (busy) throw new Error('Es läuft schon ein Vorgang: ' + busy); try { return await fn(); } finally { busy = null; } };

async function buildInto(id, prepare) {
  try { return await publishGeneration(root(), id, prepare); }
  finally { forget(); }
}

/** Lädt eine Region von Geofabrik und baut ihr Paket. */
export function install(id, onProgress) {
  return once(async () => {
    busy = 'Region laden';
    const osmium = osmiumPath();
    const p = (await catalogFull()).find((f) => f.properties.id === id)?.properties;
    if (!p) throw new Error('Unbekannte Region ' + id);
    return buildInto(id, async (dir) => {
      const md5 = await transfer.file(p.urls.pbf, join(dir, 'auszug.osm.pbf'), LIMIT.pbf, { onProgress, checksum: true });
      verifyPbf(md5, await transfer.text(p.urls.pbf + '.md5', LIMIT.checksum));
      await transfer.file(p.urls.poly, join(dir, 'region.poly'), LIMIT.polygon);
      const source = await work({ cmd: 'build', dir, osmium, name: p.name }, onProgress);
      return { id, name: p.name, parent: p.parent, updates: p.urls.updates, sequence: source.sequence, timestamp: source.timestamp, sha256: source.sha256, installed: new Date().toISOString() };
    });
  });
}

/** Holt die fehlenden Änderungsdateien, spielt sie ein und baut das Paket neu. */
export function update(id, onProgress) {
  return once(async () => {
    busy = 'Region aktualisieren';
    const previous = activeGeneration(dirOf(id)), region = previous?.region;
    if (region?.id !== id || !region.updates || !validSequence(region.sequence)) throw new Error('Für diese Region ist keine Aktualisierung möglich; bitte neu laden.');
    const state = await transfer.text(region.updates + '/state.txt', LIMIT.state);
    const { sequence: remote, timestamp: stamp, upToDate } = readReplicationState(region.sequence, state);
    if (upToDate) return { ...region, upToDate: true };
    if (remote - region.sequence > MAX_DIFFS) throw new Error(`Der Stand ist ${remote - region.sequence} Tage alt. Bitte die Region neu laden.`);
    const osmium = osmiumPath();
    return buildInto(id, async (dir) => {
      const files = [];
      copyFileSync(join(previous.dir, 'region.poly'), join(dir, 'region.poly'));
      for (let s = region.sequence + 1; s <= remote; s++) {
        const p = String(s).padStart(9, '0'), file = join(dir, `aenderung-${s}.osc`);
        onProgress?.({ phase: 'herunterladen', done: s - region.sequence - 1, total: remote - region.sequence, unit: 'Dateien' });
        await transfer.file(`${region.updates}/${p.slice(0, 3)}/${p.slice(3, 6)}/${p.slice(6)}.osc.gz`, file, LIMIT.diff, { expandedMax: LIMIT.expandedDiff });
        files.push(file);
      }
      const timestamp = stamp || region.timestamp;
      await work({ cmd: 'apply', osmium, pbf: join(previous.dir, 'auszug.osm.pbf'), changes: files,
        out: join(dir, 'auszug.osm.pbf'), headers: { sequence_number: remote, timestamp, base_url: region.updates } }, onProgress);
      for (const file of files) rmSync(file);
      const source = await work({ cmd: 'build', dir, osmium, name: region.name }, onProgress);
      if (source.sequence !== remote || (timestamp && source.timestamp !== timestamp)) {
        throw new Error('Der gebaute Auszug passt nicht zum gemeldeten Kartenstand.');
      }
      return { id, name: region.name, parent: region.parent, updates: region.updates, installed: region.installed,
        sequence: remote, timestamp, sha256: source.sha256, updated: new Date().toISOString() };
    });
  });
}

export function remove(id) {
  if (busy) throw new Error('Es läuft gerade ein Vorgang: ' + busy);
  removeInstalledRegion(root(), id, fs, (dir, disk) => activeGeneration(dir, disk)?.region);
  forget();
  return true;
}

/** Nur in der Entwicklung: einen vorhandenen Auszug (mit .poly daneben) übernehmen, ohne Download. */
export function importFile(pbf, onProgress, { updates = null } = {}) {
  return once(async () => {
    busy = 'Auszug übernehmen';
    const osmium = osmiumPath();
    const id = basename(pbf).replace(/-latest\.osm\.pbf$|\.osm\.pbf$/, '');
    const polyFile = pbf.replace(/-latest\.osm\.pbf$|\.osm\.pbf$/, '.poly');
    if (!existsSync(polyFile) || polyFile === pbf) throw new Error('Umriss fehlt: ' + polyFile);
    let name = id; try { name = (await catalogFull({ online: false })).find((f) => f.properties.id === id)?.properties.name || id; } catch { /* offline: Kennung als Name */ }
    return buildInto(id, async (dir) => {
      copyFileSync(polyFile, join(dir, 'region.poly'));
      copyFileSync(pbf, join(dir, 'auszug.osm.pbf'));
      const source = await work({ cmd: 'build', dir, osmium, name }, onProgress);
      return { id, name, updates: updates || source.base_url || null, sequence: source.sequence, timestamp: source.timestamp, sha256: source.sha256, installed: new Date().toISOString() };
    });
  });
}
