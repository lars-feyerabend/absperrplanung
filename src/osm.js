// Live-Daten aus OpenStreetMap (Overpass) und Adresssuche (Photon).
// 🔴 Nur Dienste mit Betreiber und Servern in der EU, vorzugsweise Deutschland (ADR-0003).
// Jeder neue Dienst kommt erst nach Prüfung in die Liste „Externe Dienste“ im README.
import { cacheGet, cachePut } from './cache.js';

// Reihenfolge der Abfrage. Antwortet ein Server nicht binnen STAGGER_MS, fragt die App
// zusätzlich den nächsten; die erste vollständige Antwort gewinnt (ADR-0002, ADR-0003).
const OVERPASS = [
  { name: 'z.overpass-api.de', url: 'https://z.overpass-api.de/api/interpreter' },       // FOSSGIS e.V., Hetzner Deutschland
  { name: 'lz4.overpass-api.de', url: 'https://lz4.overpass-api.de/api/interpreter' },   // FOSSGIS e.V., Hetzner Finnland
  { name: 'overpass.private.coffee', url: 'https://overpass.private.coffee/api/interpreter' }, // Private.coffee, Österreich
];
const QUERY_TIMEOUT_S = 60;                       // Zeitlimit in der Abfrage selbst, damit der Server nicht länger rechnet, als die App wartet
const REQUEST_TIMEOUT_MS = (QUERY_TIMEOUT_S + 5) * 1000;
const STAGGER_MS = 25000;                         // die FOSSGIS-Server brauchen unter Last 25 bis 40 s, ein früherer zweiter Versuch belastete sie doppelt
const CACHE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;    // jüngere Einträge werden ohne Abfrage benutzt
const QUERY_VERSION = 1;                          // erhöhen, wenn sich die Abfrage ändert
const SKIP_HW = /^(rest_area|platform|construction|proposed|elevator|services|bus_stop|raceway|bus_guideway|abandoned|disused)$/;
const LANDUSE = /^(forest|meadow|grass|farmland|industrial|residential|commercial|retail|cemetery|allotments)$/;

export const KY = 111320;
export function projection(lat0, lon0) {
  const KX = 111320 * Math.cos(lat0 * Math.PI / 180);
  return {
    lat0, lon0,
    toXY: (lat, lon) => ({ x: (lon - lon0) * KX, y: (lat0 - lat) * KY }),
    toLL: (x, y) => [lat0 - y / KY, lon0 + x / KX],
  };
}

function query(lat, lon) {
  const A = (r) => `(around:${r},${lat.toFixed(6)},${lon.toFixed(6)})`;
  return `[out:json][timeout:${QUERY_TIMEOUT_S}];
(
 way${A(1700)}["highway"];
 way${A(1400)}["building"];
 way${A(1700)}["landuse"];
 way${A(1700)}["natural"~"^(wood|water)$"];
 way${A(1700)}["leisure"="park"];
 way${A(1700)}["waterway"~"^(river|stream|canal)$"];
 way${A(1700)}["railway"~"^(rail|light_rail|tram)$"];
 node${A(1400)}["addr:housenumber"];
 node${A(1400)}["name"]["amenity"];
);
out geom;`;
}

const fail = (kind, msg, extra) => Object.assign(new Error(msg), { kind, ...extra });

// Eine Abfrage an einen Server. Wirft bei allem, was keine vollständige Antwort ist.
async function fetchOne(srv, q, signal) {
  const r = await fetch(srv.url, { method: 'POST', body: 'data=' + encodeURIComponent(q),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal });
  if (!r.ok) throw fail('http', 'HTTP ' + r.status, { status: r.status });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { throw fail('parse', 'keine gültige Antwort'); }
  // Bei Zeit- oder Speicherüberschreitung liefert Overpass HTTP 200 mit einem Hinweis in „remark“
  // und nur einem Teil der Daten. Fehlende Wege hießen fehlende Posten, deshalb ist das ein Fehler.
  if (json.remark) throw fail('remark', String(json.remark));
  if (!Array.isArray(json.elements)) throw fail('parse', 'keine gültige Antwort');
  return { json, text };
}

function reason(e) {
  if (e.kind === 'timeout') return `keine Antwort nach ${Math.round(REQUEST_TIMEOUT_MS / 1000)} s`;
  if (e.kind === 'http') return e.status === 429 ? 'zu viele Anfragen (HTTP 429)' : e.status >= 500 ? `ausgelastet (HTTP ${e.status})` : `Fehler (HTTP ${e.status})`;
  if (e.kind === 'remark') return 'Abfrage abgebrochen, ' + e.message.replace(/^runtime error:\s*/i, '').slice(0, 80);
  if (e.kind === 'parse') return 'keine gültige Antwort';
  return typeof navigator !== 'undefined' && navigator.onLine === false ? 'keine Internetverbindung' : 'nicht erreichbar';
}

export class OverpassError extends Error {
  constructor(errors) {
    super(errors.map((e) => `${e.server}: ${e.reason}`).join('; '));
    this.name = 'OverpassError'; this.errors = errors;
    this.offline = errors.length > 0 && errors.every((e) => e.reason === 'keine Internetverbindung');
  }
}

// Fragt die Server gestaffelt: Scheitert einer schnell, kommt sofort der nächste; antwortet einer
// nicht binnen STAGGER_MS, läuft der nächste zusätzlich. Die erste vollständige Antwort gewinnt,
// alle anderen Anfragen werden abgebrochen.
function overpass(q, { signal, onStatus } = {}) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now(), errors = [], active = new Map(); // name -> { ctrl, timer }
    let next = 0, settled = false, stagger = 0;
    const report = () => onStatus?.({ elapsed: Math.round((Date.now() - t0) / 1000), active: [...active.keys()], errors: errors.slice() });
    const tick = setInterval(report, 1000);
    const finish = (fn, v) => {
      if (settled) return; settled = true;
      clearInterval(tick); clearTimeout(stagger); signal?.removeEventListener('abort', onAbort);
      for (const a of active.values()) { clearTimeout(a.timer); a.ctrl.abort(); }
      fn(v);
    };
    const onAbort = () => finish(reject, new DOMException('Laden abgebrochen', 'AbortError'));
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort);
    const launch = () => {
      clearTimeout(stagger);
      if (settled) return;
      if (next >= OVERPASS.length) { if (!active.size) finish(reject, new OverpassError(errors)); return; }
      const srv = OVERPASS[next++], ctrl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, REQUEST_TIMEOUT_MS);
      active.set(srv.name, { ctrl, timer });
      fetchOne(srv, q, ctrl.signal).then(
        (res) => { clearTimeout(timer); finish(resolve, { ...res, server: srv.name }); },
        (e) => {
          clearTimeout(timer); active.delete(srv.name);
          if (settled) return;
          errors.push({ server: srv.name, reason: reason(timedOut ? { kind: 'timeout' } : e) });
          report(); launch();
        });
      report();
      if (next < OVERPASS.length) stagger = setTimeout(launch, STAGGER_MS);
    };
    launch();
  });
}

const cacheKey = (lat, lon) => `v${QUERY_VERSION}|${lat.toFixed(6)},${lon.toFixed(6)}`;

/**
 * Lädt alle Daten um einen Mittelpunkt; Koordinaten in Metern relativ zum Mittelpunkt (y nach unten).
 * Ein Eintrag im Zwischenspeicher, der jünger als sieben Tage ist, wird ohne Abfrage benutzt
 * (außer bei refresh). Scheitert die Abfrage, dient ein älterer Eintrag als Ersatz.
 * Das Ergebnis trägt in data.meta Herkunft und Zeit der Daten.
 */
export async function loadArea(lat, lon, { onStatus, signal, refresh = false } = {}) {
  const key = cacheKey(lat, lon);
  const cached = await cacheGet(key);
  const fromCache = (extra) => {
    let json; try { json = JSON.parse(cached.text); } catch { return null; }
    return buildArea(lat, lon, json, { source: 'cache', time: cached.time, server: cached.server, osmBase: cached.osmBase, ...extra });
  };
  if (cached && !refresh && Date.now() - cached.time < CACHE_MAX_AGE_MS) { const d = fromCache(); if (d) return d; }
  try {
    const res = await overpass(query(lat, lon), { signal, onStatus });
    const osmBase = res.json.osm3s?.timestamp_osm_base || '';
    cachePut(key, res.text, { server: res.server, osmBase }); // nicht abwarten
    return buildArea(lat, lon, res.json, { source: 'live', time: Date.now(), server: res.server, osmBase });
  } catch (e) {
    if (e.name !== 'AbortError' && cached) { const d = fromCache({ liveError: e }); if (d) return d; }
    throw e;
  }
}

// Wandelt eine Overpass-Antwort in die Datenstruktur der App (auch für Tests mit gespeicherten Antworten).
export function buildArea(lat, lon, json, meta) {
  const P = projection(lat, lon);
  const data = { proj: P, meta, roads: [], bld: [], area: [], water: [], rail: [], addr: [], poi: [] };
  const geo = (g) => { const p = new Float64Array(g.length * 2); g.forEach((pt, i) => { const v = P.toXY(pt.lat, pt.lon); p[i * 2] = v.x; p[i * 2 + 1] = v.y; }); return p; };
  const center = (p) => { let x = 0, y = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return { x: x / n, y: y / n }; };
  for (const e of json.elements) {
    const t = e.tags || {};
    if (e.type === 'node') {
      const v = P.toXY(e.lat, e.lon);
      if (t['addr:housenumber']) data.addr.push({ street: t['addr:street'] || t['addr:place'] || '', hn: t['addr:housenumber'], x: v.x, y: v.y });
      if (t.name && t.amenity) data.poi.push({ name: t.name, x: v.x, y: v.y });
      continue;
    }
    if (!e.geometry || e.geometry.length < 2) continue;
    const p = geo(e.geometry);
    if (t['addr:housenumber']) { const c = center(p); data.addr.push({ street: t['addr:street'] || t['addr:place'] || '', hn: t['addr:housenumber'], x: c.x, y: c.y }); }
    if (t.highway) {
      if (SKIP_HW.test(t.highway)) continue;
      data.roads.push({
        hw: t.highway, name: t.name || '', ref: t.ref || '',
        bridge: t.bridge && t.bridge !== 'no' ? 1 : 0, tunnel: t.tunnel && t.tunnel !== 'no' ? 1 : 0,
        service: t.service || '', area: t.area === 'yes' ? 1 : 0, p,
        nodes: e.geometry.map((g) => g.lat.toFixed(7) + ',' + g.lon.toFixed(7)),
      });
    } else if (t.building) data.bld.push({ p });
    else if (t.railway) data.rail.push({ p });
    else if (t.waterway) data.water.push({ k: 'l', p });
    else if (t.natural === 'water') data.water.push({ k: 'a', p });
    else {
      const k = LANDUSE.test(t.landuse || '') ? t.landuse : t.natural === 'wood' ? 'wood' : t.leisure === 'park' ? 'park' : null;
      if (k) data.area.push({ k, p });
    }
  }
  return data;
}

// Adresssuche über Photon (komoot GmbH, Potsdam; Server bei Hetzner in Deutschland).
const PHOTON = 'https://photon.komoot.io';
const COUNTRIES = new Set(['DE', 'NL', 'BE', 'LU', 'AT', 'CH']); // Suchgebiet, nicht Dienststandort
const streetOf = (a) => [a.street || (a.type === 'street' ? a.name : '') || '', a.housenumber || ''].join(' ').trim();
const cityOf = (a) => [a.postcode, a.city || a.locality || a.district || a.county || ''].filter(Boolean).join(' ');

/** Sucht Adressen und Orte; near (Mittelpunkt) bevorzugt Treffer in der Nähe. */
export async function geocode(q, near) {
  let url = `${PHOTON}/api/?lang=de&limit=15&q=${encodeURIComponent(q)}`;
  if (near) url += `&lat=${near.lat.toFixed(4)}&lon=${near.lon.toFixed(4)}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(), seen = new Set(), out = [];
  for (const f of j.features || []) {
    const a = f.properties || {};
    if (a.countrycode && !COUNTRIES.has(a.countrycode)) continue;
    const street = streetOf(a), city = cityOf(a);
    const label = a.name && a.type !== 'street' && a.name !== a.street ? a.name : (street || a.name || '');
    const sub = [label !== street ? street : '', city].filter(Boolean).join(', ');
    const key = label + '|' + sub; if (!label || seen.has(key)) continue; seen.add(key);
    out.push({ label, sub, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] });
    if (out.length >= 8) break;
  }
  return out;
}

export async function reverse(lat, lon) {
  try {
    const r = await fetch(`${PHOTON}/reverse?lang=de&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`, { signal: AbortSignal.timeout(8000) });
    const a = (await r.json()).features?.[0]?.properties || {};
    return [streetOf(a), cityOf(a)].filter(Boolean).join(', ');
  } catch { return ''; }
}
