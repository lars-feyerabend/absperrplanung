import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { brotliDecompress, brotliDecompressSync } from 'node:zlib';
import { CELL_DIGEST, CELL_KEY, FORMAT_VERSION, GENERATION_ID } from '../src/regionformat.js';

const MiB = 1024 ** 2;
// Übersicht und Suchindex wachsen mit der Region. Der Regierungsbezirk Köln brauchte am 03.12.2026 entpackt 4,7 MiB
// für die Übersicht und 17,7 MiB für den Suchindex (gepackt 1,5 und 5,7 MiB). Ganz Deutschland als eine Region ist
// grob 15- bis 20-mal so groß; die Grenzen lassen dafür Platz und fangen trotzdem manipulierte Pakete ab.
export const PACKED_LIMIT = { cell: 16 * MiB, cellBatch: 128 * MiB, overview: 512 * MiB, search: 1024 * MiB };

// Gepackte Daten sind nie wesentlich größer als entpackte; mehr als die Grenze plus 1 MiB wird gar nicht erst gelesen.
function checkInput(size, maxBytes) {
  if (maxBytes < 1 || size > maxBytes + MiB) {
    throw new Error('Die Regionsdaten überschreiten die Größengrenze.');
  }
}

export function readPackedText(file, maxBytes) {
  checkInput(statSync(file).size, maxBytes);
  return brotliDecompressSync(readFileSync(file), { maxOutputLength: maxBytes });
}

const decompress = promisify(brotliDecompress);
export async function readCell(file, maxBytes, digest) {
  checkInput((await stat(file)).size, maxBytes);
  const data = await readFile(file);
  if (digest && createHash('sha256').update(data).digest('hex') !== digest) {
    throw new Error('Die Prüfsumme der Kartenzelle stimmt nicht.');
  }
  return decompress(data, { maxOutputLength: maxBytes });
}

export function cellDirectory({ meta, region }) {
  const cells = meta.cellDirectory;
  if (cells === undefined && !GENERATION_ID.test(region.generation)) return null;
  if (!cells || typeof cells !== 'object' || Array.isArray(cells) || meta.format !== FORMAT_VERSION ||
      Object.keys(cells).length !== meta.cells ||
      !Object.entries(cells).every(([key, hash]) => CELL_KEY.test(key) && typeof hash === 'string' && CELL_DIGEST.test(hash))) {
    throw new Error('Das Zellverzeichnis der Region ist ungültig.');
  }
  return cells;
}

export function cellPath(packageDir, key) {
  return join(packageDir, 'cells', key + '.br');
}

/** Eine unbekannte Zelle ist bei neuen Paketen leer. Ein Fehler einer erwarteten Zelle bleibt sichtbar. */
export async function readRegionCells(entries, keys) {
  const packs = [];
  const uniqueKeys = [...new Set(keys)].filter((key) => typeof key === 'string' && CELL_KEY.test(key));
  let remaining = PACKED_LIMIT.cellBatch, issue = '';
  for (const { packageDir, region, directory } of entries) {
    const texts = {};
    for (const key of uniqueKeys) {
      const digest = directory?.[key], file = cellPath(packageDir, key);
      if (directory ? !digest : !existsSync(file)) continue;
      try {
        const data = await readCell(file, Math.min(remaining, PACKED_LIMIT.cell), digest);
        remaining -= data.length;
        texts[key] = data.toString('utf8');
      } catch (e) {
        if (!directory) throw e; // Verhalten älterer Pakete beibehalten.
        issue ||= `Eine erwartete Kartenzelle von „${region.name}“ fehlt oder ist nicht lesbar.`;
      }
    }
    packs.push({ texts });
  }
  return { packs, issue };
}
