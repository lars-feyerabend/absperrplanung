// Seitenbereich (ADR-0007): oben fest der Ort-Block, unten fest die Leiste mit Übersicht und Ausdruck,
// dazwischen je Modus ein Bereich. Hier steht nur das Zeichnen dieser Teile; Zustand und Abläufe liegen in main.js.

const $ = (id) => document.getElementById(id);
export const fmt = (n) => n.toLocaleString('de-DE');
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const kraefte = (n) => `${fmt(n)} ${n === 1 ? 'Kraft' : 'Kräfte'}`;

// leer: noch kein Ort oder keine Daten; wahl: Ort steht, Abschätzen oder gleich planen; dann die beiden Modi
const PHASES = ['leer', 'wahl', 'abschaetzen', 'planen'];
const TITLES = { leer: 'Ort', wahl: 'Wie weiter?', abschaetzen: 'Abschätzen', planen: 'Planen' };

export const TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

/**
 * Zeigt den Bereich des Modus und passt Kopfleiste und Seitenleiste an. Die Suche erscheint erst, wenn eine Region
 * geladen ist; die Seitenleiste erst mit einem Ort, ein- und ausblendbar über den Knopf rechts in der Kopfleiste.
 */
export function showPhase(ui, o) {
  PHASES.forEach((k) => $('ph-' + k).classList.toggle('on', k === ui));
  $('searchform').parentElement.hidden = !o.hasRegions;
  $('searchform').hidden = o.hasCenter && !o.searching;
  $('centerbox').hidden = !o.hasCenter || o.searching;
  $('searchcancel').hidden = !(o.hasCenter && o.searching);
  $('kopfradius').hidden = !o.hasCenter || ui === 'leer';
  $('reestimate').hidden = ui !== 'planen';
  $('ortr').disabled = !!o.radiusLocked;
  $('panel').hidden = !o.hasCenter || o.folded;
  $('sidetoggle').hidden = !o.hasCenter;
  $('sidetoggle').setAttribute('aria-pressed', String(!o.folded));
  $('paneltitle').textContent = TITLES[ui];
  $('paneltitle').parentElement.hidden = ui === 'planen'; // in der Planung führt die Werkzeugzeile, eine Überschrift „Planen“ wäre doppelt
  $('panelfoot').hidden = !o.canPrint;
  $('backplan').hidden = !(ui === 'abschaetzen' && o.planned);
  $('t-seal').hidden = ui !== 'planen';
}

/** Postenliste mit Herkunft; onSelect(i) bei Klick, Eingabe oder Leertaste, onDelete(i) über den Mülleimer. */
export function renderPostList(ul, posts, sel, onSelect, empty, onDelete) {
  ul.innerHTML = '';
  if (!posts.length) { if (empty) ul.innerHTML = `<li class="empty">${esc(empty)}</li>`; return; }
  posts.forEach((p, i) => {
    const li = document.createElement('li'); li.tabIndex = 0; if (i === sel) li.className = 'sel';
    li.title = p.desc.text; // die Beschreibung ist in der Liste auf zwei Zeilen gekürzt
    const extra = [p.desc.kinds, p.desc.shift, p.origin === 'hand' ? 'von Hand' : p.origin ? 'berechnet' : ''].filter(Boolean).join(', ');
    li.innerHTML = `<span class="pnum${p.cat ? '' : ' free'}">${p.n}</span><span class="pname"><span class="pt">${esc(p.desc.text)}</span><small>${esc(extra)}</small></span><span class="pp">${kraefte(p.per)}</span>`
      + (onDelete ? `<button class="rowdel" type="button" aria-label="Posten ${p.n} löschen" title="Löschen">${TRASH}</button>` : '');
    li.querySelector('.rowdel')?.addEventListener('click', (e) => { e.stopPropagation(); onDelete(i); });
    li.addEventListener('click', () => onSelect(i));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(i); } });
    ul.appendChild(li);
  });
}

/** Hinweiszeile: eine Zeile je Hinweis, wahlweise mit Knöpfen ({ text, warn, action | actions: [{ label, fn, disabled }] }). */
export function renderHints(el, items) {
  el.innerHTML = '';
  items.forEach((h) => {
    const p = document.createElement('p'); if (h.warn) p.className = 'warn';
    p.textContent = h.text;
    const actions = h.actions || (h.action ? [h.action] : []);
    // Mehrere Knöpfe passen nicht neben den Text; sie rücken unter ihn, statt ihn auf Buchstabenbreite zu drücken.
    if (actions.length > 1) p.classList.add('stack');
    for (const a of actions) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = a.label; b.onclick = a.fn;
      if (a.disabled) b.disabled = true;
      p.append(' ', b);
    }
    el.appendChild(p);
  });
}
