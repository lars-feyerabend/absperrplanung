// Offline-Suche im Suchindex der Regionspakete (ADR-0005, ADR-0006): Adressen, Straßen, Orte, Einrichtungen.
// Der Index stammt aus tools/region-build.mjs (Funktion searchIndex); Koordinaten dort auf 1e-5 Grad.

// Vereinheitlicht Schreibweisen: Kleinschreibung, ß/Umlaute, „Str.“, Satzzeichen.
export function norm(s) {
  return String(s).toLowerCase()
    .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/str\.(?=\s|$)/g, 'strasse').replace(/(\S)str(?=\s|$)/g, '$1strasse')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const PLACE_RANK = { city: 0, town: 1, suburb: 2, village: 3, hamlet: 4 };
const AMENITY = {
  school: 'Schule', kindergarten: 'Kindergarten', hospital: 'Krankenhaus', clinic: 'Klinik', pharmacy: 'Apotheke', police: 'Polizei',
  fire_station: 'Feuerwache', townhall: 'Rathaus', place_of_worship: 'Kirche', university: 'Hochschule', college: 'Hochschule',
  library: 'Bibliothek', theatre: 'Theater', cinema: 'Kino', restaurant: 'Restaurant', cafe: 'Café', bank: 'Bank',
  parking: 'Parkplatz', fuel: 'Tankstelle', doctors: 'Arztpraxis', dentist: 'Zahnarztpraxis', community_centre: 'Gemeindezentrum',
};

/** Bereitet einen geladenen Suchindex auf; mehrere Regionen bekommen je einen eigenen. */
export function prepareIndex(ix) {
  const groups = [];
  for (let i = 0; i < ix.addr.length; i += 2) {
    const [street, pc, city] = ix.addr[i].split('|');
    groups.push({ street, pc, city, n: norm(street), c: norm(city), flat: ix.addr[i + 1] });
  }
  const streets = ix.streets.map(([name, pts]) => ({ name, n: norm(name), pts }));
  const poi = ix.poi.map(([name, kind, a, o]) => ({ name, kind, n: norm(name), a, o }));
  const places = ix.places.map(([name, kind, a, o]) => ({ name, kind, n: norm(name), a, o }));
  return { groups, streets, poi, places };
}

function houses(g) {
  const out = []; let a = 0, o = 0;
  for (let i = 0; i < g.flat.length; i += 3) { a += g.flat[i + 1]; o += g.flat[i + 2]; out.push({ hn: String(g.flat[i]), lat: a / 1e5, lon: o / 1e5 }); }
  return out;
}
// Wie gut passen die Wörter der Anfrage auf einen Namen? 0 = gar nicht; mehr ist besser.
function score(words, n) {
  if (!words.length) return 0;
  const parts = n.split(' '); let s = 0;
  for (const w of words) {
    if (n === w) s += 4;
    else if (parts.some((p) => p === w)) s += 3;
    else if (parts.some((p) => p.startsWith(w))) s += 2;
    else if (n.includes(w)) s += 1;
    else return 0;
  }
  return s + (n === words.join(' ') ? 3 : 0);
}
const dist2 = (lat, lon, near) => (near ? ((lat - near.lat) * 111) ** 2 + ((lon - near.lon) * 70) ** 2 : 0);

/**
 * Sucht in einem oder mehreren aufbereiteten Indizes. near ({lat, lon}) bevorzugt Treffer in der Nähe.
 * Liefert höchstens limit Treffer { label, sub, lat, lon }.
 */
export function search(indexes, query, { near = null, limit = 8 } = {}) {
  const q = norm(query); if (q.length < 2) return [];
  const tokens = q.split(' ');
  const hn = tokens.find((t) => /^\d+[a-z]?$/.test(t) && !/^\d{5}$/.test(t)) || null;
  const pc = tokens.find((t) => /^\d{5}$/.test(t)) || null;
  const words = tokens.filter((t) => t !== hn && t !== pc);
  const hits = [];
  for (const ix of indexes) {
    for (const g of ix.groups) {
      // Straße muss passen; übrige Wörter dürfen den Ort meinen
      const sw = words.filter((w) => g.n.includes(w)), rest = words.filter((w) => !g.n.includes(w));
      if (!sw.length) continue;
      let s = score(sw, g.n); if (!s) continue;
      if (rest.length) { const cs = score(rest, g.c); if (!cs) continue; s += cs; }
      if (pc) { if (g.pc !== pc) continue; s += 3; }
      const sub = [g.pc, g.city].filter(Boolean).join(' ');
      if (hn) {
        for (const h of houses(g)) if (norm(h.hn) === hn) hits.push({ s: s + 5, label: `${g.street} ${h.hn}`, sub, lat: h.lat, lon: h.lon });
      } else {
        const hs = houses(g), mid = hs[Math.floor(hs.length / 2)];
        hits.push({ s, label: g.street, sub, lat: mid.lat, lon: mid.lon, key: g.n + '|' + g.c });
      }
    }
    if (!hn && !pc) {
      for (const p of ix.places) { const s = score(words, p.n); if (s) hits.push({ s: s + 4 - (PLACE_RANK[p.kind] ?? 4) * 0.5, label: p.name, sub: 'Ort', lat: p.a / 1e5, lon: p.o / 1e5 }); }
      for (const p of ix.poi) { const s = score(words, p.n); if (s) hits.push({ s: s + 1, label: p.name, sub: AMENITY[p.kind] || 'Einrichtung', lat: p.a / 1e5, lon: p.o / 1e5 }); }
      for (const st of ix.streets) {
        const s = score(words, st.n); if (!s) continue;
        for (const [a, o] of st.pts) hits.push({ s: s - 0.5, label: st.name, sub: 'Straße', lat: a / 1e5, lon: o / 1e5, key: st.n });
      }
    }
  }
  hits.sort((x, y) => y.s - x.s || dist2(x.lat, x.lon, near) - dist2(y.lat, y.lon, near));
  const out = [];
  for (const h of hits) {
    // Derselbe Name an fast derselben Stelle (etwa Adresspunkt und Gebäude) erscheint nur einmal
    if (out.some((o) => o.label === h.label && o.sub === h.sub && dist2(h.lat, h.lon, o) < 0.15 ** 2)) continue;
    out.push({ label: h.label, sub: h.sub, lat: h.lat, lon: h.lon });
    if (out.length >= limit) break;
  }
  return out;
}
