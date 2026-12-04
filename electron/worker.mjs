// Hintergrundprozess (Electron utilityProcess) für die schwere Arbeit an Regionspaketen:
// Änderungsdateien einspielen und das Paket aufbauen. So bleibt die Oberfläche bedienbar.
import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { buildRegion } from '../tools/region-build.mjs';
import { parsePoly } from '../src/coverage.js';
import { cellDirectory, cellPath, readCell, readPackedText, PACKED_LIMIT } from './region-package.mjs';
import { extractDigest, syncFile } from './region-generations.mjs';

const run = promisify(execFile);
const port = process.parentPort;

export async function buildGeneration({ dir, osmium, name }, onProgress = () => {}) {
  const pbf = join(dir, 'auszug.osm.pbf'), outline = join(dir, 'region.poly'), out = join(dir, 'paket');
  if (!statSync(pbf).size) throw new Error('Der Auszug ist leer.');
  parsePoly(readFileSync(outline, 'utf8'), { strict: true });
  const meta = await buildRegion({ pbf, out, osmium, name, onProgress, workDir: dir });
  onProgress({ phase: 'prüfen' });
  for (const [file, limit, fields] of [
    ['overview.json.br', PACKED_LIMIT.overview, ['roads', 'water', 'places']],
    ['search.json.br', PACKED_LIMIT.search, ['addr', 'streets', 'poi', 'places']],
  ]) {
    const path = join(out, file), data = JSON.parse(readPackedText(path, limit));
    if (!fields.every((field) => Array.isArray(data?.[field]))) throw new Error('Das Kartenpaket ist unvollständig.');
    syncFile(path);
  }
  const directory = cellDirectory({ meta, region: {} });
  if (!directory) throw new Error('Das Zellverzeichnis der Region fehlt.');
  for (const [key, hash] of Object.entries(directory)) {
    const path = cellPath(out, key);
    await readCell(path, PACKED_LIMIT.cell, hash);
    syncFile(path);
  }
  for (const path of [pbf, outline, join(out, 'meta.json')]) syncFile(path);
  return { ...meta.source, sha256: await extractDigest(pbf, meta.source) };
}

export async function applyChanges({ osmium, headers, pbf, changes, out }) {
  const options = Object.entries(headers).filter(([, value]) => value)
    .flatMap(([key, value]) => ['--output-header', `osmosis_replication_${key}=${value}`]);
  await run(osmium, ['apply-changes', '-O', '--no-progress', ...options, pbf, ...changes, '-o', out], { maxBuffer: 1 << 24 });
}

port?.on('message', async ({ data }) => {
  const { id, cmd } = data;
  const progress = (p) => port.postMessage({ id, progress: p });
  try {
    if (cmd === 'build') {
      port.postMessage({ id, result: await buildGeneration(data, progress) });
    } else if (cmd === 'apply') {
      progress({ phase: 'einspielen' });
      await applyChanges(data);
      port.postMessage({ id, result: true });
    } else throw new Error('unbekannter Auftrag ' + cmd);
  } catch (e) {
    port.postMessage({ id, error: String(e.stderr || e.message || e) });
  }
});
