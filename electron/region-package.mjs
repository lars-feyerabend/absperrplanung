import { readFileSync, statSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliDecompress, brotliDecompressSync } from 'node:zlib';

const MiB = 1024 ** 2;
export const PACKED_LIMIT = { cell: 16 * MiB, cellBatch: 128 * MiB, overview: 128 * MiB, search: 256 * MiB };

function checkInput(size, maxBytes) {
  if (maxBytes < 1 || size > Math.min(64 * MiB, maxBytes + MiB)) {
    throw new Error('Die Regionsdaten überschreiten die Größengrenze.');
  }
}

export function readPackedText(file, maxBytes) {
  checkInput(statSync(file).size, maxBytes);
  return brotliDecompressSync(readFileSync(file), { maxOutputLength: maxBytes });
}

const decompress = promisify(brotliDecompress);
export async function readCell(file, maxBytes) {
  checkInput((await stat(file)).size, maxBytes);
  return decompress(await readFile(file), { maxOutputLength: maxBytes });
}
