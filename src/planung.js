// Planungszustand (ADR-0007): Mittelpunkt, Radius, Phase, Posten und Markierungen, mit Rückgängig und
// Wiederholen und dem Dateiformat für „Planung speichern“. Alle Koordinaten in Breite und Länge.
// Die Planung kommt nie in den Browser-Speicher (ADR-0006); sie lebt im Speicher oder in einer Datei,
// die der Nutzer selbst wählt.

export const FORMAT = 1;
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
export function serialize(plan, settings, daten = []) {
  return JSON.stringify({ app: APP, format: FORMAT, saved: new Date().toISOString(), ...plan, settings, daten }, null, 1);
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Liest eine gespeicherte Planung. Wirft einen Fehler mit verständlicher Meldung, wenn die Datei nicht passt. */
export function parse(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('Die Datei ist keine Planung der Absperrplanung.'); }
  if (!j || j.app !== APP) throw new Error('Die Datei ist keine Planung der Absperrplanung.');
  if (j.format > FORMAT) throw new Error('Die Planung stammt aus einer neueren Fassung der App.');
  const c = j.center;
  if (c && !(num(c.lat) && num(c.lon))) throw new Error('Der Mittelpunkt der Planung ist unvollständig.');
  const plan = {
    center: c ? { lat: c.lat, lon: c.lon, label: String(c.label || 'Mittelpunkt'), sub: String(c.sub || '') } : null,
    radius: num(j.radius) ? Math.max(0, Math.min(1000, j.radius)) : 300,
    phase: c ? 'planen' : 'ort',
    posts: (Array.isArray(j.posts) ? j.posts : []).filter((p) => num(p.lat) && num(p.lon)).map((p) => ({
      id: String(p.id || newId('p')), lat: p.lat, lon: p.lon, origin: p.origin === 'hand' ? 'hand' : 'berechnet',
      per: num(p.per) ? p.per : 2, blocks: { segs: p.blocks?.segs || [], nodes: p.blocks?.nodes || [] },
    })),
    marks: (Array.isArray(j.marks) ? j.marks : []).filter((m) => m && Array.isArray(m.pts) && m.pts.every((q) => num(q[0]) && num(q[1]))),
  };
  return { plan, settings: j.settings || null, daten: j.daten || [] };
}
