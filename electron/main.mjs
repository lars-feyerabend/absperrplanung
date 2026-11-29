// Electron-Hauptprozess der Absperrplanung (ADR-0005).
// Die Oberfläche läuft über das eigene Protokoll app:// und hat keinen Netzzugang. Nur dieser Prozess
// spricht mit dem Netz, und nur mit download.geofabrik.de (electron/regions.mjs).
import { app, BrowserWindow, protocol, session, shell, ipcMain, dialog } from 'electron';
import { join, dirname, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, appendFile } from 'node:fs/promises';
import * as regions from './regions.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const ORIGIN = 'app://absperrplanung';
const SERVE = ['index.html', 'styles.css', 'src/', 'fonts/', 'assets/']; // nur diese Teile des Projekts liefert app:// aus
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'";
const LICENSE_URL = 'https://www.openstreetmap.org/copyright'; // einzige Adresse, die der Browser des Systems öffnen darf
const DEV = !app.isPackaged;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let logFile = null;
const blocked = (what) => { console.warn('Netzsperre:', what); if (logFile) appendFile(logFile, `${new Date().toISOString()} ${what}\n`).catch(() => {}); };

const securePrefs = { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, webviewTag: false, navigateOnDragDrop: false };

app.on('web-contents-created', (_, wc) => {
  // Neue Fenster: nur das leere Druckfenster aus src/print.js; der Lizenzlink geht in den Browser des Systems
  wc.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank' || url === '') return { action: 'allow', overrideBrowserWindowOptions: { width: 900, height: 1000, autoHideMenuBar: true, webPreferences: securePrefs } };
    if (url === LICENSE_URL) shell.openExternal(LICENSE_URL);
    else blocked('Fenster ' + url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) { e.preventDefault(); blocked('Navigation ' + url); } });
  wc.on('will-attach-webview', (e) => e.preventDefault());
});

async function serve(req) {
  const path = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT + sep) || !SERVE.some((s) => path === s || (s.endsWith('/') && path.startsWith(s)))) return new Response('Nicht gefunden', { status: 404 });
  try {
    const body = await readFile(file);
    return new Response(body, { headers: { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store' } });
  } catch { return new Response('Nicht gefunden', { status: 404 }); }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 360, minHeight: 500, title: 'Absperrplanung', autoHideMenuBar: true,
    webPreferences: { ...securePrefs, preload: join(HERE, 'preload.cjs') },
  });
  win.loadURL(ORIGIN + '/index.html');
}

const progressTo = (e) => (p) => { if (!e.sender.isDestroyed()) e.sender.send('regions:progress', p); };
// Nach jeder Änderung am Bestand erfahren alle Fenster davon, auch wenn der Auftrag nicht aus dem Dialog kam
const changed = async (job) => { try { return await job; } finally { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('regions:changed'); } };

app.whenReady().then(() => {
  logFile = join(app.getPath('userData'), 'netzsperre.log');
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_, __, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  // Die Oberfläche darf nur eigene Dateien laden; alles andere wird abgebrochen und protokolliert
  ses.webRequest.onBeforeRequest((d, cb) => {
    const ok = /^(app|data|blob|devtools|chrome-extension):/.test(d.url) || d.url === 'about:blank';
    if (!ok) blocked(`${d.resourceType} ${d.url}`);
    cb(ok ? {} : { cancel: true });
  });
  protocol.handle('app', serve);

  ipcMain.handle('regions:list', () => regions.list());
  ipcMain.handle('regions:cells', (_, keys) => regions.cells(Array.isArray(keys) ? keys.slice(0, 64) : []));
  ipcMain.handle('regions:overview', () => regions.overview());
  ipcMain.handle('regions:search', (_, q, near) => regions.search(String(q || ''), near || null));
  ipcMain.handle('regions:coverage', (_, lat, lon, r) => regions.coverage(+lat, +lon, +r));
  ipcMain.handle('regions:catalog', () => regions.catalog());
  ipcMain.handle('regions:size', (_, id) => regions.size(String(id)));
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
  ipcMain.handle('open:license', () => shell.openExternal(LICENSE_URL));

  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
