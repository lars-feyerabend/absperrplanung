// Ortsbeschreibung für Posten: Straße, Hausnummer, Bezug zur nächsten Kreuzung.
import { HW_LABEL, roadKind } from './plan.js';

const DIRS = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];
function dirFrom(fx, fy, tx, ty) {
  const ang = Math.atan2(tx - fx, -(ty - fy)); // 0 = Norden, y wächst nach Süden
  return DIRS[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
}
function roundDist(d) { return d < 100 ? Math.max(5, Math.round(d / 5) * 5) : Math.round(d / 10) * 10; }
function joinNames(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1]; }

export function makeDescriber(data, net) {
  const junctions = [];
  for (let i = 0; i < net.vx.length; i++) {
    if (net.deg[i] >= 3 && net.names[i].size >= 1) junctions.push({ x: net.vx[i], y: net.vy[i], names: [...net.names[i]], deg: net.deg[i] });
  }
  const addr = data.addr;
  const poi = data.poi;

  function nearest(list, x, y, max, filter) {
    let best = null, bd = max;
    for (const o of list) { if (filter && !filter(o)) continue; const dd = Math.hypot(o.x - x, o.y - y); if (dd < bd) { bd = dd; best = o; } }
    return best ? { o: best, d: bd } : null;
  }

  return function describe(post) {
    const road = post.lead;
    const rname = road.name || road.ref || '';
    const base = rname || (HW_LABEL[road.hw] || 'Weg');
    const parts = [base];

    // Kreuzung: zuerst eine an derselben Straße mit einer anderen benannten Straße
    let j = rname ? nearest(junctions, post.x, post.y, 400, (k) => k.names.includes(rname) && k.names.some((n) => n !== rname)) : null;
    if (!j) j = nearest(junctions, post.x, post.y, 300, (k) => k.names.some((n) => n !== rname));
    let jPhrase = '';
    if (j) {
      const others = j.o.names.filter((n) => n !== rname);
      const kind = j.o.deg >= 4 ? 'Kreuzung' : 'Einmündung';
      if (j.d <= 15) jPhrase = (rname ? '' : 'an der ') + `${kind} ${joinNames(others)}`;
      else jPhrase = `ca. ${roundDist(j.d)} m ${dirFrom(j.o.x, j.o.y, post.x, post.y)} der ${kind} ${joinNames(rname && j.o.names.includes(rname) ? others : j.o.names)}`;
    }
    // Hausnummer nur, wenn die Kreuzung nicht direkt am Posten liegt
    if (!j || j.d > 15) {
      const a = nearest(addr, post.x, post.y, 40, (o) => !rname || o.street === rname) || nearest(addr, post.x, post.y, 30);
      if (a) parts.push(a.o.street === rname ? `in Höhe Hausnummer ${a.o.hn}` : `in Höhe ${[a.o.street, a.o.hn].filter(Boolean).join(' ')}`);
    }
    if (jPhrase) parts.push(jPhrase);
    if (parts.length === 1) {
      const p = nearest(poi, post.x, post.y, 250);
      if (p) parts.push(`ca. ${roundDist(p.d)} m ${dirFrom(p.o.x, p.o.y, post.x, post.y)} von ${p.o.name}`);
    }
    const kinds = []; post.roads.forEach((r) => { const k = roadKind(r); if (!kinds.includes(k)) kinds.push(k); });
    const extra = post.roads.length > 1 ? `, sperrt ${post.roads.length} Wege` : '';
    let shift = '';
    if (Math.abs(post.offset) >= 3) shift = `${Math.round(Math.abs(post.offset))} m ${post.offset < 0 ? 'innerhalb' : 'außerhalb'} der Kreislinie`;
    return { text: parts.join(', '), kinds: kinds.join(', ') + extra, shift };
  };
}
