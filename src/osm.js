// Aufbereitung der Kartendaten: Projektion in lokale Meter und Umwandlung der OSM-Elemente in die
// Datenstruktur der App. Die Elemente kommen aus den Regionspaketen (src/region.js, ADR-0005); früher kamen
// sie live von Overpass, deshalb hat die Liste noch dessen Form ({ elements: [...] }).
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

// Wandelt OSM-Elemente in die Datenstruktur der App (auch für Tests mit der gespeicherten Overpass-Antwort).
// meta.view: Kartendetails nur zum Zeichnen (region.js, buildCell). Jedes Objekt behält dann seine Kennung, damit
// ein Weg aus mehreren Zellen nur einmal gezeichnet wird; die Knotenliste der Wege braucht nur das Wegenetz.
export function buildArea(lat, lon, json, meta) {
  const P = projection(lat, lon), view = !!meta?.view;
  const data = { proj: P, meta, roads: [], bld: [], area: [], water: [], rail: [], addr: [], poi: [] };
  const put = (list, o, e) => { if (view) o.id = e.id; data[list].push(o); };
  const geo = (g) => { const p = new Float64Array(g.length * 2); g.forEach((pt, i) => { const v = P.toXY(pt.lat, pt.lon); p[i * 2] = v.x; p[i * 2 + 1] = v.y; }); return p; };
  const center = (p) => { let x = 0, y = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return { x: x / n, y: y / n }; };
  for (const e of json.elements) {
    const t = e.tags || {};
    if (e.type === 'node') {
      const v = P.toXY(e.lat, e.lon);
      if (t['addr:housenumber']) put('addr', { street: t['addr:street'] || t['addr:place'] || '', hn: t['addr:housenumber'], x: v.x, y: v.y }, e);
      if (t.name && t.amenity) put('poi', { name: t.name, x: v.x, y: v.y }, e);
      continue;
    }
    if (!e.geometry || e.geometry.length < 2) continue;
    const p = geo(e.geometry);
    if (t['addr:housenumber']) { const c = center(p); put('addr', { street: t['addr:street'] || t['addr:place'] || '', hn: t['addr:housenumber'], x: c.x, y: c.y }, e); }
    if (t.highway) {
      if (SKIP_HW.test(t.highway)) continue;
      put('roads', {
        hw: t.highway, name: t.name || '', ref: t.ref || '',
        bridge: t.bridge && t.bridge !== 'no' ? 1 : 0, tunnel: t.tunnel && t.tunnel !== 'no' ? 1 : 0,
        service: t.service || '', area: t.area === 'yes' ? 1 : 0, p,
        nodes: view ? null : e.geometry.map((g) => g.lat.toFixed(7) + ',' + g.lon.toFixed(7)),
      }, e);
    } else if (t.building) put('bld', { p }, e);
    else if (t.railway) put('rail', { p }, e);
    else if (t.waterway) put('water', { k: 'l', p }, e);
    else if (t.natural === 'water') put('water', { k: 'a', p }, e);
    else {
      const k = LANDUSE.test(t.landuse || '') ? t.landuse : t.natural === 'wood' ? 'wood' : t.leisure === 'park' ? 'park' : null;
      if (k) put('area', { k, p }, e);
    }
  }
  return data;
}
