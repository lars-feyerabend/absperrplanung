// Dialog „Optionen“ (ADR-0007): die Detaileinstellungen der Berechnung, früher im Seitenbereich.
// Ändert die Einstellungen S und die Wegearten in CATS und meldet jede Änderung über onChange.
// Was daraus folgt, entscheidet main.js je nach Modus: Im Abschätzen wird live neu gerechnet, in der
// Planung erscheint nur der Hinweis, dass die Posten nicht mehr zu den Einstellungen passen.
import { CATS } from '../plan.js';
import { PLAN_LIMITS } from '../planung.js';

const $ = (id) => document.getElementById(id);

export function initOptions({ S, save, onChange }) {
  const dlg = $('optdlg');

  function buildCatTable() {
    const tb = $('cats'); tb.innerHTML = '';
    CATS.forEach((c) => {
      const tr = document.createElement('tr'); tr.id = 'cat-' + c.id; if (!c.on) tr.className = 'cat-off';
      tr.innerHTML = `<td><label><input type="checkbox" ${c.on ? 'checked' : ''}>${c.name}</label></td>`
        + `<td class="n" data-k="cnt">0</td><td class="n"><input type="number" min="0" max="${PLAN_LIMITS.peoplePerPost}" step="1" value="${c.per}" aria-label="Kräfte je Posten für ${c.name}"></td>`;
      const cb = tr.querySelector('input[type=checkbox]'), nb = tr.querySelector('input[type=number]');
      cb.addEventListener('change', () => { c.on = cb.checked; tr.className = c.on ? '' : 'cat-off'; save(); onChange(); });
      nb.addEventListener('input', () => {
        c.per = Math.min(PLAN_LIMITS.peoplePerPost, Math.max(0, parseInt(nb.value, 10) || 0));
        if (nb.value && +nb.value !== c.per) nb.value = c.per;
        save(); onChange();
      });
      tb.appendChild(tr);
    });
  }
  function bindNum(id, key, min, max) {
    const el = $(id); el.value = S[key];
    el.addEventListener('input', () => {
      const v = parseFloat(el.value); if (isNaN(v)) return;
      S[key] = Math.min(max, Math.max(min, key === 'minPer' ? Math.trunc(v) : v));
      if (v !== S[key]) el.value = S[key];
      save(); onChange();
    });
  }

  bindNum('tol', 'tol', 0, 100); bindNum('merge', 'merge', 0, 50); bindNum('minper', 'minPer', 0, 10);
  $('bt').checked = !!S.bt; $('bt').addEventListener('change', (e) => { S.bt = e.target.checked; save(); onChange(); });
  $('bthelp').addEventListener('click', (e) => { e.preventDefault(); const t = $('bttext'), on = !t.classList.contains('on'); t.classList.toggle('on', on); e.currentTarget.setAttribute('aria-expanded', String(on)); });
  $('optclose').onclick = () => dlg.close();
  document.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => dlg.showModal()));
  buildCatTable();

  return {
    rebuild: buildCatTable,
    /** Übernimmt geänderte Einstellungen (etwa aus einer geöffneten Planung) in die Felder des Dialogs. */
    sync() { $('tol').value = S.tol; $('merge').value = S.merge; $('minper').value = S.minPer; $('bt').checked = !!S.bt; buildCatTable(); },
    /** Zeigt in der Tabelle, wie viele der angezeigten Posten auf jede Wegeart fallen. */
    counts(posts) { CATS.forEach((c) => { $('cat-' + c.id).querySelector('[data-k=cnt]').textContent = c.on ? posts.filter((p) => p.cat === c).length : '–'; }); },
  };
}
