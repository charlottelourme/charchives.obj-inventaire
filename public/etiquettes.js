// ══════════════════════════════════════════════════════════════════════════════
// ÉTIQUETTES A4 — atelier (admin) uniquement
// Choisir des objets → aperçu des pages A4 → impression (ou PDF via le
// navigateur). Trois formats : grandes (8 par page), moyennes (12), petites (24).
// Chaque carte : bande couleur de l'intention, nom, typologie, prix, signature.
// Les pages d'aperçu sont exactement celles imprimées (mêmes millimètres).
// Dépend des globales d'app.js : IS_ADMIN, state, getVerbes, photoUrl.
// ══════════════════════════════════════════════════════════════════════════════
(function () {
  if (typeof IS_ADMIN === 'undefined' || !IS_ADMIN) return;

  const FORMATS = {
    grandes:  { label: 'grandes · 8 par page',   cols: 2, rows: 4, w: 105, h: 74.25 },
    moyennes: { label: 'moyennes · 12 par page', cols: 3, rows: 4, w: 70,  h: 74.25 },
    petites:  { label: 'petites · 24 par page',  cols: 3, rows: 8, w: 70,  h: 37.125 },
  };
  const opts = { source: 'Disponible', format: 'moyennes', prix: true, photo: true, texte: false, q: '' };
  const picked = new Set();
  let pickedInit = false;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const items = () => (state.collections || []).filter(c => c && (c.type || 'item') === 'item');
  const verbeOf = c => getVerbes().find(v => v.name === c.category) || null;
  const prixTxt = p => (p == null || p === '' || isNaN(Number(p))) ? '' :
    `${Number(p).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`;
  const typo = c => (c.subcategories && c.subcategories[0]) || c.subcategory || c.subcategoryCustom || '';
  const phrase = c => {
    const d = String(c.description || '').trim();
    if (!d) return '';
    const m = d.match(/^[^.!?]{0,140}[.!?]?/);
    return (m ? m[0] : d.slice(0, 140)).trim();
  };
  // Vue détourée en priorité (champ cutout, ou PNG rangé parmi les photos).
  const visual = c => c.cutout || (c.photos || []).find(p => /\.png(\?|$)/i.test(p)) || (c.photos && c.photos[0]) || '';
  // Les noms sont souvent « Titre. Précision. » : le titre va en grand,
  // la précision en petit (si pas de typologie).
  const splitName = c => {
    const n = String(c.name || 'Sans titre').trim();
    const i = n.search(/\.\s/);
    return i > 0 ? [n.slice(0, i), n.slice(i + 1).trim().replace(/\.$/, '')] : [n.replace(/\.$/, ''), ''];
  };

  function sourceList() {
    let list = items();
    if (opts.source === 'Disponible') list = list.filter(c => c.itemStatus === 'Disponible');
    else if (opts.source === 'selection') list = list.filter(c => c.bookmarked);
    else if (opts.source === 'Brouillon') list = list.filter(c => c.itemStatus === 'Brouillon');
    if (opts.q) {
      const q = opts.q.toLowerCase();
      list = list.filter(c => `${c.name} ${c.category} ${typo(c)}`.toLowerCase().includes(q));
    }
    return list;
  }

  function cardHTML(c) {
    const v = verbeOf(c);
    const bg = v?.bgColor || '#E8E4DE', fg = v?.textColor || '#1A1A1A';
    const img = opts.photo && visual(c) ? `<img class="etq-img" alt="" src="${esc(photoUrl(visual(c)))}">` : '';
    const txt = opts.texte && opts.format !== 'petites' && phrase(c) ? `<p class="etq-phrase">${esc(phrase(c))}</p>` : '';
    return `
      <div class="etq-card${img ? ' has-img' : ''}">
        <div class="etq-band" style="background:${esc(bg)};color:${esc(fg)}"><span>${esc(c.category || '')}</span></div>
        <div class="etq-main">
          <div class="etq-text">
            <p class="etq-name" lang="fr">${esc(splitName(c)[0])}</p>
            ${(typo(c) || splitName(c)[1]) ? `<p class="etq-typo" lang="fr">${esc(typo(c) || splitName(c)[1])}</p>` : ''}
            ${txt}
          </div>
          ${img}
          <div class="etq-foot">
            <span class="etq-sign">chacharlatan</span>
            ${opts.prix && prixTxt(c.price) ? `<span class="etq-prix">${esc(prixTxt(c.price))}</span>` : ''}
          </div>
        </div>
      </div>`;
  }

  function pagesHTML() {
    const f = FORMATS[opts.format];
    const per = f.cols * f.rows;
    const chosen = items().filter(c => picked.has(c.id));
    if (!chosen.length) return '<p class="etq-empty">Cochez des objets pour voir l\'aperçu.</p>';
    let html = '';
    for (let i = 0; i < chosen.length; i += per) {
      html += `<section class="etq-page etq-${opts.format}" style="--etq-cols:${f.cols};--etq-rows:${f.rows};--etq-w:${f.w}mm;--etq-h:${f.h}mm">
        ${chosen.slice(i, i + per).map(cardHTML).join('')}
      </section>`;
    }
    return html;
  }

  function render() {
    const ov = document.getElementById('etqOverlay');
    if (!ov) return;
    const list = sourceList();
    if (!pickedInit) { list.forEach(c => picked.add(c.id)); pickedInit = true; }
    ov.querySelector('#etqList').innerHTML = list.map(c => `
      <label class="etq-row">
        <input type="checkbox" data-id="${esc(c.id)}" ${picked.has(c.id) ? 'checked' : ''}>
        <span class="etq-row-name">${esc(c.name || 'Sans titre')}</span>
        <span class="etq-row-prix">${esc(prixTxt(c.price))}</span>
      </label>`).join('') || '<p class="etq-empty">Aucun objet ici.</p>';
    const n = items().filter(c => picked.has(c.id)).length;
    const per = FORMATS[opts.format].cols * FORMATS[opts.format].rows;
    ov.querySelector('#etqCount').textContent = n
      ? `${n} étiquette${n > 1 ? 's' : ''} · ${Math.ceil(n / per)} page${Math.ceil(n / per) > 1 ? 's' : ''} A4`
      : 'aucune étiquette';
    ov.querySelector('#etqPrintBtn').disabled = !n;
    ov.querySelector('#etqPages').innerHTML = pagesHTML();
    fitPreview();
  }

  // L'aperçu garde les vraies dimensions A4 (mm) et se réduit pour tenir à l'écran.
  function fitPreview() {
    const wrap = document.getElementById('etqPreview');
    const pages = document.getElementById('etqPages');
    if (!wrap || !pages) return;
    pages.style.transform = 'none';
    const first = pages.querySelector('.etq-page');
    if (!first) { pages.style.height = ''; return; }
    const k = Math.min(1, (wrap.clientWidth - 24) / first.offsetWidth);
    pages.style.transform = `scale(${k})`;
    pages.style.height = `${pages.scrollHeight * k}px`;
  }

  function open() {
    let ov = document.getElementById('etqOverlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'etqOverlay';
      ov.className = 'etq-overlay';
      ov.innerHTML = `
        <div class="etq-shell">
          <div class="etq-head">
            <span class="etq-title">Étiquettes à imprimer</span>
            <button class="batch-detour-close" id="etqClose" aria-label="Fermer">✕</button>
          </div>
          <div class="etq-body">
            <div class="etq-side">
              <label class="lot-field"><span>Objets</span>
                <select id="etqSource" class="select-minimal">
                  <option value="Disponible">disponibles</option>
                  <option value="selection">ma sélection (*)</option>
                  <option value="Brouillon">brouillons</option>
                  <option value="tous">tous</option>
                </select>
              </label>
              <label class="lot-field"><span>Format</span>
                <select id="etqFormat" class="select-minimal">
                  ${Object.entries(FORMATS).map(([k, f]) => `<option value="${k}" ${k === opts.format ? 'selected' : ''}>${f.label}</option>`).join('')}
                </select>
              </label>
              <div class="lot-options">
                <label><input type="checkbox" id="etqPrix" checked> prix</label>
                <label><input type="checkbox" id="etqPhoto" checked> photo</label>
                <label><input type="checkbox" id="etqTexte"> phrase</label>
              </div>
              <input type="search" id="etqSearch" class="etq-search" placeholder="chercher un objet">
              <div class="etq-allnone">
                <button type="button" class="btn btn-ghost" id="etqAll">tout cocher</button>
                <button type="button" class="btn btn-ghost" id="etqNone">tout décocher</button>
              </div>
              <div class="etq-list" id="etqList"></div>
            </div>
            <div class="etq-preview" id="etqPreview"><div class="etq-pages" id="etqPages"></div></div>
          </div>
          <div class="etq-foot-bar">
            <span class="etq-count" id="etqCount"></span>
            <button class="btn btn-primary" id="etqPrintBtn">Imprimer</button>
          </div>
        </div>`;
      document.body.appendChild(ov);
      const $ = s => ov.querySelector(s);
      $('#etqClose').onclick = () => { ov.style.display = 'none'; document.body.classList.remove('etq-open'); };
      $('#etqSource').onchange = e => { opts.source = e.target.value; picked.clear(); sourceList().forEach(c => picked.add(c.id)); render(); };
      $('#etqFormat').onchange = e => { opts.format = e.target.value; render(); };
      $('#etqPrix').onchange = e => { opts.prix = e.target.checked; render(); };
      $('#etqPhoto').onchange = e => { opts.photo = e.target.checked; render(); };
      $('#etqTexte').onchange = e => { opts.texte = e.target.checked; render(); };
      $('#etqSearch').oninput = e => { opts.q = e.target.value.trim(); render(); };
      $('#etqAll').onclick = () => { sourceList().forEach(c => picked.add(c.id)); render(); };
      $('#etqNone').onclick = () => { sourceList().forEach(c => picked.delete(c.id)); render(); };
      $('#etqList').addEventListener('change', e => {
        const id = e.target?.dataset?.id; if (!id) return;
        e.target.checked ? picked.add(id) : picked.delete(id);
        render();
      });
      $('#etqPrintBtn').onclick = () => print();
      window.addEventListener('resize', fitPreview);
    }
    ov.style.display = 'flex';
    document.body.classList.add('etq-open');
    render();
  }

  // Impression : on copie les pages dans une zone dédiée, seule visible à l'impression.
  async function print() {
    let zone = document.getElementById('etqPrintZone');
    if (!zone) { zone = document.createElement('div'); zone.id = 'etqPrintZone'; document.body.appendChild(zone); }
    zone.innerHTML = pagesHTML();
    await Promise.all([...zone.querySelectorAll('img')].map(img => img.complete ? null :
      new Promise(r => { img.onload = img.onerror = r; setTimeout(r, 4000); })));
    document.body.classList.add('etq-printing');
    window.print();
    setTimeout(() => document.body.classList.remove('etq-printing'), 500);
  }

  window.openEtiquettes = open;

  function bind() {
    const add = (afterId, id, cls, text) => {
      const ref = document.getElementById(afterId);
      if (!ref || document.getElementById(id)) return;
      const b = document.createElement('button');
      b.className = cls; b.id = id; b.type = 'button'; b.textContent = text;
      ref.insertAdjacentElement('afterend', b);
      b.addEventListener('click', () => {
        const d = document.getElementById('hamburgerDrawer'); if (d) d.hidden = true;
        open();
      });
    };
    add('viewStats', 'viewEtiquettes', 'view-tab', 'Étiquettes');
    add('mfnViewStats', 'mfnViewEtiquettes', 'mfn-tool-btn view-tab', 'Étiquettes');
    add('hdBatchDetourBtn', 'hdEtiquettesBtn', 'hd-item', 'Étiquettes à imprimer');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
