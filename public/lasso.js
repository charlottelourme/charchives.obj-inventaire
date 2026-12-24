// ══════════════════════════════════════════════════════════════════════════════
// DÉTOURAGE AU LASSO — secours quand le détourage automatique rate un objet.
// Au doigt (téléphone) ou à la souris :
//   · Lasso : on entoure l'objet sans lever → ce qui ressemble au fond, à
//     l'intérieur du tracé et relié au bord du tracé, est retiré tout seul.
//   · + / − : pinceau pour rajouter ou retirer à la main.
//   · Annuler (8 pas) · Tout remettre.
// « Valider » fabrique le PNG détouré (recadré sur l'objet) et, si coché,
// refait la vue « nappe blanche » à partir de ce PNG.
// Principe du lasso repris de l'app de Chrystyna, réécrit pour chacharlatan.
// API : openLasso(sources, startIndex, onDone(blobPng, { nappe, sourceIndex }))
//       sources = adresses complètes des photos de l'objet (une bande de
//       miniatures permet de choisir celle à détourer).
// ══════════════════════════════════════════════════════════════════════════════
(function () {
  const WORK = 1400, ANALYSE = 700, FULL = 2000, UNDO = 8;
  const BRUSH = { fin: 0.012, moyen: 0.03, large: 0.07 };
  const TOL = { aucun: 0, serre: 16, normal: 28, large: 44 };  // aucun = garder tout l'intérieur du tracé
  const cv = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const load = src => new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = ko; i.src = src; });

  async function openLasso(sources, start, onDone) {
    if (typeof sources === 'string') sources = [sources];
    const idx = Math.max(0, Math.min(sources.length - 1, start | 0));
    const src = sources[idx];
    const ov = document.createElement('div');
    ov.className = 'lasso-overlay';
    ov.innerHTML = `
      <div class="lasso-shell">
        <div class="lasso-head">
          <span class="lasso-title">Détourer au lasso</span>
          <button class="batch-detour-close" data-x aria-label="Fermer">✕</button>
        </div>
        <div class="lasso-stage"><canvas class="lasso-canvas"></canvas><p class="lasso-wait">un instant…</p></div>
        <div class="lasso-tools">
          ${sources.length > 1 ? `<div class="lasso-row lasso-strip"><span class="lasso-lbl">photo</span>${sources.map((u, i) =>
            `<button type="button" class="lasso-thumb${i === idx ? ' is-on' : ''}" data-src="${i}" aria-label="Photo ${i + 1}"><img alt="" src="${u.replace(/"/g, '&quot;')}"></button>`).join('')}</div>` : ''}
          <p class="lasso-tip" data-tip></p>
          <div class="lasso-row">
            <button type="button" class="lasso-chip" data-tool="lasso">lasso</button>
            <button type="button" class="lasso-chip" data-tool="garder">+ ajouter</button>
            <button type="button" class="lasso-chip" data-tool="retirer">− retirer</button>
          </div>
          <div class="lasso-row" data-brushrow>
            <span class="lasso-lbl">pinceau</span>
            ${Object.keys(BRUSH).map(k => `<button type="button" class="lasso-chip" data-brush="${k}">${k}</button>`).join('')}
          </div>
          <div class="lasso-row" data-tolrow hidden>
            <span class="lasso-lbl">fond retiré</span>
            ${Object.keys(TOL).map(k => `<button type="button" class="lasso-chip" data-tol="${k}">${k === 'serre' ? 'serré' : k}</button>`).join('')}
          </div>
          <div class="lasso-row">
            <button type="button" class="lasso-chip" data-undo>annuler</button>
            <button type="button" class="lasso-chip" data-reset>tout remettre</button>
            <label class="lasso-check"><input type="checkbox" data-nappe checked> refaire la nappe blanche</label>
          </div>
          <p class="lasso-err" data-err></p>
          <div class="lasso-row lasso-end">
            <button type="button" class="btn btn-ghost" data-x>Annuler</button>
            <button type="button" class="btn btn-primary" data-ok>Valider</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const $ = s => ov.querySelector(s), $$ = s => [...ov.querySelectorAll(s)];
    const close = () => { removeEventListener('resize', fit); ov.remove(); };
    $$('[data-x]').forEach(b => b.onclick = close);
    $$('[data-src]').forEach(b => b.onclick = () => {
      const i = +b.dataset.src; if (i === idx) return;
      close(); openLasso(sources, i, onDone);
    });

    let photo;
    try { photo = await load(src); }
    catch (e) { $('.lasso-wait').textContent = 'La photo n\'a pas pu être chargée.'; return; }
    $('.lasso-wait').remove();

    const L = photo.naturalWidth, H = photo.naturalHeight, K = Math.min(1, WORK / Math.max(L, H));
    const W = Math.round(L * K), Hh = Math.round(H * K);
    const view = $('.lasso-canvas'), vx = view.getContext('2d');
    view.width = W; view.height = Hh;
    function fit() {
      const st = view.parentElement, k = Math.min((st.clientWidth - 2) / W, (st.clientHeight - 2) / Hh);
      view.style.width = `${Math.round(W * k)}px`; view.style.height = `${Math.round(Hh * k)}px`;
    }
    fit(); addEventListener('resize', fit);

    const img = cv(W, Hh), ix = img.getContext('2d', { willReadFrequently: true });
    ix.drawImage(photo, 0, 0, W, Hh);
    // Masque = calque blanc ; opaque = on garde.
    const mask = cv(W, Hh), mx = mask.getContext('2d', { willReadFrequently: true });
    const piece = cv(W, Hh), px = piece.getContext('2d');
    const reset = () => { mx.globalCompositeOperation = 'source-over'; mx.clearRect(0, 0, W, Hh); mx.fillStyle = '#fff'; mx.fillRect(0, 0, W, Hh); };
    reset();

    let path = null, raf = 0;
    const draw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        // damier discret = transparence ; photo d'origine en très pâle dessous
        vx.fillStyle = '#fff'; vx.fillRect(0, 0, W, Hh);
        vx.globalAlpha = 0.22; vx.drawImage(img, 0, 0); vx.globalAlpha = 1;
        px.globalCompositeOperation = 'source-over'; px.clearRect(0, 0, W, Hh); px.drawImage(img, 0, 0);
        px.globalCompositeOperation = 'destination-in'; px.drawImage(mask, 0, 0);
        vx.drawImage(piece, 0, 0);
        if (path && path.length > 1) {
          vx.lineWidth = Math.max(2, W / 300); vx.lineJoin = 'round'; vx.setLineDash([W / 90, W / 130]);
          vx.beginPath(); path.forEach(([a, b], i) => i ? vx.lineTo(a, b) : vx.moveTo(a, b));
          vx.strokeStyle = '#fff'; vx.lineDashOffset = 0; vx.stroke();
          vx.strokeStyle = '#1A1A1A'; vx.lineDashOffset = W / 90; vx.stroke(); vx.setLineDash([]);
        }
      });
    };
    draw();

    let tool = 'lasso', brush = 'moyen', tol = 'normal', last = null;
    const stack = [];
    const sync = () => {
      $$('[data-tool]').forEach(b => b.classList.toggle('is-on', b.dataset.tool === tool));
      $$('[data-brush]').forEach(b => b.classList.toggle('is-on', b.dataset.brush === brush));
      $$('[data-tol]').forEach(b => b.classList.toggle('is-on', b.dataset.tol === tol));
      $('[data-brushrow]').hidden = tool === 'lasso';
      $('[data-tolrow]').hidden = !last;
      $('[data-undo]').disabled = !stack.length;
      $('[data-tip]').textContent = tool === 'lasso'
        ? 'Entourez l\'objet avec le doigt ou la souris, sans lever : le fond s\'efface tout seul. Corrigez ensuite avec + et −.'
        : tool === 'garder' ? 'Passez sur ce qui manque à l\'objet.' : 'Passez sur ce qui doit disparaître.';
    };
    const remember = () => { stack.push(mx.getImageData(0, 0, W, Hh)); if (stack.length > UNDO) stack.shift(); };
    $$('[data-tool]').forEach(b => b.onclick = () => { tool = b.dataset.tool; sync(); });
    $$('[data-brush]').forEach(b => b.onclick = () => { brush = b.dataset.brush; sync(); });
    $$('[data-tol]').forEach(b => b.onclick = () => {
      tol = b.dataset.tol;
      if (last) { mx.putImageData(last.before, 0, 0); lasso(last.path); draw(); }
      sync();
    });
    $('[data-undo]').onclick = () => { const d = stack.pop(); if (d) { mx.putImageData(d, 0, 0); last = null; draw(); } sync(); };
    $('[data-reset]').onclick = () => { remember(); last = null; reset(); draw(); sync(); };
    sync();

    const pt = e => {
      const r = view.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * Hh];
    };
    const thick = () => BRUSH[brush] * Math.max(W, Hh);
    const stroke = (a, b) => {
      mx.globalCompositeOperation = tool === 'garder' ? 'source-over' : 'destination-out';
      mx.strokeStyle = '#fff'; mx.lineWidth = thick(); mx.lineCap = mx.lineJoin = 'round';
      mx.beginPath(); mx.moveTo(...a); mx.lineTo(...b); mx.stroke();
      mx.globalCompositeOperation = 'source-over'; draw();
    };
    let prev = null;
    view.onpointerdown = e => {
      e.preventDefault();
      try { view.setPointerCapture(e.pointerId); } catch (_) {}
      remember(); prev = pt(e);
      if (tool === 'lasso') path = [prev]; else { last = null; stroke(prev, prev); }
      sync();
    };
    view.onpointermove = e => {
      if (!prev) return;
      const evs = e.getCoalescedEvents?.() || [];
      for (const c of evs.length ? evs : [e]) { const n = pt(c); if (path) path.push(n); else stroke(prev, n); prev = n; }
      if (path) draw();
    };
    view.onpointerup = view.onpointercancel = () => {
      prev = null; if (!path) return;
      const p = path; path = null;
      if (p.length < 8) { stack.pop(); draw(); sync(); return; }
      last = { path: p, before: stack[stack.length - 1] };
      lasso(p); draw(); sync();
    };

    // ── Lasso automatique ────────────────────────────────────────────────────
    // Les couleurs sous le tracé = modèle du fond. On « remplit » depuis le bord
    // du tracé vers l'intérieur tout ce qui ressemble au fond ; on s'arrête au
    // bord de l'objet, là où la couleur change. Les miettes isolées sont retirées.
    let small = null;
    function lasso(p) {
      const A = Math.min(1, ANALYSE / Math.max(W, Hh)), aw = Math.max(1, Math.round(W * A)), ah = Math.max(1, Math.round(Hh * A)), n = aw * ah;
      if (!small) { const t = cv(aw, ah), tx = t.getContext('2d', { willReadFrequently: true }); tx.drawImage(img, 0, 0, aw, ah); small = tx.getImageData(0, 0, aw, ah).data; }
      const P = small;
      const z = cv(aw, ah), zx = z.getContext('2d', { willReadFrequently: true });
      zx.beginPath(); p.forEach(([a, b], i) => i ? zx.lineTo(a * A, b * A) : zx.moveTo(a * A, b * A)); zx.closePath();
      zx.fillStyle = '#fff'; zx.fill();
      const zd = zx.getImageData(0, 0, aw, ah).data, inside = new Uint8Array(n);
      for (let i = 0; i < n; i++) inside[i] = zd[i * 4 + 3] > 127 ? 1 : 0;
      if (!TOL[tol]) { paint(inside, aw, ah); return; }   // « aucun » : on garde tout l'intérieur
      // couleurs du fond sous le tracé (seules les fréquentes comptent)
      const seen = new Map(); let total = 0;
      for (let k = 1; k < p.length; k++) {
        const [a0, b0] = p[k - 1], [a1, b1] = p[k], steps = Math.max(1, Math.ceil(Math.hypot(a1 - a0, b1 - b0) * A / 2));
        for (let j = 0; j < steps; j++) {
          const xx = Math.round((a0 + (a1 - a0) * j / steps) * A), yy = Math.round((b0 + (b1 - b0) * j / steps) * A);
          if (xx < 0 || yy < 0 || xx >= aw || yy >= ah) continue;
          const i = (yy * aw + xx) * 4, q = `${P[i] >> 4},${P[i + 1] >> 4},${P[i + 2] >> 4}`, o = seen.get(q); total++;
          if (o) o.n++; else seen.set(q, { n: 1, c: [P[i], P[i + 1], P[i + 2]] });
        }
      }
      let bg = [...seen.values()].filter(o => o.n >= Math.max(2, total * 0.015)).map(o => o.c);
      if (bg.length > 160) bg = bg.filter((_, i) => i % Math.ceil(bg.length / 160) === 0);
      const t = TOL[tol], t2 = t * t * 9;
      const dist = (i, [r, g, b]) => { const dr = P[i] - r, dg = P[i + 1] - g, db = P[i + 2] - b; return 2 * dr * dr + 4 * dg * dg + 3 * db * db; };
      const near = new Float32Array(n).fill(Infinity);
      for (let i = 0; i < n; i++) if (inside[i]) {
        let m = Infinity; for (const c of bg) { const d = dist(i * 4, c); if (d < m) { m = d; if (d < t2 * 0.1) break; } } near[i] = m;
      }
      const isBg = new Uint8Array(n), q = new Int32Array(n); let h = 0, e = 0;
      const edge = i => { const xx = i % aw, yy = (i / aw) | 0; return !xx || !yy || xx === aw - 1 || yy === ah - 1 || !inside[i - 1] || !inside[i + 1] || !inside[i - aw] || !inside[i + aw]; };
      for (let i = 0; i < n; i++) if (inside[i] && edge(i) && near[i] < t2 * 2.2) { isBg[i] = 1; q[e++] = i; }
      while (h < e) {
        const i = q[h++], xx = i % aw;
        for (const j of [xx ? i - 1 : -1, xx < aw - 1 ? i + 1 : -1, i - aw, i + aw]) {
          if (j < 0 || j >= n || !inside[j] || isBg[j]) continue;
          const step = dist(j * 4, [P[i * 4], P[i * 4 + 1], P[i * 4 + 2]]);
          if (near[j] < t2 || (step < t2 * 0.12 && near[j] < t2 * 4)) { isBg[j] = 1; q[e++] = j; }
        }
      }
      const keep = new Uint8Array(n);
      for (let i = 0; i < n; i++) keep[i] = inside[i] && !isBg[i] ? 1 : 0;
      dropCrumbs(keep, aw, ah);
      paint(keep, aw, ah);
    }
    function paint(keep, aw, ah) {
      const n = aw * ah;
      const r = cv(aw, ah), rx = r.getContext('2d'), d = rx.createImageData(aw, ah);
      for (let i = 0; i < n; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = 255; d.data[i * 4 + 3] = keep[i] ? 255 : 0; }
      rx.putImageData(d, 0, 0);
      mx.clearRect(0, 0, W, Hh); mx.imageSmoothingEnabled = true; mx.imageSmoothingQuality = 'high'; mx.drawImage(r, 0, 0, W, Hh);
    }
    function dropCrumbs(g, aw, ah) {
      const n = aw * ah, lab = new Int32Array(n), sizes = [0], q = new Int32Array(n);
      for (let s = 0; s < n; s++) {
        if (!g[s] || lab[s]) continue;
        const id = sizes.length; let h = 0, e = 0; q[e++] = s; lab[s] = id;
        while (h < e) { const i = q[h++], xx = i % aw; for (const j of [xx ? i - 1 : -1, xx < aw - 1 ? i + 1 : -1, i - aw, i + aw]) if (j >= 0 && j < n && g[j] && !lab[j]) { lab[j] = id; q[e++] = j; } }
        sizes.push(e);
      }
      const big = Math.max(0, ...sizes);
      for (let i = 0; i < n; i++) if (g[i] && sizes[lab[i]] < big * 0.003) g[i] = 0;
    }

    // ── Valider : PNG net, recadré sur l'objet, depuis la photo entière ────
    async function render() {
      const md = mx.getImageData(0, 0, W, Hh).data;
      let x0 = W, y0 = Hh, x1 = -1, y1 = -1;
      for (let yy = 0; yy < Hh; yy++) for (let xx = 0; xx < W; xx++) {
        if (md[(yy * W + xx) * 4 + 3] < 128) continue;
        if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
      }
      if (x1 < 0) throw new Error('Il ne reste rien de l\'objet : entourez-le avec le lasso.');
      const F = Math.min(1, FULL / Math.max(L, H));
      const sx = x0 / K, sy = y0 / K, sw = (x1 - x0 + 1) / K, sh = (y1 - y0 + 1) / K;
      const bw = Math.max(8, Math.round(sw * F)), bh = Math.max(8, Math.round(sh * F));
      const out = cv(bw, bh), ox = out.getContext('2d', { willReadFrequently: true });
      ox.drawImage(photo, sx, sy, sw, sh, 0, 0, bw, bh);
      const mk = cv(bw, bh), mkx = mk.getContext('2d', { willReadFrequently: true });
      mkx.imageSmoothingQuality = 'high'; mkx.drawImage(mask, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, bw, bh);
      const dp = ox.getImageData(0, 0, bw, bh), dm = mkx.getImageData(0, 0, bw, bh).data;
      for (let i = 3; i < dp.data.length; i += 4) dp.data[i] = dm[i];
      ox.putImageData(dp, 0, 0);
      return await new Promise((ok, ko) => out.toBlob(b => b ? ok(b) : ko(new Error('PNG impossible à préparer')), 'image/png'));
    }
    $('[data-ok]').onclick = async () => {
      const b = $('[data-ok]'); b.disabled = true; b.textContent = 'Enregistrement…'; $('[data-err]').textContent = '';
      try {
        const png = await render();
        await onDone(png, { nappe: $('[data-nappe]').checked, sourceIndex: idx });
        close();
      } catch (e) {
        b.disabled = false; b.textContent = 'Réessayer'; $('[data-err]').textContent = e.message || String(e);
      }
    };
  }
  window.openLasso = openLasso;
})();
