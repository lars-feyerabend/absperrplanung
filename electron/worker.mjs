// Hintergrundprozess (Electron utilityProcess) für die schwere Arbeit an Regionspaketen:
// Änderungsdateien einspielen und das Paket aufbauen. So bleibt die Oberfläche bedienbar.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildRegion } from '../tools/region-build.mjs';

const run = promisify(execFile);
const port = process.parentPort;

port.on('message', async ({ data }) => {
  const { id, cmd } = data;
  const progress = (p) => port.postMessage({ id, progress: p });
  try {
    if (cmd === 'build') {
      const meta = await buildRegion({ pbf: data.pbf, out: data.out, osmium: data.osmium, name: data.name, onProgress: progress });
      port.postMessage({ id, result: meta });
    } else if (cmd === 'apply') {
      progress({ phase: 'einspielen' });
      await run(data.osmium, ['apply-changes', '-O', '--no-progress', data.pbf, ...data.changes, '-o', data.out], { maxBuffer: 1 << 24 });
      port.postMessage({ id, result: true });
    } else throw new Error('unbekannter Auftrag ' + cmd);
  } catch (e) {
    port.postMessage({ id, error: String(e.stderr || e.message || e) });
  }
});
