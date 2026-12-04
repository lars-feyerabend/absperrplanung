// Dialog „Regionen“ (ADR-0005, Gestaltung ADR-0007): Spalten wie im Finder von macOS. Jede Ebene des Verzeichnisses
// von Geofabrik steht in einer eigenen Spalte, rechts daneben die Angaben zur gewählten Region mit Laden,
// Aktualisieren, Löschen und dem Fortschritt. Geladene Regionen tragen ein Zeichen; übergeordnete Ebenen zeigen, ob
// darunter alles oder ein Teil geladen ist. Die eigentliche Arbeit macht der Hauptprozess (window.absperr).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mb = (n) => (n >= 1e9 ? (n / 1e9).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' GB' : (n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: n < 1e7 ? 1 : 0 }) + ' MB');
const when = (t) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'unbekannt');
// Geofabrik führt Länder mit englischem Namen; die Bundesländer und Bezirke heißen dort schon deutsch.
export const DE = {
  Europe: 'Europa', Germany: 'Deutschland', Netherlands: 'Niederlande', Belgium: 'Belgien', Luxembourg: 'Luxemburg', France: 'Frankreich',
  Austria: 'Österreich', Switzerland: 'Schweiz', Poland: 'Polen', 'Czech Republic': 'Tschechien', Denmark: 'Dänemark', Italy: 'Italien',
  Spain: 'Spanien', 'United Kingdom': 'Vereinigtes Königreich', Sweden: 'Schweden', Norway: 'Norwegen', Finland: 'Finnland', Hungary: 'Ungarn',
};
const PHASE = { herunterladen: 'Lade herunter', filtern: 'Filtere die Kartendaten', aufbereiten: 'Bereite die Kartendaten auf', packen: 'Packe das Regionspaket', einspielen: 'Spiele die Änderungen ein', prüfen: 'Prüfe die Kartengeneration' };
const ICON = {
  full: '<svg viewBox="0 0 24 24" aria-label="geladen"><circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M8 12.5l3 3 5-6" stroke="#fff" stroke-width="2.2"/></svg>',
  partial: '<svg viewBox="0 0 24 24" aria-label="teilweise geladen"><circle cx="12" cy="12" r="8.2" stroke-width="1.8"/><path d="M12 3.8a8.2 8.2 0 0 1 0 16.4z" fill="currentColor" stroke="none"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
};

export function initRegions({ api, onChange }) {
  const dlg = $('regdlg');
  let regions = [], catalog = null, byId = new Map(), kids = new Map(), path = ['germany'], busy = false, progress = null, dev = false;
  const sizes = new Map(), asked = new Set();
  api.info().then((i) => { dev = !!i.dev; $('regimport').hidden = !dev; });

  // ---------- Zustand der Ebenen: geladen, teilweise, nichts ----------
  function statusOf(id, have, memo) {
    if (memo.has(id)) return memo.get(id);
    let s = 'none';
    if (have.has(id)) s = 'full';
    else {
      const ch = kids.get(id) || [];
      if (ch.length) { const st = ch.map((c) => statusOf(c.id, have, memo)); s = st.every((x) => x === 'full') ? 'full' : st.some((x) => x !== 'none') ? 'partial' : 'none'; }
    }
    memo.set(id, s); return s;
  }
  const ancestors = (id) => { const out = []; for (let c = byId.get(id); c && c.id !== 'europe'; c = byId.get(c.parent)) out.unshift(c.id); return out; };

  api.onProgress((p) => { progress = p; renderProgress(); });
  function renderProgress() {
    const box = dlg.querySelector('.regprog'); if (!box) return;
    box.hidden = !busy;
    if (!busy || !progress) { box.classList.add('indet'); box.querySelector('span').textContent = busy ? 'Bitte warten …' : ''; return; }
    const p = progress, bar = box.querySelector('i'), txt = box.querySelector('span'), label = PHASE[p.phase] || p.phase;
    if (p.phase === 'herunterladen' && p.total) {
      bar.style.transform = `scaleX(${Math.min(1, p.done / p.total)})`; box.classList.remove('indet');
      txt.textContent = p.unit === 'Dateien' ? `${label}: Änderungsdatei ${p.done + 1} von ${p.total}` : `${label}: ${mb(p.done)} von ${mb(p.total)}`;
    } else { bar.style.transform = 'scaleX(1)'; box.classList.add('indet'); txt.textContent = label + ' …'; }
  }

  async function run(what, fn) {
    if (busy) return; busy = true; progress = null; dlg.classList.add('busy'); $('regmsg').textContent = ''; render();
    try { const r = await fn(); $('regmsg').textContent = typeof r === 'string' ? r : ''; } // die Karte erfährt es über window.absperr.onChanged
    catch (e) { $('regmsg').textContent = `${what} hat nicht geklappt: ${String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`; }
    finally { busy = false; progress = null; dlg.classList.remove('busy'); await refresh(); }
  }

  async function refresh() {
    regions = await api.regions();
    $('regbtn').querySelector('span').textContent = regions.length ? `Regionen (${regions.length}) …` : 'Region laden …';
    $('regupdall').hidden = !regions.length;
    $('regcount').textContent = regions.length; // Anzahl der installierten Kartenpakete
    render();
  }

  async function loadCatalog() {
    if (catalog) return true;
    $('regcols').innerHTML = '<p class="reginfo empty">Lade die Regionsliste von Geofabrik …</p>';
    try {
      catalog = (await api.catalog()).map((c) => ({ ...c, name: DE[c.name] || c.name }));
      byId = new Map(catalog.map((c) => [c.id, c])); kids = new Map();
      for (const c of catalog) { if (!kids.has(c.parent)) kids.set(c.parent, []); kids.get(c.parent).push(c); }
      for (const l of kids.values()) l.sort((a, b) => a.name.localeCompare(b.name, 'de'));
      return true;
    } catch { $('regcols').innerHTML = '<p class="reginfo empty">Die Regionsliste ist gerade nicht erreichbar. Bitte die Internetverbindung prüfen.</p>'; return false; }
  }

  function item(c, selected, have, memo) {
    const st = statusOf(c.id, have, memo), n = sizes.get(c.id), hasKids = (kids.get(c.id) || []).length > 0;
    return `<button type="button" role="option" data-id="${esc(c.id)}" aria-selected="${selected}" title="${esc(c.name)}"><span class="rstate">${st === 'none' ? '' : ICON[st]}</span>`
      + `<span class="rname">${esc(c.name)}</span><span class="rsize">${n ? mb(n) : n === null ? '' : '…'}</span>${hasKids ? ICON.chev : ''}</button>`;
  }

  function render() {
    if (!catalog) return;
    const have = new Set(regions.map((r) => r.id)), memo = new Map(), q = $('regq').value.trim().toLowerCase(), cols = [];
    if (q.length >= 2) {
      const hits = catalog.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 60);
      cols.push(`<div class="regcol" role="listbox" aria-label="Treffer">${hits.length ? hits.map((c) => item(c, c.id === path[path.length - 1], have, memo)).join('') : '<p class="empty" style="padding:8px">Keine passende Region.</p>'}</div>`);
    } else {
      let parent = 'europe';
      for (let k = 0; k <= path.length; k++) {
        const list = kids.get(parent) || []; if (!list.length) break;
        cols.push(`<div class="regcol" role="listbox">${list.map((c) => item(c, c.id === path[k], have, memo)).join('')}</div>`);
        if (k === path.length) break;
        parent = path[k];
      }
    }
    cols.push(inspector(have, memo));
    $('regcols').innerHTML = cols.join('');
    $('regcols').scrollLeft = $('regcols').scrollWidth;
    renderProgress();
    // Größen der sichtbaren Einträge nachladen
    // Größen der sichtbaren Einträge nachladen: die gewählte Region zuerst, dann die tiefste Spalte, in kleinen Paketen,
    // damit die ersten Werte nach einem Augenblick stehen und nicht erst nach allen Abfragen
    const shown = [...$('regcols').querySelectorAll('.regcol')].reverse();
    const want = [path[path.length - 1], ...shown.flatMap((c) => [...c.querySelectorAll('button[data-id]')].map((b) => b.dataset.id))]
      .filter((id, i, a) => id && !asked.has(id) && a.indexOf(id) === i);
    if (want.length) { want.forEach((id) => asked.add(id)); fetchSizes(want); }
  }

  async function fetchSizes(ids) {
    for (let i = 0; i < ids.length; i += 8) {
      const part = ids.slice(i, i + 8);
      try { const r = await api.sizes(part); for (const id of part) sizes.set(id, r[id] ?? null); } catch { for (const id of part) sizes.set(id, null); }
      if (dlg.open) render();
    }
  }

  function inspector(have, memo) {
    const id = path[path.length - 1], c = byId.get(id);
    if (!c) return '<aside class="reginfo"><p class="empty">Region wählen.</p></aside>';
    const r = regions.find((x) => x.id === id), st = statusOf(id, have, memo), n = sizes.get(id), ch = kids.get(id) || [];
    const loadedBelow = ch.length ? regions.filter((x) => ancestors(x.id).includes(id) && x.id !== id) : [];
    const rows = [
      ['Größe', n ? `${mb(n)} zum Herunterladen, auf dem Rechner etwa ${mb(n * 1.6)}` : n === null ? 'unbekannt' : 'wird ermittelt …'],
      ['Status', r ? `geladen, Datenstand ${esc(when(r.timestamp))}` : st === 'partial' ? `teilweise: ${loadedBelow.map((x) => esc(x.name)).join(', ')}` : st === 'full' ? 'alle Teile geladen' : 'nicht geladen'],
    ];
    if (ch.length) rows.push(['Enthält', `${ch.length} ${ch.length === 1 ? 'Teilregion' : 'Teilregionen'}`]);
    const acts = r
      ? `<button class="btn act" type="button" data-a="update">Aktualisieren</button><button class="btn act" type="button" data-a="remove">Löschen</button>`
      : `<button class="btn primary act" type="button" data-a="install">Herunterladen</button>`;
    return `<aside class="reginfo"><h4>${esc(c.name)}</h4><div class="rpath">${ancestors(id).slice(0, -1).map((x) => esc(byId.get(x).name)).join(' › ') || 'Europa'}</div>`
      + `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl><div class="acts">${acts}</div>`
      + `${ch.length && !r ? '<p class="muted" style="font-size:12px;margin:10px 0 0">Kleiner und schneller: eine Teilregion links wählen, etwa den eigenen Regierungsbezirk.</p>' : ''}`
      + '<div class="regprog indet" hidden><div class="bar"><i></i></div><span></span></div></aside>';
  }

  $('regcols').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (b) { const id = b.dataset.id; path = $('regq').value.trim().length >= 2 ? ancestors(id) : [...path.slice(0, [...b.parentElement.parentElement.children].indexOf(b.parentElement)), id]; $('regq').value = ''; render(); return; }
    const a = e.target.closest('button[data-a]'); if (!a) return;
    const id = path[path.length - 1], c = byId.get(id), r = regions.find((x) => x.id === id);
    if (a.dataset.a === 'install') run('Das Laden', async () => { const x = await api.install(id); return `${x.name} ist geladen, Datenstand ${when(x.timestamp)}.`; });
    if (a.dataset.a === 'update') run('Das Aktualisieren', async () => { const x = await api.update(id); return x.upToDate ? `${c.name} ist auf dem neuesten Stand.` : `${c.name} ist aktualisiert, Datenstand ${when(x.timestamp)}.`; });
    if (a.dataset.a === 'remove' && r && confirm(`„${r.name}“ mit allen Kartenständen von diesem Rechner löschen? Gespeicherte Planungen können auf diese Kartenstände angewiesen sein.`)) run('Das Löschen', async () => { await api.remove(id); return `${r.name} ist gelöscht.`; });
  });
  $('regupdall').onclick = () => run('Das Aktualisieren', async () => {
    const done = [];
    for (const [i, r] of regions.entries()) { $('regmsg').textContent = `Aktualisiere ${r.name} (${i + 1} von ${regions.length}) …`; const x = await api.update(r.id); done.push(x.upToDate ? `${r.name}: aktuell` : `${r.name}: Stand ${when(x.timestamp)}`); }
    return done.join(' · ');
  });
  $('regq').addEventListener('input', render);
  $('regimport').onclick = () => run('Das Übernehmen', async () => { const r = await api.importFile(); return r ? `${r.name} ist übernommen.` : ''; });
  $('regclose').onclick = () => dlg.close();
  dlg.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });

  refresh();
  return {
    refresh,
    regions: () => regions,
    async open({ select } = {}) {
      if (!dlg.open) dlg.showModal();
      await refresh();
      if (await loadCatalog()) {
        if (select && byId.has(select)) path = ancestors(select);
        else if (!path.every((id) => byId.has(id))) path = ['germany'];
        render();
      }
    },
  };
}
