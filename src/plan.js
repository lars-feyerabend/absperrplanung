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
  return { vx, vy, d, deg, names, sa, sb, sr, dmin, dmax, len, adj, roads: data.roads };
}

// ---------- Max-Flow (Dinic) ----------
function maxflowCut(n, edges, s, t) {
  const head = new Int32Array(n).fill(-1), to = [], cap = [], nxt = [];
  const arc = (u, v, c) => { to.push(v); cap.push(c); nxt.push(head[u]); head[u] = to.length - 1; };
  for (const e of edges) { arc(e.u, e.v, e.cap); arc(e.v, e.u, e.cap); }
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
  // residual reachability = Innenseite
  const reach = new Uint8Array(n); reach[s] = 1; const q = [s];
  for (let qi = 0; qi < q.length; qi++) { const u = q[qi]; for (let a = head[u]; a >= 0; a = nxt[a]) if (cap[a] > 0 && !reach[to[a]]) { reach[to[a]] = 1; q.push(to[a]); } }
  return { flow, reach };
}

function circleTs(ax, ay, bx, by, r) {
  const dx = bx - ax, dy = by - ay, a = dx * dx + dy * dy, b = 2 * (ax * dx + ay * dy), c = ax * ax + ay * ay - r * r;
  const disc = b * b - 4 * a * c; if (a === 0 || disc <= 0) return [];
  const sq = Math.sqrt(disc); return [(-b - sq) / (2 * a), (-b + sq) / (2 * a)].filter((t) => t > 1e-9 && t < 1 - 1e-9);
}

/**
 * Bestimmt die Absperrposten für Radius R.
 * opts: { tol, merge, minPer, bt }
 * Knoten innerhalb von R−tol gelten als innen, außerhalb von R+tol als außen; dazwischen
 * entscheidet ein Minimalschnitt, wo die Absperrlinie verläuft (Kosten = Kräfte je Posten).
 */
export function plan(net, R, opts) {
  if (R <= 0) return { posts: [], cuts: 0 };
  const T = Math.max(0, opts.tol), lo = Math.max(0, R - T), hi = R + T;
  const vmap = new Map(), info = [null, null];
  const S = 0, Tn = 1;
  const vnode = (v) => {
    const dv = net.d[v]; if (dv < lo) return S; if (dv > hi) return Tn;
    let id = vmap.get(v);
    if (id === undefined) { id = info.length; vmap.set(v, id); info.push({ x: net.vx[v], y: net.vy[v], d: dv, deg: net.deg[v], v }); }
    return id;
  };
  const radii = [...new Set([lo, R, hi])].filter((r) => r > 0);
  const edges = [];
  const { sa, sb, sr, vx, vy, d, dmin, dmax, roads } = net;
  for (let k = 0; k < sa.length; k++) {
    if (dmin[k] > hi || dmax[k] < lo) continue;
    const road = roads[sr[k]], cat = road.cat;
    if (!cat.on) continue;
    if (opts.bt && (road.bridge || road.tunnel)) continue;
    const a = sa[k], b = sb[k], ax = vx[a], ay = vy[a], bx = vx[b], by = vy[b];
    let ts = [0, 1]; for (const r of radii) ts.push(...circleTs(ax, ay, bx, by, r));
    ts = [...new Set(ts)].sort((p, q) => p - q);
    const per = Math.max(opts.minPer, cat.per);
    let pu = vnode(a), px = ax, py = ay, pd = d[a];
    for (let i = 1; i < ts.length; i++) {
      const t = ts[i], qx = ax + t * (bx - ax), qy = ay + t * (by - ay);
      let qu, qd;
      if (i === ts.length - 1) { qu = vnode(b); qd = d[b]; }
      else { qd = Math.hypot(qx, qy); qu = info.length; info.push({ x: qx, y: qy, d: qd, deg: 2, synth: true }); }
      if (pu !== qu) {
        const dm = Math.hypot((px + qx) / 2, (py + qy) / 2);
        const eps = T > 0 ? Math.round(300 * Math.min(1, Math.abs(dm - R) / T)) : 0;
        edges.push({ u: pu, v: qu, cap: per * 1000 + eps, road, per, seg: k, ax: px, ay: py, ad: pd, bx: qx, by: qy, bd: qd });
      }
      pu = qu; px = qx; py = qy; pd = qd;
    }
  }
  const { reach } = maxflowCut(info.length, edges, S, Tn);
  // Postenpositionen
  const pts = [];
  for (const e of edges) {
    if (reach[e.u] === reach[e.v]) continue;
    const iu = e.u > 1 ? info[e.u] : null, iv = e.v > 1 ? info[e.v] : null;
    let x, y, v;
    if (iu && !iu.synth && iu.deg >= 3) { x = iu.x; y = iu.y; v = iu.v; }
    else if (iv && !iv.synth && iv.deg >= 3) { x = iv.x; y = iv.y; v = iv.v; }
    else if (Math.abs(e.ad - R) <= Math.abs(e.bd - R)) { x = e.ax; y = e.ay; v = iu && !iu.synth ? iu.v : undefined; }
    else { x = e.bx; y = e.by; v = iv && !iv.synth ? iv.v : undefined; }
    pts.push({ x, y, road: e.road, per: e.per, seg: e.seg, v });
  }
  const posts = cluster(pts, Math.max(0.5, opts.merge), opts.minPer, R);
  posts.forEach((p) => { p.ang = Math.atan2(p.x, -p.y); if (p.ang < 0) p.ang += 2 * Math.PI; });
  posts.sort((a, b) => a.ang - b.ang);
  posts.forEach((p, i) => { p.n = i + 1; });
  return { posts, cuts: pts.length };
}

function cluster(pts, dist, minPer, R) {
  const n = pts.length, parent = pts.map((_, i) => i);
  const f = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const d2 = dist * dist;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y; if (dx * dx + dy * dy <= d2) parent[f(i)] = f(j); }
  const groups = {}; pts.forEach((p, i) => { (groups[f(i)] = groups[f(i)] || []).push(p); });
  return Object.values(groups).map((g) => {
    let x = 0, y = 0, best = g[0], per = minPer || 0;
    for (const p of g) { x += p.x; y += p.y; if (p.road.cat.prio < best.road.cat.prio) best = p; per = Math.max(per, p.per); }
    x /= g.length; y /= g.length;
    const names = []; for (const p of g) { const nm = p.road.name || p.road.ref; if (nm && !names.includes(nm)) names.push(nm); }
    const roadsU = []; for (const p of g) if (!roadsU.includes(p.road)) roadsU.push(p.road);
    return { x, y, members: g, roads: roadsU, cat: best.road.cat, lead: best.road, per, names, offset: Math.hypot(x, y) - R };
  });
}

export function total(posts) { return posts.reduce((s, p) => s + p.per, 0); }
