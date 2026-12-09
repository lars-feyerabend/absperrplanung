// Stückliste je Plattform und Text eines Releases (README, Abschnitt „Releases“).
//
// Aufruf im Release-Lauf, nach dem Paketieren:
//   node tools/release-info.mjs sbom --platform <linux-x64|darwin-arm64|win32-x64> --dist dist --out-dir dist
//     (schreibt Absperrplanung-<version>-<plattform wie im Paketnamen>.cdx.json; --out <datei> wählt den Namen selbst)
//   node tools/release-info.mjs text --assets <ordner> --results <ordner> --out <datei.md>
//
// „sbom“ schreibt eine Stückliste im Format CycloneDX 1.6 (JSON). Sie nennt die App, Electron mit Chromium, Node und V8,
// osmium mit libosmium, protozero und den Ports, die vcpkg im Build von osmium installiert hat, sowie Schriften und
// taktische Zeichen. Die Versionen stammen aus festgelegten Quellen: Electron aus dem Programm in node_modules, das
// electron-builder paketiert; osmium, libosmium, protozero und vcpkg aus tools/build-osmium.sh; die Ports und der Lauf,
// der osmium gebaut hat, aus vendor/herkunft/<plattform>/, das tools/build-osmium.sh schreibt.
// „text“ setzt aus den Stücklisten, SHA256SUMS.txt und den Ergebnisdateien der Rauchtests den Kopf des Release-Texts.
// Das Skript braucht keine npm-Abhängigkeit und spricht mit keinem Netz.
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY = 'https://github.com/lars-feyerabend/absperrplanung';

// Plattformen wie in .github/workflows/release.yml; label ist der Teil des Dateinamens, den electron-builder vergibt
export const PLATFORMS = {
  'linux-x64': { name: 'Linux (x86_64)', label: 'linux-x86_64', exe: 'osmium', started: 'entpackte Fassung gestartet', full: 'entpackte Fassung und AppImage gestartet' },
  'darwin-arm64': { name: 'macOS (Apple Silicon)', label: 'mac-arm64', exe: 'osmium', started: null, full: 'DMG eingehängt und App gestartet' },
  'win32-x64': { name: 'Windows (x64)', label: 'win-x64', exe: 'osmium.exe', started: null, full: 'Installer still installiert und App gestartet' },
};

// Lizenzen der Ports, die tools/build-osmium.sh ausdrücklich installiert (THIRD-PARTY-NOTICES.md); für die übrigen
// Ports, die vcpkg dafür mitbringt, nennt die Stückliste keine Lizenz statt einer geratenen
const PORT_LICENSES = {
  'boost-program-options': { id: 'BSL-1.0' },
  bzip2: { name: 'bzip2-Lizenz' },
  expat: { id: 'MIT' },
  lz4: { id: 'BSD-2-Clause' },
  zlib: { id: 'Zlib' },
  'nlohmann-json': { id: 'MIT' },
};

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');
const prop = (name, value) => ({ name: 'absperrplanung:' + name, value: String(value) });
const license = l => [{ license: l }];

// Feste Versionen aus tools/build-osmium.sh (Zeilen NAME=wert)
export function parseBuildScript(text) {
  const values = {};
  for (const m of text.matchAll(/^([A-Z_]+)=([^\s#]+)\s*$/gm)) values[m[1]] = m[2];
  for (const key of ['OSMIUM_TOOL_TAG', 'OSMIUM_TOOL_SHA', 'LIBOSMIUM_TAG', 'LIBOSMIUM_SHA', 'PROTOZERO_TAG', 'PROTOZERO_SHA', 'VCPKG_TAG', 'VCPKG_SHA']) {
    if (!values[key]) throw new Error(`${key} fehlt in tools/build-osmium.sh.`);
  }
  const ports = text.match(/^PORTS=\(([^)]*)\)/m);
  if (!ports) throw new Error('PORTS fehlt in tools/build-osmium.sh.');
  values.PORTS = ports[1].trim().split(/\s+/);
  return values;
}

// Zeilen NAME=wert, wie tools/build-osmium.sh sie nach vendor/herkunft/<plattform>/lauf.txt schreibt
export function parseKeyValue(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) values[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return values;
}

// Statusdatei von vcpkg (installed/vcpkg/status): Absätze mit Package, Version, Port-Version, Architecture, Status.
// Absätze mit „Feature“ beschreiben Zusatzfunktionen eines Ports und werden an den Port gehängt.
export function parseVcpkgStatus(text) {
  const ports = new Map();
  const features = [];
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const fields = {};
    for (const line of block.split(/\r?\n/)) {
      const m = line.match(/^([A-Za-z-]+):\s*(.*)$/);
      if (m) fields[m[1]] = m[2];
    }
    if (!fields.Package || !/^install ok installed$/.test(fields.Status ?? '')) continue;
    const key = fields.Package + ':' + fields.Architecture;
    if (fields.Feature) { features.push([key, fields.Feature]); continue; }
    ports.set(key, { name: fields.Package, version: fields.Version, portVersion: Number(fields['Port-Version'] ?? 0), triplet: fields.Architecture, features: [] });
  }
  for (const [key, feature] of features) ports.get(key)?.features.push(feature);
  return [...ports.values()].sort((a, b) => a.name.localeCompare(b.name) || a.triplet.localeCompare(b.triplet));
}

function findPackagedOsmium(dist, platform) {
  const { exe } = PLATFORMS[platform];
  const tail = ['bin', platform, exe].join(sep);
  const found = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) walk(path);
      else if (entry.isFile() && path.endsWith(sep + tail)) found.push(path);
    }
  };
  walk(dist);
  if (found.length !== 1) throw new Error(`Im Paket unter ${dist} liegt nicht genau ein osmium für ${platform} (${found.length} gefunden).`);
  return found[0];
}

function electronVersions() {
  const electron = createRequire(import.meta.url)('electron');
  const result = spawnSync(electron, ['-p', 'JSON.stringify(process.versions)'], {
    encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  if (result.status !== 0) throw new Error('Electron liefert seine Versionen nicht: ' + (result.stderr || result.error));
  return JSON.parse(result.stdout);
}

// Woher das osmium im Paket stammt; runId ist der laufende Lauf
export function osmiumOrigin(run, runId) {
  if (!run?.GITHUB_RUN_ID) return 'unbekannt: lokal gebaut, ohne Angabe eines Laufs';
  if (runId && run.GITHUB_RUN_ID === String(runId)) return `in diesem Lauf neu gebaut (Lauf ${run.GITHUB_RUN_ID}, Commit ${run.GITHUB_SHA})`;
  return `aus dem Cache übernommen, gebaut in Lauf ${run.GITHUB_RUN_ID} auf Commit ${run.GITHUB_SHA} am ${run.BUILT_AT}`;
}

// Baut die Stückliste. Alle Eingaben kommen von außen, damit der Test ohne Electron und ohne Paket auskommt.
export function buildSbom({ platform, version, commit, runId, versions, build, run, ports, osmium, fonts, signs, now = new Date(), uuid = randomUUID() }) {
  if (!PLATFORMS[platform]) throw new Error(`Unbekannte Plattform ${platform}.`);
  for (const key of ['electron', 'chrome', 'node', 'v8']) if (!versions?.[key]) throw new Error(`Version von ${key} fehlt.`);
  const git = (url, tag, sha) => ({
    externalReferences: [{ type: 'vcs', url: `${url}/tree/${tag}` }],
    properties: [prop('git-commit', sha)],
  });
  const components = [
    { type: 'framework', 'bom-ref': 'electron', name: 'Electron', version: versions.electron, purl: `pkg:npm/electron@${versions.electron}`, licenses: license({ id: 'MIT' }),
      externalReferences: [{ type: 'vcs', url: 'https://github.com/electron/electron' }] },
    { type: 'framework', 'bom-ref': 'chromium', name: 'Chromium', version: versions.chrome, licenses: license({ name: 'verschiedene, aufgeführt in LICENSES.chromium.html im Paket' }) },
    { type: 'framework', 'bom-ref': 'node', name: 'Node.js', version: versions.node, licenses: license({ id: 'MIT' }) },
    { type: 'library', 'bom-ref': 'v8', name: 'V8', version: versions.v8, licenses: license({ id: 'BSD-3-Clause' }) },
    { type: 'application', 'bom-ref': 'osmium-tool', name: 'osmium-tool', version: build.OSMIUM_TOOL_TAG.replace(/^v/, ''),
      description: 'Beigelegtes Programm, statisch gebaut; die App ruft es nur auf.',
      licenses: license({ name: 'GNU GPL Version 3' }),
      hashes: [{ alg: 'SHA-256', content: osmium.sha256 }],
      ...git('https://github.com/osmcode/osmium-tool', build.OSMIUM_TOOL_TAG, build.OSMIUM_TOOL_SHA),
    },
    { type: 'library', 'bom-ref': 'libosmium', name: 'libosmium', version: build.LIBOSMIUM_TAG.replace(/^v/, ''), licenses: license({ id: 'BSL-1.0' }),
      ...git('https://github.com/osmcode/libosmium', build.LIBOSMIUM_TAG, build.LIBOSMIUM_SHA) },
    { type: 'library', 'bom-ref': 'protozero', name: 'protozero', version: build.PROTOZERO_TAG.replace(/^v/, ''), licenses: license({ id: 'BSD-2-Clause' }),
      ...git('https://github.com/mapbox/protozero', build.PROTOZERO_TAG, build.PROTOZERO_SHA) },
  ];
  const osmiumTool = components.find(c => c.name === 'osmium-tool');
  osmiumTool.properties.push(
    prop('herkunft', osmiumOrigin(run, runId)),
    prop('vcpkg', `${build.VCPKG_TAG} (Commit ${build.VCPKG_SHA})`),
    prop('vcpkg-triplet', run?.TRIPLET ?? 'unbekannt'),
  );
  if (run?.OSMIUM_SHA256) osmiumTool.properties.push(prop('sha256-vor-dem-paketieren', run.OSMIUM_SHA256));
  const portRefs = [];
  if (ports) {
    for (const p of ports) {
      const ref = `vcpkg:${p.name}:${p.triplet}`;
      portRefs.push(ref);
      components.push({
        type: 'library', 'bom-ref': ref, name: p.name, version: p.version,
        ...(PORT_LICENSES[p.name] ? { licenses: license(PORT_LICENSES[p.name]) } : {}),
        properties: [
          prop('rolle', build.PORTS.includes(p.name) ? 'vcpkg-Port, von tools/build-osmium.sh angefordert' : 'vcpkg-Port, im Build von osmium mitinstalliert'),
          prop('vcpkg-triplet', p.triplet), prop('vcpkg-port-version', p.portVersion),
          ...(p.features.length ? [prop('vcpkg-features', p.features.join(', '))] : []),
        ],
      });
    }
  } else {
    osmiumTool.properties.push(prop('vcpkg-ports', 'nicht erfasst: Liste der installierten Ports fehlt'));
  }
  for (const f of fonts) {
    components.push({ type: 'file', 'bom-ref': 'datei:' + f.path, name: f.path, group: f.family, licenses: license({ id: 'OFL-1.1' }), hashes: [{ alg: 'SHA-256', content: f.sha256 }] });
  }
  components.push({
    type: 'data', 'bom-ref': 'taktische-zeichen', name: 'Taktische Zeichen', version: signs.version, licenses: license({ id: 'CC0-1.0' }),
    hashes: [{ alg: 'SHA-256', content: signs.archiveSha256 }],
    externalReferences: [{ type: 'vcs', url: 'https://github.com/jonas-koeritz/Taktische-Zeichen' }],
    properties: [prop('pruefsumme', 'SHA-256 von release.zip, aus dem tools/zeichen-import.mjs die Zeichen übernommen hat'), prop('dateien', signs.count)],
  });
  return {
    bomFormat: 'CycloneDX', specVersion: '1.6', serialNumber: 'urn:uuid:' + uuid, version: 1,
    metadata: {
      timestamp: now.toISOString(),
      tools: { components: [{ type: 'application', name: 'tools/release-info.mjs', version }] },
      component: {
        type: 'application', 'bom-ref': 'absperrplanung', name: 'Absperrplanung', version, licenses: license({ id: 'EUPL-1.2' }),
        externalReferences: [{ type: 'vcs', url: `${REPOSITORY}/tree/${commit}` }],
        properties: [prop('quellcommit', commit), prop('plattform', platform), ...(runId ? [prop('lauf', runId)] : [])],
      },
    },
    components,
    dependencies: [
      { ref: 'absperrplanung', dependsOn: ['electron', 'osmium-tool', 'taktische-zeichen', ...fonts.map(f => 'datei:' + f.path)] },
      { ref: 'electron', dependsOn: ['chromium', 'node', 'v8'] },
      { ref: 'osmium-tool', dependsOn: ['libosmium', 'protozero', ...portRefs] },
    ],
  };
}

function readFonts(root) {
  const dir = join(root, 'fonts');
  return readdirSync(dir).filter(n => n.endsWith('.woff2')).sort().map(n => ({
    path: 'fonts/' + n,
    family: n.startsWith('inter-') ? 'Inter' : n.startsWith('ibm-plex-mono-') ? 'IBM Plex Mono' : 'unbekannt',
    sha256: sha256(readFileSync(join(dir, n))),
  }));
}

function readSigns(root) {
  const text = readFileSync(join(root, 'tools', 'zeichen-import.mjs'), 'utf8');
  const archiveSha256 = text.match(/ARCHIVE_SHA256 = '([0-9a-f]{64})'/)?.[1];
  const version = text.match(/release\.zip aus Version (\d+\.\d+\.\d+)/)?.[1];
  if (!archiveSha256 || !version) throw new Error('Prüfsumme oder Version der taktischen Zeichen fehlt in tools/zeichen-import.mjs.');
  const count = readdirSync(join(root, 'assets', 'zeichen')).filter(n => n.endsWith('.png')).length;
  return { archiveSha256, version, count };
}

export function sbomFileName(version, platform) {
  return `Absperrplanung-${version}-${PLATFORMS[platform].label}.cdx.json`;
}

// ---------- Release-Text ----------

const component = (bom, name) => bom.components.find(c => c.name === name);
const propValue = (c, name) => c?.properties?.find(p => p.name === 'absperrplanung:' + name)?.value;

// sboms: Stücklisten je Plattform; results: { [plattform]: { full } }; sums: Inhalt von SHA256SUMS.txt
export function releaseText({ sboms, results, sums, commit, runUrl, runId, repository = REPOSITORY }) {
  const platforms = Object.keys(PLATFORMS);
  for (const platform of platforms) {
    if (!sboms[platform]) throw new Error(`Stückliste für ${platform} fehlt.`);
    if (!results[platform]) throw new Error(`Ergebnis des Rauchtests für ${platform} fehlt.`);
  }
  const first = sboms[platforms[0]];
  const versionOf = name => {
    const values = new Set(platforms.map(p => component(sboms[p], name)?.version));
    if (values.size !== 1) throw new Error(`${name} hat je Plattform verschiedene Versionen.`);
    return [...values][0];
  };
  const commitOf = name => propValue(component(first, name), 'git-commit');
  const rows = [
    ['Electron', versionOf('Electron')],
    ['Chromium', versionOf('Chromium')],
    ['Node.js', versionOf('Node.js')],
    ['V8', versionOf('V8')],
    ['osmium-tool', `${versionOf('osmium-tool')} (Commit \`${commitOf('osmium-tool').slice(0, 12)}\`)`],
    ['libosmium', `${versionOf('libosmium')} (Commit \`${commitOf('libosmium').slice(0, 12)}\`)`],
    ['protozero', `${versionOf('protozero')} (Commit \`${commitOf('protozero').slice(0, 12)}\`)`],
    ['vcpkg für den Build von osmium', propValue(component(first, 'osmium-tool'), 'vcpkg').replace(/Commit (\w{12})\w*/, 'Commit `$1`')],
  ];
  const checks = platforms.map(p => {
    const { name, started, full } = PLATFORMS[p];
    const ran = results[p].full ? full : started;
    const smoke = ran ? `Rauchtest bestanden (${ran})` : 'gebaut, beigelegtes osmium geprüft, App nicht gestartet';
    return `- **${name}:** ${smoke}. osmium ${propValue(component(sboms[p], 'osmium-tool'), 'herkunft')}.`;
  });
  return [
    '## Herkunft und Prüfung',
    '',
    `Gebaut aus Commit [\`${commit.slice(0, 12)}\`](${repository}/commit/${commit}) in [Lauf ${runId}](${runUrl}).`,
    '',
    '| Bestandteil | Version |',
    '|---|---|',
    ...rows.map(([a, b]) => `| ${a} | ${b} |`),
    '',
    'Die vollständige Stückliste je Plattform liegt als Datei `*.cdx.json` (Format CycloneDX) am Release, mit den Ports, die vcpkg im Build von osmium installiert hat, den Schriften und den taktischen Zeichen.',
    '',
    '### Geprüft vor der Veröffentlichung',
    '',
    ...checks,
    '',
    'Der Rauchtest startet das fertige Paket mit einer Testregion um Aachen. Er prüft Version, Kartengeneration, Offline-Suche, Postenzahl und Dichtheit gegen feste Sollwerte, das Druckfenster und dass beide Netzprotokolle der App leer bleiben.',
    '',
    '### Prüfsummen (SHA-256)',
    '',
    '```',
    sums.trim(),
    '```',
    '',
    '### Signatur',
    '',
    'Die Pakete tragen keine Herausgebersignatur; macOS-Pakete sind nur ad hoc signiert. macOS und Windows fragen deshalb beim ersten Start nach. Wie man die App freigibt, steht im README unter „Erster Start“.',
    '',
  ].join('\n');
}

// ---------- Aufruf ----------

function options(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Unerwartetes Argument ${argv[i]}.`);
    o[argv[i].slice(2)] = argv[i + 1];
  }
  return o;
}

function mainSbom(o) {
  const platform = o.platform;
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  if (!o.out && o['out-dir'] && PLATFORMS[platform]) o.out = join(o['out-dir'], sbomFileName(pkg.version, platform));
  if (!PLATFORMS[platform] || !o.dist || !o.out) throw new Error('Aufruf: sbom --platform <plattform> --dist <ordner> --out <datei>|--out-dir <ordner> [--electron-versions <json>]');
  const herkunft = join(o.vendor ?? join(ROOT, 'vendor'), 'herkunft', platform);
  const run = existsSync(join(herkunft, 'lauf.txt')) ? parseKeyValue(readFileSync(join(herkunft, 'lauf.txt'), 'utf8')) : null;
  const ports = existsSync(join(herkunft, 'vcpkg-status')) ? parseVcpkgStatus(readFileSync(join(herkunft, 'vcpkg-status'), 'utf8')) : null;
  const osmiumPath = findPackagedOsmium(o.dist, platform);
  const bom = buildSbom({
    platform, version: pkg.version,
    commit: o.commit ?? process.env.GITHUB_SHA ?? 'unbekannt',
    runId: o['run-id'] ?? process.env.GITHUB_RUN_ID,
    versions: o['electron-versions'] ? JSON.parse(readFileSync(o['electron-versions'], 'utf8')) : electronVersions(),
    build: parseBuildScript(readFileSync(join(ROOT, 'tools', 'build-osmium.sh'), 'utf8')),
    run, ports,
    osmium: { sha256: sha256(readFileSync(osmiumPath)) },
    fonts: readFonts(ROOT), signs: readSigns(ROOT),
  });
  writeFileSync(o.out, JSON.stringify(bom, null, 2) + '\n');
  const tool = component(bom, 'osmium-tool');
  console.log(`Stückliste ${basename(o.out)}: ${bom.components.length} Bestandteile, Electron ${component(bom, 'Electron').version}, Chromium ${component(bom, 'Chromium').version}`);
  console.log(`osmium ${tool.version}: ${propValue(tool, 'herkunft')}`);
  console.log(ports ? `vcpkg-Ports: ${ports.map(p => `${p.name} ${p.version} (${p.triplet})`).join(', ')}` : 'vcpkg-Ports: nicht erfasst');
}

function mainText(o) {
  if (!o.assets || !o.results || !o.out) throw new Error('Aufruf: text --assets <ordner> --results <ordner> --out <datei>');
  const sboms = {};
  for (const name of readdirSync(o.assets).filter(n => n.endsWith('.cdx.json'))) {
    const bom = JSON.parse(readFileSync(join(o.assets, name), 'utf8'));
    sboms[propValue(bom.metadata.component, 'plattform')] = bom;
  }
  const results = {};
  for (const name of readdirSync(o.results).filter(n => /^ergebnis-.*\.json$/.test(n))) {
    const r = JSON.parse(readFileSync(join(o.results, name), 'utf8'));
    results[r.platform] = r;
  }
  const commit = o.commit ?? process.env.GITHUB_SHA;
  const runId = o['run-id'] ?? process.env.GITHUB_RUN_ID;
  const repository = process.env.GITHUB_REPOSITORY ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}` : REPOSITORY;
  const runUrl = o['run-url'] ?? `${repository}/actions/runs/${runId}`;
  if (!commit || !runId) throw new Error('Commit oder Lauf fehlt.');
  const text = releaseText({ sboms, results, sums: readFileSync(join(o.assets, 'SHA256SUMS.txt'), 'utf8'), commit, runUrl, runId, repository });
  writeFileSync(o.out, text);
  console.log(text);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === 'sbom') mainSbom(options(rest));
    else if (command === 'text') mainText(options(rest));
    else throw new Error('Aufruf: node tools/release-info.mjs sbom|text …');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
