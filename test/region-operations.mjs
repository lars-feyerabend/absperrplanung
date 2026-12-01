import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readReplicationState, removeInstalledRegion, resolveOsmiumPath, validSequence } from '../electron/region-operations.mjs';

const timestamp = '2026-12-01T00:00:00Z';
const state = (sequence) => `# Stand der Region\r\nsequenceNumber=${sequence}\r\ntimestamp=${timestamp.replaceAll(':', '\\:')}\r\n`;
assert.deepEqual(readReplicationState(42, state('0042')), { sequence: 42, timestamp, upToDate: true });
assert.deepEqual(readReplicationState(42, state(43)), { sequence: 43, timestamp, upToDate: false });
assert.throws(() => readReplicationState(42, state(41)), /hinter dem installierten Stand/);
for (const response of [
  '', '# sequenceNumber=42', 'other=sequenceNumber=42', state(0), state(-42), state('42.5'),
  state('42x'), state('42=42'), state('9007199254740993'), state(42) + 'sequenceNumber=43\n',
]) {
  assert.throws(() => readReplicationState(42, response), /ungültige Sequenznummer/);
}
for (const sequence of [null, 0, -1, 42.5, '42', Infinity, Number.MAX_SAFE_INTEGER + 1]) {
  assert.equal(validSequence(sequence), false);
}

const root = resolve('regionen');
const target = join(root, 'Test_Region');
const requested = [];
const directory = { isDirectory: () => true };
const file = { isFile: () => true };
const installed = {
  lstatSync: (path) => path === root || path === target ? directory : undefined,
  realpathSync: (path) => path,
  readFileSync: (path) => {
    assert.equal(path, join(target, 'region.json'));
    return JSON.stringify({ id: 'Test.Region' });
  },
  statSync: (path) => {
    assert.equal(path, join(target, 'paket', 'meta.json'));
    return file;
  },
  rmSync: (path, options) => requested.push([path, options]),
};

for (const [id, fileSystem] of [
  ['', installed],
  [null, installed],
  ['unbekannt', installed],
  ['Test_Region', installed],
  ['Test.Region', { ...installed, readFileSync: () => '{' }],
  ['Test.Region', { ...installed, statSync: () => undefined }],
  ['Test.Region', { ...installed, lstatSync: (path) => path === root ? directory : { isDirectory: () => false } }],
  ['Test.Region', { ...installed, realpathSync: (path) => path === root ? root : resolve('anderer-ordner', 'Test_Region') }],
  ['Test.Region', { ...installed, realpathSync: (path) => path === root ? root : join(root, 'unterordner', 'Test_Region') }],
]) {
  assert.throws(() => removeInstalledRegion(root, id, fileSystem), /nicht installiert/);
  assert.deepEqual(requested, []);
}
removeInstalledRegion(root, 'Test.Region', installed);
assert.deepEqual(requested, [[target, { recursive: true, force: true }]]);

const resourcesPath = mkdtempSync(join(tmpdir(), 'absperr-osmium-'));
try {
  const options = { resourcesPath, platform: 'win32', arch: 'x64', override: 'entwicklungs-osmium' };
  const packaged = { ...options, isPackaged: true };
  const bundled = join(resourcesPath, 'bin', 'win32-x64', 'osmium.exe');
  mkdirSync(join(resourcesPath, 'bin', 'win32-x64'), { recursive: true });

  assert.equal(resolveOsmiumPath({ ...options, isPackaged: false }), options.override);
  assert.throws(() => resolveOsmiumPath(packaged), /mitgelieferte osmium fehlt/);
  mkdirSync(bundled);
  assert.throws(() => resolveOsmiumPath(packaged), /mitgelieferte osmium fehlt/);
  rmSync(bundled, { recursive: true });
  writeFileSync(bundled, '');
  assert.equal(resolveOsmiumPath(packaged), bundled);
} finally {
  rmSync(resourcesPath, { recursive: true, force: true });
}

console.log('Regionsoperationen: Sequenzstand, Löschgrenzen und osmium-Pfadauflösung geprüft.');
