// UTMREF-Gitter (ADR-0007): Linien gleicher Ost- und Nordwerte im Abstand von 100 m, 1 km oder 10 km, je nach
// Maßstab, abgetastet und in die lokale Projektion der Karte umgerechnet. An Zonengrenzen (Längengrade, die durch 6
// teilbar sind) endet das Gitter einer Zone, und das der Nachbarzone beginnt mit Knick. Eigene Rechnung mit
// toUTMIn und fromUTM aus coords.js. Die Sonderzonen um Norwegen und Spitzbergen bleiben unberücksichtigt.
import { toUTMIn, fromUTM } from './coords.js';

const STEPS = [100, 1000, 10000], SAMPLES = 24, MAX_LINES = 400;

/**
 * Gitterlinien für einen Ausschnitt. proj: lokale Projektion der Karte; box: [x1, y1, x2, y2] in Metern;
 * pxPerM: Pixel je Meter; minPx: kleinster Abstand der Linien in Pixeln.
 * Liefert { step, lines: [{ kind: 'E' | 'N' | 'Z', value, zone, pts: [[x, y], …] }] } oder null (Maßstab zu klein).
 */
export function gridLines(proj, box, pxPerM, minPx = 60) {
  const step = STEPS.find((st) => st * pxPerM >= minPx);
  if (!step) return null;
  const [x1, y1, x2, y2] = box, ll = [];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) ll.push(proj.toLL(x1 + (x2 - x1) * i / 4, y1 + (y2 - y1) * j / 4));
  const lonMin = Math.min(...ll.map((p) => p[1])), lonMax = Math.max(...ll.map((p) => p[1]));
  const zMin = Math.floor((lonMin + 180) / 6) + 1, zMax = Math.floor((lonMax + 180) / 6) + 1;
  const lines = [];
  for (let z = zMin; z <= zMax; z++) {
    const lonW = (z - 1) * 6 - 180, lonE = lonW + 6;
    const inZone = (lon) => lon >= lonW - 1e-9 && lon <= lonE + 1e-9;
    const us = ll.map(([la, lo]) => toUTMIn(z, la, Math.min(lonE, Math.max(lonW, lo))));
    const eMin = Math.floor(Math.min(...us.map((u) => u.E)) / step) * step, eMax = Math.ceil(Math.max(...us.map((u) => u.E)) / step) * step;
    const nMin = Math.floor(Math.min(...us.map((u) => u.N)) / step) * step, nMax = Math.ceil(Math.max(...us.map((u) => u.N)) / step) * step;
    const trace = (kind, value, f) => {
      let pts = [];
      for (let k = 0; k <= SAMPLES; k++) {
        const { lat, lon } = f(k / SAMPLES);
        if (inZone(lon)) { const p = proj.toXY(lat, lon); pts.push([p.x, p.y]); }
        else if (pts.length) { if (pts.length > 1) lines.push({ kind, value, zone: z, pts }); pts = []; }
      }
      if (pts.length > 1) lines.push({ kind, value, zone: z, pts });
    };
    for (let E = eMin; E <= eMax && lines.length < MAX_LINES; E += step) trace('E', E, (t) => fromUTM(z, E, nMin + (nMax - nMin) * t));
    for (let N = nMin; N <= nMax && lines.length < MAX_LINES; N += step) trace('N', N, (t) => fromUTM(z, eMin + (eMax - eMin) * t, N));
    if (z > zMin) { // Zonengrenze im Ausschnitt
      const latMin = Math.min(...ll.map((p) => p[0])), latMax = Math.max(...ll.map((p) => p[0])), pts = [];
      for (let k = 0; k <= 8; k++) { const p = proj.toXY(latMin + (latMax - latMin) * k / 8, lonW); pts.push([p.x, p.y]); }
      lines.push({ kind: 'Z', value: lonW, zone: z, pts });
    }
  }
  return { step, lines };
}

/** Beschriftung einer Gitterlinie wie in UTMREF: die Ziffern innerhalb des 100-km-Quadrats bis zur Stufe. */
export function gridLabel(value, step) {
  const digits = step === 100 ? 3 : step === 1000 ? 2 : 1;
  return String(Math.floor((value % 100000) / step)).padStart(digits, '0');
}
