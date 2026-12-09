// Prüft Stückliste und Release-Text aus tools/release-info.mjs ohne Electron, ohne Paket und ohne Netz.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PLATFORMS, buildSbom, osmiumOrigin, parseBuildScript, parseKeyValue, parseVcpkgStatus, releaseText, sbomFileName,
} from '../tools/release-info.mjs';

const build = parseBuildScript(readFileSync('tools/build-osmium.sh', 'utf8'));
assert.match(build.OSMIUM_TOOL_TAG, /^v\d+\.\d+\.\d+$/);
assert.match(build.VCPKG_SHA, /^[0-9a-f]{40}$/);
assert.deepEqual(build.PORTS, ['boost-program-options', 'bzip2', 'expat', 'lz4', 'zlib', 'nlohmann-json']);
assert.throws(() => parseBuildScript('OSMIUM_TOOL_TAG=v1\n'), /OSMIUM_TOOL_SHA fehlt/);

const status = [
  'Package: zlib\nVersion: 1.3.1\nArchitecture: x64-linux\nMulti-Arch: same\nAbi: abc\nStatus: install ok installed',
  'Package: boost-program-options\nVersion: 1.89.0\nPort-Version: 1\nArchitecture: x64-linux\nStatus: install ok installed',
  'Package: boost-config\nVersion: 1.89.0\nArchitecture: x64-linux\nStatus: install ok installed',
  'Package: lz4\nVersion: 1.10.0\nArchitecture: x64-linux\nStatus: purge ok not-installed',
  'Package: zlib\nFeature: extra\nArchitecture: x64-linux\nStatus: install ok installed',
  'Package: vcpkg-cmake\nVersion: 2024-04-23\nArchitecture: x64-linux\nStatus: install ok installed',
].join('\r\n\r\n') + '\r\n';
const ports = parseVcpkgStatus(status);
assert.deepEqual(ports.map(p => [p.name, p.version, p.portVersion]), [
  ['boost-config', '1.89.0', 0], ['boost-program-options', '1.89.0', 1], ['vcpkg-cmake', '2024-04-23', 0], ['zlib', '1.3.1', 0],
]);
assert.deepEqual(ports.find(p => p.name === 'zlib').features, ['extra']);

const run = parseKeyValue('GITHUB_RUN_ID=111\nGITHUB_SHA=abc\nBUILT_AT=2026-12-09T10:00:00Z\nTRIPLET=x64-linux\nOSMIUM_SHA256=00ff\n');
assert.equal(run.TRIPLET, 'x64-linux');
assert.match(osmiumOrigin(run, '111'), /^in diesem Lauf neu gebaut/);
assert.match(osmiumOrigin(run, '222'), /^aus dem Cache übernommen, gebaut in Lauf 111 auf Commit abc/);
assert.match(osmiumOrigin(null, '222'), /^unbekannt/);

const versions = { electron: '45.6.1', chrome: '156.0.8078.129', node: '24.23.0', v8: '15.6.1' };
const fonts = [{ path: 'fonts/inter-latin-wght-normal.woff2', family: 'Inter', sha256: 'aa' }];
const signs = { version: '2.0.1', archiveSha256: 'bb', count: 996 };
const sbom = platform => buildSbom({
  platform, version: '1.2.3', commit: 'c0ffee'.repeat(6) + 'abcd', runId: '222', versions, build, run, ports,
  osmium: { sha256: 'cc' }, fonts, signs, now: new Date('2026-12-09T12:00:00Z'), uuid: '00000000-0000-4000-8000-000000000000',
});
const bom = sbom('linux-x64');
assert.equal(bom.bomFormat, 'CycloneDX');
assert.equal(bom.specVersion, '1.6');
assert.equal(bom.metadata.component.version, '1.2.3');
const byName = name => bom.components.find(c => c.name === name);
assert.equal(byName('Electron').version, '45.6.1');
assert.equal(byName('Chromium').version, '156.0.8078.129');
assert.equal(byName('osmium-tool').version, build.OSMIUM_TOOL_TAG.slice(1));
assert.deepEqual(byName('osmium-tool').hashes, [{ alg: 'SHA-256', content: 'cc' }]);
const osmiumProps = Object.fromEntries(byName('osmium-tool').properties.map(p => [p.name, p.value]));
assert.equal(osmiumProps['absperrplanung:git-commit'], build.OSMIUM_TOOL_SHA);
assert.equal(osmiumProps['absperrplanung:sha256-vor-dem-paketieren'], '00ff');
assert.match(osmiumProps['absperrplanung:herkunft'], /aus dem Cache übernommen/);
const roles = Object.fromEntries(ports.map(p => [p.name, bom.components.find(c => c.name === p.name).properties[0].value]));
assert.match(roles['boost-program-options'], /angefordert/);
assert.match(roles['boost-config'], /mitinstalliert/);
assert.equal(bom.components.find(c => c.name === 'boost-config').licenses, undefined, 'Für mitinstallierte Ports keine geratene Lizenz');
assert.deepEqual(bom.components.find(c => c.name === 'zlib').licenses, [{ license: { id: 'Zlib' } }]);
const refs = new Set([bom.metadata.component['bom-ref'], ...bom.components.map(c => c['bom-ref'])]);
assert.equal(refs.size, bom.components.length + 1, 'bom-ref ist eindeutig');
for (const d of bom.dependencies) for (const r of [d.ref, ...d.dependsOn]) assert.ok(refs.has(r), `Verweis ${r} zeigt ins Leere`);
assert.throws(() => buildSbom({ platform: 'linux-x64', versions: { electron: '1' } }), /Version von chrome fehlt/);
const without = buildSbom({ platform: 'win32-x64', version: '1.2.3', commit: 'x', versions, build, run: null, ports: null, osmium: { sha256: 'cc' }, fonts, signs });
assert.match(without.components.find(c => c.name === 'osmium-tool').properties.map(p => p.value).join(' '), /nicht erfasst.*|unbekannt/);
assert.equal(sbomFileName('1.2.3', 'darwin-arm64'), 'Absperrplanung-1.2.3-mac-arm64.cdx.json');

// Release-Text: Prüfungen je Plattform genau so, wie sie gelaufen sind
const sboms = Object.fromEntries(Object.keys(PLATFORMS).map(p => [p, sbom(p)]));
const sums = 'aaaa  Absperrplanung-1.2.3-linux-x86_64.AppImage\nbbbb  Absperrplanung-1.2.3-linux-x86_64.cdx.json\n';
const args = { sboms, sums, commit: 'c0ffee'.repeat(6) + 'abcd', runId: '222', runUrl: 'https://example.invalid/lauf/222' };
const full = releaseText({ ...args, results: { 'linux-x64': { full: true }, 'darwin-arm64': { full: true }, 'win32-x64': { full: true } } });
assert.match(full, /\| Electron \| 45\.6\.1 \|/);
assert.match(full, /\| osmium-tool \| \d+\.\d+\.\d+ \(Commit `[0-9a-f]{12}`\) \|/);
assert.match(full, /\| vcpkg für den Build von osmium \| [\d.]+ \(Commit `[0-9a-f]{12}`\) \|/);
assert.match(full, /\*\*macOS \(Apple Silicon\):\*\* Rauchtest bestanden \(DMG eingehängt und App gestartet\)/);
assert.match(full, /\*\*Windows \(x64\):\*\* Rauchtest bestanden \(Installer still installiert/);
assert.ok(full.includes(sums.trim()));
assert.doesNotMatch(full, /[\u2013\u2014]/, 'Keine langen Gedankenstriche');
const partial = releaseText({ ...args, results: { 'linux-x64': { full: false }, 'darwin-arm64': { full: false }, 'win32-x64': { full: false } } });
assert.match(partial, /\*\*Linux \(x86_64\):\*\* Rauchtest bestanden \(entpackte Fassung gestartet\)/);
assert.match(partial, /\*\*macOS \(Apple Silicon\):\*\* gebaut, beigelegtes osmium geprüft, App nicht gestartet/);
assert.throws(() => releaseText({ ...args, results: { 'linux-x64': { full: true } } }), /Ergebnis des Rauchtests für darwin-arm64 fehlt/);
const mixed = { ...sboms, 'win32-x64': buildSbom({ platform: 'win32-x64', version: '1.2.3', commit: 'x', versions: { ...versions, electron: '45.6.2' }, build, run, ports, osmium: { sha256: 'cc' }, fonts, signs }) };
assert.throws(() => releaseText({ ...args, sboms: mixed, results: { 'linux-x64': { full: true }, 'darwin-arm64': { full: true }, 'win32-x64': { full: true } } }), /Electron hat je Plattform verschiedene Versionen/);

// Aufruf von außen mit einem nachgebauten Paket und vorgegebenen Electron-Versionen
const root = mkdtempSync(join(tmpdir(), 'release-info-'));
try {
  const dist = join(root, 'dist', 'linux-unpacked', 'resources', 'bin', 'linux-x64');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, 'osmium'), 'osmium');
  const herkunft = join(root, 'vendor', 'herkunft', 'linux-x64');
  mkdirSync(herkunft, { recursive: true });
  writeFileSync(join(herkunft, 'lauf.txt'), 'GITHUB_RUN_ID=333\nGITHUB_SHA=def\nBUILT_AT=2026-12-09T10:00:00Z\nTRIPLET=x64-linux\n');
  writeFileSync(join(herkunft, 'vcpkg-status'), status);
  writeFileSync(join(root, 'versions.json'), JSON.stringify(versions));
  const out = join(root, 'stueckliste.cdx.json');
  const result = spawnSync(process.execPath, ['tools/release-info.mjs', 'sbom', '--platform', 'linux-x64', '--dist', join(root, 'dist'),
    '--out', out, '--electron-versions', join(root, 'versions.json'), '--vendor', join(root, 'vendor'), '--commit', 'abc', '--run-id', '333'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const written = JSON.parse(readFileSync(out, 'utf8'));
  const tool = written.components.find(c => c.name === 'osmium-tool');
  assert.equal(tool.hashes[0].content, createHash('sha256').update('osmium').digest('hex'), 'Prüfsumme des osmium im Paket');
  assert.match(tool.properties.find(p => p.name === 'absperrplanung:herkunft').value, /^in diesem Lauf neu gebaut/);
  assert.ok(written.components.some(c => c.name === 'Taktische Zeichen' && c.version === '2.0.1'));
  assert.ok(written.components.filter(c => c.type === 'file').length >= 2, 'Schriften erfasst');
  const failed = spawnSync(process.execPath, ['tools/release-info.mjs', 'sbom', '--platform', 'darwin-arm64', '--dist', join(root, 'dist'),
    '--out', out, '--electron-versions', join(root, 'versions.json')], { encoding: 'utf8' });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /nicht genau ein osmium für darwin-arm64/);
} finally { rmSync(root, { recursive: true, force: true }); }
console.log('Stückliste und Release-Text bestanden.');
