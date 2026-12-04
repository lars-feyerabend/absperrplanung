// Druckansicht (ADR-0007): Übersichtskarte auf DIN A4 quer mit Legende, Postenliste und optionale Handkarten
// (DIN A4 hochkant). Markierungen, taktische Zeichen und auf Wunsch das UTMREF-Gitter erscheinen auf allen Karten;
// „Für Schwarzweiß-Druck optimieren“ zeichnet Karte, Markierungen und Zeichen in ihren Graustufen-Fassungen.
import { renderToDataURL, LIGHT, GRAY } from './render.js';
import { toGoogle, toUTMREF } from './coords.js';
import { drawMarks, KINDS } from './marks.js';
import { checkPrintBudget } from './planung.js';

// Absolut, weil das Druckfenster ohne eigene Adresse entsteht (about:blank).
const FONTS_CSS = new URL('../fonts/fonts.css', import.meta.url).href;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => n.toLocaleString('de-DE');

const CSS = `
@page { size: A4 portrait; margin: 12mm; }
@page quer { size: A4 landscape; margin: 12mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; background: #E3E6EB; color: #14213D; font: 9.5pt/1.35 "Inter", "Segoe UI", Arial, sans-serif; }
.toolbar { position: sticky; top: 0; z-index: 2; display: flex; gap: 10px; align-items: center; padding: 10px 16px; background: #14213D; color: #fff; font-size: 10.5pt; }
.toolbar .txt { opacity: .8; min-width: 0; }
.toolbar .grow { flex: 1; }
.toolbar .msg { font-weight: 600; white-space: nowrap; }
.toolbar button { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; flex: none; font: 650 11pt "Inter", Arial, sans-serif; padding: 8px 16px; border: 1px solid rgba(255,255,255,.55); border-radius: 6px; background: transparent; color: #fff; cursor: pointer; }
.toolbar button.primary { background: #fff; border-color: #fff; color: #003399; }
.toolbar button svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.toolbar button:disabled { opacity: .6; cursor: default; }
.sheet { width: 210mm; margin: 10mm auto; padding: 12mm; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.18); }
h1 { font: 700 18pt/1.15 "Inter", Arial, sans-serif; letter-spacing: -.01em; margin: 0 0 1mm; }
.sub { color: #4A5263; margin: 0 0 4mm; font-size: 10.5pt; }
.meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; border: .3mm solid #9AA1AD; margin-bottom: 4mm; }
.meta div { padding: 2mm 3mm; border-left: .3mm solid #9AA1AD; }
.meta div:first-child { border-left: 0; }
.meta b { display: block; font: 600 14pt/1.1 "IBM Plex Mono", monospace; }
.meta span { color: #4A5263; font-size: 8.5pt; }
.fields { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 3mm 6mm; margin-bottom: 4mm; }
.fields label { font-size: 8.5pt; color: #4A5263; display: block; }
input.f { width: 100%; border: 0; border-bottom: .3mm solid #9AA1AD; background: transparent; font: 10pt "Inter", Arial, sans-serif; color: #14213D; padding: 1mm 0 .6mm; outline: none; }
input.f:focus { background: #EEF2FB; }
.overview { width: 100%; border: .3mm solid #9AA1AD; display: block; }
.legend { font-size: 8pt; color: #4A5263; margin: 1.5mm 0 0; }
h2 { font: 700 13pt/1.2 "Inter", Arial, sans-serif; margin: 6mm 0 2mm; }
table.list { width: 100%; border-collapse: collapse; table-layout: fixed; }
table.list th { font: 600 8pt "Inter", Arial, sans-serif; color: #4A5263; text-align: left; border-bottom: .5mm solid #14213D; padding: 1.5mm 1.5mm; }
table.list td { border-bottom: .3mm solid #9AA1AD; padding: 2mm 1.5mm; vertical-align: top; }
table.list thead { display: table-header-group; }
table.list tr { break-inside: avoid; page-break-inside: avoid; }
.nr { font: 600 12pt/1 "IBM Plex Mono", monospace; color: #fff; width: 9mm; height: 9mm; border-radius: 50%; display: grid; place-items: center; }
.loc b { display: block; font-weight: 600; }
.loc small { display: block; color: #4A5263; margin-top: .6mm; }
.co { font: 500 8.6pt/1.4 "IBM Plex Mono", monospace; }
.co span { color: #6B7385; font-size: 7.8pt; display: block; margin-top: .3mm; }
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
.qleg h3 { font: 700 10.5pt "Inter", Arial, sans-serif; margin: 2mm 0 .5mm; }
.qleg .row { display: grid; grid-template-columns: 13mm 1fr; gap: 2mm; align-items: center; break-inside: avoid; }
.qleg .row img { width: 12mm; height: 6mm; object-fit: contain; }
.qleg .row.z img { height: 8mm; }
.qleg small { color: #4A5263; }
.map-stands { overflow-wrap: anywhere; }
.warnbox { border: .5mm solid #B00020; color: #B00020; border-radius: 1.5mm; padding: 1.5mm 2.5mm; font-weight: 600; margin: 2mm 0; }
.qleg .src { margin-top: auto; color: #4A5263; font-size: 7.6pt; line-height: 1.3; }
/* Druckbereich A4 hochkant: 297 mm minus 2 x 12 mm Rand = 273 mm; 1 mm Luft gegen Rundung der Druck-Engines */
.card { break-before: page; page-break-before: always; height: 272mm; display: flex; flex-direction: column; overflow: hidden; }
.sheet.cardsheet { padding: 12mm; }
/* Kopf als Kasten: links der Posten, rechts Felder zum Ausfüllen mit der Beschriftung in der Ecke (Maintainer) */
.chead { display: grid; grid-template-columns: 1fr 1fr 46mm; border: .6mm solid #14213D; min-height: 22mm; }
.chead > div { position: relative; padding: 2mm 3mm; }
.chead > div + div { border-left: .4mm solid #14213D; }
.chead .post { font: 700 24pt/1 "Inter", Arial, sans-serif; display: flex; align-items: center; }
.chead label { position: absolute; left: 2.5mm; top: 1.5mm; font-size: 8pt; color: #4A5263; }
.chead input.f { border: 0; font-size: 14pt; padding: 7mm 0 0; height: 100%; }
.chead input.f.tbig { font: 600 20pt "IBM Plex Mono", monospace; text-align: center; padding: 6mm 0 0; }
.cloc { margin: 3mm 0 0; font: 600 14pt/1.25 "Inter", Arial, sans-serif; }
.ckind { color: #4A5263; font-size: 10pt; margin: 1mm 0 0; }
.coords { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; margin: 3.5mm 0; }
.coords div { border: .5mm solid #14213D; padding: 2mm 3mm; }
.coords span { display: block; font-size: 8.5pt; color: #4A5263; }
.coords b.sec { color: #4A5263; font-weight: 500; }
.coords b { display: block; font: 600 16pt/1.15 "IBM Plex Mono", monospace; white-space: nowrap; }
.cmap { flex: 1; min-height: 0; border: .3mm solid #9AA1AD; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #F2F1EC; }
.cmap img { width: 100%; height: 100%; object-fit: contain; display: block; }
.cfoot { margin-top: 3.5mm; }
.cfoot h3 { font: 700 11pt "Inter", Arial, sans-serif; margin: 0 0 1.5mm; }
/* Eingesetzte Kräfte als nummerierte Liste, bei vielen Kräften in Spalten */
.nlist { column-gap: 8mm; }
.nlist div { display: flex; align-items: baseline; gap: 2mm; break-inside: avoid; margin-bottom: 2mm; }
.nlist span { font: 600 10.5pt "IBM Plex Mono", monospace; min-width: 6mm; text-align: right; color: #4A5263; }
.nlist input.f { font-size: 11pt; }
@media print {
  body { background: #fff; }
  .toolbar { display: none; }
  .sheet, .sheet.cardsheet { width: auto; margin: 0; padding: 0; box-shadow: none; }
  input.f:focus { background: transparent; }
}
`;

// Verhalten des Druckfensters. Es wird vom öffnenden Fenster aus angehängt statt als Skript ins Druckfenster
// geschrieben, weil die Electron-App eingebettete Skripte per Content-Security-Policy verbietet.
function attachSync(w, savePdf) {
  const doc = w.document;
  doc.addEventListener('input', (e) => {
    const k = e.target.getAttribute('data-k'); if (!k) return;
    doc.querySelectorAll(`[data-k="${k}"]`).forEach((el) => { if (el !== e.target) el.value = e.target.value; });
  });
  doc.getElementById('doprint')?.addEventListener('click', () => {
    // erst drucken, wenn die Schriften geladen sind, sonst setzt der Browser Ersatzschriften ein
    (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(() => w.print());
  });
  // PDF direkt speichern: der Hauptprozess setzt das Druckfenster als PDF und fragt nach dem Speicherort
  const btn = doc.getElementById('dopdf'), msg = doc.getElementById('pmsg');
  btn?.addEventListener('click', async () => {
    btn.disabled = true; msg.textContent = 'PDF wird erstellt …';
    try {
      await (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve());
      const r = await savePdf();
      msg.textContent = r ? `Gespeichert: ${r.name}` : '';
    } catch (e) { msg.textContent = 'Das PDF ließ sich nicht speichern.'; console.warn(e); }
    btn.disabled = false;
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
 * Öffnet das Druckfenster. o: { posts, center, R, tol, withMaps, gray, open, reason, daten, mapComparison, marks (projiziert),
 *   symbolImage(id), gridFor(view, W, H), prepare(box) → Promise mit Kartendaten und optionalem Prüfhinweis }
 * Das Fenster öffnet sofort, damit es nicht als ungefragtes Fenster gilt; die Bilder entstehen danach.
 */
export function openPrintWindow(o) {
  const { posts, center, R, tol, withMaps, gray, marks = [], symbolImage } = o;
  try { checkPrintBudget(posts); } catch (e) { alert(e.message); return; }
  const preview = crypto.randomUUID();
  const w = window.open('', preview);
  if (!w) { alert('Das neue Fenster wurde blockiert. Bitte Pop-ups für diese Seite erlauben.'); return; }
  w.document.write('<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Postenliste wird erstellt …</title></head><body style="font:16px sans-serif;padding:24px">Postenliste wird erstellt …</body></html>');
  w.document.close();
  const pal = gray ? GRAY : LIGHT, dot = (p) => (gray ? '#333333' : p.cat ? LIGHT.post : '#8A909C'); // einheitlich orange wie in der Karte

  // Ausschnitt der Übersicht: Umkreis, alle Posten und alle Markierungen, mit Rand
  let x1 = -(R + tol), y1 = -(R + tol), x2 = R + tol, y2 = R + tol;
  const grow = (x, y, r = 0) => { x1 = Math.min(x1, x - r); y1 = Math.min(y1, y - r); x2 = Math.max(x2, x + r); y2 = Math.max(y2, y + r); };
  posts.forEach((p) => grow(p.x, p.y));
  marks.forEach((pm) => pm.P.forEach(([x, y]) => grow(x, y, pm.m.kind === 'kreis' ? pm.r : 0)));
  const padX = (x2 - x1) * 0.08 + 40, padY = (y2 - y1) * 0.08 + 40;
  x1 -= padX; x2 += padX; y1 -= padY; y2 += padY;

  Promise.resolve(o.prepare ? o.prepare([x1, y1, x2, y2]) : {}).then(({ data, issue }) => {
    const now = new Date();
    const date = now.toLocaleDateString('de-DE') + ', ' + now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const sum = posts.reduce((s, p) => s + p.per, 0);
    const cLL = toGoogle(center.lat, center.lon);
    // Das Band der zulässigen Verschiebung dient nur der Verteilung der Posten und fehlt im Ausdruck; der Radius steht kräftig (Maintainer)
    const common = { R, tol: 0, ringStrong: true, posts, marks, gray, symbolImage, entrances: o.entrances || null };
    // Übersicht: Bildfläche im Seitenverhältnis des Kartenfelds (204 × 164 mm)
    const OW = 1640, OH = 1318, os = Math.min(OW / (x2 - x1), OH / (y2 - y1));
    const ov = { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, s: os };
    // Zeichen und Markierungen in fester Papiergröße: Kartenfeld 205 mm breit, Handkarte etwa 186 mm
    const overview = renderToDataURL(data, ov, OW, OH, { ...common, postScale: 1.7, markScale: OW / 204 / 4, grid: o.gridFor?.(ov, OW, OH), gridLeft: 0, gridTop: 0, labelSize: 13 }, 1.5);
    const reason = o.reason || issue;
    const warn = reason ? `Dichtheit nicht prüfbar. ${esc(reason)}` : o.open ? `Achtung: ${o.open} ${o.open === 1 ? 'Zugang' : 'Zugänge'} ungesperrt.` : '';
    const legendMarks = marks.filter((pm) => pm.m.name || pm.m.kind === 'text').map((pm) => `<div class="row${pm.m.kind === 'zeichen' ? ' z' : ''}"><img src="${swatch(pm.m, gray, symbolImage)}" alt=""><span>${esc(pm.m.kind === 'text' ? pm.m.text : pm.m.name)}<br><small>${esc(KINDS[pm.m.kind])}</small></span></div>`).join('');
    const ring = (() => { const c = document.createElement('canvas'); c.width = 144; c.height = 72; const x = c.getContext('2d'); x.scale(3, 3); x.strokeStyle = pal.thw; x.lineWidth = 2.6; x.setLineDash([6, 3]); x.beginPath(); x.arc(24, 12, 9, 0, Math.PI * 2); x.stroke(); return c.toDataURL(); })();
    const postDot = (() => { const c = document.createElement('canvas'); c.width = 144; c.height = 72; const x = c.getContext('2d'); x.scale(3, 3); x.fillStyle = gray ? '#333' : LIGHT.post; x.beginPath(); x.arc(24, 12, 7, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; x.font = '600 8px "IBM Plex Mono",monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('1', 24, 12.5); return c.toDataURL(); })();
    const hasSymbols = marks.some((pm) => pm.m.kind === 'zeichen');

    const rows = posts.map((p) => {
      const names = Array.from({ length: Math.max(1, p.per) }, (_, i) => `<input class="f" data-k="p${p.n}-n${i}" aria-label="Name Kraft ${i + 1}">`).join('');
      return `<tr>
        <td><span class="nr" style="background:${dot(p)}">${p.n}</span></td>
        <td class="loc"><b>${esc(p.desc.text)}</b><small>${esc(p.desc.kinds)}${p.desc.shift ? ', ' + esc(p.desc.shift) : ''}</small></td>
        <td class="co">${toUTMREF(p.lat, p.lon)}<span>${toGoogle(p.lat, p.lon)}</span></td>
        <td><input class="f" data-k="p${p.n}-funk" aria-label="Funkrufname Posten ${p.n}"></td>
        <td class="names">${names}<small style="color:#4A5263">${p.per} ${p.per === 1 ? 'Kraft' : 'Kräfte'}</small></td>
        <td>${timeField(`p${p.n}-an`)}</td>
      </tr>`;
    }).join('');

    let cards = '';
    if (withMaps) {
      cards = posts.map((p, i) => {
        const cols = p.per <= 3 ? 1 : p.per <= 8 ? 2 : 3;
        const nlist = Array.from({ length: Math.max(1, p.per) }, (_, k) => `<div><span>${k + 1}.</span><input class="f" data-k="p${p.n}-n${k}" aria-label="Name Kraft ${k + 1}"></div>`).join('');
        return `<section class="sheet cardsheet"><div class="card">
          <div class="chead">
            <div class="post">Posten ${p.n}</div>
            <div><label>Funkrufname</label><input class="f" data-k="p${p.n}-funk" aria-label="Funkrufname"></div>
            <div><label>Ankunft gemeldet</label><input class="f tbig" data-k="p${p.n}-an" aria-label="Ankunft gemeldet, Uhrzeit"></div>
          </div>
          <p class="cloc">${esc(p.desc.text)}</p>
          ${reason ? `<div class="warnbox">${warn}</div>` : ''}
          <p class="ckind">${esc(p.desc.kinds)}${p.desc.shift ? ', ' + esc(p.desc.shift) : ''}. Absperrung um ${esc(center.label)}, Radius ${fmt(R)} m.</p>
          <div class="coords">
            <div><span>UTMREF (WGS84)</span><b>${toUTMREF(p.lat, p.lon)}</b></div>
            <div><span>GPS / Google Maps</span><b class="sec">${toGoogle(p.lat, p.lon)}</b></div>
          </div>
          <div class="cmap" data-i="${i}"></div>
          <div class="cfoot"><h3>Eingesetzte Kräfte</h3><div class="nlist" style="columns:${cols}">${nlist}</div></div>
        </div></section>`;
      }).join('');
    }

    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<title>Postenliste ${esc(center.label)}, ${fmt(R)} m</title>
<link rel="stylesheet" href="${FONTS_CSS}">
<style>${CSS}</style></head><body>
<div class="toolbar"><span class="txt">Die erste Seite ist quer. Felder lassen sich vorher ausfüllen oder leer drucken; Namen und Zeiten gleichen sich zwischen Liste und Handkarten ab.</span><span class="grow"></span><span class="msg" id="pmsg" aria-live="polite"></span>${o.savePdf ? `<button id="dopdf" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 19h14"/></svg>PDF speichern</button>` : ''}<button id="doprint" class="primary" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 14h10v6H7z"/></svg>Drucken</button></div>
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
  ${(o.mapComparison || []).map((text) => `<p class="map-stands">${esc(text)}</p>`).join('')}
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
    <thead><tr><th>Nr.</th><th>Ort</th><th>UTMREF, darunter Dezimalgrad</th><th>Funkrufname</th><th>Eingesetzte Kräfte</th><th>Ankunft</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="sum">${posts.length} Posten, ${sum} Einsatzkräfte. Kartendaten © OpenStreetMap-Mitwirkende, ODbL.</p>
</section>
${cards}
</body></html>`;
    w.document.open(); w.document.write(html); w.document.close();
    attachSync(w, () => o.savePdf(preview));
    // Handkarten erst nach dem Satz zeichnen: Das Kartenfeld ist so hoch, wie Kopf, Beschreibung und Kräfteliste Platz
    // lassen. Das Bild bekommt genau dieses Seitenverhältnis und füllt das Feld ohne Leerstreifen (Maintainer).
    return (w.document.fonts?.ready || Promise.resolve()).then(() => {
      for (const box of w.document.querySelectorAll('.cmap[data-i]')) {
        const i = +box.dataset.i, p = posts[i], r = box.getBoundingClientRect();
        const W = 1000, H = Math.max(400, Math.round(W * r.height / Math.max(1, r.width)));
        const v = { cx: p.x, cy: p.y, s: W / 340 }; // 340 m über die Breite des Felds
        // Das Bild entsteht erst hier, damit vorher kein leeres <img> im Feld steht
        const img = w.document.createElement('img');
        img.alt = `Handkarte Posten ${p.n}`;
        img.src = renderToDataURL(data, v, W, H, { ...common, markScale: W / 186 / 4, focus: i, labelSize: 14, grid: o.gridFor?.(v, W, H), gridLeft: 0, gridTop: 0 }, 1.8);
        box.appendChild(img);
      }
    });
  }).catch((e) => { w.document.body.textContent = 'Die Postenliste ließ sich nicht erstellen: ' + String(e.message || e); });
}
