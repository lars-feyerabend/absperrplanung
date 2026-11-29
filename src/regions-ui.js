// Dialog „Regionen“ (ADR-0005): geladene Regionen mit Stand, Aktualisieren, Löschen; neue Region aus dem
// Verzeichnis von Geofabrik auswählen und laden. Die eigentliche Arbeit macht der Hauptprozess (window.absperr).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mb = (n) => (n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: n < 1e7 ? 1 : 0 }) + ' MB';
const when = (t) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'unbekannt');
// Geofabrik führt Länder mit englischem Namen; die Bundesländer und Bezirke heißen dort schon deutsch.
export const DE = {
  Europe: 'Europa', Germany: 'Deutschland', Netherlands: 'Niederlande', Belgium: 'Belgien', Luxembourg: 'Luxemburg', France: 'Frankreich',
  Austria: 'Österreich', Switzerland: 'Schweiz', Poland: 'Polen', 'Czech Republic': 'Tschechien', Denmark: 'Dänemark', Italy: 'Italien',
  Spain: 'Spanien', 'United Kingdom': 'Vereinigtes Königreich', Sweden: 'Schweden', Norway: 'Norwegen', Finland: 'Finnland', Hungary: 'Ungarn',
};
const PHASE = { herunterladen: 'Lade herunter', filtern: 'Filtere die Kartendaten', aufbereiten: 'Bereite die Kartendaten auf', packen: 'Packe das Regionspaket', einspielen: 'Spiele die Änderungen ein' };

export function initRegions({ api, onChange }) {
  const dlg = $('regdlg');
  let regions = [], catalog = null, byId = new Map(), parent = 'germany', busy = false, dev = false;
  api.info().then((i) => { dev = !!i.dev; $('regimport').hidden = !dev; });

  function progress(p) {
    const box = $('regprog'); box.hidden = false;
    const bar = box.querySelector('i'), txt = box.querySelector('span');
    const label = PHASE[p.phase] || p.phase;
    if (p.phase === 'herunterladen' && p.total) {
      bar.style.transform = `scaleX(${Math.min(1, p.done / p.total)})`; box.classList.remove('indet');
      txt.textContent = p.unit === 'Dateien' ? `${label}: Änderungsdatei ${p.done + 1} von ${p.total}` : `${label}: ${mb(p.done)} von ${mb(p.total)}`;
    } else { bar.style.transform = 'scaleX(1)'; box.classList.add('indet'); txt.textContent = label + ' …'; }
  }
  api.onProgress(progress);

  async function run(what, fn) {
    if (busy) return; busy = true; dlg.classList.add('busy'); $('regmsg').textContent = '';
    try { const r = await fn(); $('regmsg').textContent = typeof r === 'string' ? r : ''; await refresh(); } // die Karte erfährt es über window.absperr.onChanged
    catch (e) { $('regmsg').textContent = `${what} hat nicht geklappt: ${String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`; }
    finally { busy = false; dlg.classList.remove('busy'); $('regprog').hidden = true; }
  }

  async function refresh() {
    regions = await api.regions();
    const ul = $('reglist'); ul.innerHTML = '';
    if (!regions.length) ul.innerHTML = '<li class="empty">Noch keine Region geladen.</li>';
    for (const r of regions) {
      const li = document.createElement('li');
      li.innerHTML = `<div><b>${esc(r.name)}</b><small>Datenstand ${esc(when(r.timestamp))}</small></div><div class="acts"><button class="btn" data-a="update" type="button">Aktualisieren</button><button class="btn" data-a="remove" type="button">Löschen</button></div>`;
      li.querySelector('[data-a=update]').onclick = () => run('Das Aktualisieren', async () => { const n = await api.update(r.id); return n.upToDate ? `${r.name} ist auf dem neuesten Stand.` : `${r.name} ist aktualisiert, Datenstand ${when(n.timestamp)}.`; });
      li.querySelector('[data-a=remove]').onclick = () => { if (confirm(`„${r.name}“ von diesem Rechner löschen? Zum Planen dort müsste die Region neu geladen werden.`)) run('Das Löschen', async () => { await api.remove(r.id); return `${r.name} ist gelöscht.`; }); };
      ul.appendChild(li);
    }
    $('regbtn').textContent = regions.length ? `Regionen (${regions.length})` : 'Region laden';
    renderCatalog();
  }

  async function loadCatalog() {
    if (catalog) return true;
    $('regcat').innerHTML = '<li class="empty">Lade die Regionsliste von Geofabrik …</li>';
    try { catalog = (await api.catalog()).map((c) => ({ ...c, name: DE[c.name] || c.name })); byId = new Map(catalog.map((c) => [c.id, c])); return true; }
    catch { $('regcat').innerHTML = '<li class="empty">Die Regionsliste ist gerade nicht erreichbar. Bitte die Internetverbindung prüfen.</li>'; return false; }
  }
  const children = (id) => catalog.filter((c) => c.parent === id).sort((a, b) => a.name.localeCompare(b.name, 'de'));

  function renderCatalog() {
    if (!catalog) return;
    const ul = $('regcat'), q = $('regq').value.trim().toLowerCase(), have = new Set(regions.map((r) => r.id));
    let items;
    if (q.length >= 2) {
      items = catalog.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 40);
      $('regcrumbs').innerHTML = '';
    } else {
      items = children(parent);
      const path = []; for (let c = byId.get(parent); c; c = byId.get(c.parent)) path.unshift(c);
      $('regcrumbs').innerHTML = path.map((c, i) => i === path.length - 1 ? `<span>${esc(c.name)}</span>` : `<button type="button" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join(' › ');
      $('regcrumbs').querySelectorAll('button').forEach((b) => { b.onclick = () => { parent = b.dataset.id; renderCatalog(); }; });
    }
    ul.innerHTML = items.length ? '' : '<li class="empty">Keine passende Region.</li>';
    for (const c of items) {
      const li = document.createElement('li'), sub = children(c.id).length;
      const where = q.length >= 2 && byId.get(c.parent) ? `<small>${esc(byId.get(c.parent).name)}</small>` : '';
      li.innerHTML = `<div>${sub ? `<button type="button" class="open" data-a="open">${esc(c.name)} ›</button>` : `<span>${esc(c.name)}</span>`}${where}</div>`
        + (have.has(c.id) ? '<span class="have">geladen</span>' : '<button class="btn" data-a="pick" type="button">Laden …</button>');
      li.querySelector('[data-a=open]')?.addEventListener('click', () => { parent = c.id; $('regq').value = ''; renderCatalog(); });
      li.querySelector('[data-a=pick]')?.addEventListener('click', () => pick(c.id));
      ul.appendChild(li);
    }
  }

  async function pick(id) {
    const c = byId.get(id), box = $('regpick'); if (!c) return;
    box.hidden = false; box.innerHTML = `<p><b>${esc(c.name)}</b>: Größe wird ermittelt …</p>`;
    let size = null; try { size = await api.size(id); } catch { /* ohne Größe weiter */ }
    box.innerHTML = `<p><b>${esc(c.name)}</b> laden${size ? `: ${mb(size)}` : ''} von download.geofabrik.de. Danach bereitet die App die Daten auf; das dauert je nach Größe eine bis mehrere Minuten. Auf dem Rechner bleiben dafür etwa ${size ? mb(size * 1.6) : 'das Anderthalbfache'}.</p>`
      + '<div class="acts"><button class="primary small" type="button" data-a="go">Laden</button><button class="btn" type="button" data-a="no">Abbrechen</button></div>';
    box.querySelector('[data-a=no]').onclick = () => { box.hidden = true; };
    box.querySelector('[data-a=go]').onclick = () => { box.hidden = true; run('Das Laden', async () => { const r = await api.install(id); return `${r.name} ist geladen, Datenstand ${when(r.timestamp)}.`; }); };
    box.scrollIntoView({ block: 'nearest' });
  }

  $('regq').addEventListener('input', renderCatalog);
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
        if (select && byId.has(select)) { parent = byId.get(select).parent || 'europe'; renderCatalog(); pick(select); }
        else { if (!byId.has(parent)) parent = 'europe'; renderCatalog(); }
      }
    },
  };
}
