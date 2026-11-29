// Werkzeugleiste links in der Karte (ADR-0007). Verwandte Werkzeuge teilen sich einen Knopf: Ein Klick nimmt das
// zuletzt gewählte Werkzeug der Gruppe, ein langer Druck (oder ein Rechtsklick) öffnet die Auswahl daneben, wie in
// Zeichenprogrammen üblich. Die Leiste meldet nur, welches Werkzeug gewählt wurde; was es tut, regelt main.js.

const P = {
  select: '<path d="M6 3l12 9-5.5 1.2L15 20l-2.6 1.2-2.5-6.7L6 18z"/>',
  post: '<circle cx="12" cy="12" r="8"/><path d="M12 8.5v7M8.5 12h7"/>',
  linie: '<path d="M5 19L19 5"/>',
  pfeil: '<path d="M5 19L18 6"/><path d="M10 6h8v8"/>',
  flaeche: '<path d="M5 9l6-5 8 5-2 10-11-2z"/>',
  rechteck: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
  kreis: '<circle cx="12" cy="12" r="8"/>',
  text: '<path d="M5 6h14M12 6v13"/>',
  zeichen: '<rect x="4" y="7" width="16" height="10"/><path d="M4 7l16 10M20 7L4 17"/>',
  messen: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
};
const NAMES = { select: 'Auswählen und verschieben', post: 'Posten setzen', linie: 'Linie', pfeil: 'Pfeil', flaeche: 'Fläche', rechteck: 'Rechteck', kreis: 'Kreis', text: 'Text', zeichen: 'Taktisches Zeichen', messen: 'Entfernung messen' };
// Gruppen in der Reihenfolge der Leiste; null trennt Abschnitte
const GROUPS = [['select'], ['post'], null, ['linie', 'pfeil'], ['flaeche', 'rechteck', 'kreis'], ['text'], ['zeichen'], null, ['messen']];
const LONG_MS = 380;
const icon = (t) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[t]}</svg>`;

/**
 * Baut die Leiste in bar auf. onPick(tool) wird bei jeder Wahl aufgerufen, auch wenn dasselbe Werkzeug erneut
 * gewählt wird. Liefert { mark(tool) }, um das aktive Werkzeug anzuzeigen.
 */
export function initTools(bar, flyout, { onPick }) {
  const current = new Map(); // Gruppe (erstes Werkzeug) → zuletzt gewähltes Werkzeug
  const buttons = [];
  let active = 'select';
  for (const g of GROUPS) {
    if (!g) { const s = document.createElement('div'); s.className = 'sep'; bar.appendChild(s); continue; }
    current.set(g[0], g[0]);
    const b = document.createElement('button');
    b.type = 'button'; b.className = g.length > 1 ? 'grp' : ''; b.dataset.group = g[0];
    b.setAttribute('aria-pressed', 'false');
    const title = () => NAMES[current.get(g[0])] + (g.length > 1 ? ' (gedrückt halten für weitere)' : '');
    const paint = () => { const t = current.get(g[0]); b.innerHTML = icon(t); b.title = title(); b.setAttribute('aria-label', NAMES[t]); };
    paint(); buttons.push({ b, g, paint }); bar.appendChild(b);
    let timer = 0, opened = false;
    const open = () => { if (g.length < 2) return; opened = true; showFlyout(b, g); };
    b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; opened = false; clearTimeout(timer); timer = setTimeout(open, LONG_MS); });
    b.addEventListener('pointerup', () => clearTimeout(timer));
    b.addEventListener('pointerleave', () => clearTimeout(timer));
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); open(); });
    b.addEventListener('click', () => { if (opened) return; onPick(current.get(g[0])); });
    b.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); open(); } });
  }
  function showFlyout(anchor, g) {
    flyout.innerHTML = '';
    for (const t of g) {
      const it = document.createElement('button');
      it.type = 'button'; it.setAttribute('role', 'menuitem'); it.innerHTML = icon(t) + `<span>${NAMES[t]}</span>`;
      if (t === current.get(g[0])) it.setAttribute('aria-current', 'true');
      it.onclick = () => { current.set(g[0], t); hide(); for (const x of buttons) if (x.g === g) x.paint(); onPick(t); };
      flyout.appendChild(it);
    }
    // Bezug ist der Kartenbereich, in dem die Auswahl liegt; offsetParent wäre bei verborgener Auswahl leer
    const r = anchor.getBoundingClientRect(), host = flyout.parentElement.getBoundingClientRect();
    flyout.style.left = (r.right - host.left + 8) + 'px'; flyout.style.top = (r.top - host.top) + 'px';
    flyout.hidden = false; flyout.querySelector('[aria-current]')?.focus();
  }
  const hide = () => { flyout.hidden = true; };
  document.addEventListener('pointerdown', (e) => { if (!flyout.hidden && !flyout.contains(e.target)) hide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  return {
    mark(tool) {
      active = tool;
      for (const { b, g, paint } of buttons) {
        if (g.includes(tool)) { current.set(g[0], tool); paint(); }
        b.setAttribute('aria-pressed', String(g.includes(active)));
      }
    },
  };
}
