// Die einzigen protokollierbaren Ziele sind feste Dienstnamen. Auch fremde Hostnamen können private Angaben enthalten.
import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';

const MAX_BYTES = 256 * 1024;
const entry = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z (GET|HEAD|Fenster|Navigation|Anfrage) (download\.geofabrik\.de|ftp\.gwdg\.de|gesperrt)$/;

export function networkLog(file, maxBytes = MAX_BYTES) {
  const previous = file + '.1';
  // Ältere Fassungen schrieben vollständige Adressen. Solche Dateien auch bei einem Start ohne Netz entfernen.
  try {
    for (const path of [file, previous]) {
      if (existsSync(path) && (statSync(path).size > maxBytes
        || !readFileSync(path, 'utf8').replace(/\n$/, '').split('\n').every((line) => entry.test(line)))) {
        rmSync(path);
      }
    }
  } catch {
    console.warn('Das Netzprotokoll ist nicht verfügbar.');
    return () => {};
  }
  return (action, host = 'gesperrt') => {
    const line = `${new Date().toISOString()} ${action} ${host}`;
    if (!entry.test(line) || line.includes('\n')) return;
    try {
      if (existsSync(file) && statSync(file).size + line.length + 1 > maxBytes) renameSync(file, previous);
      appendFileSync(file, line + '\n', { mode: 0o600 });
    } catch { console.warn('Das Netzprotokoll ist nicht beschreibbar.'); }
  };
}
