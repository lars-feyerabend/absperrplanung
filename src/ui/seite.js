// Seitenbereich (ADR-0007): oben fest der Ort-Block, unten fest die Leiste mit Übersicht und Ausdruck,
// dazwischen je Modus ein Bereich. Hier steht nur das Zeichnen dieser Teile; Zustand und Abläufe liegen in main.js.

const $ = (id) => document.getElementById(id);
export const fmt = (n) => n.toLocaleString('de-DE');
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const kraefte = (n) => `${fmt(n)} ${n === 1 ? 'Kraft' : 'Kräfte'}`;

// leer: noch kein Ort oder keine Daten; wahl: Ort steht, Abschätzen oder gleich planen; dann die beiden Modi
const PHASES = ['leer', 'wahl', 'abschaetzen', 'planen'];
const TITLES = { leer: 'Ort', wahl: 'Wie weiter?', abschaetzen: 'Abschätzen', planen: 'Planen' };

/**
 * Zeigt den Bereich des Modus und passt Kopfleiste und Seitenbereich an. Der Seitenbereich liegt als Overlay
 * über der Karte, erscheint erst mit einem Ort und lässt sich zu einer Lasche einklappen.
 */
export function showPhase(ui, o) {
  PHASES.forEach((k) => $('ph-' + k).classList.toggle('on', k === ui));
  $('searchform').hidden = o.hasCenter && !o.searching;
  $('centerbox').hidden = !o.hasCenter || o.searching;
  $('cbtn').textContent = o.hasCenter ? (o.searching ? 'Abbrechen' : 'Ändern') : 'Punkt setzen';
  $('kopfradius').hidden = !o.hasCenter || ui === 'leer';
  $('reestimate').hidden = ui !== 'planen';
  $('ortr').disabled = !!o.radiusLocked;
  $('panel').hidden = !o.hasCenter || o.folded;
  $('paneltab').hidden = !o.hasCenter || !o.folded;
  $('paneltitle').textContent = $('paneltabtext').textContent = TITLES[ui];
  $('panelfoot').hidden = !o.canPrint;
  $('backplan').hidden = !(ui === 'abschaetzen' && o.planned);
  $('mapwrap').classList.toggle('withpanel', o.hasCenter && !o.folded);
}

/** Postenliste mit Herkunft; onSelect(i) bei Klick, Eingabe oder Leertaste. */
export function renderPostList(ul, posts, sel, onSelect, empty) {
  ul.innerHTML = '';
  if (!posts.length) { if (empty) ul.innerHTML = `<li class="empty">${esc(empty)}</li>`; return; }
  posts.forEach((p, i) => {
    const li = document.createElement('li'); li.tabIndex = 0; if (i === sel) li.className = 'sel';
    li.title = p.desc.text; // die Beschreibung ist in der Liste auf zwei Zeilen gekürzt
    const extra = [p.desc.kinds, p.desc.shift, p.origin === 'hand' ? 'von Hand' : p.origin ? 'berechnet' : ''].filter(Boolean).join(', ');
    li.innerHTML = `<span class="pnum" style="background:${p.cat ? `var(--c-${p.cat.id})` : 'var(--muted)'}">${p.n}</span><span class="pname"><span class="pt">${esc(p.desc.text)}</span><small>${esc(extra)}</small></span><span class="pp">${kraefte(p.per)}</span>`;
    li.addEventListener('click', () => onSelect(i));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(i); } });
    ul.appendChild(li);
  });
}

/** Hinweiszeile: eine Zeile je Hinweis, wahlweise mit Knopf ({ text, warn, action: { label, fn } }). */
export function renderHints(el, items) {
  el.innerHTML = '';
  items.forEach((h) => {
    const p = document.createElement('p'); if (h.warn) p.className = 'warn';
    p.textContent = h.text;
    if (h.action) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = h.action.label; b.onclick = h.action.fn; p.append(' ', b); }
    el.appendChild(p);
  });
}
