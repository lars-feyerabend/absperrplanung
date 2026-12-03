import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createRegionTransfer, verifyPbf } from '../electron/region-transfer.mjs';

const root = await mkdtemp(join(tmpdir(), 'region-transfer-'));
const file = join(root, 'region');
const base = 'https://download.geofabrik.de';
const mirror = 'https://ftp.gwdg.de/pub/misc/openstreetmap/download.geofabrik.de/';
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/redirect') {
    res.writeHead(302, { location: mirror + 'text' }).end();
  } else if (path === '/other-mirror-folder') {
    res.writeHead(302, { location: 'https://ftp.gwdg.de/anderer-ordner/' }).end();
  } else if (path === '/delayed-redirect') {
    setTimeout(() => res.writeHead(302, { location: '/delayed' }).end(), 130);
  } else if (path === '/delayed') {
    setTimeout(() => res.end('abc'), 130);
  } else if (path === '/cycle') {
    res.writeHead(302, { location: '/cycle' }).end();
  } else if (path === '/slow') {
    res.write('a');
    const timer = setInterval(() => res.write('b'), 15);
    res.on('close', () => clearInterval(timer));
  } else if (path === '/headers') {
    // Der Client muss auch vor den ersten Antwortdaten abbrechen können.
  } else if (path === '/chunked') {
    res.write('abc'); res.end('d');
  } else if (path === '/partial') {
    res.writeHead(200, { 'Content-Length': 8 });
    res.write('abc');
    setImmediate(() => res.destroy());
  } else if (path === '/compressed') {
    res.end(gzipSync('abc'));
  } else {
    res.writeHead(200, { 'Content-Length': 3 }).end('abc');
  }
});
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const logs = [];
  // Nur die Transportfunktion wird ersetzt. Die Freigabe jedes Ziels bleibt aktiv.
  const options = {
    get: (url, opts, cb) => get(new URL(url.pathname + url.search, origin), opts, cb),
    log: (...args) => logs.push(args), userAgent: 'Test',
  };
  const transfer = createRegionTransfer(options);
  assert.equal(await transfer.text(base + '/redirect?privat=ja', 3), 'abc');
  assert.deepEqual(logs, [['GET', 'download.geofabrik.de'], ['GET', 'ftp.gwdg.de']]);
  assert.equal(await transfer.head(base + '/redirect'), 3);
  assert.equal(await transfer.text(base + '/chunked', 4), 'abcd');
  await assert.rejects(transfer.text(base + '/chunked', 3), /Größengrenze/);
  const calls = logs.length;
  for (const address of [mirror + 'text', 'http://download.geofabrik.de/', 'https://anders.invalid/']) {
    await assert.rejects(transfer.head(address), /nicht erlaubt/);
  }
  assert.equal(logs.length, calls);
  await assert.rejects(transfer.head(base + '/other-mirror-folder'), /nicht erlaubt/);
  assert.equal(logs.length, calls + 1);
  await assert.rejects(transfer.text(base + '/cycle', 4), /Weiterleitungen/);
  const md5 = await transfer.file(base + '/text', file, 3, { checksum: true });
  assert.equal(md5, '900150983cd24fb0d6963f7d28e17f72');
  verifyPbf(md5, md5.toUpperCase() + '  region.osm.pbf\n');
  for (const invalid of ['', ' \r\n', 'Text', '0'.repeat(32)]) {
    assert.throws(() => verifyPbf(md5, invalid), /Prüfsumme/);
  }
  assert.equal(await readFile(file, 'utf8'), 'abc');
  await transfer.file(base + '/compressed', file, 64, { expandedMax: 3 });
  assert.equal(await readFile(file, 'utf8'), 'abc');

  await writeFile(file, 'vorher');
  await assert.rejects(transfer.file(base + '/text', file, 2), /Größengrenze/);
  await assert.rejects(transfer.file(base + '/chunked', file, 3), /Größengrenze/);
  await assert.rejects(transfer.file(base + '/compressed', file, 64, { expandedMax: 2 }), /Größengrenze/);
  await assert.rejects(transfer.file(base + '/partial', file, 16));
  const low = createRegionTransfer({ ...options, available: () => 101, reserve: 100 });
  await assert.rejects(low.file(base + '/text', file, 10), /freier Speicher/);
  await assert.rejects(low.file(base + '/chunked', file, 10), /freier Speicher/);
  const short = createRegionTransfer({ ...options, timeoutMs: 200 });
  await assert.rejects(short.head(base + '/delayed-redirect'), /Zeitüberschreitung/);
  await assert.rejects(short.head(base + '/headers'), /Zeitüberschreitung/);
  await assert.rejects(short.text(base + '/slow', 1024), /Zeitüberschreitung/);
  await assert.rejects(short.file(base + '/slow', file, 1024), /Zeitüberschreitung/);
  assert.equal(await readFile(file, 'utf8'), 'vorher');
  assert.deepEqual(await readdir(root), ['region']);
  await transfer.file(base + '/text', file, 3);
  assert.equal(await readFile(file, 'utf8'), 'abc');
} finally {
  server.closeAllConnections();
  server.close();
  await rm(root, { force: true, recursive: true });
}
console.log('Regionsübertragungen mit lokalem Server bestanden.');
