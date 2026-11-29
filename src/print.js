// Druckansicht (ADR-0007): Übersichtskarte auf DIN A4 quer mit Legende, Postenliste und optionale Handkarten
// (DIN A4 hochkant). Markierungen, taktische Zeichen und auf Wunsch das UTMREF-Gitter erscheinen auf allen Karten;
// „Für Schwarzweiß-Druck optimieren“ zeichnet Karte, Markierungen und Zeichen in ihren Graustufen-Fassungen.
import { renderToDataURL, LIGHT, GRAY, catColor } from './render.js';
import { toGoogle, toUTMREF } from './coords.js';
import { drawMarks, KINDS } from './marks.js';

// Absolut, weil das Druckfenster ohne eigene Adresse entsteht (about:blank).
const FONTS_CSS = new URL('../fonts/fonts.css', import.meta.url).href;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => n.toLocaleString('de-DE');

const CSS = `
@page { size: A4 portrait; margin: 12mm; }
@page quer { size: A4 landscape; margin: 12mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; background: #E3E6EB; color: #14213D; font: 9.5pt/1.35 "Barlow", "Segoe UI", Arial, sans-serif; }
.toolbar { position: sticky; top: 0; z-index: 2; display: flex; gap: 12px; align-items: center; padding: 10px 16px; background: #14213D; color: #fff; font-size: 11pt; }
.toolbar button { font: 700 12pt "Barlow Condensed", Arial, sans-serif; padding: 8px 18px; border: 0; border-radius: 6px; background: #fff; color: #003399; cursor: pointer; }
.toolbar span { opacity: .8; }
.sheet { width: 210mm; margin: 10mm auto; padding: 12mm; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.18); }
h1 { font: 700 20pt/1.1 "Barlow Condensed", Arial, sans-serif; margin: 0 0 1mm; }
.sub { color: #4A5263; margin: 0 0 4mm; font-size: 10.5pt; }
.meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; border: .3mm solid #9AA1AD; margin-bottom: 4mm; }
.meta div { padding: 2mm 3mm; border-left: .3mm solid #9AA1AD; }
.meta div:first-child { border-left: 0; }
.meta b { display: block; font: 700 15pt/1.1 "Barlow Condensed", Arial, sans-serif; }
.meta span { color: #4A5263; font-size: 8.5pt; }
.fields { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 3mm 6mm; margin-bottom: 4mm; }
.fields label { font-size: 8.5pt; color: #4A5263; display: block; }
input.f { width: 100%; border: 0; border-bottom: .3mm solid #9AA1AD; background: transparent; font: 10pt "Barlow", Arial, sans-serif; color: #14213D; padding: 1mm 0 .6mm; outline: none; }
input.f:focus { background: #EEF2FB; }
.overview { width: 100%; border: .3mm solid #9AA1AD; display: block; }
.legend { font-size: 8pt; color: #4A5263; margin: 1.5mm 0 0; }
h2 { font: 700 13pt/1.2 "Barlow Condensed", Arial, sans-serif; margin: 6mm 0 2mm; }
table.list { width: 100%; border-collapse: collapse; table-layout: fixed; }
table.list th { font: 600 8pt "Barlow", Arial, sans-serif; color: #4A5263; text-align: left; border-bottom: .5mm solid #14213D; padding: 1.5mm 1.5mm; }
table.list td { border-bottom: .3mm solid #9AA1AD; padding: 2mm 1.5mm; vertical-align: top; }
table.list thead { display: table-header-group; }
table.list tr { break-inside: avoid; page-break-inside: avoid; }
.nr { font: 700 15pt/1 "Barlow Condensed", Arial, sans-serif; color: #fff; width: 9mm; height: 9mm; border-radius: 50%; display: grid; place-items: center; }
.loc b { display: block; font-weight: 600; }
.loc small { display: block; color: #4A5263; margin-top: .6mm; }
.co { font: 500 8.6pt/1.4 "Barlow", Arial, sans-serif; font-variant-numeric: tabular-nums; }
.co span { color: #4A5263; font-size: 7.5pt; display: block; }
.names input.f { margin-bottom: 1mm; }
.time { display: flex; align-items: baseline; gap: 1mm; }
.time input.f { width: 10mm; text-align: center; }
.time { white-space: nowrap; }
.sum { margin-top: 3mm; font-size: 9pt; color: #4A5263; }
/* Übersicht quer: 297 × 210 mm minus 2 × 12 mm Rand = 273 × 186 mm */
.sheet.quer { page: quer; width: 297mm; }
.qhead { display: flex; justify-content: space-between; align-items: baseline; gap: 6mm; border-bottom: .6mm solid #14213D; padding-bottom: 2mm; }
.qhead h1 { margin: 0; }
.qhead p { margin: 0; color: #4A5263; font-size: 9.5pt; text-align: right; }
.qbody { display: grid; grid-template-columns: 1fr 64mm; gap: 5mm; height: 164mm; margin-top: 3mm; } /* Kopf etwa 15 mm, zusammen unter 186 mm */
.qmap { width: 100%; height: 100%; object-fit: contain; border: .3mm solid #9AA1AD; display: block; min-height: 0; }
.qleg { font-size: 8.6pt; overflow: hidden; display: flex; flex-direction: column; gap: 1mm; }
.qleg h3 { font: 700 10.5pt "Barlow Condensed", Arial, sans-serif; margin: 2mm 0 .5mm; }
.qleg .row { display: grid; grid-template-columns: 13mm 1fr; gap: 2mm; align-items: center; break-inside: avoid; }
.qleg .row img { width: 12mm; height: 6mm; object-fit: contain; }
.qleg .row.z img { height: 8mm; }
.qleg small { color: #4A5263; }
.warnbox { border: .5mm solid #B00020; color: #B00020; border-radius: 1.5mm; padding: 1.5mm 2.5mm; font-weight: 600; margin: 2mm 0; }
.qleg .src { margin-top: auto; color: #4A5263; font-size: 7.6pt; line-height: 1.3; }
/* Druckbereich A4 hochkant: 297 mm minus 2 x 12 mm Rand = 273 mm; 1 mm Luft gegen Rundung der Druck-Engines */
.card { break-before: page; page-break-before: always; height: 272mm; display: flex; flex-direction: column; overflow: hidden; }
.sheet.cardsheet { padding: 12mm; }
.chead { display: flex; justify-content: space-between; align-items: flex-start; gap: 6mm; border-bottom: .8mm solid #14213D; padding-bottom: 2.5mm; }
.chead .post { font: 700 30pt/1 "Barlow Condensed", Arial, sans-serif; display: flex; align-items: center; gap: 4mm; }
.chead .post i { display: inline-block; width: 7mm; height: 7mm; border-radius: 50%; }
.chead .funk { width: 70mm; }
.chead .funk label { font-size: 8.5pt; color: #4A5263; }
.cloc { margin: 3mm 0 0; font: 600 14pt/1.25 "Barlow", Arial, sans-serif; }
.ckind { color: #4A5263; font-size: 10pt; margin: 1mm 0 0; }
.coords { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; margin: 3.5mm 0; }
.coords div { border: .5mm solid #14213D; border-radius: 2mm; padding: 2mm 3mm; }
.coords span { display: block; font-size: 8.5pt; color: #4A5263; }
.coords b { display: block; font: 700 19pt/1.15 "Barlow Condensed", Arial, sans-serif; font-variant-numeric: tabular-nums; letter-spacing: .02em; white-space: nowrap; }
.cmap { flex: 1; min-height: 0; border: .3mm solid #9AA1AD; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #F2F1EC; }
.cmap img { width: 100%; height: 100%; object-fit: contain; display: block; }
.cfoot { display: grid; grid-template-columns: 1fr 52mm; gap: 6mm; margin-top: 3.5mm; }
.cfoot h3 { font: 700 11pt "Barlow Condensed", Arial, sans-serif; margin: 0 0 1mm; }
.cfoot .names input.f { font-size: 11pt; margin-bottom: 2mm; }
.cfoot .arr { font-size: 10pt; }
.cfoot .arr .time input.f { width: 18mm; font-size: 12pt; }
.note-lines input.f { margin-bottom: 2mm; }
@media print {
  body { background: #fff; }
  .toolbar { display: none; }
  .sheet, .sheet.cardsheet { width: auto; margin: 0; padding: 0; box-shadow: none; }
  input.f:focus { background: transparent; }
}
`;

// Verhalten des Druckfensters. Es wird vom öffnenden Fenster aus angehängt statt als Skript ins Druckfenster
// geschrieben, weil die Electron-App eingebettete Skripte per Content-Security-Policy verbietet.
function attachSync(w) {
  const doc = w.document;
  doc.addEventListener('input', (e) => {
    const k = e.target.getAttribute('data-k'); if (!k) return;
    doc.querySelectorAll(`[data-k="${k}"]`).forEach((el) => { if (el !== e.target) el.value = e.target.value; });
  });
  doc.getElementById('doprint')?.addEventListener('click', () => {
    // erst drucken, wenn die Schriften geladen sind, sonst setzt der Browser Ersatzschriften ein
    (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(() => w.print());
  });
}

function timeField(k) { return `<span class="time"><input class="f" data-k="${k}" aria-label="Uhrzeit"> Uhr</span>`; }

/** Kleines Bild einer Markierung für die Legende, mit demselben Zeichnen wie die Karte. */
function swatch(m, gray, symbolImage) {
  const W = 48, H = 24, c = document.createElement('canvas'); c.width = W * 3; c.height = H * 3;
  const ctx = c.getContext('2d'); ctx.scale(3, 3);
  const P = m.kind === 'linie' || m.kind === 'pfeil' ? [[5, 12], [43, 12]] : m.kind === 'rechteck' ? [[6, 4], [42, 20]] : m.kind === 'flaeche' ? [[5, 19], [14, 4], [42, 6], [38, 20]] : [[24, 12]];
  const mm = m.kind === 'text' ? { ...m, text: 'Text' } : m.kind === 'zeichen' ? { ...m, size: 'm' } : m;
  drawMarks(ctx, [{ m: mm, P, r: 9 }], (x) => x, (y) => y, 1, { gray, labels: false, symbolImage, scale: m.kind === 'zeichen' ? 0.55 : 0.8 });
  return c.toDataURL('image/png');
}

/**
 * Öffnet das Druckfenster. o: { posts, center, R, tol, withMaps, gray, open, unchecked, daten, marks (projiziert),
 *   symbolImage(id), gridFor(view, W, H), prepare(box) → Promise der Kartendaten für den Ausschnitt }
 * Das Fenster öffnet sofort, damit es nicht als ungefragtes Fenster gilt; die Bilder entstehen danach.
 */
export function openPrintWindow(o) {
  const { posts, center, R, tol, withMaps, gray, marks = [], symbolImage } = o;
  const w = window.open('', '_blank');
  if (!w) { alert('Das neue Fenster wurde blockiert. Bitte Pop-ups für diese Seite erlauben.'); return; }
  w.document.write('<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Postenliste wird erstellt …</title></head><body style="font:16px sans-serif;padding:24px">Postenliste wird erstellt …</body></html>');
  w.document.close();
  const pal = gray ? GRAY : LIGHT, dot = (p) => (gray ? '#333333' : p.cat ? catColor(LIGHT, p.cat.id) : '#8A909C');

  // Ausschnitt der Übersicht: Umkreis, alle Posten und alle Markierungen, mit Rand
  let x1 = -(R + tol), y1 = -(R + tol), x2 = R + tol, y2 = R + tol;
  const grow = (x, y, r = 0) => { x1 = Math.min(x1, x - r); y1 = Math.min(y1, y - r); x2 = Math.max(x2, x + r); y2 = Math.max(y2, y + r); };
  posts.forEach((p) => grow(p.x, p.y));
  marks.forEach((pm) => pm.P.forEach(([x, y]) => grow(x, y, pm.m.kind === 'kreis' ? pm.r : 0)));
  const padX = (x2 - x1) * 0.08 + 40, padY = (y2 - y1) * 0.08 + 40;
  x1 -= padX; x2 += padX; y1 -= padY; y2 += padY;

  Promise.resolve(o.prepare ? o.prepare([x1, y1, x2, y2]) : null).then((data) => {
    const now = new Date();
    const date = now.toLocaleDateString('de-DE') + ', ' + now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const sum = posts.reduce((s, p) => s + p.per, 0);
    const cLL = toGoogle(center.lat, center.lon);
    const common = { R, tol, posts, marks, gray, symbolImage, entrances: o.entrances || null };
    // Übersicht: Bildfläche im Seitenverhältnis des Kartenfelds (204 × 164 mm)
    const OW = 1640, OH = 1318, os = Math.min(OW / (x2 - x1), OH / (y2 - y1));
    const ov = { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, s: os };
    // Zeichen und Markierungen in fester Papiergröße: Kartenfeld 205 mm breit, Handkarte etwa 186 mm
    const overview = renderToDataURL(data, ov, OW, OH, { ...common, markScale: OW / 204 / 4, grid: o.gridFor?.(ov, OW, OH), gridLeft: 0, gridTop: 0, labelSize: 13 }, 1.5);
    const warn = o.unchecked ? 'Achtung: Ob die Linie dicht ist, ließ sich nicht prüfen.' : o.open ? `Achtung: ${o.open} ${o.open === 1 ? 'Zugang' : 'Zugänge'} ungesperrt.` : '';
    const legendMarks = marks.filter((pm) => pm.m.name || pm.m.kind === 'text').map((pm) => `<div class="row${pm.m.kind === 'zeichen' ? ' z' : ''}"><img src="${swatch(pm.m, gray, symbolImage)}" alt=""><span>${esc(pm.m.kind === 'text' ? pm.m.text : pm.m.name)}<br><small>${esc(KINDS[pm.m.kind])}</small></span></div>`).join('');
    const ring = (() => { const c = document.createElement('canvas'); c.width = 144; c.height = 72; const x = c.getContext('2d'); x.scale(3, 3); x.strokeStyle = pal.thw; x.lineWidth = 1.6; x.setLineDash([5, 3]); x.beginPath(); x.arc(24, 12, 9, 0, Math.PI * 2); x.stroke(); return c.toDataURL(); })();
    const postDot = (() => { const c = document.createElement('canvas'); c.width = 144; c.height = 72; const x = c.getContext('2d'); x.scale(3, 3); x.fillStyle = gray ? '#333' : LIGHT.minor_c; x.beginPath(); x.arc(24, 12, 7, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; x.font = '700 9px "Barlow Condensed",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('1', 24, 12.5); return c.toDataURL(); })();
    const hasSymbols = marks.some((pm) => pm.m.kind === 'zeichen');

    const rows = posts.map((p) => {
      const names = Array.from({ length: Math.max(1, p.per) }, (_, i) => `<input class="f" data-k="p${p.n}-n${i}" aria-label="Name Kraft ${i + 1}">`).join('');
      return `<tr>
        <td><span class="nr" style="background:${dot(p)}">${p.n}</span></td>
        <td class="loc"><b>${esc(p.desc.text)}</b><small>${esc(p.desc.kinds)}${p.desc.shift ? ', ' + esc(p.desc.shift) : ''}</small></td>
        <td class="co">${toGoogle(p.lat, p.lon)}<span>Google Maps</span>${toUTMREF(p.lat, p.lon)}<span>UTMREF (WGS84)</span></td>
        <td><input class="f" data-k="p${p.n}-funk" aria-label="Funkrufname Posten ${p.n}"></td>
        <td class="names">${names}<small style="color:#4A5263">${p.per} ${p.per === 1 ? 'Kraft' : 'Kräfte'}</small></td>
        <td>${timeField(`p${p.n}-an`)}</td>
      </tr>`;
    }).join('');

    let cards = '';
    if (withMaps) {
      cards = posts.map((p, i) => {
        const v = { cx: p.x, cy: p.y, s: 1000 / 340 };
        const img = renderToDataURL(data, v, 1000, 760, { ...common, markScale: 1000 / 186 / 4, focus: i, labelSize: 14, grid: o.gridFor?.(v, 1000, 760), gridLeft: 0, gridTop: 0 }, 1.8);
        const names = Array.from({ length: Math.max(1, p.per) }, (_, k) => `<input class="f" data-k="p${p.n}-n${k}" aria-label="Name Kraft ${k + 1}">`).join('');
        return `<section class="sheet cardsheet"><div class="card">
          <div class="chead">
            <div class="post"><i style="background:${dot(p)}"></i>Posten ${p.n}</div>
            <div class="funk"><label>Funkrufname</label><input class="f" data-k="p${p.n}-funk"></div>
          </div>
          <p class="cloc">${esc(p.desc.text)}</p>
          <p class="ckind">${esc(p.desc.kinds)}${p.desc.shift ? ', ' + esc(p.desc.shift) : ''}. Absperrung um ${esc(center.label)}, Radius ${fmt(R)} m.</p>
          <div class="coords">
            <div><span>GPS, Google-Maps-Format</span><b>${toGoogle(p.lat, p.lon)}</b></div>
            <div><span>UTMREF (WGS84)</span><b>${toUTMREF(p.lat, p.lon)}</b></div>
          </div>
          <div class="cmap"><img src="${img}" alt="Handkarte Posten ${p.n}"></div>
          <div class="cfoot">
            <div class="names"><h3>Eingesetzte Kräfte (${p.per})</h3>${names}</div>
            <div class="arr"><h3>Ankunft gemeldet</h3>${timeField(`p${p.n}-an`)}<h3 style="margin-top:4mm">Notizen</h3><div class="note-lines"><input class="f"><input class="f"></div></div>
          </div>
        </div></section>`;
      }).join('');
    }

    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<title>Postenliste ${esc(center.label)}, ${fmt(R)} m</title>
<link rel="stylesheet" href="${FONTS_CSS}">
<style>${CSS}</style></head><body>
<div class="toolbar"><button id="doprint">Drucken / Als PDF speichern</button><span>Die erste Seite druckt quer. Felder lassen sich vor dem Druck ausfüllen oder leer drucken; Namen und Zeiten werden zwischen Liste und Handkarten abgeglichen.</span></div>
<section class="sheet quer">
  <div class="qhead"><h1>Lageübersicht Absperrung</h1><p>${esc(center.label)}${center.sub ? ', ' + esc(center.sub) : ''}<br>Erstellt am ${date}</p></div>
  <div class="qbody">
    <img class="qmap" src="${overview}" alt="Übersichtskarte mit Posten und Markierungen">
    <aside class="qleg">
      ${warn ? `<div class="warnbox">${warn}</div>` : ''}
      <h3>Absperrung</h3>
      <div class="row"><img src="${ring}" alt=""><span>Sperrradius ${fmt(R)} m um ${esc(center.label)}<br><small>Mittelpunkt ${cLL}, UTMREF ${toUTMREF(center.lat, center.lon)}</small></span></div>
      <div class="row"><img src="${postDot}" alt=""><span>${posts.length} Absperrposten, ${sum} Einsatzkräfte<br><small>Nummern wie in der Postenliste</small></span></div>
      ${legendMarks ? `<h3>Markierungen</h3>${legendMarks}` : ''}
      ${o.gridFor ? '<p><small>Gitter: UTMREF (WGS84), Beschriftung am Rand in Kilometern bzw. Hektometern des 100-km-Quadrats.</small></p>' : ''}
      <p class="src">Kartendaten © OpenStreetMap-Mitwirkende, ODbL${o.daten ? ` (${esc(o.daten)})` : ''}.${hasSymbols ? ' Taktische Zeichen: Jonas Köritz und Mitwirkende (jonas-koeritz/Taktische-Zeichen), gemeinfrei (CC0 1.0).' : ''} Erstellt mit der Absperrplanung.</p>
    </aside>
  </div>
</section>
<section class="sheet">
  <h1>Postenliste Absperrung</h1>
  <p class="sub">${esc(center.label)}${center.sub ? ', ' + esc(center.sub) : ''}. Mittelpunkt ${cLL}, UTMREF ${toUTMREF(center.lat, center.lon)}. Erstellt am ${date}.</p>
  ${warn ? `<div class="warnbox">${warn}</div>` : ''}
  <div class="meta">
    <div><b>${fmt(R)} m</b><span>Sperrradius</span></div>
    <div><b>± ${fmt(tol)} m</b><span>Verschiebung zulässig</span></div>
    <div><b>${posts.length}</b><span>Absperrposten</span></div>
    <div><b>${sum}</b><span>Einsatzkräfte</span></div>
  </div>
  <div class="fields">
    <div><label>Einsatz / Lage</label><input class="f" data-k="einsatz"></div>
    <div><label>Abschnittsleitung</label><input class="f" data-k="leitung"></div>
    <div><label>Funkkanal / Sprechgruppe</label><input class="f" data-k="kanal"></div>
  </div>
  <h2>Posten</h2>
  <table class="list">
    <colgroup><col style="width:11mm"><col style="width:56mm"><col style="width:35mm"><col style="width:24mm"><col style="width:40mm"><col style="width:20mm"></colgroup>
    <thead><tr><th>Nr.</th><th>Ort</th><th>Koordinaten</th><th>Funkrufname</th><th>Eingesetzte Kräfte</th><th>Ankunft</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="sum">${posts.length} Posten, ${sum} Einsatzkräfte. Kartendaten © OpenStreetMap-Mitwirkende, ODbL.</p>
</section>
${cards}
</body></html>`;
    w.document.open(); w.document.write(html); w.document.close();
    attachSync(w);
  }).catch((e) => { w.document.body.textContent = 'Die Postenliste ließ sich nicht erstellen: ' + String(e.message || e); });
}
