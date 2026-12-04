// Planungszustand (ADR-0007): Mittelpunkt, Radius, Phase, Posten und Markierungen, mit Rückgängig und
// Wiederholen und dem Dateiformat für „Planung speichern“. Alle Koordinaten in Breite und Länge.
// Die Planung kommt nie in den Browser-Speicher (ADR-0006); sie lebt im Speicher oder in einer Datei,
// die der Nutzer selbst wählt.

import { validMapRef } from './regionformat.js';

export const FORMAT = 2;
// Vorläufig bis zur fachlichen Erprobung. Das Druckbudget gilt auch mit Handkarten.
export const PLAN_LIMITS = Object.freeze({
  posts: 128, peoplePerPost: 20, nameFieldsPerList: 1024, marks: 256,
  pointsPerMark: 5000, pointsTotal: 12000, nodeKeysPerPost: 256, nodeKeysTotal: 8192,
  categories: 32, regions: 64, printCells: 64, referenceDistance: 30,
});
const APP = 'absperrplanung';
let seq = 0;
export const newId = (prefix = 'e') => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function emptyPlan() {
  return { center: null, radius: 300, phase: 'ort', posts: [], marks: [] };
}

/** Rückgängig und Wiederholen über Momentaufnahmen des Zustands (als JSON, damit nichts geteilt wird). */
export function createHistory(limit = 200) {
  const past = [], future = [];
  return {
    record(state) { past.push(JSON.stringify(state)); if (past.length > limit) past.shift(); future.length = 0; },
    undo(current) { if (!past.length) return null; future.push(JSON.stringify(current)); return JSON.parse(past.pop()); },
    redo(current) { if (!future.length) return null; past.push(JSON.stringify(current)); return JSON.parse(future.pop()); },
    clear() { past.length = 0; future.length = 0; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
  };
}

/** Planung und Einstellungen als Text für eine Datei. */
export function serialize(plan, settings, daten = [], map) {
  return JSON.stringify({ app: APP, format: map === undefined ? 1 : FORMAT, saved: new Date().toISOString(), ...plan, settings, daten, map }, null, 1);
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const position = (lat, lon) => num(lat) && num(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function list(value, limit, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`Die Liste „${label}“ ist ungültig.`);
  if (value.length > limit) throw new Error(`Die Liste „${label}“ enthält mehr als ${limit} Einträge.`);
  return value;
}

function numberInRange(value, max, label, integer = false) {
  if (!num(value) || value < 0 || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`„${label}“ muss ${integer ? 'eine ganze Zahl' : 'eine Zahl'} zwischen 0 und ${max} sein.`);
  }
  return value;
}

function readSettings(raw) {
  if (raw == null) return null;
  if (!object(raw)) throw new Error('Die Einstellungen der Planung sind ungültig.');
  const settings = {};
  if (raw.tol !== undefined) settings.tol = numberInRange(raw.tol, 100, 'Verschiebung');
  if (raw.merge !== undefined) settings.merge = numberInRange(raw.merge, 50, 'Abstand zum Zusammenfassen');
  if (raw.minPer !== undefined) settings.minPer = numberInRange(raw.minPer, 10, 'Mindestbesetzung', true);
  if (raw.bt !== undefined) {
    if (typeof raw.bt !== 'boolean') throw new Error('Die Einstellung für Brücken und Tunnel ist ungültig.');
    settings.bt = raw.bt;
  }
  settings.cats = list(raw.cats, PLAN_LIMITS.categories, 'Wegearten').map((c) => {
    if (!object(c) || typeof c.id !== 'string' || typeof c.on !== 'boolean') throw new Error('Eine Wegeart ist ungültig.');
    return { id: c.id.slice(0, 40), on: c.on, per: numberInRange(c.per, PLAN_LIMITS.peoplePerPost, 'Kräfte je Wegeart', true) };
  });
  return settings;
}

const NODE_KEY = /^-?\d{1,2}\.\d{7},-?\d{1,3}\.\d{7}$/;
/** Prüft vor Übernahme und Druck die Anzahl der möglichen Handkarten und Namensfelder. */
export function checkPrintBudget(posts) {
  if (posts.length > PLAN_LIMITS.posts) throw new Error(`Eine Planung kann höchstens ${PLAN_LIMITS.posts} Posten drucken.`);
  let nameFields = 0;
  for (const p of posts) {
    nameFields += Math.max(1, numberInRange(p.per, PLAN_LIMITS.peoplePerPost, 'Kräfte je Posten', true));
  }
  if (nameFields > PLAN_LIMITS.nameFieldsPerList) throw new Error('Die Planung benötigt zu viele Namensfelder im Ausdruck.');
}

function readPosts(raw) {
  let totalKeys = 0;
  const posts = list(raw, PLAN_LIMITS.posts, 'Posten').map((p) => {
    if (!p || !position(p.lat, p.lon)) throw new Error('Die Koordinaten eines Postens sind ungültig.');
    const per = p.per === undefined ? 2 : p.per;
    if (p.blocks !== undefined && !object(p.blocks)) throw new Error('Die Wegzuordnung eines Postens ist ungültig.');
    const segs = list(p.blocks?.segs, PLAN_LIMITS.nodeKeysPerPost / 2, 'Wegabschnitte');
    const nodes = list(p.blocks?.nodes, PLAN_LIMITS.nodeKeysPerPost, 'Kreuzungsgruppen');
    let count = 0;
    for (const keys of [...segs, ...nodes]) {
      if (!Array.isArray(keys) || !keys.length) throw new Error('Eine Wegreferenz ist unvollständig.');
      count += keys.length;
      totalKeys += keys.length;
      if (count > PLAN_LIMITS.nodeKeysPerPost || totalKeys > PLAN_LIMITS.nodeKeysTotal) throw new Error('Die Planung enthält zu viele Wegreferenzen.');
      if (!keys.every((key) => typeof key === 'string' && NODE_KEY.test(key))) throw new Error('Eine Wegreferenz enthält einen ungültigen Knotenschlüssel.');
    }
    if (segs.some((pair) => pair.length !== 2)) throw new Error('Ein Wegabschnitt benötigt zwei Knotenschlüssel.');
    const blocks = p.blocks?.segs === undefined && p.blocks?.nodes === undefined ? undefined : { segs, nodes };
    return { id: String(p.id || newId('p')).slice(0, 40), lat: p.lat, lon: p.lon, origin: p.origin === 'hand' ? 'hand' : 'berechnet', per, blocks };
  });
  checkPrintBudget(posts);
  return posts;
}

/** Liest eine gespeicherte Planung. Wirft einen Fehler mit verständlicher Meldung, wenn die Datei nicht passt. */
function readMap(raw) {
  const refs = list(raw, PLAN_LIMITS.regions, 'Kartengenerationen');
  if (!refs.length || !refs.every(validMapRef) || new Set(refs.map((ref) => ref.id)).size !== refs.length) {
    throw new Error('Die Planung enthält ungültige Kartengenerationen.');
  }
  return refs.map(({ id, generation }) => ({ id, generation }));
}

export function parse(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('Die Datei ist keine Planung der Absperrplanung.'); }
  if (!j || j.app !== APP) throw new Error('Die Datei ist keine Planung der Absperrplanung.');
  if (j.format > FORMAT) throw new Error('Die Planung stammt aus einer neueren Fassung der App.');
  const c = j.center;
  if (c && !position(c.lat, c.lon)) throw new Error('Der Mittelpunkt der Planung ist ungültig.');
  const plan = {
    center: c ? { lat: c.lat, lon: c.lon, label: String(c.label || 'Mittelpunkt').slice(0, 200), sub: String(c.sub || '').slice(0, 200) } : null,
    radius: num(j.radius) ? Math.max(0, Math.min(1000, j.radius)) : 300,
    phase: c ? 'planen' : 'ort',
    posts: readPosts(j.posts),
    marks: cleanMarks(j.marks),
  };
  return { plan, settings: readSettings(j.settings), daten: list(j.daten, PLAN_LIMITS.regions, 'Kartenstände').map((d) => ({
    region: String(d?.region || '').slice(0, 200), stand: typeof d?.stand === 'string' ? d.stand.slice(0, 80) : null,
  })), map: j.format >= FORMAT || j.map !== undefined ? readMap(j.map) : undefined };
}

// Markierungen aus einer Datei: nur bekannte Arten mit genug Punkten und erlaubten Werten. Eine geteilte Datei ist
// fremder Inhalt; eine beschädigte Markierung darf weder das Zeichnen abbrechen noch Text in die Oberfläche schleusen.
const STORED_MIN = { linie: 2, pfeil: 2, flaeche: 3, rechteck: 2, kreis: 1, text: 1, zeichen: 1 };
const COLORS = ['rot', 'orange', 'gelb', 'gruen', 'blau', 'violett', 'braun', 'schwarz'];
const SYMBOL_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;
function cleanMarks(raw) {
  const marks = list(raw, PLAN_LIMITS.marks, 'Markierungen');
  let count = 0;
  for (const m of marks) {
    if (!Array.isArray(m?.pts)) continue;
    count += m.pts.length;
    if (m.pts.length > PLAN_LIMITS.pointsPerMark || count > PLAN_LIMITS.pointsTotal) throw new Error('Die Planung enthält zu viele Markierungspunkte.');
  }
  return marks.filter((m) => m && Object.hasOwn(STORED_MIN, m.kind) && Array.isArray(m.pts) && m.pts.length >= STORED_MIN[m.kind]
    && m.pts.every((q) => Array.isArray(q) && position(q[0], q[1]))
    && (m.kind !== 'zeichen' || (typeof m.symbol === 'string' && m.symbol.length <= 200 && SYMBOL_ID.test(m.symbol))))
    .map((m) => ({
      id: String(m.id || newId('m')).slice(0, 40), kind: m.kind, name: String(m.name ?? '').slice(0, 200),
      color: COLORS.includes(m.color) ? m.color : 'rot', fill: ['keine', 'transparent', 'schraffur'].includes(m.fill) ? m.fill : 'keine',
      line: m.line === 'gestrichelt' ? 'gestrichelt' : 'voll', arrow: m.arrow === 'beide' ? 'beide' : 'ende',
      pts: m.pts.map((q) => [q[0], q[1]]), r: num(m.r) ? Math.max(0, Math.min(100000, m.r)) : 0, text: String(m.text ?? '').slice(0, 2000),
      ...(m.kind === 'zeichen' ? { symbol: String(m.symbol), size: ['s', 'm', 'l'].includes(m.size) ? m.size : 'm' } : {}),
    }));
}
