// Eine Veröffentlichung ist genau eine Umbenennung. Ältere Generationen bleiben über ihre Kennung lesbar.
import * as fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { GENERATION_ID, LEGACY_GENERATION_ID, validMapRef } from '../src/regionformat.js';
import { readJSON, regionFolderName } from './region-operations.mjs';

const STAGE = /^\.neu-[a-f0-9-]{36}$/;
const generationsDir = (dir) => join(dir, 'generationen');

function directories(dir, disk) {
  try { return disk.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}

function generationNames(dir, disk) {
  return directories(generationsDir(dir), disk).filter((name) => GENERATION_ID.test(name)).sort();
}

function readGeneration(dir, generation, disk) {
  const region = readJSON(join(dir, 'region.json'), disk);
  const file = join(dir, 'paket', 'meta.json');
  if (!region || !disk.existsSync(file)) return null;
  let meta;
  const packageMeta = () => (meta ??= readJSON(file, disk) || {});
  // Das alte Layout bleibt lesbar. Seine Kennung braucht keine Änderung auf der Platte.
  generation ??= 'legacy-' + createHash('sha256').update(JSON.stringify([region, packageMeta()])).digest('hex');
  return { dir, region: { ...region, generation }, get meta() { return packageMeta(); } };
}

export function activeGeneration(dir, disk = fs) {
  const current = generationNames(dir, disk).at(-1);
  return current ? readGeneration(join(generationsDir(dir), current), current, disk) : readGeneration(dir, null, disk);
}

export function activeGenerations(root, disk = fs) {
  return directories(root, disk).map((name) => {
    const entry = activeGeneration(join(root, name), disk);
    return typeof entry?.region.id === 'string' && regionFolderName(entry.region.id) === name ? entry : null;
  }).filter(Boolean);
}

export function findGeneration(root, ref, disk = fs) {
  if (!validMapRef(ref)) return null;
  const dir = join(root, regionFolderName(ref.id));
  if (!disk.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return null;
  let entry;
  if (LEGACY_GENERATION_ID.test(ref.generation)) {
    entry = readGeneration(dir, null, disk);
  } else {
    const folder = generationsDir(dir), path = join(folder, ref.generation);
    if (!disk.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() ||
        !disk.lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) return null;
    entry = readGeneration(path, ref.generation, disk);
  }
  return entry?.region.id === ref.id && entry.region.generation === ref.generation ? entry : null;
}

export function syncFile(file, disk = fs) {
  const fd = disk.openSync(file, process.platform === 'win32' ? 'r+' : 'r');
  try { disk.fsyncSync(fd); } finally { disk.closeSync(fd); }
}

function syncDirectory(dir, disk) {
  // Node kann auf Windows kein Verzeichnis zum Synchronisieren öffnen.
  if (process.platform === 'win32') return;
  const fd = disk.openSync(dir, 'r');
  try { disk.fsyncSync(fd); } finally { disk.closeSync(fd); }
}

/** Nur bei exklusivem Zugriff auf den Bestand aufrufen. Vor dem Umbenennen ist der Entwurf unsichtbar. */
export async function publishGeneration(root, id, prepare, disk = fs) {
  const dir = join(root, regionFolderName(id)), folder = generationsDir(dir);
  for (const path of [dir, folder]) {
    disk.mkdirSync(path, { recursive: true });
    if (!disk.lstatSync(path).isDirectory()) throw new Error('Das Ziel der Region ist kein eigener Ordner.');
  }
  const old = activeGeneration(dir, disk);
  if (old && old.region.id !== id) throw new Error('Der Ordner gehört zu einer anderen Region.');
  const last = generationNames(dir, disk).at(-1);
  const ordinal = Number(last?.slice(0, 16) || 0) + 1;
  if (!Number.isSafeInteger(ordinal)) throw new Error('Die Region hat zu viele Generationen.');
  const uuid = randomUUID(), generation = String(ordinal).padStart(16, '0') + '-' + uuid;
  const stage = join(folder, '.neu-' + uuid);
  disk.mkdirSync(stage);
  try {
    const region = await prepare(stage);
    if (region?.id !== id) throw new Error('Die Regionskennung passt nicht zur Generation.');
    const regionFile = join(stage, 'region.json');
    disk.writeFileSync(regionFile, JSON.stringify(region, null, 2));
    syncFile(regionFile, disk);
    syncDirectory(join(stage, 'paket', 'cells'), disk);
    syncDirectory(join(stage, 'paket'), disk);
    syncDirectory(stage, disk);
    syncDirectory(dir, disk);
    syncDirectory(root, disk);
    syncDirectory(join(root, '..'), disk);
    disk.renameSync(stage, join(folder, generation));
    syncDirectory(folder, disk);
    return { ...region, generation };
  } finally {
    // Bei einem ursprünglichen Fehler bleibt eine nicht löschbare Baustelle für den nächsten Start liegen.
    try { disk.rmSync(stage, { recursive: true, force: true }); } catch { /* beim nächsten Start erneut versuchen */ }
  }
}

export function discardUnfinishedGenerations(root, disk = fs) {
  for (const name of directories(root, disk)) {
    const dir = generationsDir(join(root, name));
    if (!disk.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const entry of directories(dir, disk)) if (STAGE.test(entry)) {
      try { disk.rmSync(join(dir, entry), { recursive: true, force: true }); } catch { /* unsichtbar lassen */ }
    }
  }
}
