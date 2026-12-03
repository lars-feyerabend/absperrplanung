// Fristen gelten vom ersten Verbindungsversuch bis zum Ende derselben Übertragung.
import { createHash, randomUUID } from 'node:crypto';
import { open, rename, rm, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

const MiB = 1024 ** 2;
export const LIMIT = {
  catalog: 32 * MiB, polygon: 16 * MiB, state: 16 * 1024, checksum: 4096,
  pbf: 64 * 1024 * MiB, diff: 256 * MiB, expandedDiff: 2 * 1024 * MiB,
};
export const GEOFABRIK_HOST = 'download.geofabrik.de';
export const MIRRORS = [{ host: 'ftp.gwdg.de', path: '/pub/misc/openstreetmap/download.geofabrik.de/' }];

export function allowedRegionUrl(u, redirected) {
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return false;
  if (u.hostname === GEOFABRIK_HOST) return true;
  return redirected && MIRRORS.some((m) => u.hostname === m.host && u.pathname.startsWith(m.path)
    && !/%(?:25|2e|2f|5c)/i.test(u.pathname));
}

export function verifyPbf(actual, checksumFile) {
  const expected = checksumFile.trim().split(/\s+/)[0];
  if (!/^[a-f0-9]{32}$/i.test(expected) || expected.toLowerCase() !== actual) {
    throw new Error('Prüfsumme des Auszugs fehlt oder stimmt nicht. Bitte erneut laden.');
  }
}

async function freeBytes(folder) {
  const { bavail, bsize } = await statfs(folder);
  return bavail * bsize;
}

function checkSize(bytes, max) {
  if (bytes > max) throw new Error('Die Daten überschreiten die Größengrenze.');
}

export function createRegionTransfer({ get, log, userAgent, allowed = allowedRegionUrl,
  available = freeBytes, timeoutMs, idleMs = 30_000, reserve = 256 * MiB }) {
  async function response(url, method, deadline, consume) {
    let target = new URL(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? deadline);
    try {
      for (let hop = 0; hop <= 3; hop++) {
        if (!allowed(target, hop > 0)) throw new Error('Adresse für Regionsdaten nicht erlaubt.');
        log(method, target.hostname);
        const res = await new Promise((resolve, reject) => {
          const req = get(target, { method, signal: controller.signal, headers: { 'User-Agent': userAgent } }, resolve);
          req.on('error', reject);
          req.setTimeout(idleMs, () => req.destroy(new Error('Zeitüberschreitung beim Laden.')));
        });
        try {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            target = new URL(res.headers.location, target);
            continue;
          }
          if (res.statusCode !== 200) throw new Error(`HTTP ${res.statusCode} beim Laden der Regionsdaten.`);
          const length = Number(res.headers['content-length'] || 0);
          if (!Number.isSafeInteger(length) || length < 0) throw new Error('Ungültige Größenangabe.');
          return await consume(res, length, controller.signal);
        } finally { res.destroy(); }
      }
      throw new Error('Zu viele Weiterleitungen.');
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Zeitüberschreitung beim Laden.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  function head(url) {
    return response(url, 'HEAD', 15_000, (_, length) => length || null);
  }

  function text(url, max) {
    return response(url, 'GET', 60_000, async (res, length) => {
      checkSize(length, max);
      const chunks = [];
      let bytes = 0;
      for await (const chunk of res) {
        bytes += chunk.length;
        checkSize(bytes, max);
        chunks.push(chunk);
      }
      return Buffer.concat(chunks).toString('utf8');
    });
  }

  function file(url, path, max, { onProgress, expandedMax, checksum = false } = {}) {
    let deadline = 60_000;
    if (max === LIMIT.pbf) deadline = 6 * 3600_000;
    if (expandedMax) deadline = 30 * 60_000;
    return response(url, 'GET', deadline, async (res, length, signal) => {
      checkSize(length, max);
      const folder = dirname(path), tmp = path + '.' + randomUUID() + '.tmp';
      async function space(required) {
        const usable = await available(folder) - reserve;
        if (usable < required) throw new Error('Zu wenig freier Speicher für die Regionsdaten.');
        return Math.min(usable, 8 * MiB);
      }
      let credit = await space(expandedMax ? 1 : length || 1);
      const handle = await open(tmp, 'wx');
      const hash = checksum ? createHash('md5') : null;
      let received = 0, written = 0, last = 0;
      try {
        try {
          async function* count(chunks) {
            for await (const chunk of chunks) {
              received += chunk.length;
              checkSize(received, max);
              hash?.update(chunk);
              if (Date.now() - last > 250) {
                last = Date.now();
                onProgress?.({ phase: 'herunterladen', done: received, total: length });
              }
              yield chunk;
            }
          }
          async function write(chunks) {
            for await (const chunk of chunks) {
              written += chunk.length;
              checkSize(written, expandedMax ?? max);
              if (credit < chunk.length) credit = await space(chunk.length);
              signal.throwIfAborted();
              await handle.writeFile(chunk);
              credit -= chunk.length;
            }
          }
          await pipeline(res, count, ...(expandedMax ? [createGunzip()] : []), write, { signal });
        } finally { await handle.close(); }
        signal.throwIfAborted();
        onProgress?.({ phase: 'herunterladen', done: received, total: length });
        await rename(tmp, path);
        return hash?.digest('hex');
      } finally { await rm(tmp, { force: true }); }
    });
  }

  return { head, text, file };
}
