// Feste Farbpalette der Markierungen (ADR-0007). Jede Farbe hat einen festen Ersatz für den Schwarzweiß-Druck
// aus Grauwert und Muster, damit Markierungen auch ohne Farbe unterscheidbar bleiben und die Legende in beiden
// Fassungen stimmt.

export const PALETTE = [
  { id: 'rot', name: 'Rot', color: '#D7263D', gray: '#222222', pattern: 'schraeg' },
  { id: 'orange', name: 'Orange', color: '#EE8A1C', gray: '#6E6E6E', pattern: 'punkte' },
  { id: 'gelb', name: 'Gelb', color: '#E3BC00', gray: '#A8A8A8', pattern: 'waagrecht' },
  { id: 'gruen', name: 'Grün', color: '#2E9E44', gray: '#4A4A4A', pattern: 'kreuz' },
  { id: 'blau', name: 'Blau', color: '#1F6FD1', gray: '#333333', pattern: 'senkrecht' },
  { id: 'violett', name: 'Violett', color: '#8E44AD', gray: '#5A5A5A', pattern: 'gegenschraeg' },
  { id: 'braun', name: 'Braun', color: '#8B5A2B', gray: '#888888', pattern: 'karo' },
  { id: 'schwarz', name: 'Schwarz', color: '#1B1B1B', gray: '#000000', pattern: 'voll' },
];
export const colorById = (id) => PALETTE.find((c) => c.id === id) || PALETTE[0];

/** Farbe zum Zeichnen: auf dem Bildschirm die Farbe, im Schwarzweiß-Druck der Grauwert. */
export const inkOf = (id, gray) => (gray ? colorById(id).gray : colorById(id).color);

const cache = new Map();
/**
 * Füllmuster als CanvasPattern. kind ist ein Muster aus der Palette oder 'schraeg' für die farbige Schraffur auf dem
 * Bildschirm; size ist die Kachelgröße in Pixeln.
 */
export function fillPattern(ctx, kind, color, size = 10) {
  const key = `${kind}|${color}|${size}`;
  if (cache.has(key)) return ctx.createPattern(cache.get(key), 'repeat');
  const c = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = c.getContext('2d'), n = size;
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(1, n / 8); g.lineCap = 'square';
  const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  switch (kind) {
    case 'schraeg': line(0, n, n, 0); line(-n / 2, n / 2, n / 2, -n / 2); line(n / 2, n * 1.5, n * 1.5, n / 2); break;
    case 'gegenschraeg': line(0, 0, n, n); line(-n / 2, n / 2, n / 2, n * 1.5); line(n / 2, -n / 2, n * 1.5, n / 2); break;
    case 'kreuz': line(0, n, n, 0); line(0, 0, n, n); break;
    case 'waagrecht': line(0, n / 2, n, n / 2); break;
    case 'senkrecht': line(n / 2, 0, n / 2, n); break;
    case 'punkte': g.beginPath(); g.arc(n / 2, n / 2, n / 6, 0, Math.PI * 2); g.fill(); break;
    case 'karo': line(0, n / 2, n, n / 2); line(n / 2, 0, n / 2, n); break;
    default: g.globalAlpha = 0.35; g.fillRect(0, 0, n, n);
  }
  cache.set(key, c);
  return ctx.createPattern(c, 'repeat');
}
