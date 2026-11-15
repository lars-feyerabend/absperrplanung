// Live-Daten aus OpenStreetMap (Overpass) und Adresssuche (Nominatim).
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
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
  return `[out:json][timeout:90];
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

async function overpass(q, onStatus) {
  let lastErr;
  for (const url of OVERPASS) {
    try {
      onStatus?.(`Lade Kartendaten (${new URL(url).host}) …`);
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Overpass nicht erreichbar');
}

// Lädt alle Daten um einen Mittelpunkt; Koordinaten in Metern relativ zum Mittelpunkt (y nach unten).
export async function loadArea(lat, lon, onStatus) {
  const P = projection(lat, lon);
  const json = await overpass(query(lat, lon), onStatus);
  const data = { proj: P, roads: [], bld: [], area: [], water: [], rail: [], addr: [], poi: [] };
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

export async function geocode(q) {
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&countrycodes=de,nl,be,lu,at,ch&q=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { 'Accept-Language': 'de' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const list = await r.json();
  return list.map((o) => {
    const a = o.address || {};
    const street = [a.road || a.pedestrian || a.footway || '', a.house_number || ''].join(' ').trim();
    const city = [a.postcode, a.city || a.town || a.village || a.municipality || ''].filter(Boolean).join(' ');
    const label = o.name && o.name !== a.road ? o.name : (street || o.display_name.split(',')[0]);
    const sub = [o.name && o.name !== a.road ? street : '', city].filter(Boolean).join(', ') || o.display_name;
    return { label, sub, lat: +o.lat, lon: +o.lon };
  });
}

export async function reverse(lat, lon) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lon}`, { headers: { 'Accept-Language': 'de' } });
    const o = await r.json(); const a = o.address || {};
    return [[a.road, a.house_number].filter(Boolean).join(' '), [a.postcode, a.city || a.town || a.village].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  } catch { return ''; }
}
