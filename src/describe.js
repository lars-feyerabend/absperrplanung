// Ortsbeschreibung für Posten: Straße, Hausnummer, Bezug zur nächsten Kreuzung.
import { baseKind, roadKind } from './plan.js';

const DIRS = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];
function dirFrom(fx, fy, tx, ty) {
  const ang = Math.atan2(tx - fx, -(ty - fy)); // 0 = Norden, y wächst nach Süden
  return DIRS[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
}
function roundDist(d) { return d < 100 ? Math.max(5, Math.round(d / 5) * 5) : Math.round(d / 10) * 10; }
function joinNames(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1]; }
const nameOf = (r) => r.name || r.ref || '';

const PARENT_MAX = 400; // so weit folgt die Suche einem unbenannten Weg bis zur nächsten benannten Straße

export function makeDescriber(data, net) {
  // Als Bezugspunkt taugt nur eine Kreuzung, an der mindestens zwei benannte Straßen zusammentreffen.
  // Ein Knoten, an dem nur unbenannte Wege auf eine Straße treffen, beschreibt für Ortsfremde nichts.
  const junctions = [];
  for (let i = 0; i < net.vx.length; i++) {
    if (net.deg[i] >= 3 && net.names[i].size >= 2) junctions.push({ x: net.vx[i], y: net.vy[i], names: [...net.names[i]], deg: net.deg[i] });
  }
  const addr = data.addr, poi = data.poi;

  function nearest(list, x, y, max, filter) {
    let best = null, bd = max;
    for (const o of list) { if (filter && !filter(o)) continue; const dd = Math.hypot(o.x - x, o.y - y); if (dd < bd) { bd = dd; best = o; } }
    return best ? { o: best, d: bd } : null;
  }
  const kindOf = (j) => (j.deg >= 4 ? 'Kreuzung' : 'Einmündung');

  // Folgt unbenannten Wegen vom Posten aus bis zum ersten Knoten an einer benannten Straße
  // (kürzester Weg entlang des Netzes). Liefert Name, Lage der Abzweigung und Weglänge.
  function parentStreet(member, px, py) {
    const dist = new Map(), done = new Set();
    const start = (v, d0) => { if (v !== undefined && d0 < (dist.get(v) ?? Infinity)) dist.set(v, d0); };
    if (member.v !== undefined) start(member.v, 0);
    else if (member.seg !== undefined) {
      const a = net.sa[member.seg], b = net.sb[member.seg];
      start(a, Math.hypot(net.vx[a] - px, net.vy[a] - py)); start(b, Math.hypot(net.vx[b] - px, net.vy[b] - py));
    }
    while (dist.size > done.size) {
      let v = -1, dv = Infinity;
      for (const [k, d] of dist) if (!done.has(k) && d < dv) { dv = d; v = k; }
      if (v < 0 || dv > PARENT_MAX) break;
      done.add(v);
      if (net.names[v].size) return { names: [...net.names[v]], x: net.vx[v], y: net.vy[v], dist: dv };
      for (const k of net.adj[v]) {
        if (nameOf(net.roads[net.sr[k]])) continue;
        const w = net.sa[k] === v ? net.sb[k] : net.sa[k];
        if (!done.has(w)) start(w, dv + net.len[k]);
      }
    }
    return null;
  }

  function houseNumber(street, pts, max) {
    for (const [x, y] of pts) { const a = nearest(addr, x, y, max, (o) => o.street === street); if (a) return a.o.hn; }
    return '';
  }

  return function describe(post) {
    const road = post.lead;
    const lead = post.members.find((m) => m.road === road) || post.members[0];
    const rname = nameOf(road);
    const parts = [];
    let own = rname; // Straße, auf die sich der Posten bezieht; sie erscheint nie als Querstraße

    if (rname) {
      parts.push(rname);
    } else {
      const par = parentStreet(lead, post.x, post.y);
      if (par) {
        own = par.names[0];
        parts.push(`${baseKind(road)} von ${own}`);
        // Liegt die Abzweigung direkt an einer Kreuzung, ist das der beste Bezug; sonst die Hausnummer.
        const others = par.names.slice(1);
        const nj = others.length ? null : nearest(junctions, par.x, par.y, 15, (k) => k.names.includes(own));
        const jn = others.length ? { names: others, kind: 'Einmündung' } : nj && { names: nj.o.names.filter((x) => x !== own), kind: kindOf(nj.o) };
        const far = par.dist >= 20, nearPost = jn ? '' : houseNumber(own, [[post.x, post.y]], 40);
        const atJ = jn && jn.names.length ? `an der ${jn.kind} ${joinNames(jn.names)}` : !nearPost && houseNumber(own, [[par.x, par.y]], 40) ? `in Höhe Hausnummer ${houseNumber(own, [[par.x, par.y]], 40)}` : '';
        // Hausnummer am Posten beschreibt den Posten; Bezüge an der Abzweigung stehen hinter der Entfernung.
        if (nearPost) parts.push(`in Höhe Hausnummer ${nearPost}`);
        if (far) parts.push(`ca. ${roundDist(par.dist)} m nach der Abzweigung${atJ ? ' ' + atJ : ''}`);
        else if (atJ) parts.push(atJ);
      } else {
        parts.push(baseKind(road) || 'Weg');
        own = '';
      }
    }

    if (rname || parts.length === 1) {
      // Steht der Posten auf einer Kreuzung, beschreibt sie ihn; sonst zuerst eine Kreuzung an der eigenen
      // Straße, dann irgendeine in der Nähe
      const pj = post.junction;
      let j = pj && pj.names.some((n) => n !== own) && (pj.names.length >= 2 || !own)
        ? { o: { x: post.x, y: post.y, names: pj.names, deg: pj.names.length >= 3 ? 4 : pj.deg }, d: 0 } : null;
      if (!j && own) j = nearest(junctions, post.x, post.y, 400, (k) => k.names.includes(own));
      if (!j) j = nearest(junctions, post.x, post.y, 300, (k) => k.names.some((n) => n !== own));
      let jPhrase = '';
      if (j) {
        const others = j.o.names.filter((n) => n !== own);
        const kind = kindOf(j.o);
        if (j.d <= 15) jPhrase = (own === rname && rname ? '' : 'an der ') + `${kind} ${joinNames(others)}`;
        else jPhrase = `ca. ${roundDist(j.d)} m ${dirFrom(j.o.x, j.o.y, post.x, post.y)} der ${kind} ${joinNames(own && j.o.names.includes(own) ? others : j.o.names)}`;
      }
      // Hausnummer nur, wenn die Kreuzung nicht direkt am Posten liegt, und keine Straße doppelt nennen
      if (!j || j.d > 15) {
        const a = nearest(addr, post.x, post.y, 40, (o) => !own || o.street === own) || nearest(addr, post.x, post.y, 30);
        if (a) {
          if (a.o.street === own || !a.o.street) parts.push(`in Höhe Hausnummer ${a.o.hn}`);
          else { parts.push(`in Höhe ${a.o.street} ${a.o.hn}`); if (j && j.o.names.includes(a.o.street) && j.o.names.length <= 2) jPhrase = ''; }
        }
      }
      if (jPhrase) parts.push(jPhrase);
      if (parts.length === 1) {
        const p = nearest(poi, post.x, post.y, 250);
        if (p) parts.push(`ca. ${roundDist(p.d)} m ${dirFrom(p.o.x, p.o.y, post.x, post.y)} von ${p.o.name}`);
      }
    }

    const kinds = []; post.roads.forEach((r) => { const k = roadKind(r); if (!kinds.includes(k)) kinds.push(k); });
    const extra = post.roads.length > 1 ? `, sperrt ${post.roads.length} Wege` : '';
    let shift = '';
    if (Math.abs(post.offset) >= 3) shift = `${Math.round(Math.abs(post.offset))} m ${post.offset < 0 ? 'innerhalb' : 'außerhalb'} der Kreislinie`;
    return { text: parts.join(', '), kinds: kinds.join(', ') + extra, shift };
  };
}
