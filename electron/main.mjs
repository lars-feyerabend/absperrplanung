// Electron-Hauptprozess der Absperrplanung (ADR-0005).
// Die Oberfläche läuft über das eigene Protokoll app:// und hat keinen Netzzugang. Nur dieser Prozess
// spricht mit dem Netz, und nur mit download.geofabrik.de und dessen Spiegel bei der GWDG (electron/regions.mjs).
import { app, BrowserWindow, Menu, protocol, session, shell, ipcMain, dialog, clipboard, nativeImage } from 'electron';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { appFile, ORIGIN } from './app-files.mjs';
import { networkLog } from './network-log.mjs';
import * as regions from './regions.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'";
const LICENSE_URL = 'https://www.openstreetmap.org/copyright'; // einzige Adresse, die der Browser des Systems öffnen darf
const DEV = !app.isPackaged;
const ICON = join(ROOT, 'assets', 'icon', 'icon-512.png'); // Fenstersymbol unter Windows und Linux, Dock in der Entwicklung

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let blocked = () => {};

const securePrefs = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, webviewTag: false, navigateOnDragDrop: false };

const printWindows = new WeakMap();
app.on('web-contents-created', (_, wc) => {
  // Neue Fenster: nur das leere Druckfenster aus src/print.js; der Lizenzlink geht in den Browser des Systems
  wc.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || url === '') return { action: 'allow', overrideBrowserWindowOptions: { width: 900, height: 1000, autoHideMenuBar: true, webPreferences: securePrefs } };
    if (url === LICENSE_URL) shell.openExternal(LICENSE_URL);
    else blocked('Fenster');
    return { action: 'deny' };
  });
  const previews = new Map();
  printWindows.set(wc, previews);
  wc.on('did-create-window', (win, { frameName }) => {
    previews.set(frameName, win);
    win.once('closed', () => previews.delete(frameName));
  });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) { e.preventDefault(); blocked('Navigation'); } });
  wc.on('will-attach-webview', (e) => e.preventDefault());
});

async function serve(req) {
  try {
    const file = await appFile(ROOT, req.url);
    const body = await readFile(file);
    return new Response(body, { headers: { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store' } });
  } catch { return new Response('Nicht gefunden', { status: 404 }); }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 560, title: 'Absperrplanung', autoHideMenuBar: true, icon: ICON,
    webPreferences: { ...securePrefs, preload: join(HERE, 'preload.cjs') },
  });
  win.loadURL(ORIGIN + '/index.html');
  // Ungespeicherte Änderungen: vor dem Schließen nachfragen (die Oberfläche meldet den Zustand über plan:dirty)
  const testWarning = DEV && process.env.ABSPERR_TEST_CLOSE_WARNING;
  if (testWarning) {
    // Der App-Test löst denselben Schließversuch wie der Fensterknopf aus.
    const close = () => win.close();
    process.on('SIGUSR2', close);
    win.once('closed', () => process.off('SIGUSR2', close));
  }
  win.on('close', (ev) => {
    if (!dirty.get(win.webContents)) return;
    const options = { type: 'warning', buttons: ['Verwerfen und schließen', 'Abbrechen'], defaultId: 1, cancelId: 1, message: 'Die Planung hat ungespeicherte Änderungen.', detail: 'Beim Schließen gehen sie verloren. Speichern geht über „Datei“, „Planung speichern“.' };
    if (testWarning) writeFileSync(testWarning, options.message);
    if (testWarning || dialog.showMessageBoxSync(win, options) === options.cancelId) ev.preventDefault();
  });
}

// ---------- Planung als Datei (ADR-0006, Nachtrag; ADR-0007) ----------
// Gespeichert wird nur auf ausdrücklichen Wunsch an einem Ort, den der Nutzer wählt. Den Pfad kennt nur dieser
// Prozess und nur, solange das Fenster offen ist; die App führt keine Liste zuletzt geöffneter Planungen und ruft
// app.addRecentDocument nie auf. ABSPERR_TEST_PLANFILE ersetzt in der Entwicklung die Dialoge (test/app.mjs).
const planPath = new WeakMap(), candidates = new WeakMap(), dirty = new WeakMap();
const FILTERS = [{ name: 'Planung der Absperrplanung', extensions: ['absperrplanung'] }], MAX_PLAN = 20 * 1024 * 1024;
const TEST_FILE = DEV ? process.env.ABSPERR_TEST_PLANFILE || null : null;
// Die Testziele ersetzen nur den jeweiligen Dialog. Normales Speichern verwendet den aktiven Pfad.
const TEST_OPEN = DEV ? process.env.ABSPERR_TEST_OPENFILE || TEST_FILE : null;
const testPdfs = DEV && process.env.ABSPERR_TEST_PDFFILES ? JSON.parse(process.env.ABSPERR_TEST_PDFFILES) : null;
// PDF aus dem Druckfenster: Seitengröße und Ränder aus dem CSS (@page, die Übersicht quer). Der vorgeschlagene Dateiname
// nennt keinen Ort; gespeichert wird nur dort, wo der Nutzer es wählt (ADR-0006).
async function savePdf(e, preview) {
  const win = printWindows.get(e.sender)?.get(preview);
  if (!win || win.isDestroyed()) throw new Error('Das Druckfenster ist nicht mehr offen.');
  const data = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
  let file = testPdfs ? testPdfs.shift() : DEV && process.env.ABSPERR_TEST_PDFFILE;
  if (testPdfs && !file) throw new Error('Das Testziel für das PDF fehlt.');
  if (!file) {
    const r = await dialog.showSaveDialog(win, { title: 'Postenliste als PDF speichern', defaultPath: 'Postenliste.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (r.canceled || !r.filePath) return null; file = r.filePath;
  }
  await writeFile(file, data);
  return { name: basename(file) };
}
async function savePlan(e, text, as) {
  if (typeof text !== 'string' || text.length > MAX_PLAN) throw new Error('Die Planung ist zu groß.');
  let file = (!as && planPath.get(e.sender)) || TEST_FILE;
  if (!file) {
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Planung speichern', defaultPath: 'Absperrplanung.absperrplanung', filters: FILTERS, properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (r.canceled || !r.filePath) return null; file = r.filePath;
  }
  await writeFile(file, text, 'utf8'); planPath.set(e.sender, file);
  return { name: basename(file) };
}
async function openPlan(e) {
  let file = TEST_OPEN;
  if (!file) {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Planung öffnen', filters: FILTERS, properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null; file = r.filePaths[0];
  }
  if ((await stat(file)).size > MAX_PLAN) throw new Error('Die Datei ist zu groß für eine Planung.');
  const text = await readFile(file, 'utf8'), id = randomUUID();
  candidates.set(e.sender, { id, file });
  return { text, name: basename(file), id };
}
// Menü der App. Rückgängig und Wiederholen gehen an die Oberfläche, die in Textfeldern das eingebaute Rückgängig nutzt
function buildMenu() {
  const send = (cmd) => (_, win) => { if (win) win.webContents.send('menu', cmd); };
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'Datei', submenu: [
      { label: 'Planung öffnen …', accelerator: 'CmdOrCtrl+O', click: send('open') },
      { label: 'Planung speichern', accelerator: 'CmdOrCtrl+S', click: send('save') },
      { label: 'Planung speichern unter …', accelerator: 'Shift+CmdOrCtrl+S', click: send('saveAs') },
      { type: 'separator' }, mac ? { role: 'close', label: 'Fenster schließen' } : { role: 'quit', label: 'Beenden' },
    ] },
    { label: 'Bearbeiten', submenu: [
      { label: 'Rückgängig', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
      { label: 'Wiederholen', accelerator: 'Shift+CmdOrCtrl+Z', click: send('redo') },
      { type: 'separator' },
      // Kopieren geht an die Oberfläche: in Textfeldern das Übliche, über der Karte die Koordinate unter dem Mauszeiger
      { role: 'cut', label: 'Ausschneiden' }, { label: 'Kopieren', accelerator: 'CmdOrCtrl+C', click: send('copy') }, { role: 'paste', label: 'Einsetzen' }, { role: 'selectAll', label: 'Alles auswählen' },
    ] },
    ...(DEV ? [{ label: 'Entwicklung', submenu: [{ role: 'reload', label: 'Neu laden' }, { role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' }] }] : []),
    { role: 'windowMenu', label: 'Fenster' },
  ]));
}

const progressTo = (e) => (p) => { if (!e.sender.isDestroyed()) e.sender.send('regions:progress', p); };
// Nach jeder Änderung am Bestand erfahren alle Fenster davon, auch wenn der Auftrag nicht aus dem Dialog kam
const changed = async (job) => { try { return await job; } finally { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('regions:changed'); } };

function startApp() {
  blocked = networkLog(join(app.getPath('userData'), 'netzsperre.log'));
  regions.initRegions();
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_, __, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  // Die Oberfläche darf nur eigene Dateien laden; alles andere wird abgebrochen und protokolliert
  ses.webRequest.onBeforeRequest((d, cb) => {
    const ok = /^(app|data|blob|devtools|chrome-extension):/.test(d.url) || d.url === 'about:blank';
    if (!ok) blocked('Anfrage');
    cb(ok ? {} : { cancel: true });
  });
  protocol.handle('app', serve);

  ipcMain.handle('regions:list', () => regions.list());
  ipcMain.handle('regions:cells', (_, keys, refs) => regions.cells(Array.isArray(keys) ? keys.slice(0, 64) : [], refs));
  ipcMain.handle('regions:overview', (_, refs) => regions.overview(refs));
  ipcMain.handle('regions:search', (_, q, near) => regions.search(String(q || ''), near || null));
  ipcMain.handle('regions:area', (_, lat, lon, refs) => {
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
      throw new Error('Der Mittelpunkt ist ungültig.');
    }
    return regions.area(lat, lon, refs);
  });
  ipcMain.handle('regions:catalog', () => regions.catalog());
  ipcMain.handle('regions:size', (_, id) => regions.size(String(id)));
  ipcMain.handle('regions:sizes', (_, ids) => regions.sizes(Array.isArray(ids) ? ids.slice(0, 120).map(String) : []));
  ipcMain.handle('regions:install', (e, id) => changed(regions.install(String(id), progressTo(e))));
  ipcMain.handle('regions:update', (e, id) => changed(regions.update(String(id), progressTo(e))));
  ipcMain.handle('regions:remove', (_, id) => changed(Promise.resolve().then(() => regions.remove(String(id)))));
  ipcMain.handle('regions:importFile', async (e, path) => {
    if (!DEV) throw new Error('Nur in der Entwicklung verfügbar.');
    let file = typeof path === 'string' ? path : null;
    if (!file) { const r = await dialog.showOpenDialog({ title: 'OSM-Auszug übernehmen', filters: [{ name: 'OSM-Auszug', extensions: ['pbf'] }], properties: ['openFile'] }); file = r.canceled ? null : r.filePaths[0]; }
    return file ? changed(regions.importFile(file, progressTo(e))) : null;
  });
  ipcMain.handle('app:info', () => ({ dev: DEV, version: app.getVersion() }));
  ipcMain.handle('plan:save', (e, text, as) => savePlan(e, text, !!as));
  ipcMain.handle('plan:open', (e) => openPlan(e));
  ipcMain.on('plan:finishOpen', (e, id, accepted) => {
    const candidate = candidates.get(e.sender);
    if (!candidate || candidate.id !== id) return;
    candidates.delete(e.sender);
    if (accepted === true) { planPath.set(e.sender, candidate.file); dirty.set(e.sender, false); }
  });
  ipcMain.handle('plan:new', (e) => { candidates.delete(e.sender); planPath.delete(e.sender); dirty.set(e.sender, false); });
  ipcMain.handle('print:pdf', (e, preview) => savePdf(e, preview));
  ipcMain.handle('clip:write', (_, t) => { clipboard.writeText(String(t ?? '').slice(0, 500)); });
  ipcMain.on('plan:dirty', (e, v) => dirty.set(e.sender, !!v));
  buildMenu();
  ipcMain.handle('open:license', () => shell.openExternal(LICENSE_URL));

  if (process.platform === 'darwin' && DEV) { const img = nativeImage.createFromPath(ICON); if (!img.isEmpty()) app.dock.setIcon(img); }
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
}

// Nur eine Instanz je Datenordner darf Kartenstände veröffentlichen oder Baustellen wegräumen.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) { createWindow(); return; }
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(startApp);
} else app.quit();
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
