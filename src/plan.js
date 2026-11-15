// Netzwerk, Minimalschnitt und Postenbildung.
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
  const vIndex = new Map(), vx = [], vy = [], nb = [], names = [];
  const sa = [], sb = [], sr = [];
  data.roads.forEach((r, ri) => {
    r.cat = CAT_BY_HW[r.hw] || CAT.service;
    if (r.area) return;
    let prev = -1;
    for (let i = 0; i < r.nodes.length; i++) {
      let id = vIndex.get(r.nodes[i]);
      if (id === undefined) { id = vx.length; vIndex.set(r.nodes[i], id); vx.push(r.p[i * 2]); vy.push(r.p[i * 2 + 1]); nb.push(new Set()); names.push(new Set()); }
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
  const net = { vx, vy, d, deg, names, sa, sb, sr, dmin, dmax, len, adj, roads: data.roads };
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
