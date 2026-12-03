// Liest die taktischen Zeichen aus dem Release-ZIP von jonas-koeritz/Taktische-Zeichen ein und legt sie
// unter assets/zeichen/ ab (ADR-0007). Läuft nur in der Entwicklung, einmal je neuem Release.
// Lizenz laut README des Projekts: die fertigen Zeichen aus release.zip sind gemeinfrei (CC0 1.0), der Code des
// Projekts steht unter CC BY 4.0. Genannt werden Projekt und Autor trotzdem, in THIRD-PARTY-NOTICES.md und im Ausdruck.
//
// Aufruf: node tools/zeichen-import.mjs <release.zip>
//   Der Import verwendet release.zip aus Version 2.0.1. Die Bezugsquelle steht in THIRD-PARTY-NOTICES.md.
//
// Genommen werden die farbigen PNG-Fassungen mit 256 Pixeln (png/256). Für den Schwarzweiß-Druck rechnet die App sie
// in Graustufen um; die Druckfassung des Projekts (weiß gefüllt mit farbiger Kontur) war darin zu blass. Die SVG-Fassungen setzen ihre Beschriftung in der Schrift Roboto Slab, die ein als Bild
// gezeichnetes SVG nicht nachladen kann; die PNGs sind fertig gesetzt und zusammen etwa sechsmal kleiner.
// Dateinamen werden zu ASCII-Kennungen, damit Pfade auf allen Systemen und in Git gleich bleiben; die Namen mit
// Umlauten stehen in assets/zeichen/index.json.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const zipPath = process.argv[2];
if (!zipPath) { console.error('Aufruf: node tools/zeichen-import.mjs <release.zip>'); process.exit(2); }
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'zeichen');

// ---------- ZIP lesen (zentrales Verzeichnis, Deflate oder gespeichert) ----------
const buf = readFileSync(zipPath);
const ARCHIVE_SHA256 = '9be2e3212257bf011d34e4ffeaf1e8ea4691fd0d5953b5935cf1584efb22e7e5';
if (createHash('sha256').update(buf).digest('hex') !== ARCHIVE_SHA256) {
  throw new Error('Die SHA-256-Prüfsumme des Zeichenarchivs stimmt nicht.');
}
let eocd = buf.length - 22; while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
if (eocd < 0) throw new Error('Kein ZIP-Archiv');
const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
const entries = [];
for (let i = 0; i < count; i++) {
  const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
  const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
  // Die Namen sind UTF-8, auch wo das Archiv das Kennzeichen dafür (Bit 11) nicht setzt
  const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8'); void flags;
  entries.push({ name: name.normalize('NFC'), method, csize, off });
  p += 46 + nlen + xlen + clen;
}
function read(e) {
  const l = e.off, data = buf.subarray(l + 30 + buf.readUInt16LE(l + 26) + buf.readUInt16LE(l + 28), l + 30 + buf.readUInt16LE(l + 26) + buf.readUInt16LE(l + 28) + e.csize);
  return e.method === 8 ? inflateRawSync(data, { maxOutputLength: 1024 * 1024 }) : Buffer.from(data);
}

// ---------- Kennungen und Suchbegriffe ----------
const ascii = (s) => s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
const slug = (s) => ascii(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const label = (s) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

const color = new Map(), print = new Map();
for (const e of entries) {
  if (e.name.endsWith('/') || !e.name.endsWith('.png')) continue;
  // Gruppe/Name.png, bei den Schadenskonten zusätzlich ein Unterordner je Farbe (Gruppe/Farbe/Name.png)
  let m = e.name.match(/^png\/256\/(.+)\.png$/);
  if (m) { color.set(m[1], e); continue; }
  m = e.name.match(/^print\/png\/256\/(.+)\.png$/);
  if (m) print.set(m[1], e);
}
rmSync(OUT, { recursive: true, force: true });
const index = [], used = new Set();
let bytes = 0;
for (const key of [...color.keys()].sort((a, b) => a.localeCompare(b, 'de'))) {
  const parts = key.split('/'), g = parts[0], n = parts[parts.length - 1], sub = parts.slice(1, -1).map(label).join(', ');
  const base = `${slug(g)}/${parts.slice(1).map(slug).join('-')}`;
  let id = base; for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
  used.add(id);
  for (const [variant, map] of [['farbe', color]]) {
    const e = map.get(key); if (!e) continue;
    const file = join(OUT, variant, `${id}.png`), data = read(e);
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); bytes += data.length;
  }
  index.push({ id, group: label(g), name: label(n) + (sub ? ` (${sub})` : '') });
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify({ source: 'jonas-koeritz/Taktische-Zeichen', release: 'v2.0.1', license: 'CC0 1.0 (fertige Zeichen aus release.zip)', symbols: index }));
console.log(`${index.length} Zeichen, ${(bytes / 1e6).toFixed(1)} MB, in ${OUT}`);
