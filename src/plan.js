// Netzwerk, Minimalschnitt und Postenbildung.
import { PLAN_LIMITS } from './planung.js';
export const CATS = [
  { id: 'main', name: 'Hauptstraßen', hw: ['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link'], per: 2, on: true, prio: 1 },
  { id: 'ramp', name: 'Autobahnauffahrten', hw: ['motorway_link'], per: 2, on: true, prio: 2 },
  { id: 'minor', name: 'Wohn- und Nebenstraßen', hw: ['residential', 'unclassified', 'living_street', 'road', 'pedestrian'], per: 2, on: true, prio: 3 },
  { id: 'service', name: 'Zufahrten und Parkplätze', hw: ['service'], per: 2, on: true, prio: 4 },
  { id: 'track', name: 'Feld- und Waldwege', hw: ['track'], per: 2, on: true, prio: 5 },
  { id: 'foot', name: 'Fuß- und Radwege', hw: ['footway', 'path', 'cycleway', 'steps', 'bridleway', 'corridor'], per: 2, on: true, prio: 6 },
  { id: 'mw', name: 'Autobahn', hw: ['motorway'], per: 4, on: false, prio: 7 },
];
export const CAT_BY_HW = {}; CATS.forEach((c) => c.hw.forEach((h) => { CAT_BY_HW[h] = c; }));
export const CAT = {}; CATS.forEach((c) => { CAT[c.id] = c; });

export const HW_LABEL = { trunk: 'Kraftfahrstraße', trunk_link: 'Kraftfahrstraße', primary: 'Hauptstraße', primary_link: 'Hauptstraße', secondary: 'Hauptstraße', secondary_link: 'Hauptstraße', tertiary: 'Verbindungsstraße', tertiary_link: 'Verbindungsstraße',
  motorway_link: 'Autobahnauffahrt', motorway: 'Autobahn', residential: 'Wohnstraße', unclassified: 'Nebenstraße', living_street: 'Verkehrsberuhigter Bereich', road: 'Straße', pedestrian: 'Fußgängerzone',
  service: 'Zufahrt', track: 'Feld-/Waldweg', footway: 'Fußweg', path: 'Pfad', cycleway: 'Radweg', steps: 'Treppe', bridleway: 'Reitweg', corridor: 'Durchgang' };
export const SERVICE_LABEL = { driveway: 'Grundstückszufahrt', parking_aisle: 'Parkplatzgasse', alley: 'Gasse' };
export function baseKind(r) { return (r.hw === 'service' && SERVICE_LABEL[r.service]) || HW_LABEL[r.hw] || r.hw; }
export function roadKind(r) {
  let l = baseKind(r);
  if (r.bridge) l += ' (Brücke)'; if (r.tunnel) l += ' (Tunnel)';
  return l;
}

function segDist(ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l ? -(ax * dx + ay * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// Knoten, die entlang der Wege höchstens JUNCTION_SPAN auseinander liegen, bilden einen Kreuzungsbereich,
// solange keine zwei seiner Knoten mehr als JUNCTION_EXTENT Luftlinie trennen. Ein Posten dort sperrt alle
// Wege, die den Bereich verlassen (ADR-0004).
export const JUNCTION_SPAN = 20, JUNCTION_EXTENT = 25;
// Ausbuchtungen jenseits des Verschiebebereichs, die höchstens so tief reichen und keinen eigenen Weg nach
// draußen haben (etwa eine Zufahrtsschleife), zählen nicht als außen (ADR-0004).
export const POCKET_MAX = 50;

// Topologie aus den OSM-Wegen. Mittelpunkt liegt bei (0,0).
export function buildNetwork(data) {
  const vIndex = new Map(), vx = [], vy = [], nb = [], names = [], keys = [];
  const sa = [], sb = [], sr = [];
  data.roads.forEach((r, ri) => {
    r.cat = CAT_BY_HW[r.hw] || CAT.service;
    if (r.area) return;
    let prev = -1;
    for (let i = 0; i < r.nodes.length; i++) {
      let id = vIndex.get(r.nodes[i]);
      if (id === undefined) { id = vx.length; vIndex.set(r.nodes[i], id); keys.push(r.nodes[i]); vx.push(r.p[i * 2]); vy.push(r.p[i * 2 + 1]); nb.push(new Set()); names.push(new Set()); }
      if (r.name) names[id].add(r.name); else if (r.ref) names[id].add(r.ref);
      if (prev >= 0 && prev !== id) { sa.push(prev); sb.push(id); sr.push(ri); nb[prev].add(id); nb[id].add(prev); }
      prev = id;
    }
  });
  const n = vx.length, m = sa.length;
  const d = new Float64Array(n), deg = new Uint8Array(n);
  for (let i = 0; i < n; i++) { d[i] = Math.hypot(vx[i], vy[i]); deg[i] = Math.min(255, nb[i].size); }
  const dmin = new Float64Array(m), dmax = new Float64Array(m), len = new Float64Array(m);
  const adj = Array.from({ length: n }, () => []); // Abschnitte je Knoten
  for (let k = 0; k < m; k++) {
    const a = sa[k], b = sb[k];
    dmin[k] = segDist(vx[a], vy[a], vx[b], vy[b]); dmax[k] = Math.max(d[a], d[b]); len[k] = Math.hypot(vx[b] - vx[a], vy[b] - vy[a]);
    adj[a].push(k); adj[b].push(k);
  }
  // keys: OSM-Koordinate je Knoten („lat,lon“ auf sieben Stellen); über sie findet eine gespeicherte Planung
  // ihre gesperrten Wege wieder, auch nach neuem Laden (Indizes ändern sich dabei).
  const net = { vx, vy, d, deg, names, sa, sb, sr, dmin, dmax, len, adj, roads: data.roads, keys, vIndex };
  Object.assign(net, junctionAreas(net));
  return net;
}

// Fasst Kreuzungsknoten zu Kreuzungsbereichen zusammen. Liefert area (Bereich je Knoten, -1 = keiner)
// und areas ({ members, x, y, v }); jeder Knoten mit drei oder mehr Nachbarn hat einen Bereich.
function junctionAreas(net) {
  const { vx, vy, deg, sa, sb, len, adj } = net, n = vx.length;
  const pairs = [];
  for (let a = 0; a < n; a++) {
    if (deg[a] < 3) continue;
    const dist = new Map([[a, 0]]), prev = new Map(), done = new Set();
    for (;;) {
      let v = -1, dv = Infinity;
      for (const [k, dk] of dist) if (!done.has(k) && dk < dv) { dv = dk; v = k; }
      if (v < 0) break;
      done.add(v);
      if (v > a && deg[v] >= 3) { const path = []; for (let u = v; u !== a; u = prev.get(u)) path.push(u); pairs.push({ a, path, d: dv }); }
      for (const k of adj[v]) {
        const w = sa[k] === v ? sb[k] : sa[k], nd = dv + len[k];
        if (nd <= JUNCTION_SPAN && nd < (dist.get(w) ?? Infinity)) { dist.set(w, nd); prev.set(w, v); }
      }
    }
  }
  pairs.sort((p, q) => p.d - q.d);
  const parent = new Int32Array(n); for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const members = new Map(); // Wurzel -> Knoten
  const mem = (r) => members.get(r) || [r];
  for (const p of pairs) {
    const roots = [...new Set([p.a, ...p.path].map(find))];
    if (roots.length < 2) continue;
    const all = roots.flatMap(mem);
    let ok = true;
    for (let i = 0; ok && i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      if (Math.hypot(vx[all[i]] - vx[all[j]], vy[all[i]] - vy[all[j]]) > JUNCTION_EXTENT) { ok = false; break; }
    }
    if (!ok) continue;
    for (const r of roots.slice(1)) { parent[r] = roots[0]; members.delete(r); }
    members.set(roots[0], all);
  }
  const area = new Int32Array(n).fill(-1), areas = [], byRoot = new Map();
  for (let v = 0; v < n; v++) {
    const r = find(v);
    if (deg[v] < 3 && !members.has(r)) continue;
    let id = byRoot.get(r);
    if (id === undefined) {
      // Der Posten steht auf dem Hauptknoten: meiste Straßennamen, dann meiste Abzweige, dann nahe der Mitte
      const ms = mem(r), js = ms.filter((u) => deg[u] >= 3);
      let cx = 0, cy = 0; js.forEach((u) => { cx += vx[u]; cy += vy[u]; }); cx /= js.length; cy /= js.length;
      const score = (u) => net.names[u].size * 1000 + deg[u] * 50 - Math.hypot(vx[u] - cx, vy[u] - cy);
      let rep = js[0]; for (const u of js) if (score(u) > score(rep)) rep = u;
      const names = [...new Set(ms.flatMap((u) => [...net.names[u]]))];
      id = areas.length; byRoot.set(r, id);
      areas.push({ members: ms, v: rep, x: vx[rep], y: vy[rep], names, deg: Math.max(...js.map((u) => deg[u])) });
    }
    area[v] = id;
  }
  return { area, areas };
}

// ---------- Max-Flow (Dinic) ----------
// arcs: { u, v, cap, rcap } gerichtet mit Gegenrichtung rcap (rcap = cap heißt ungerichtet).
function maxflowCut(n, arcs, s, t) {
  const head = new Int32Array(n).fill(-1), to = [], cap = [], nxt = [];
  const arc = (u, v, c) => { to.push(v); cap.push(c); nxt.push(head[u]); head[u] = to.length - 1; };
  for (const e of arcs) { arc(e.u, e.v, e.cap); arc(e.v, e.u, e.rcap); }
  const level = new Int32Array(n), it = new Int32Array(n);
  const bfs = () => {
    level.fill(-1); level[s] = 0; const q = [s];
    for (let qi = 0; qi < q.length; qi++) { const u = q[qi]; for (let a = head[u]; a >= 0; a = nxt[a]) if (cap[a] > 0 && level[to[a]] < 0) { level[to[a]] = level[u] + 1; q.push(to[a]); } }
    return level[t] >= 0;
  };
  const dfs = (u, f) => {
    if (u === t) return f;
    for (; it[u] >= 0; it[u] = nxt[it[u]]) {
      const a = it[u], v = to[a];
      if (cap[a] > 0 && level[v] === level[u] + 1) {
        const r = dfs(v, Math.min(f, cap[a]));
        if (r > 0) { cap[a] -= r; cap[a ^ 1] += r; return r; }
      }
    }
    return 0;
  };
  let flow = 0;
  while (bfs()) { for (let i = 0; i < n; i++) it[i] = head[i]; let f; while ((f = dfs(s, Infinity)) > 0) flow += f; }
  // Restgraph-Erreichbarkeit = Innenseite
  const reach = new Uint8Array(n); reach[s] = 1; const q = [s];
  for (let qi = 0; qi < q.length; qi++) { const u = q[qi]; for (let a = head[u]; a >= 0; a = nxt[a]) if (cap[a] > 0 && !reach[to[a]]) { reach[to[a]] = 1; q.push(to[a]); } }
  return { flow, reach };
}

function circleTs(ax, ay, bx, by, r) {
  const dx = bx - ax, dy = by - ay, a = dx * dx + dy * dy, b = 2 * (ax * dx + ay * dy), c = ax * ax + ay * ay - r * r;
  const disc = b * b - 4 * a * c; if (a === 0 || disc <= 0) return [];
  const sq = Math.sqrt(disc); return [(-b - sq) / (2 * a), (-b + sq) / (2 * a)].filter((t) => t > 1e-9 && t < 1 - 1e-9);
}

// Zusammenhangskomponenten der Knoten jenseits von hi. Eine Komponente zählt als außen, wenn sie weiter als
// POCKET_MAX über hi hinausreicht; sonst ist sie eine Ausbuchtung ohne eigenen Ausgang.
function outerParts(net, hi, usable) {
  const { d, adj, sa, sb } = net, n = d.length;
  const comp = new Int32Array(n).fill(-1), isOut = [];
  for (let s = 0; s < n; s++) {
    if (d[s] <= hi || comp[s] >= 0) continue;
    const c = isOut.length; let far = false; comp[s] = c; const st = [s];
    while (st.length) {
      const v = st.pop(); if (d[v] > hi + POCKET_MAX) far = true;
      for (const k of adj[v]) { if (!usable(k)) continue; const w = sa[k] === v ? sb[k] : sa[k]; if (d[w] > hi && comp[w] < 0) { comp[w] = c; st.push(w); } }
    }
    isOut.push(far);
  }
  return { comp, isOut };
}

/**
 * Bestimmt die Absperrposten für Radius R.
 * opts: { tol, merge, minPer, bt }
 * Knoten innerhalb von R−tol gelten als innen, außerhalb von R+tol als außen; dazwischen
 * entscheidet ein Minimalschnitt, wo die Absperrlinie verläuft (Kosten = Kräfte je Posten).
 * Kreuzungsbereiche im Ring sind aufgeteilt in Eingang und Ausgang, verbunden durch die Kosten eines
 * Postens dort: So kostet ein Posten, der alle Abzweige einer Kreuzung sperrt, nur einmal (ADR-0004).
 */
export function plan(net, R, opts) {
  if (R <= 0) return { posts: [], cuts: 0 };
  const T = Math.max(0, opts.tol), lo = Math.max(0, R - T), hi = R + T;
  const { sa, sb, sr, vx, vy, d, dmin, dmax, roads, area, areas } = net;
  const usable = (k) => { const road = roads[sr[k]]; return road.cat.on && !(opts.bt && (road.bridge || road.tunnel)); };
  const outer = outerParts(net, hi, usable);
  const eps = (dist) => (T > 0 ? Math.round(300 * Math.min(1, Math.abs(dist - R) / T)) : 0);

  // Einheiten: innen (S), außen (T), Ausbuchtung, Kreuzungsbereich (geteilt) oder einfacher Knoten.
  let nid = 2; const S = 0, Tn = 1;
  const SU = { in: S, out: S }, TU = { in: Tn, out: Tn };
  const units = new Map(), splits = [];
  const areaInRing = new Map();
  const ringArea = (a) => {
    let r = areaInRing.get(a);
    if (r === undefined) { r = areas[a].members.every((u) => d[u] >= lo && d[u] <= hi); areaInRing.set(a, r); }
    return r;
  };
  const unit = (v) => {
    const dv = d[v];
    if (dv < lo) return SU;
    if (dv > hi) {
      const c = outer.comp[v];
      if (outer.isOut[c]) return TU;
      const key = 'p' + c; let u = units.get(key);
      if (!u) { u = { in: nid, out: nid }; nid++; units.set(key, u); }
      return u;
    }
    const a = area[v], key = a >= 0 && ringArea(a) ? 'a' + a : 'v' + v;
    let u = units.get(key);
    if (!u) {
      const isArea = key[0] === 'a', split = isArea || net.deg[v] >= 3;
      const rep = isArea ? areas[a].v : v;
      u = { key, v: rep, x: vx[rep], y: vy[rep], d: d[rep], split, maxPer: 0, in: nid, out: split ? nid + 1 : nid, area: isArea ? a : -1 };
      nid += split ? 2 : 1; units.set(key, u); if (split) splits.push(u);
    }
    return u;
  };
  const synth = (x, y) => { const u = { in: nid, out: nid, x, y, d: Math.hypot(x, y), synth: true }; nid++; return u; };

  const radii = [...new Set([lo, R, hi])].filter((r) => r > 0);
  const arcs = [], pieces = [];
  for (let k = 0; k < sa.length; k++) {
    if (dmin[k] > hi || dmax[k] < lo || !usable(k)) continue;
    const road = roads[sr[k]];
    const a = sa[k], b = sb[k], ax = vx[a], ay = vy[a], bx = vx[b], by = vy[b];
    let ts = [0, 1]; for (const r of radii) ts.push(...circleTs(ax, ay, bx, by, r));
    ts = [...new Set(ts)].sort((p, q) => p - q);
    const per = Math.max(opts.minPer, road.cat.per);
    let P = unit(a), px = ax, py = ay;
    for (let i = 1; i < ts.length; i++) {
      const t = ts[i], qx = ax + t * (bx - ax), qy = ay + t * (by - ay);
      const Q = i === ts.length - 1 ? unit(b) : synth(qx, qy);
      if (P.in !== Q.in) {
        const dm = Math.hypot((px + qx) / 2, (py + qy) / 2), cap = per * 1000 + eps(dm);
        const pc = { P, Q, road, per, seg: k, ax: px, ay: py, bx: qx, by: qy };
        pieces.push(pc);
        arcs.push({ u: P.out, v: Q.in, cap, rcap: 0, pc }, { u: Q.out, v: P.in, cap, rcap: 0, pc });
        if (P.split) P.maxPer = Math.max(P.maxPer, per);
        if (Q.split) Q.maxPer = Math.max(Q.maxPer, per);
      }
      P = Q; px = qx; py = qy;
    }
  }
  for (const u of splits) if (u.maxPer) arcs.push({ u: u.in, v: u.out, cap: Math.max(opts.minPer, u.maxPer) * 1000 + eps(u.d), rcap: 0, node: u });
  const { reach } = maxflowCut(nid, arcs, S, Tn);

  // Postenpositionen: je gesperrtem Weg ein Punkt; Punkte an derselben Kreuzung tragen ihren Bereich.
  const pts = [];
  for (const e of arcs) {
    if (!reach[e.u] || reach[e.v]) continue;
    if (e.node) {
      const u = e.node; // ganze Kreuzung gesperrt: alle Wege nach außen
      for (const pc of pieces) {
        const other = pc.P === u ? pc.Q : pc.Q === u ? pc.P : null;
        if (other && !reach[other.in]) pts.push({ x: u.x, y: u.y, road: pc.road, per: Math.max(opts.minPer, u.maxPer), seg: pc.seg, v: u.v, unit: u.key, node: u.area >= 0 ? areas[u.area].members : [u.v] });
      }
      continue;
    }
    const { P, Q } = e.pc, near = e.u === P.out ? P : Q, far = near === P ? Q : P;
    let x, y, v, key;
    const jn = [near, far].find((w) => w.split);
    if (jn) { x = jn.x; y = jn.y; v = jn.v; key = jn.key; }
    else {
      const pick = Math.abs(Math.hypot(e.pc.ax, e.pc.ay) - R) <= Math.abs(Math.hypot(e.pc.bx, e.pc.by) - R) ? 'a' : 'b';
      x = e.pc[pick + 'x']; y = e.pc[pick + 'y'];
      const end = pick === 'a' ? e.pc.P : e.pc.Q; v = end.synth ? undefined : end.v;
    }
    pts.push({ x, y, road: e.pc.road, per: e.pc.per, seg: e.pc.seg, v, unit: key });
  }
  const posts = cluster(pts, Math.max(0.5, opts.merge), opts.minPer, R, units);
  // Posten an einem Kreuzungsbereich kennen dessen Straßennamen (für die Ortsbeschreibung)
  for (const p of posts) {
    const u = p.members.find((m) => m.unit); const un = u && units.get(u.unit);
    if (un && un.area >= 0) p.junction = { names: areas[un.area].names, deg: areas[un.area].deg, size: areas[un.area].members.length };
    else if (un) p.junction = { names: [...net.names[un.v]], deg: net.deg[un.v], size: 1 };
  }
  posts.forEach((p) => { p.ang = Math.atan2(p.x, -p.y); if (p.ang < 0) p.ang += 2 * Math.PI; });
  posts.sort((a, b) => a.ang - b.ang);
  posts.forEach((p, i) => { p.n = i + 1; });
  return { posts, cuts: pts.length };
}

// Fasst Punkte zu Posten zusammen: gleiche Kreuzung oder Abstand bis dist.
function cluster(pts, dist, minPer, R, units) {
  const n = pts.length, parent = pts.map((_, i) => i);
  const f = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const d2 = dist * dist, byUnit = new Map();
  for (let i = 0; i < n; i++) {
    const k = pts[i].unit;
    if (k) { if (byUnit.has(k)) parent[f(i)] = f(byUnit.get(k)); else byUnit.set(k, i); }
    for (let j = i + 1; j < n; j++) { const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y; if (dx * dx + dy * dy <= d2) parent[f(i)] = f(j); }
  }
  const groups = {}; pts.forEach((p, i) => { (groups[f(i)] = groups[f(i)] || []).push(p); });
  return Object.values(groups).map((g) => {
    let x = 0, y = 0, best = g[0], per = minPer || 0;
    for (const p of g) { x += p.x; y += p.y; if (p.road.cat.prio < best.road.cat.prio) best = p; per = Math.max(per, p.per); }
    x /= g.length; y /= g.length;
    const u = g.find((p) => p.unit); // an einer Kreuzung steht der Posten auf der Kreuzung
    if (u) { const un = units.get(u.unit); x = un.x; y = un.y; }
    const names = []; for (const p of g) { const nm = p.road.name || p.road.ref; if (nm && !names.includes(nm)) names.push(nm); }
    const roadsU = []; for (const p of g) if (!roadsU.includes(p.road)) roadsU.push(p.road);
    return { x, y, members: g, roads: roadsU, cat: best.road.cat, lead: best.road, per, names, offset: Math.hypot(x, y) - R };
  });
}

export function total(posts) { return posts.reduce((s, p) => s + p.per, 0); }

// ---------- Planung von Hand (ADR-0007) ----------

// Baut aus Mitgliedern (je gesperrtem Weg ein Eintrag) einen Posten in derselben Form, die plan() liefert,
// damit Ortsbeschreibung, Zeichnen und Druck ihn ohne Sonderfall verarbeiten.
function makePost(members, x, y, minPer, R, junction) {
  let best = members[0], per = minPer || 0;
  for (const m of members) { if (m.road.cat.prio < best.road.cat.prio) best = m; per = Math.max(per, m.per); }
  const names = []; for (const m of members) { const nm = m.road.name || m.road.ref; if (nm && !names.includes(nm)) names.push(nm); }
  const roadsU = []; for (const m of members) if (!roadsU.includes(m.road)) roadsU.push(m.road);
  const p = { x, y, members, roads: roadsU, cat: best.road.cat, lead: best.road, per, names, offset: Math.hypot(x, y) - R };
  if (junction) p.junction = junction;
  return p;
}
// Alle Wege, die einen Kreuzungsbereich verlassen, als Mitglieder eines Postens, der die ganze Kreuzung sperrt
function junctionMembers(net, ids, minPer, x, y) {
  const set = new Set(ids), members = [];
  for (const u of ids) for (const k of net.adj[u]) {
    const w = net.sa[k] === u ? net.sb[k] : net.sa[k];
    if (set.has(w)) continue;
    const road = net.roads[net.sr[k]];
    members.push({ x, y, road, per: Math.max(minPer || 0, road.cat.per), seg: k, v: u, node: ids });
  }
  return members;
}
function nearestOnSeg(net, k, x, y) {
  const a = net.sa[k], b = net.sb[k], ax = net.vx[a], ay = net.vy[a], dx = net.vx[b] - ax, dy = net.vy[b] - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  const px = ax + t * dx, py = ay + t * dy;
  return { px, py, d: Math.hypot(px - x, py - y) };
}
function nodesNearPost(net, ids, x, y) {
  return ids.every((v) => v !== undefined && Math.hypot(net.vx[v] - x, net.vy[v] - y) <= PLAN_LIMITS.referenceDistance);
}

/**
 * Posten an einer Stelle (Meter um den Mittelpunkt). Näher als 12 m an einem Kreuzungsbereich sperrt er die
 * ganze Kreuzung, näher als max an einem Weg diesen Weg; sonst ist er frei und sperrt nichts.
 */
export function postAt(net, x, y, { max = 15, minPer = 0, R = 0 } = {}) {
  let ja = -1, jd = Math.min(12, max);
  net.areas.forEach((ar, i) => { const dd = Math.hypot(ar.x - x, ar.y - y); if (dd <= jd) { jd = dd; ja = i; } });
  if (ja >= 0) {
    const ar = net.areas[ja], members = junctionMembers(net, ar.members, minPer, ar.x, ar.y);
    if (members.length) return makePost(members, ar.x, ar.y, minPer, R, { names: ar.names, deg: ar.deg, size: ar.members.length });
  }
  let bk = -1, bd = max, bp = null;
  for (let k = 0; k < net.sa.length; k++) { const q = nearestOnSeg(net, k, x, y); if (q.d <= bd) { bd = q.d; bk = k; bp = q; } }
  if (bk >= 0) {
    const road = net.roads[net.sr[bk]];
    return makePost([{ x: bp.px, y: bp.py, road, per: Math.max(minPer, road.cat.per), seg: bk }], bp.px, bp.py, minPer, R);
  }
  return { x, y, members: [], roads: [], cat: null, lead: null, per: Math.max(1, minPer || 0), names: [], offset: Math.hypot(x, y) - R, free: true };
}

/** Nummeriert Posten im Uhrzeigersinn ab Norden, wie plan() es tut. */
export function numberPosts(posts) {
  posts.forEach((p) => { p.ang = Math.atan2(p.x, -p.y); if (p.ang < 0) p.ang += 2 * Math.PI; });
  posts.sort((a, b) => a.ang - b.ang);
  posts.forEach((p, i) => { p.n = i + 1; });
  return posts;
}

/** Gesperrte Wegabschnitte und Knoten aller Posten; freie Posten sperren nichts. */
export function blockedBy(posts) {
  const segs = new Set(), nodes = new Set();
  for (const p of posts) for (const m of p.members || []) { if (m.node) m.node.forEach((v) => nodes.add(v)); else if (m.seg !== undefined) segs.add(m.seg); }
  return { segs, nodes };
}

// Wege lädt src/region.js bis 1 700 m um den Mittelpunkt; jenseits davon lässt sich nichts mehr prüfen.
export const DATA_LIMIT = 1690;
// Als draußen gilt der äußerste Streifen der geladenen Daten; dazwischen muss Platz für die Linie bleiben.
const FAR_MARGIN = 100, LINE_MARGIN = 150;

// Gegenprobe ohne Posten: Auch bei getrennten Teilnetzen muss mindestens ein nutzbarer Weg
// einen inneren Knoten mit dem äußeren Rand verbinden, bevor wir eine gesperrte Linie melden.
function hasRoute(net, inner, outer, usable) {
  const seen = new Uint8Array(net.d.length), queue = [];
  for (let v = 0; v < net.d.length; v++) if (net.d[v] < inner) { seen[v] = 1; queue.push(v); }
  for (let i = 0; i < queue.length; i++) {
    const v = queue[i];
    for (const k of net.adj[v]) {
      if (!usable(k)) continue;
      const w = net.sa[k] === v ? net.sb[k] : net.sa[k];
      if (seen[w]) continue;
      if (net.d[w] > outer) return true;
      seen[w] = 1; queue.push(w);
    }
  }
  return false;
}

/**
 * Lücken-Prüfung (ADR-0007): Führt ein Weg ungesperrt von innen nach außen?
 * Innen sind die Knoten innerhalb von R − tol, bei einer Linie von Hand weiter innen ab 20 m vor dem nächsten
 * Posten. Draußen ist der Rand der geladenen Daten (DATA_LIMIT − 100 m). Wer von innen ungesperrt dorthin
 * kommt, ist durch einen offenen Zugang draußen. Liegt die Linie zu nah an diesem Rand, ist das Ergebnis
 * „nicht prüfbar“.
 * Liefert { open, entrances: [{ x, y, seg, road }], inside: Set(Abschnitte), leak: Set(Abschnitte), unchecked }.
 */
export function seal(net, posts, R, tol, opts = {}) {
  const bt = !!opts.bt, limit = opts.limit ?? DATA_LIMIT;
  const { d, adj, sa, sb, sr, roads, vx, vy } = net, n = d.length;
  const { segs, nodes } = blockedBy(posts);
  // Innen ist alles innerhalb von R − tol, wie bei der Berechnung. Liegt eine Linie von Hand deutlich weiter
  // innen, beginnt innen 20 m vor dem nächsten Posten. Irrt diese Grenze, meldet die Prüfung eher eine Lücke
  // zu viel als eine zu wenig; für berechnete Planungen ist sie genau die der Berechnung.
  const ds = posts.filter((p) => p.members && p.members.length).map((p) => Math.hypot(p.x, p.y));
  const mn = ds.length ? Math.min(...ds) : Infinity, mx = ds.length ? Math.max(...ds) : -Infinity;
  let inner = Math.max(0, R - tol);
  if (mn < inner - 5) inner = Math.max(30, mn - 20);
  // Draußen ist, wer den Rand der geladenen Daten erreicht: Von dort geht es in die Welt. Eine Sackgasse
  // jenseits der Linie, gleich wie tief, ist kein Zugang, weil von außen niemand durch sie hereinkommt.
  const far = limit - FAR_MARGIN, line = Math.max(R + tol, Number.isFinite(mx) ? mx : 0), outer = far;
  const usable = (k) => { const r = roads[sr[k]]; return r.cat.on && !(bt && (r.bridge || r.tunnel)); };
  const parent = new Int32Array(n).fill(-2), via = new Int32Array(n).fill(-1);
  const q = [], inside = new Set(), escapes = [];
  for (let v = 0; v < n; v++) if (d[v] < inner && !nodes.has(v)) { parent[v] = -1; q.push(v); }
  for (let qi = 0; qi < q.length; qi++) {
    const v = q[qi];
    if (d[v] > outer) { escapes.push(v); continue; }
    for (const k of adj[v]) {
      if (!usable(k) || segs.has(k)) continue;
      const w = sa[k] === v ? sb[k] : sa[k];
      if (nodes.has(w)) continue;
      inside.add(k);
      if (parent[w] === -2) { parent[w] = v; via[w] = k; q.push(w); }
    }
  }
  // Je Fluchtweg die Stelle, an der er den Radius kreuzt: dort liegt der offene Zugang.
  const cross = Math.min(Math.max(R, inner), line), entrances = [], leak = new Set(), seen = new Set();
  for (const e of escapes) {
    const path = []; for (let v = e; parent[v] >= 0; v = parent[v]) path.push(via[v]);
    path.reverse(); path.forEach((k) => leak.add(k));
    const k = path.find((s) => Math.max(d[sa[s]], d[sb[s]]) >= cross) ?? path[path.length - 1];
    if (k === undefined || seen.has(k)) continue;
    seen.add(k);
    const a = sa[k], b = sb[k], near = d[a] < d[b] ? a : b, far = near === a ? b : a;
    const t = d[far] === d[near] ? 0 : Math.max(0, Math.min(1, (cross - d[near]) / (d[far] - d[near])));
    const x = vx[near] + t * (vx[far] - vx[near]), y = vy[near] + t * (vy[far] - vy[near]);
    if (entrances.some((o) => Math.hypot(o.x - x, o.y - y) < 30)) continue;
    entrances.push({ x, y, seg: k, road: roads[sr[k]] });
  }
  let reason = '';
  const mismatch = posts.some((p) => p.lost || p.members?.some((m) => m.node
    ? !nodesNearPost(net, m.node, p.x, p.y)
    : nearestOnSeg(net, m.seg, p.x, p.y).d > PLAN_LIMITS.referenceDistance));
  if (mismatch) reason = 'Mindestens eine Wegzuordnung passt nicht zum Posten. Bitte den Posten prüfen und neu setzen.';
  else if (line > far - LINE_MARGIN) reason = 'Die Linie liegt zu nah am Rand der geladenen Daten.';
  else if (!escapes.length && !hasRoute(net, inner, outer, usable)) reason = 'Das berücksichtigte Wegenetz verbindet den inneren Bereich nicht mit dem äußeren Datenrand.';
  return { open: entrances.length, entrances, inside, leak, inner, outer, unchecked: !!reason, reason };
}

// ---------- Posten speichern und wiederherstellen ----------
// Gespeichert wird, was ein Posten sperrt, als OSM-Koordinaten der Knoten (net.keys), nicht als Indizes.

/** Posten der App → Posten der Planung ({ lat, lon, origin, per, blocks }). */
export function toPlanPosts(posts, net, proj) {
  return posts.map((p) => {
    const [lat, lon] = proj.toLL(p.x, p.y), segs = [], nodes = [], seenGroup = new Set();
    // Bei Prüfbedarf bleiben auch ungeklärte Referenzen für Speichern und Rückgängig erhalten.
    if (p.lost) return { id: p.id, lat, lon, origin: p.origin, per: p.per, blocks: p.unresolvedBlocks };
    for (const m of p.members || []) {
      if (m.node) { const g = m.node.map((v) => net.keys[v]); const key = [...g].sort().join(';'); if (!seenGroup.has(key)) { seenGroup.add(key); nodes.push(g); } }
      else if (m.seg !== undefined) segs.push([net.keys[net.sa[m.seg]], net.keys[net.sb[m.seg]]]);
    }
    return { id: p.id, lat, lon, origin: p.origin || 'berechnet', per: p.per, blocks: { segs, nodes } };
  });
}

/** Posten der Planung → Posten der App. Fehlt ein gespeicherter Knoten (etwa nach einer Aktualisierung),
 *  bekommt der Posten lost = true; was er dann nicht mehr sperrt, meldet die Lücken-Prüfung. */
export function fromPlanPosts(planPosts, net, proj, { minPer = 0, R = 0 } = {}) {
  if (!net.segIndex) {
    net.segIndex = new Map();
    for (let k = 0; k < net.sa.length; k++) { const key = Math.min(net.sa[k], net.sb[k]) + ',' + Math.max(net.sa[k], net.sb[k]); if (!net.segIndex.has(key)) net.segIndex.set(key, []); net.segIndex.get(key).push(k); }
  }
  return planPosts.map((pp) => {
    const { x, y } = proj.toXY(pp.lat, pp.lon), members = [], used = new Set();
    let lost = !pp.blocks || (pp.origin === 'berechnet' && !pp.blocks.segs?.length && !pp.blocks.nodes?.length);
    let junction = null;
    for (const g of pp.blocks?.nodes || []) {
      const ids = g.map((k) => net.vIndex.get(k));
      const area = net.areas[net.area[ids[0]]];
      if (!area || !nodesNearPost(net, ids, x, y)) {
        lost = true; continue;
      }
      // Der Minimalschnitt kann auch einen einzelnen Kreuzungsknoten am Rand des Verschiebebands sperren.
      const wholeArea = ids.length === area.members.length && new Set(ids).size === ids.length && ids.every((v) => net.area[v] === net.area[ids[0]]);
      if (!wholeArea && !(ids.length === 1 && net.deg[ids[0]] >= 3)) { lost = true; continue; }
      const group = junctionMembers(net, ids, minPer, x, y);
      if (!group.length) { lost = true; continue; }
      members.push(...group);
      junction = wholeArea ? { names: area.names, deg: area.deg, size: ids.length } : { names: [...net.names[ids[0]]], deg: net.deg[ids[0]], size: 1 };
    }
    for (const [ka, kb] of pp.blocks?.segs || []) {
      const a = net.vIndex.get(ka), b = net.vIndex.get(kb);
      const list = a !== undefined && b !== undefined ? net.segIndex.get(Math.min(a, b) + ',' + Math.max(a, b)) || [] : [];
      const k = list.find((s) => !used.has(s));
      if (k === undefined) { lost = true; continue; }
      const q = nearestOnSeg(net, k, x, y);
      if (q.d > PLAN_LIMITS.referenceDistance) { lost = true; continue; }
      used.add(k);
      const road = net.roads[net.sr[k]];
      members.push({ x: q.px, y: q.py, road, per: Math.max(minPer, road.cat.per), seg: k });
    }
    const p = members.length ? makePost(members, x, y, minPer, R, junction) : { x, y, members: [], roads: [], cat: null, lead: null, per: pp.per, names: [], offset: Math.hypot(x, y) - R, free: true };
    p.id = pp.id; p.origin = pp.origin; p.per = pp.per;
    if (lost) { p.lost = true; p.unresolvedBlocks = pp.blocks; }
    return p;
  });
}
