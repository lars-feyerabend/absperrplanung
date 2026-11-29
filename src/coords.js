// WGS84 -> UTM -> UTMREF (MGRS) conversion, no dependencies.
const a = 6378137.0, f = 1 / 298.257223563, k0 = 0.9996;
const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
const BANDS = 'CDEFGHJKLMNPQRSTUVWX';

export function toUTM(lat, lon) {
  let zone = Math.floor((lon + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) zone = 31; else if (lon >= 9 && lon < 21) zone = 33;
    else if (lon >= 21 && lon < 33) zone = 35; else if (lon >= 33 && lon < 42) zone = 37;
  }
  const lon0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180;
  const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lon0);
  const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const E = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  let Nn = k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + (5 - T + 9 * C + 4 * C ** 2) * A ** 4 / 24
    + (61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6 / 720));
  if (lat < 0) Nn += 10000000;
  const band = BANDS[Math.min(19, Math.max(0, Math.floor((lat + 80) / 8)))];
  return { zone, band, E, N: Nn };
}

// UTMREF / MGRS, e.g. "32U KB 12345 67890" (digits per axis: 5 = 1 m, 4 = 10 m)
export function toUTMREF(lat, lon, digits = 5) {
  const u = toUTM(lat, lon);
  const set = ((u.zone - 1) % 6) + 1;
  const colSets = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
  const col = colSets[(set - 1) % 3][Math.floor(u.E / 100000) - 1];
  const rowLetters = 'ABCDEFGHJKLMNPQRSTUV';
  let r = Math.floor(u.N / 100000) % 20;
  if (set % 2 === 0) r = (r + 5) % 20;
  const row = rowLetters[r];
  const div = 10 ** (5 - digits);
  const e = String(Math.floor((u.E % 100000) / div)).padStart(digits, '0');
  const n = String(Math.floor((u.N % 100000) / div)).padStart(digits, '0');
  return `${u.zone}${u.band} ${col}${row} ${e} ${n}`;
}

// UTM -> WGS84 (Umkehrung von toUTM, Formeln nach Snyder). south: Südhalbkugel.
export function fromUTM(zone, E, N, south = false) {
  const lon0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180;
  const x = E - 500000, y = south ? N - 10000000 : N;
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const mu = y / k0 / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
  const N1 = a / Math.sqrt(1 - e2 * s * s), T1 = t * t, C1 = ep2 * c * c, R1 = a * (1 - e2) / (1 - e2 * s * s) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - (N1 * t / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / c;
  return { lat: lat * 180 / Math.PI, lon: lon * 180 / Math.PI };
}

// UTMREF / MGRS -> WGS84, etwa "32U LB 12345 67890" oder "32ULB1234567890". Liefert die Mitte des
// bezeichneten Quadrats (bei 5 Ziffern je Achse ±0,5 m) oder null, wenn der Text kein UTMREF ist.
export function fromUTMREF(text) {
  const m = String(text).toUpperCase().replace(/\s+/g, ' ').trim()
    .match(/^(\d{1,2}) ?([C-HJ-NP-X]) ?([A-HJ-NP-Z])([A-HJ-NP-V]) ?(\d{1,5} \d{1,5}|\d{2,10})$/);
  if (!m) return null;
  const zone = +m[1], band = m[2];
  let [de, dn] = m[5].includes(' ') ? m[5].split(' ') : [m[5].slice(0, m[5].length / 2), m[5].slice(m[5].length / 2)];
  if (de.length !== dn.length || zone < 1 || zone > 60) return null;
  const set = ((zone - 1) % 6) + 1, colSets = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'], rowLetters = 'ABCDEFGHJKLMNPQRSTUV';
  const ci = colSets[(set - 1) % 3].indexOf(m[3]); if (ci < 0) return null;
  let ri = rowLetters.indexOf(m[4]); if (set % 2 === 0) ri = (ri + 15) % 20;
  const div = 10 ** (5 - de.length);
  const E = (ci + 1) * 100000 + (+de + 0.5) * div;
  let N = ri * 100000 + (+dn + 0.5) * div;
  // Die Zeilenbuchstaben wiederholen sich alle 2 000 km; das Breitenband legt fest, welcher Durchlauf gemeint ist.
  const bandLat = BANDS.indexOf(band) * 8 - 80, south = band < 'N';
  const minN = toUTM(bandLat, (zone - 1) * 6 - 180 + 3).N - 100000;
  while (N < minN) N += 2000000;
  const r = fromUTM(zone, E, N, south);
  return Number.isFinite(r.lat) && Number.isFinite(r.lon) ? r : null;
}

/**
 * Erkennt Koordinaten im Suchfeld: Dezimalgrad wie bei Google Maps ("50.757389, 6.159270", auch mit
 * Dezimalkomma "50,757389 6,159270") oder UTMREF. Liefert { lat, lon, kind } oder null.
 */
export function parseCoords(text) {
  const s = String(text).trim().replace(/°/g, '');
  const utm = fromUTMREF(s);
  if (utm) return { ...utm, kind: 'utmref' };
  const num = '[-+]?\\d{1,3}';
  const dot = s.match(new RegExp(`^(${num}(?:\\.\\d+)?)\\s*[,;\\s]\\s*(${num}(?:\\.\\d+)?)$`));
  const comma = s.match(new RegExp(`^(${num}(?:,\\d+)?)\\s*[;\\s]\\s*(${num}(?:,\\d+)?)$`));
  const m = dot || comma; if (!m) return null;
  const lat = +m[1].replace(',', '.'), lon = +m[2].replace(',', '.');
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  if (!/[.,]/.test(m[1]) && !/[.,]/.test(m[2])) return null; // zwei ganze Zahlen sind eher eine Hausnummer als Koordinaten
  return { lat, lon, kind: 'dezimal' };
}

// Google-Maps-Format: "50.757389, 6.159270" (nur das Zahlenformat; die App ruft Google nicht auf)
export function toGoogle(lat, lon) { return `${lat.toFixed(6)}, ${lon.toFixed(6)}`; }
// Kartenansicht bei OpenStreetMap Deutschland; entfällt mit dem Umbau nach ADR-0005 (Schritt 4 des Plans)
export function mapLink(lat, lon) { return `https://karte.openstreetmap.de/#map=18/${lat.toFixed(6)}/${lon.toFixed(6)}`; }
