// ══════════════════════════════════════════════════════════════════════════════
// AJOUT EN LOT — atelier (admin) uniquement
// On choisit beaucoup de photos d'un coup (même de qualité moyenne) : chaque
// photo devient un objet « Brouillon », à compléter plus tard.
// Pour chaque photo, dans l'ordre :
//   1. éclat + réduction (envoi plus léger depuis le marché)
//   2. envoi de la photo d'origine → l'objet brouillon est créé tout de suite
//      (rien n'est perdu si le téléphone se met en veille ensuite)
//   3. fiche pré-remplie par l'IA (nom, intention, typologie, matières…)
//   4. vue « nappe blanche » : retouche IA (/api/retouch-photo) ; si elle est
//      indisponible, version simple = objet détouré posé sur fond blanc + ombre
//   5. détourage (PNG transparent)
// Vues de l'objet : cutout = détouré · photos[0] = nappe blanche ·
// photos[1] = photo d'origine (mise en scène / contexte).
// Dépend des globales d'app.js : IS_ADMIN, state, api, render, photoUrl,
// getVerbes, getTypologies, ATTRIBUTES_DEF, _boostEclat, _autoDetourAndUpload.
// ══════════════════════════════════════════════════════════════════════════════
(function () {
  if (typeof IS_ADMIN === 'undefined' || !IS_ADMIN) return;

  const MAX_SIDE = 2000;          // px — assez pour une fiche, léger à envoyer
  let running = false, stopAsked = false;

  // ── Outils image ────────────────────────────────────────────────────────────
  async function shrink(blob) {
    try {
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      if (k === 1 && blob.size < 2.5e6) return blob;
      const cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      return await new Promise(r => cv.toBlob(b => r(b || blob), 'image/jpeg', 0.9));
    } catch (e) { return blob; }
  }

  // Version simple de la nappe blanche : PNG détouré centré sur blanc chaud,
  // ombre portée douce sous l'objet. Gratuite, faite dans le navigateur.
  async function nappeSimple(cutoutRef) {
    const img = await new Promise((res, rej) => {
      const i = new Image(); i.crossOrigin = 'anonymous';
      i.onload = () => res(i); i.onerror = rej; i.src = photoUrl(cutoutRef);
    });
    // Le PNG détouré garde souvent tout le cadre d'origine (vide transparent) :
    // on ne garde que la zone réellement occupée par l'objet.
    const box = alphaBox(img);
    const S = 1600, cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#FBFAF7'; ctx.fillRect(0, 0, S, S);
    const k = Math.min((S * 0.72) / box.w, (S * 0.72) / box.h);
    const w = box.w * k, h = box.h * k, x = (S - w) / 2, y = (S - h) / 2 + S * 0.02;
    // ombre au sol
    ctx.save();
    ctx.filter = 'blur(28px)'; ctx.fillStyle = 'rgba(40,35,30,0.20)';
    ctx.beginPath(); ctx.ellipse(S / 2, y + h - h * 0.02, w * 0.42, Math.max(14, h * 0.045), 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // ombre portée légère
    ctx.save();
    ctx.shadowColor = 'rgba(40,35,30,0.16)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 14;
    ctx.drawImage(img, box.x, box.y, box.w, box.h, x, y, w, h);
    ctx.restore();
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92));
    const { filenames } = await api.uploadPhotos([new File([blob], `nappe_${Date.now()}.jpg`, { type: 'image/jpeg' })]);
    return filenames?.[0] || null;
  }

  function alphaBox(img) {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    const k = Math.min(1, 400 / Math.max(W, H));
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return { x: 0, y: 0, w: W, h: H };
    const m = 2; // petite marge pour ne rien couper
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
    return { x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
  }

  // ── Remplissage IA : même correspondance souple que la fiche objet ─────────
  function fromAnalysis(data, presetVerbe) {
    const out = {};
    if (!data) return out;
    if (data.name) out.name = data.name;
    if (data.description) out.description = data.description;
    if (data.price) out.price = Number(data.price) || null;
    const verbes = getVerbes();
    const verbeName = presetVerbe || (verbes.find(v => v.name === data.category) || {}).name || '';
    if (verbeName) out.category = verbeName;
    if (verbeName && data.subcategory) {
      const v = verbes.find(x => x.name === verbeName);
      const t = v ? getTypologies(v).find(t => t.trim().toLowerCase() === String(data.subcategory).trim().toLowerCase()) : null;
      if (t) { out.subcategories = [t]; out.subcategory = t; }
    }
    if (data.attributes && typeof data.attributes === 'object') {
      const attrs = {};
      ['matieres', 'couleurs', 'etat_traces', 'usage', 'origine', 'taille', 'motifs'].forEach(key => {
        const vals = data.attributes[key];
        const def = ATTRIBUTES_DEF[key];
        if (!vals || !vals.length || !def) return;
        const opts = def.options || [];
        const m = vals.map(v => opts.find(o => {
          const a = o.toLowerCase(), b = String(v).toLowerCase();
          return a === b || a.includes(b) || b.includes(a);
        })).filter(Boolean);
        if (m.length) attrs[key] = [...new Set(m)];
      });
      out.attributes = attrs;
    }
    if (Array.isArray(data.keywords)) out.keywords = data.keywords;
    if (Array.isArray(data.univers)) out.univers = data.univers;
    return out;
  }

  async function saveItem(item, patch) {
    const updated = await api.put(`/api/collections/${item.id}`, { ...item, ...patch });
    const idx = state.collections.findIndex(c => c.id === item.id);
    if (idx >= 0) state.collections[idx] = updated;
    return updated;
  }

  // ── Panneau ─────────────────────────────────────────────────────────────────
  function panel() {
    let ov = document.getElementById('lotOverlay');
    if (ov) return ov;
    const verbes = getVerbes();
    ov = document.createElement('div');
    ov.id = 'lotOverlay';
    ov.className = 'batch-detour-overlay lot-overlay';
    ov.innerHTML = `
      <div class="batch-detour-panel lot-panel">
        <div class="batch-detour-header">
          <span class="batch-detour-title">Ajouter en lot</span>
          <button class="batch-detour-close" id="lotClose" aria-label="Fermer">✕</button>
        </div>
        <div class="batch-detour-body lot-body">
          <p class="batch-detour-note">Une photo = un objet. Ils arrivent en brouillon, invisibles sur la vitrine : vous les complétez plus tard.</p>
          <label class="lot-pick">
            <input type="file" id="lotFiles" accept="image/*" multiple>
            <span id="lotPickLabel">Choisir les photos</span>
          </label>
          <div class="lot-fields">
            <label class="lot-field"><span>Intention (facultatif)</span>
              <select id="lotVerbe" class="select-minimal">
                <option value="">l'IA propose</option>
                ${verbes.map(v => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('')}
              </select>
            </label>
            <label class="lot-field"><span>Lieu d'achat</span><input type="text" id="lotLieu" placeholder="ex. Aligre"></label>
            <label class="lot-field"><span>Prix payé pour le lot (€)</span><input type="text" inputmode="decimal" id="lotPrix" placeholder="partagé entre les objets"></label>
          </div>
          <div class="lot-options">
            <label><input type="checkbox" id="lotOptIA" checked> remplir les fiches avec l'IA</label>
            <label><input type="checkbox" id="lotOptNappe" checked> vue nappe blanche</label>
            <label><input type="checkbox" id="lotOptDetour" checked> détourer</label>
          </div>
          <div class="batch-detour-progress" id="lotProgress" style="display:none">
            <div class="batch-detour-bar"><div class="batch-detour-bar-fill" id="lotBarFill"></div></div>
            <div class="batch-detour-status" id="lotStatus"></div>
          </div>
          <ul class="lot-list" id="lotList"></ul>
        </div>
        <div class="batch-detour-footer">
          <button class="btn btn-ghost" id="lotCancel">Fermer</button>
          <button class="btn btn-ghost" id="lotShowDrafts" style="display:none">Voir les brouillons</button>
          <button class="btn btn-primary" id="lotStart" disabled>Lancer</button>
        </div>
      </div>`;
    document.body.appendChild(ov);

    const filesInput = ov.querySelector('#lotFiles');
    const list = ov.querySelector('#lotList');
    const startBtn = ov.querySelector('#lotStart');
    filesInput.addEventListener('change', () => {
      const files = [...filesInput.files];
      ov.querySelector('#lotPickLabel').textContent = files.length
        ? `${files.length} photo${files.length > 1 ? 's' : ''} choisie${files.length > 1 ? 's' : ''}`
        : 'Choisir les photos';
      list.innerHTML = files.map((f, i) => `
        <li class="lot-row" data-i="${i}">
          <img class="lot-thumb" alt="" src="${URL.createObjectURL(f)}">
          <span class="lot-row-status">en attente</span>
        </li>`).join('');
      startBtn.disabled = !files.length || running;
    });
    ov.querySelector('#lotClose').onclick = () => close();
    ov.querySelector('#lotCancel').onclick = () => {
      if (running) { stopAsked = true; ov.querySelector('#lotCancel').textContent = 'Arrêt après cette photo…'; }
      else close();
    };
    ov.querySelector('#lotShowDrafts').onclick = () => {
      close();
      if (typeof setView === 'function') setView('grid');
      state.statusFilter = 'Brouillon';
      render();
    };
    startBtn.onclick = () => run(ov, [...filesInput.files]);
    return ov;
  }

  function close() {
    const ov = document.getElementById('lotOverlay');
    if (ov && !running) ov.remove();       // panneau neuf à chaque ouverture
    else if (ov) ov.style.display = 'none';
  }

  function parsePrix(s) {
    // « 2.400 » = 2400 ; « 1.200,50 » = 1200.5 ; « 12,5 » = 12.5
    s = String(s || '').replace(/[\s€]/g, '');
    if (!s) return null;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(',', '.');
    const n = parseFloat(s);
    return isFinite(n) ? n : null;
  }

  async function run(ov, files) {
    if (running || !files.length) return;
    running = true; stopAsked = false;
    const $ = sel => ov.querySelector(sel);
    const opt = { ia: $('#lotOptIA').checked, nappe: $('#lotOptNappe').checked, detour: $('#lotOptDetour').checked };
    const verbe = $('#lotVerbe').value;
    const lieu = $('#lotLieu').value.trim();
    const prixLot = parsePrix($('#lotPrix').value);
    const prixUnit = prixLot != null ? Math.round((prixLot / files.length) * 100) / 100 : null;
    ['#lotFiles', '#lotVerbe', '#lotLieu', '#lotPrix', '#lotOptIA', '#lotOptNappe', '#lotOptDetour'].forEach(s => { $(s).disabled = true; });
    $('#lotStart').disabled = true;
    $('#lotCancel').textContent = 'Arrêter';
    $('#lotProgress').style.display = '';
    const fill = $('#lotBarFill'), status = $('#lotStatus');
    let done = 0, created = 0, warnings = 0;
    const dateAchat = new Date().toISOString().slice(0, 10);

    for (let i = 0; i < files.length; i++) {
      if (stopAsked) break;
      const row = ov.querySelector(`.lot-row[data-i="${i}"] .lot-row-status`);
      const say = t => { if (row) row.textContent = t; status.textContent = `${i + 1} / ${files.length} · ${t}`; };
      const notes = [];
      try {
        say('préparation de la photo…');
        let blob = await shrink(files[i]);
        blob = await _boostEclat(blob);
        const ext = blob.type === 'image/png' ? 'png' : 'jpg';
        say('envoi…');
        const { filenames } = await api.uploadPhotos([new File([blob], `lot_${Date.now()}_${i}.${ext}`, { type: blob.type || 'image/jpeg' })]);
        const orig = filenames?.[0];
        if (!orig) throw new Error('envoi de la photo impossible');

        let item = await api.post('/api/collections', {
          type: 'item', textContent: '', backgroundColor: '', expositions: [],
          name: 'Sans titre', category: verbe || '', subcategories: [], subcategory: '', subcategoryCustom: '',
          depotVente: false, depotVenteName: '', artiste: false, artisteName: '',
          univers: [], attributes: {}, price: null, itemStatus: 'Brouillon',
          keywords: [], description: '', photos: [orig], cutout: null,
          private: { photos: [], prixAchat: prixUnit, dateAchat: lieu || prixUnit != null ? dateAchat : '', lieuAchat: lieu, location: '', notes: 'Ajouté en lot' }
        });
        state.collections.unshift(item);
        created++;

        if (opt.ia) {
          say('l\'IA remplit la fiche…');
          try {
            const data = await api.post('/api/analyze-photo', { filename: orig });
            if (data && !data.error) item = await saveItem(item, fromAnalysis(data, verbe));
          } catch (e) { notes.push('fiche à remplir'); }
        }

        let nappe = null;
        if (opt.nappe) {
          say('nappe blanche…');
          try {
            const r = await api.post('/api/retouch-photo', { filename: orig });
            nappe = r?.retouchedFilename || null;
          } catch (e) { /* retouche IA indisponible → version simple après détourage */ }
        }

        let cutout = null;
        if (opt.detour || (opt.nappe && !nappe)) {
          say('détourage…');
          const src = nappe || orig;
          try {
            const r = await api.post('/api/enhance-photo', { filename: src });
            cutout = r?.enhancedFilename || null;
          } catch (e) { /* bascule navigateur */ }
          if (!cutout) cutout = await _autoDetourAndUpload(new URL(photoUrl(src), location.href).href, `cutout_${item.id.slice(0, 8)}`);
          if (!cutout) notes.push('détourage raté');
        }

        if (opt.nappe && !nappe && cutout) {
          say('nappe blanche (version simple)…');
          try { nappe = await nappeSimple(cutout); notes.push('nappe simple'); } catch (e) { notes.push('nappe ratée'); }
        }

        const patch = {};
        if (nappe) patch.photos = [nappe, orig];
        if (cutout && opt.detour) patch.cutout = cutout;
        if (Object.keys(patch).length) item = await saveItem(item, patch);

        done++;
        if (notes.length) warnings++;
        if (row) row.textContent = `${item.name || 'Sans titre'}${notes.length ? ' · ' + notes.join(', ') : ''}`;
        if (row && nappe) row.parentElement.querySelector('.lot-thumb').src = photoUrl(nappe);
      } catch (e) {
        console.warn('[lot]', e);
        if (row) row.textContent = `échec : ${e.message || e}`;
      }
      fill.style.width = `${((i + 1) / files.length) * 100}%`;
    }

    running = false;
    status.textContent = `Terminé · ${created} brouillon${created > 1 ? 's' : ''} créé${created > 1 ? 's' : ''}`
      + (done < files.length ? ` · ${files.length - done} échec${files.length - done > 1 ? 's' : ''}` : '')
      + (stopAsked ? ' · arrêté' : '');
    $('#lotCancel').textContent = 'Fermer';
    $('#lotShowDrafts').style.display = created ? '' : 'none';
    render();
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function open() {
    const ov = panel();
    ov.style.display = 'flex';
  }
  window.openAjoutLot = open;
  window._parsePrixFr = parsePrix;
  window._nappeSimple = nappeSimple;

  // ── Boutons : « + lot » à côté de « + objet », et dans le menu téléphone ───
  function bind() {
    const newBtn = document.getElementById('newBtn');
    if (newBtn && !document.getElementById('lotBtn')) {
      const b = document.createElement('button');
      b.className = 'btn btn-ghost lot-btn'; b.id = 'lotBtn'; b.type = 'button';
      b.textContent = '+ lot';
      newBtn.insertAdjacentElement('beforebegin', b);
      b.addEventListener('click', open);
    }
    const hdAdd = document.getElementById('hdAddBtn');
    if (hdAdd && !document.getElementById('hdLotBtn')) {
      const b = document.createElement('button');
      b.className = 'hd-item'; b.id = 'hdLotBtn'; b.type = 'button';
      b.textContent = '+ Ajouter en lot';
      hdAdd.insertAdjacentElement('afterend', b);
      b.addEventListener('click', () => { const d = document.getElementById('hamburgerDrawer'); if (d) d.hidden = true; open(); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
