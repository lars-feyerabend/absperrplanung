// Schmale Schnittstelle zwischen Oberfläche und Hauptprozess (ADR-0005). Die Oberfläche hat keinen
// Zugriff auf Node, Dateien oder Netz; sie bekommt nur diese Aufrufe als window.absperr.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('absperr', {
  info: () => ipcRenderer.invoke('app:info'),
  regions: () => ipcRenderer.invoke('regions:list'),
  cells: (keys, refs) => ipcRenderer.invoke('regions:cells', keys, refs),
  overview: (refs) => ipcRenderer.invoke('regions:overview', refs),
  search: (q, near) => ipcRenderer.invoke('regions:search', q, near),
  area: (lat, lon, refs) => ipcRenderer.invoke('regions:area', lat, lon, refs),
  catalog: () => ipcRenderer.invoke('regions:catalog'),
  size: (id) => ipcRenderer.invoke('regions:size', id),
  sizes: (ids) => ipcRenderer.invoke('regions:sizes', ids),
  install: (id) => ipcRenderer.invoke('regions:install', id),
  update: (id) => ipcRenderer.invoke('regions:update', id),
  remove: (id) => ipcRenderer.invoke('regions:remove', id),
  importFile: (path) => ipcRenderer.invoke('regions:importFile', path),
  openLicense: () => ipcRenderer.invoke('open:license'),
  // Planung als Datei: Speicherort wählt der Nutzer im Dialog des Systems; die Oberfläche sieht nur den Dateinamen
  savePlan: (text, as) => ipcRenderer.invoke('plan:save', text, !!as),
  openPlan: () => ipcRenderer.invoke('plan:open'),
  finishOpen: (id, accepted) => ipcRenderer.send('plan:finishOpen', id, accepted),
  newPlan: () => ipcRenderer.invoke('plan:new'),
  setDirty: (v) => ipcRenderer.send('plan:dirty', !!v),
  copy: (text) => ipcRenderer.invoke('clip:write', String(text)),
  // Die gewählte Vorschau als PDF speichern; den Speicherort wählt der Nutzer im Dialog des Systems
  savePdf: (preview) => ipcRenderer.invoke('print:pdf', preview),
  onMenu: (fn) => {
    const h = (_, cmd) => fn(cmd);
    ipcRenderer.on('menu', h);
    return () => ipcRenderer.removeListener('menu', h);
  },
  onChanged: (fn) => {
    const h = () => fn();
    ipcRenderer.on('regions:changed', h);
    return () => ipcRenderer.removeListener('regions:changed', h);
  },
  onProgress: (fn) => {
    const h = (_, p) => fn(p);
    ipcRenderer.on('regions:progress', h);
    return () => ipcRenderer.removeListener('regions:progress', h);
  },
});
