import * as fs from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

export function validSequence(sequence) {
  return Number.isSafeInteger(sequence) && sequence > 0;
}

export function readReplicationState(local, state) {
  const fields = [...state.matchAll(/^[ \t]*sequenceNumber[ \t]*=([^\r\n]*)$/gm)];
  const value = fields[0]?.[1].trim();
  const sequence = /^\d+$/.test(value) ? Number(value) : NaN;
  if (fields.length !== 1 || !validSequence(sequence)) {
    throw new Error('Der Server meldet eine ungültige Sequenznummer. Bitte später erneut versuchen.');
  }
  if (sequence < local) {
    throw new Error('Der Serverstand liegt hinter dem installierten Stand. Bitte später erneut versuchen.');
  }

  const timestamp = state.match(/^timestamp=(\S+)/m)?.[1]?.replace(/\\:/g, ':');
  return { sequence, timestamp, upToDate: sequence === local };
}

export function regionFolderName(id) {
  return id.replace(/[^a-z0-9_-]/gi, '_');
}

export function readJSON(file, fileSystem = fs) {
  try { return JSON.parse(fileSystem.readFileSync(file, 'utf8')); } catch { return null; }
}

function legacyMetadata(target, disk) {
  if (disk.statSync(join(target, 'paket', 'meta.json'), { throwIfNoEntry: false })?.isFile()) {
    return readJSON(join(target, 'region.json'), disk);
  }
  return null;
}

export function removeInstalledRegion(root, id, fileSystem = fs, metadata = legacyMetadata) {
  const unknown = 'Diese Region ist nicht installiert.';
  if (typeof id !== 'string' || !id) throw new Error(unknown);
  if (!fileSystem.lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error(unknown);

  const dataDir = fileSystem.realpathSync(root);
  const target = join(dataDir, regionFolderName(id));
  if (!fileSystem.lstatSync(target, { throwIfNoEntry: false })?.isDirectory() ||
      dirname(fileSystem.realpathSync(target)) !== dataDir) {
    throw new Error(unknown);
  }
  if (metadata(target, fileSystem)?.id !== id) {
    throw new Error(unknown);
  }

  fileSystem.rmSync(target, { recursive: true, force: true });
}

export function resolveOsmiumPath({ isPackaged, resourcesPath, platform, arch, override }) {
  const exe = platform === 'win32' ? 'osmium.exe' : 'osmium';
  if (isPackaged) {
    const bundled = resourcesPath && isAbsolute(resourcesPath) && join(resourcesPath, 'bin', `${platform}-${arch}`, exe);
    if (bundled && fs.lstatSync(bundled, { throwIfNoEntry: false })?.isFile()) return bundled;
    throw new Error('Das mitgelieferte osmium fehlt. Bitte die App neu installieren.');
  }
  if (override) return override;
  for (const path of ['/opt/homebrew/bin/osmium', '/usr/local/bin/osmium']) {
    if (fs.existsSync(path)) return path;
  }
  return exe;
}
