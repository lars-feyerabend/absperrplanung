// Schmale Schnittstelle zwischen Oberfläche und Hauptprozess (ADR-0005). Die Oberfläche hat keinen
// Zugriff auf Node, Dateien oder Netz; sie bekommt nur diese Aufrufe als window.absperr.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('absperr', {
  info: () => ipcRenderer.invoke('app:info'),
  regions: () => ipcRenderer.invoke('regions:list'),
  cells: (keys) => ipcRenderer.invoke('regions:cells', keys),
  overview: () => ipcRenderer.invoke('regions:overview'),
  search: (q, near) => ipcRenderer.invoke('regions:search', q, near),
  coverage: (lat, lon, r) => ipcRenderer.invoke('regions:coverage', lat, lon, r),
  catalog: () => ipcRenderer.invoke('regions:catalog'),
  size: (id) => ipcRenderer.invoke('regions:size', id),
  install: (id) => ipcRenderer.invoke('regions:install', id),
  update: (id) => ipcRenderer.invoke('regions:update', id),
  remove: (id) => ipcRenderer.invoke('regions:remove', id),
  importFile: (path) => ipcRenderer.invoke('regions:importFile', path),
  openLicense: () => ipcRenderer.invoke('open:license'),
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
