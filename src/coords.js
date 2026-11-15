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

// Google-Maps-Format: "50.757389, 6.159270" (nur das Zahlenformat; die App ruft Google nicht auf)
export function toGoogle(lat, lon) { return `${lat.toFixed(6)}, ${lon.toFixed(6)}`; }
// Kartenansicht bei OpenStreetMap Deutschland (FOSSGIS e.V., Server in Deutschland), siehe README „Externe Dienste“
export function mapLink(lat, lon) { return `https://karte.openstreetmap.de/#map=18/${lat.toFixed(6)}/${lon.toFixed(6)}`; }
