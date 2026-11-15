// Zwischenspeicher der Overpass-Antworten in IndexedDB.
// Ein Neuladen der Seite soll nicht jedes Mal die öffentlichen Overpass-Server treffen.
// Gespeichert wird der Antworttext (gzip-komprimiert, wo der Browser das kann), damit
// eine geänderte Verarbeitung in osm.js auch auf alte Einträge wirkt.
const DB = 'absperrplanung', STORE = 'overpass', KEEP = 6;

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB nicht verfügbar')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('time', 'time'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('IndexedDB blockiert'));
  });
}
const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error); });

async function pack(text) {
  if (typeof CompressionStream === 'undefined') return { enc: 'text', body: text };
  const body = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return { enc: 'gzip', body };
}
function unpack(e) {
  if (e.enc === 'gzip') return new Response(e.body.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return Promise.resolve(e.body);
}

/** Liefert { time, server, osmBase, text } oder null. Fehler im Speicher gelten als „nicht vorhanden“. */
export async function cacheGet(key) {
  let db;
  try {
    db = await openDB();
    const e = await req(db.transaction(STORE).objectStore(STORE).get(key));
    if (!e) return null;
    return { time: e.time, server: e.server, osmBase: e.osmBase, text: await unpack(e) };
  } catch { return null; } finally { db?.close(); }
}

/** Speichert eine Antwort und behält nur die jüngsten Einträge. Fehler werden verschluckt. */
export async function cachePut(key, text, meta) {
  let db;
  try {
    const p = await pack(text); // vor der Transaktion, weil sie sich sonst während des Wartens schließt
    db = await openDB();
    const tx = db.transaction(STORE, 'readwrite'), s = tx.objectStore(STORE);
    s.put({ key, time: Date.now(), server: meta.server, osmBase: meta.osmBase || '', ...p });
    const keys = await req(s.index('time').getAllKeys()); // aufsteigend nach Zeit
    for (let i = 0; i < keys.length - KEEP; i++) s.delete(keys[i]);
    await done(tx);
    return true;
  } catch { return false; } finally { db?.close(); }
}
