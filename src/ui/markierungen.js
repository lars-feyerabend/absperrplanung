// Markierungen im Seitenbereich (ADR-0007): Liste und Eigenschaften der gewählten Markierung.
// Hier steht nur das Zeichnen; Änderungen meldet onChange(feld, wert), main.js übernimmt sie samt Rückgängig.
import { PALETTE, colorById } from '../palette.js';
import { KINDS, HAS_FILL } from '../marks.js';
import { esc, TRASH } from './seite.js';

export function renderMarkList(ul, marks, sel, onSelect, onDelete) {
  ul.innerHTML = '';
  if (!marks.length) { ul.innerHTML = '<li class="empty">Noch keine Markierungen. Die Werkzeuge dafür stehen links in der Karte.</li>'; return; }
  marks.forEach((m, i) => {
    const li = document.createElement('li'); li.tabIndex = 0; if (i === sel) li.className = 'sel';
    const icon = m.kind === 'zeichen' ? `<img class="msym" src="assets/zeichen/farbe/${esc(m.symbol)}.png" alt="">` : `<span class="mswatch" style="background:${colorById(m.color).color}"></span>`;
    li.innerHTML = `${icon}<span class="mname">${esc(m.name || KINDS[m.kind])}<small>${KINDS[m.kind]}</small></span>`
      + (onDelete ? `<button class="rowdel" type="button" aria-label="Markierung löschen" title="Löschen">${TRASH}</button>` : '');
    li.querySelector('.rowdel')?.addEventListener('click', (e) => { e.stopPropagation(); onDelete(i); });
    li.addEventListener('click', () => onSelect(i));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(i); } });
    ul.appendChild(li);
  });
}

const seg = (field, cur, opts) => `<div class="seg" role="group" data-f="${field}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;

/** Eigenschaften der gewählten Markierung; leer, wenn keine gewählt ist. */
export function renderMarkEditor(el, m, { onChange, onDelete, onSymbol }) {
  if (!m) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  if (m.kind === 'zeichen') {
    el.innerHTML = `<h4>Taktisches Zeichen bearbeiten</h4>
      <div class="mfield zrow"><img class="zbig" src="assets/zeichen/farbe/${esc(m.symbol)}.png" alt=""><button type="button" class="btn" id="zchange">Anderes Zeichen …</button></div>
      <div class="mfield"><label for="mname">Name (als Tooltip in der Karte und in der Legende)</label><input id="mname" type="text" value="${esc(m.name)}"></div>
      <div class="mfield"><span class="mlabel">Größe</span>${seg('size', m.size, [['s', 'Klein'], ['m', 'Mittel'], ['l', 'Groß']])}</div>
      <div class="mfield acts"><button type="button" class="btn" id="mdel">Löschen</button><span class="muted">Zum Verschieben ziehen.</span></div>`;
    el.querySelector('#mname').addEventListener('input', (e) => onChange('name', e.target.value));
    el.querySelectorAll('.seg').forEach((g) => g.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => onChange(g.dataset.f, b.dataset.v, true))));
    el.querySelector('#zchange').addEventListener('click', onSymbol);
    el.querySelector('#mdel').addEventListener('click', onDelete);
    return;
  }
  const isText = m.kind === 'text';
  el.innerHTML = `<h4>${KINDS[m.kind]} bearbeiten</h4>
    <div class="mfield">${isText
      ? `<label for="mtext">Text</label><textarea id="mtext" rows="2">${esc(m.text)}</textarea>`
      : `<label for="mname">Name (steht an der Markierung und in der Legende)</label><input id="mname" type="text" value="${esc(m.name)}">`}</div>
    <div class="mfield"><span class="mlabel">Farbe</span><div class="swatches" role="group" aria-label="Farbe">${PALETTE.map((c) => `<button type="button" data-c="${c.id}" aria-pressed="${c.id === m.color}" aria-label="${c.name}" title="${c.name}" style="background:${c.color}"></button>`).join('')}</div></div>
    ${HAS_FILL.has(m.kind) ? `<div class="mfield"><span class="mlabel">Füllung</span>${seg('fill', m.fill, [['keine', 'Keine'], ['transparent', 'Halbtransparent'], ['schraffur', 'Schraffiert']])}</div>` : ''}
    ${!isText ? `<div class="mfield"><span class="mlabel">Linie</span>${seg('line', m.line, [['voll', 'Durchgezogen'], ['gestrichelt', 'Gestrichelt']])}</div>` : ''}
    ${m.kind === 'pfeil' ? `<div class="mfield"><span class="mlabel">Pfeilspitze</span>${seg('arrow', m.arrow, [['ende', 'Am Ende'], ['beide', 'An beiden Enden']])}</div>` : ''}
    ${m.kind === 'kreis' ? `<div class="mfield inline"><label for="mr">Radius (m)</label><input id="mr" type="number" min="1" max="20000" step="5" value="${Math.round(m.r)}"></div>` : ''}
    <div class="mfield acts"><button type="button" class="btn" id="mdel">Löschen</button><span class="muted">${['linie', 'pfeil', 'flaeche'].includes(m.kind) ? 'Eckpunkte ziehen; Doppelklick auf eine Kante fügt einen ein.' : 'Anfasser ziehen, um die Form zu ändern.'}</span></div>`;
  el.querySelector('#mname')?.addEventListener('input', (e) => onChange('name', e.target.value));
  el.querySelector('#mtext')?.addEventListener('input', (e) => onChange('text', e.target.value));
  el.querySelector('#mr')?.addEventListener('input', (e) => { const v = parseFloat(e.target.value); if (v > 0) onChange('r', v); });
  el.querySelectorAll('.swatches button').forEach((b) => b.addEventListener('click', () => onChange('color', b.dataset.c, true)));
  el.querySelectorAll('.seg').forEach((g) => g.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => onChange(g.dataset.f, b.dataset.v, true))));
  el.querySelector('#mdel').addEventListener('click', onDelete);
}
