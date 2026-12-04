import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { activeGeneration, activeGenerations, discardUnfinishedGenerations, findGeneration, publishGeneration } from '../electron/region-generations.mjs';
import { cellDirectory, cellPath, readRegionCells } from '../electron/region-package.mjs';
import { removeInstalledRegion } from '../electron/region-operations.mjs';
import { completeCoverage, coverage, parsePoly } from '../src/coverage.js';
import { FORMAT_VERSION } from '../src/regionformat.js';

const root = fs.mkdtempSync(join(tmpdir(), 'absperr-generation-'));
const id = 'aachen', dir = join(root, id), folder = join(dir, 'generationen'), key = '1268_102';
const fixtureCell = (target) => cellPath(join(target, 'paket'), key);
const write = (target, version, withDirectory = true) => {
  const data = brotliCompressSync(version);
  fs.mkdirSync(join(target, 'paket', 'cells'), { recursive: true });
  fs.writeFileSync(join(target, 'auszug.osm.pbf'), version);
  fs.writeFileSync(join(target, 'region.poly'), version);
  fs.writeFileSync(join(target, 'paket', 'search.json.br'), version);
  fs.writeFileSync(join(target, 'paket', 'overview.json.br'), version);
  fs.writeFileSync(fixtureCell(target), data);
  const meta = { format: FORMAT_VERSION, cells: 1, version };
  if (withDirectory) meta.cellDirectory = { [key]: createHash('sha256').update(data).digest('hex') };
  fs.writeFileSync(join(target, 'paket', 'meta.json'), JSON.stringify(meta));
  return { id, name: version };
};
const active = () => activeGenerations(root)[0];
const read = (entry, keys = [key]) => readRegionCells([{ ...entry, packageDir: join(entry.dir, 'paket'), directory: cellDirectory(entry) }], keys);
const assertTogether = async (entry, version) => {
  assert.equal(entry.region.name, version);
  assert.equal(entry.meta.version, version);
  for (const relative of ['auszug.osm.pbf', 'region.poly', 'paket/search.json.br', 'paket/overview.json.br']) {
    assert.equal(fs.readFileSync(join(entry.dir, relative), 'utf8'), version);
  }
  assert.deepEqual(await read(entry), { packs: [{ texts: { [key]: version } }], issue: '' });
};

try {
  const old = write(dir, 'Alt', false);
  fs.writeFileSync(join(dir, 'region.json'), JSON.stringify(old));
  const legacy = active().region;
  assert.deepEqual(await read(active(), ['1268_103']), { packs: [{ texts: {} }], issue: '' });

  await assert.rejects(publishGeneration(root, id, async (stage) => {
    write(stage, 'Abgebrochen');
    await assertTogether(active(), 'Alt');
    throw new Error('Bau abgebrochen');
  }), /Bau abgebrochen/);
  assert.deepEqual(fs.readdirSync(folder), []);
  await assertTogether(active(), 'Alt');

  const first = await publishGeneration(root, id, (stage) => write(stage, 'Erste Generation'));
  await assertTogether(active(), 'Erste Generation');
  await assertTogether(findGeneration(root, legacy), 'Alt');

  const full = () => { throw Object.assign(new Error('Datenträger voll'), { code: 'ENOSPC' }); };
  for (const method of ['writeFileSync', 'fsyncSync', 'renameSync']) {
    await assert.rejects(publishGeneration(root, id, (stage) => write(stage, 'Kein Platz'), { ...fs, [method]: full }), { code: 'ENOSPC' });
    await assertTogether(active(), 'Erste Generation');
  }

  const storage = new URL('../electron/region-generations.mjs', import.meta.url).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { mkdirSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { publishGeneration } from ${JSON.stringify(storage)};
    await publishGeneration(process.argv[1], 'aachen', (dir) => {
      mkdirSync(join(dir, 'paket'), { recursive: true });
      writeFileSync(join(dir, 'paket', 'meta.json'), '{}');
      process.exit(37);
    });
  `, root]);
  assert.equal(child.status, 37, child.stderr.toString());
  assert.equal(fs.readdirSync(folder).length, 2);
  await assertTogether(active(), 'Erste Generation');
  discardUnfinishedGenerations(root);
  assert.deepEqual(fs.readdirSync(folder), [first.generation]);
  const second = await publishGeneration(root, id, (stage) => write(stage, 'Zweite Generation'));
  const restarted = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { activeGenerations, findGeneration } from ${JSON.stringify(storage)};
    const root = process.argv[1], pinned = JSON.parse(process.argv[2]);
    console.log(JSON.stringify([activeGenerations(root)[0].region, findGeneration(root, pinned).region]));
  `, root, JSON.stringify(first)]);
  assert.equal(restarted.status, 0, restarted.stderr.toString());
  assert.deepEqual(JSON.parse(restarted.stdout), [second, first]);
  await assertTogether(active(), 'Zweite Generation');
  await assertTogether(findGeneration(root, first), 'Erste Generation');

  const current = active();
  assert.deepEqual(await read(current, ['1268_103']), { packs: [{ texts: {} }], issue: '' });
  fs.rmSync(fixtureCell(current.dir));
  assert.match((await read(current)).issue, /fehlt oder ist nicht lesbar/);
  fs.writeFileSync(fixtureCell(current.dir), brotliCompressSync('Falscher Inhalt'));
  assert.match((await read(current)).issue, /fehlt oder ist nicht lesbar/);
  fs.writeFileSync(fixtureCell(current.dir), 'kein Brotli');
  assert.match((await read(current)).issue, /fehlt oder ist nicht lesbar/);
  assert.throws(() => cellDirectory({ ...current, meta: {} }), /Zellverzeichnis/);
  assert.equal(findGeneration(root, { id, generation: `0000000000000900-${randomUUID()}` }), null);
  removeInstalledRegion(root, id, fs, (target, disk) => activeGeneration(target, disk)?.region);
  assert.deepEqual(activeGenerations(root), []);
  assert.equal(findGeneration(root, first), null);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

const rect = (x1, y1, x2, y2, hole = false) => ({ hole, pts: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] });
const outer = rect(-0.02, -0.02, 0.02, 0.02), hole = rect(0.002, 0.003, 0.004, 0.005, true);
const inspect = (polys) => completeCoverage(polys, 0, 0, 1700);
assert.deepEqual(inspect([[outer]]), { covered: true });
assert.deepEqual(inspect([[outer, hole]]), { covered: false, interior: true });
assert.deepEqual(inspect([[outer, rect(-0.001, -0.001, 0.001, 0.001, true)]]), { covered: false, interior: true });
assert.equal(coverage([[outer, hole]], 0, 0, 1700).covered, true); // Altbestand verwendet weiter die Stichprobe.
assert.deepEqual(inspect([[outer, hole], [rect(0.002, 0.003, 0.004, 0.005)]]), { covered: true });
assert.deepEqual(inspect([[outer, hole], [rect(0.002, 0.003, 0.003, 0.005)]]), { covered: false, interior: true });
const left = rect(-0.02, -0.02, 0.001, 0.02), right = rect(0.001, -0.02, 0.02, 0.02);
assert.deepEqual(inspect([[left], [right]]), { covered: true }); // Gemeinsame Kante.
assert.deepEqual(inspect([[left], [rect(0.002, -0.02, 0.02, 0.02)], [rect(0, 0.004, 0.003, 0.02)], [rect(0, -0.02, 0.003, 0.003)]]),
  { covered: false, interior: true }); // Lücke zwischen vier Regionen.
assert.ok(inspect([[outer, rect(0.001, 0.003, 0.00101, 0.02, true)]]).outside.length); // Schmale Lücke bis zum Rand.
assert.throws(() => parsePoly('Aachen\n1\n6 50\n6 51\n7 51\nEND\nEND\n', { strict: true }), /Regionsumriss/);
console.log('Kartengenerationen: Abbruch, voller Datenträger, Neustart, feste Kartenstände, fehlende Zellen und Innenlöcher geprüft.');
