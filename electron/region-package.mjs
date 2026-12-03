import { readFileSync, statSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliDecompress, brotliDecompressSync } from 'node:zlib';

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
export async function readCell(file, maxBytes) {
  checkInput((await stat(file)).size, maxBytes);
  return decompress(await readFile(file), { maxOutputLength: maxBytes });
}
