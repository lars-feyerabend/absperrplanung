import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { appFile, ORIGIN } from '../electron/app-files.mjs';
import { networkLog } from '../electron/network-log.mjs';
import { PACKED_LIMIT, readCell, readPackedText } from '../electron/region-package.mjs';

const root = mkdtempSync(join(tmpdir(), 'app-dateien-'));
try {
  const app = join(root, 'app');
  mkdirSync(join(app, 'assets'), { recursive: true });
  writeFileSync(join(app, 'index.html'), 'Start');
  writeFileSync(join(app, 'assets', 'karte.txt'), 'Karte');
  assert.equal(readFileSync(await appFile(app, ORIGIN + '/'), 'utf8'), 'Start');
  assert.equal(readFileSync(await appFile(app, ORIGIN + '/assets/karte.txt?v=1'), 'utf8'), 'Karte');
  mkdirSync(join(root, 'app-privat'));
  writeFileSync(join(root, 'app-privat', 'karte.txt'), 'Privat');
  symlinkSync(join(root, 'app-privat'), join(app, 'assets', 'verweis'), 'junction');
  for (const address of [ORIGIN + '/assets/verweis/karte.txt', ORIGIN + '/intern.json', ORIGIN + '/assets/%',
    'app://anderer-ursprung/index.html']) {
    await assert.rejects(appFile(app, address));
  }

  for (const [name, action, host] of [['netz', 'GET', 'download.geofabrik.de'], ['netzsperre', 'Navigation', 'gesperrt']]) {
    const file = join(root, name + '.log');
    writeFileSync(file, 'https://privat.invalid/beispiel?q=privat\n');
    const log = networkLog(file, 120);
    for (let i = 0; i < 10; i++) log(action, host);
    for (const path of [file, file + '.1']) {
      assert.ok(statSync(path).size <= 120);
      for (const line of readFileSync(path, 'utf8').trim().split('\n')) {
        assert.match(line, /^\S+ (GET download\.geofabrik\.de|Navigation gesperrt)$/);
      }
    }
    assert.equal(readdirSync(root).filter((f) => f.startsWith(name + '.log')).length, 2);
  }

  const packed = join(root, 'daten.br');
  writeFileSync(packed, brotliCompressSync('abcd'));
  assert.equal(readPackedText(packed, 4).toString(), 'abcd');
  assert.throws(() => readPackedText(packed, 3), { code: 'ERR_BUFFER_TOO_LARGE' });
  assert.equal((await readCell(packed, 4)).toString(), 'abcd');
  await assert.rejects(readCell(packed, 3), { code: 'ERR_BUFFER_TOO_LARGE' });
  // Eine gepackte Datei, die mehr als 1 MiB über der Grenze liegt, wird gar nicht erst gelesen.
  const oversized = join(root, 'gross.br');
  writeFileSync(oversized, Buffer.alloc(2 * 1024 ** 2 + 1));
  assert.throws(() => readPackedText(oversized, 1024 ** 2), /Größengrenze/);
  await assert.rejects(readCell(oversized, 1024 ** 2), /Größengrenze/);
  assert.ok(PACKED_LIMIT.search >= 1024 ** 3 && PACKED_LIMIT.overview >= 512 * 1024 ** 2, 'Suchindex und Übersicht brauchen Platz für große Regionen.');
  const result = spawnSync(process.execPath, ['tools/zeichen-import.mjs', packed], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SHA-256-Prüfsumme des Zeichenarchivs/);
} finally { rmSync(root, { recursive: true, force: true }); }
console.log('App-Dateien, Protokolle, Entpackgrenzen und Zeichenimport bestanden.');
