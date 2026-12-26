require('dotenv').config();
const express  = require('express');
const multer   = require('multer');
const { v4: uuidv4 } = require('uuid');
const path     = require('path');
const fs       = require('fs');
const crypto   = require('crypto');
const archiver = require('archiver');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app  = express();
const PORT = process.env.PORT || 3737;

// ── Répertoires locaux (dev / fallback) ───────────────────────────────────────
const DATA_DIR         = path.join(__dirname, 'data');
const UPLOADS_DIR      = path.join(__dirname, 'uploads');
const COLLECTIONS_FILE = path.join(DATA_DIR, 'collections.json');
const KEYWORDS_FILE    = path.join(DATA_DIR, 'keywords.json');
const SETTINGS_FILE    = path.join(DATA_DIR, 'settings.json');

[DATA_DIR, UPLOADS_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });
if (!fs.existsSync(COLLECTIONS_FILE)) fs.writeFileSync(COLLECTIONS_FILE, '[]');
if (!fs.existsSync(KEYWORDS_FILE))    fs.writeFileSync(KEYWORDS_FILE, '[]');

// ── Mode production : MongoDB OBLIGATOIRE si MONGODB_URI est défini ───────────
// En dev local (pas de MONGODB_URI), on tombe sur les fichiers JSON.
const MONGO_REQUIRED = !!process.env.MONGODB_URI;

let db       = null;
let dbReady  = !MONGO_REQUIRED; // true immédiatement en mode local, false jusqu'à connexion MongoDB

// ── CORS ──────────────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  const origin = req.headers.origin;
  // En prod on accepte le même domaine Render ; en dev on accepte tout
  const allowed = process.env.CORS_ORIGIN || '*';
  if (allowed === '*' || (origin && allowed.split(',').map(s => s.trim()).includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Admin-Password');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ── Middlewares communs ───────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
// Static : force les bons MIME + Cache-Control pour les fonts (iOS Safari pinaille
// sans Content-Type explicite ; CORS Allow * pour respecter le crossorigin du preload).
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (/\.woff2?$/.test(filePath)) {
      res.setHeader('Content-Type', filePath.endsWith('.woff2') ? 'font/woff2' : 'font/woff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
  }
}));
app.use('/uploads', express.static(UPLOADS_DIR));

// ── Middleware : garde-fou DB ─────────────────────────────────────────────────
// Utilisé sur toutes les routes /api/* (sauf /health) quand MONGO_REQUIRED.
// Renvoie 503 + message cold-start si MongoDB n'est pas encore prêt.
function requireDb(req, res, next) {
  if (!dbReady) {
    return res.status(503).json({
      error:   'starting',
      message: 'Serveur en cours de démarrage, veuillez patienter…'
    });
  }
  next();
}

// ── Auth Back-Office — protège les ÉCRITURES (architecture « Deux Portes ») ────
// Le Front-Office (index.html) ne fait que des GET → lecture publique, jamais de
// mot de passe. Le Back-Office (admin.html) envoie le secret ADMIN_PASSWORD dans
// l'en-tête `X-Admin-Password` (ou `Authorization: Bearer <secret>`) sur chaque
// écriture. Monté sur tout /api → couvre aussi les futures routes d'écriture.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const AUTH_ENABLED   = !!ADMIN_PASSWORD;

// Comparaison à temps constant (anti-timing-attack) ; false si tailles différentes.
function _safeEqual(provided, secret) {
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(secret));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function requireAuth(req, res, next) {
  // Lecture publique : le Front doit pouvoir afficher l'inventaire sans secret.
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  // Aucun secret configuré → on laisse passer (confort dev), mais c'est loggé au boot.
  if (!AUTH_ENABLED) return next();
  const provided = req.get('X-Admin-Password')
                || (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (provided && _safeEqual(provided, ADMIN_PASSWORD)) return next();
  return res.status(401).json({ error: 'unauthorized', message: 'Mot de passe administrateur requis.' });
}

// V30 — Exports (JSON brut, CSV Shopify, ZIP photos) : contiennent la partie
// privée des fiches (prix d'achat, dépôt-vente, notes internes). Protégés par
// le mot de passe admin, même pour les GET. En dev sans ADMIN_PASSWORD on
// laisse passer (confort local) avec l'avertissement déjà loggué au boot.
function requireAuthExports(req, res, next) {
  if (!AUTH_ENABLED) return next();
  const provided = req.get('X-Admin-Password')
                || (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (provided && _safeEqual(provided, ADMIN_PASSWORD)) return next();
  return res.status(401).json({ error: 'unauthorized', message: 'Export réservé à l\'atelier.' });
}
app.use('/api/export', requireAuthExports);
app.use('/api', requireAuth);

// La partie « private » des fiches (prix et lieu d'achat, notes, photos
// privées) n'est envoyée qu'à l'atelier déverrouillé. Les visiteurs de la
// vitrine reçoivent les fiches sans elle.
function _isAdminReq(req) {
  if (!AUTH_ENABLED) return true;
  const provided = req.get('X-Admin-Password')
                || (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  return !!provided && _safeEqual(provided, ADMIN_PASSWORD);
}
// V26 — _publicView retire aussi depotVente et depotVenteName (le prénom
// d'une déposante était exposé au niveau racine). Le cadenas déverrouillé
// (requête admin) les reçoit comme avant.
function _publicView(c) {
  if (!c || typeof c !== 'object') return c;
  const { private: _hidden, depotVente: _dv, depotVenteName: _dvn, ...rest } = c;
  return rest;
}

// ── Health check (Render le fait au boot, pas de garde-fou dbReady) ───────────
// Expose le statut des deux dépendances critiques (MongoDB + Cloudinary) pour
// pouvoir vérifier en un coup d'œil sur /api/health que la persistance est OK.
app.get('/api/health', (_, res) => {
  res.json({
    ok:            true,
    dbReady,
    mongoRequired: MONGO_REQUIRED,
    cloudinary:    !!cloudinary,   // true → uploads pérennes ; false → disque éphémère
    ts:            Date.now()
  });
});

// ── MongoDB ───────────────────────────────────────────────────────────────────
async function connectMongo() {
  if (!process.env.MONGODB_URI) return;
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  db = client.db('charchives');
  dbReady = true;
  console.log('✓ MongoDB connecté — dbReady = true');
  await migrateFromJson();
}

// Migration one-shot : si MongoDB est vide, importe les JSON locaux
async function migrateFromJson() {
  const col   = db.collection('collections');
  const count = await col.countDocuments();
  if (count === 0 && fs.existsSync(COLLECTIONS_FILE)) {
    const data = JSON.parse(fs.readFileSync(COLLECTIONS_FILE, 'utf8'));
    if (data.length) {
      await col.insertMany(data.map(c => ({ ...c, _id: c.id })));
      console.log(`✓ Migration : ${data.length} objets importés dans MongoDB`);
    }
  }
  const store = db.collection('store');
  const kwDoc = await store.findOne({ _id: 'keywords' });
  if (!kwDoc && fs.existsSync(KEYWORDS_FILE)) {
    const kws = JSON.parse(fs.readFileSync(KEYWORDS_FILE, 'utf8'));
    await store.replaceOne({ _id: 'keywords' }, { _id: 'keywords', data: kws }, { upsert: true });
  }
  const sDoc = await store.findOne({ _id: 'settings' });
  if (!sDoc && fs.existsSync(SETTINGS_FILE)) {
    const s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    await store.replaceOne({ _id: 'settings' }, { _id: 'settings', ...s }, { upsert: true });
  }
}

// ── Helpers données (MongoDB ou JSON local) ───────────────────────────────────
async function readCollections() {
  if (db) {
    const docs = await db.collection('collections').find({}).sort({ createdAt: -1 }).toArray();
    return docs.map(({ _id, ...rest }) => rest);
  }
  return JSON.parse(fs.readFileSync(COLLECTIONS_FILE, 'utf8'));
}

async function readKeywords() {
  if (db) {
    const doc = await db.collection('store').findOne({ _id: 'keywords' });
    return doc?.data || [];
  }
  return JSON.parse(fs.readFileSync(KEYWORDS_FILE, 'utf8'));
}

async function writeKeywords(data) {
  if (db) {
    await db.collection('store').replaceOne({ _id: 'keywords' }, { _id: 'keywords', data }, { upsert: true });
    return;
  }
  fs.writeFileSync(KEYWORDS_FILE, JSON.stringify(data, null, 2));
}

async function readSettings() {
  if (db) {
    const doc = await db.collection('store').findOne({ _id: 'settings' });
    if (!doc) return {};
    const { _id, ...rest } = doc;
    return rest;
  }
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
}

async function writeSettings(data) {
  if (db) {
    await db.collection('store').replaceOne({ _id: 'settings' }, { _id: 'settings', ...data }, { upsert: true });
    return;
  }
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2));
}

// ── Expositions helpers ───────────────────────────────────────────────────────
const EXPOSITIONS_FILE = path.join(__dirname, 'data', 'expositions.json');

async function readExpositions() {
  if (db) {
    const docs = await db.collection('expositions').find({}).sort({ createdAt: -1 }).toArray();
    return docs.map(({ _id, ...r }) => r);
  }
  return fs.existsSync(EXPOSITIONS_FILE) ? JSON.parse(fs.readFileSync(EXPOSITIONS_FILE, 'utf8')) : [];
}

async function writeExpositionsFile(data) {
  fs.writeFileSync(EXPOSITIONS_FILE, JSON.stringify(data, null, 2));
}

async function mergeKeywords(newKws) {
  const existing = new Set(await readKeywords());
  newKws.forEach(k => existing.add(k));
  await writeKeywords([...existing].sort());
}

// ── Cloudinary ────────────────────────────────────────────────────────────────
let cloudinary = null;
if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
  const { v2: cld } = require('cloudinary');
  cld.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key:    process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
  cloudinary = cld;
  console.log('✓ Cloudinary configuré');
}

function cldPublicId(url) {
  const m = url.match(/\/upload\/(?:v\d+\/)?(.+?)(?:\.[^.]+)?$/);
  return m ? m[1] : null;
}

function cldUploadBuffer(buffer, filename) {
  return new Promise((resolve, reject) => {
    const ext      = path.extname(filename).toLowerCase();
    const publicId = `brocante-archive/${path.basename(filename, ext)}`;
    cloudinary.uploader.upload_stream(
      { public_id: publicId, resource_type: 'image', overwrite: true },
      (err, result) => err ? reject(err) : resolve(result.secure_url)
    ).end(buffer);
  });
}

// ── Multer ────────────────────────────────────────────────────────────────────
// Cloudinary présent → memoryStorage (upload direct en RAM → Cloudinary)
// Sinon → diskStorage (dev local)
const storage = cloudinary
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: UPLOADS_DIR,
      filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname)}`)
    });

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_, file, cb) => file.mimetype.startsWith('image/') ? cb(null, true) : cb(new Error('Non-image'))
});

// ── Collections ───────────────────────────────────────────────────────────────
app.get('/api/collections', requireDb, async (req, res) => {
  try {
    const all = await readCollections();
    res.json(_isAdminReq(req) ? all : all.map(_publicView));
  }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/collections', requireDb, async (req, res) => {
  try {
    const b   = req.body;
    const obj = {
      id:                uuidv4(),
      name:              b.name              || 'Sans titre',
      date:              b.date              || '',
      category:          b.category          || '',
      subcategory:       b.subcategory       || '',
      subcategories:     Array.isArray(b.subcategories) ? b.subcategories : (b.subcategory ? [b.subcategory] : []),
      subcategoryCustom: b.subcategoryCustom || '',
      univers:           b.univers           || [],
      attributes:        b.attributes        || {},
      price:             b.price             ?? null,
      itemStatus:        b.itemStatus        || 'Disponible',
      depotVente:        b.depotVente        || false,
      depotVenteName:    b.depotVenteName    || '',
      artiste:           b.artiste           || false,
      artisteName:       b.artisteName       || '',
      keywords:          b.keywords          || [],
      description:       b.description       || '',
      photos:            b.photos            || [],
      photoEnhanced:     b.photoEnhanced     || null,
      private:           b.private           || {},
      type:              b.type              || 'item',
      textContent:       b.textContent       || '',
      content:           b.content           || '',
      noteFont:          b.noteFont          || '',
      noteWidth:         b.noteWidth         || '',
      noteSize:          b.noteSize          || '',
      notePos:           b.notePos           ?? null,
      inJournal:         b.inJournal         || false,
      journalCanvas:     (b.journalCanvas && typeof b.journalCanvas === 'object') ? b.journalCanvas : null,
      backgroundColor:   b.backgroundColor   || '',
      expositions:       Array.isArray(b.expositions) ? b.expositions : [],
      createdAt:         new Date().toISOString()
    };
    if (db) {
      await db.collection('collections').insertOne({ ...obj, _id: obj.id });
    } else {
      const all = await readCollections();
      all.unshift(obj);
      fs.writeFileSync(COLLECTIONS_FILE, JSON.stringify(all, null, 2));
    }
    if (obj.keywords.length) await mergeKeywords(obj.keywords);
    res.json(obj);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/collections/:id', requireDb, async (req, res) => {
  try {
    const id = req.params.id;
    const b  = req.body;
    // Normaliser subcategories en PUT aussi
    if (!b.subcategories && b.subcategory) b.subcategories = [b.subcategory];
    else if (!b.subcategories) b.subcategories = [];

    if (db) {
      const existing = await db.collection('collections').findOne({ _id: id });
      if (!existing) return res.status(404).json({ error: 'Not found' });
      const updated = { ...existing, ...b, id, _id: id };
      await db.collection('collections').replaceOne({ _id: id }, updated);
      const { _id, ...result } = updated;
      if (result.keywords?.length) await mergeKeywords(result.keywords);
      res.json(result);
    } else {
      const all = JSON.parse(fs.readFileSync(COLLECTIONS_FILE, 'utf8'));
      const idx = all.findIndex(c => c.id === id);
      if (idx === -1) return res.status(404).json({ error: 'Not found' });
      const updated = { ...all[idx], ...b, id };
      all[idx] = updated;
      fs.writeFileSync(COLLECTIONS_FILE, JSON.stringify(all, null, 2));
      if (updated.keywords?.length) await mergeKeywords(updated.keywords);
      res.json(updated);
    }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/collections/:id', requireDb, async (req, res) => {
  try {
    const id = req.params.id;
    let removed;
    if (db) {
      const doc = await db.collection('collections').findOne({ _id: id });
      if (!doc) return res.status(404).json({ error: 'Not found' });
      await db.collection('collections').deleteOne({ _id: id });
      removed = doc;
    } else {
      const all = JSON.parse(fs.readFileSync(COLLECTIONS_FILE, 'utf8'));
      const idx = all.findIndex(c => c.id === id);
      if (idx === -1) return res.status(404).json({ error: 'Not found' });
      [removed] = all.splice(idx, 1);
      fs.writeFileSync(COLLECTIONS_FILE, JSON.stringify(all, null, 2));
    }
    const toDelete = [...(removed.photos || [])];
    if (removed.photoEnhanced) toDelete.push(removed.photoEnhanced);
    toDelete.forEach(ref => _deletePhotoRef(ref));
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Photo ref deletion helper ─────────────────────────────────────────────────
async function _deletePhotoRef(ref) {
  if (!ref) return;
  if (ref.startsWith('http')) {
    if (cloudinary) {
      const pid = cldPublicId(ref);
      if (pid) cloudinary.uploader.destroy(pid).catch(() => {});
    }
  } else {
    const p = path.join(UPLOADS_DIR, ref);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

// ── Photos ────────────────────────────────────────────────────────────────────
// Upload : Multer intercepte → buffer en RAM → Cloudinary.
// Si Cloudinary absent (dev) : fichier local dans UPLOADS_DIR.
//
// Garde-fou prod : si Cloudinary disparaît en production (variables d'env retirées
// par accident sur Render), on REFUSE l'upload plutôt que de fall-back en silence
// vers le disque éphémère qui sera wipé au prochain redéploiement. Le client reçoit
// un 503 explicite, l'utilisateur voit immédiatement le problème.
function requireCloudinaryInProd(req, res, next) {
  if (MONGO_REQUIRED && !cloudinary) {
    return res.status(503).json({
      error:   'cloudinary_not_configured',
      message: 'Stockage photos non configuré (Cloudinary). Vérifie les variables CLOUDINARY_* sur Render.'
    });
  }
  next();
}

app.post('/api/upload', requireCloudinaryInProd, upload.array('photos', 20), async (req, res) => {
  try {
    if (cloudinary) {
      // Envoi direct vers Cloudinary, on ne garde QUE la secure_url
      const urls = await Promise.all(
        req.files.map(f => cldUploadBuffer(f.buffer, f.originalname))
      );
      res.json({ filenames: urls });
    } else {
      // Dev local uniquement (pas de MONGO_REQUIRED) : disque local
      res.json({ filenames: req.files.map(f => f.filename) });
    }
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/uploads/:filename', (req, res) => {
  const p = path.join(UPLOADS_DIR, req.params.filename);
  if (fs.existsSync(p)) fs.unlinkSync(p);
  res.json({ ok: true });
});

app.post('/api/remove-photo', async (req, res) => {
  const { ref } = req.body;
  if (!ref) return res.json({ ok: true });
  await _deletePhotoRef(ref);
  res.json({ ok: true });
});

// ── Gemini helper ─────────────────────────────────────────────────────────────
async function loadImageData(filename) {
  if (filename.startsWith('http')) {
    const response = await fetch(filename);
    if (!response.ok) throw new Error('Impossible de télécharger l\'image');
    const ct = (response.headers.get('content-type') || '').split(';')[0].trim();
    return { buffer: Buffer.from(await response.arrayBuffer()), mimeType: ct.startsWith('image/') ? ct : 'image/jpeg' };
  }
  const filePath = path.join(UPLOADS_DIR, filename);
  if (!fs.existsSync(filePath)) throw new Error('Fichier introuvable');
  return {
    buffer: fs.readFileSync(filePath),
    mimeType: filename.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
  };
}

async function saveGeneratedImage(buffer, baseName, suffix, origFilename) {
  if (cloudinary) {
    const ext  = origFilename.startsWith('http') ? '.jpg' : path.extname(origFilename);
    const name = origFilename.startsWith('http') ? `${suffix}-${uuidv4()}` : `${baseName}-${suffix}`;
    return await cldUploadBuffer(buffer, `${name}${ext}`);
  }
  const ext     = path.extname(origFilename);
  const outName = `${baseName}-${suffix}${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, outName), buffer);
  return outName;
}

// ── Cloudinary transformation helper ─────────────────────────────────────────
async function resolveCloudinaryPublicId(filename) {
  if (filename.startsWith('https://res.cloudinary.com/')) {
    const pid = cldPublicId(filename);
    if (!pid) throw new Error('Impossible d\'extraire le publicId Cloudinary');
    return pid;
  }
  if (!filename.startsWith('http')) {
    const filePath = path.join(UPLOADS_DIR, filename);
    if (!fs.existsSync(filePath)) throw new Error('Fichier introuvable');
    const buf         = fs.readFileSync(filePath);
    const uploadedUrl = await cldUploadBuffer(buf, filename);
    return cldPublicId(uploadedUrl);
  }
  throw new Error('URL non Cloudinary non supportée');
}

// ── Détourage IA — fond transparent PNG (Cloudinary background_removal) ──────
// Renvoie un PNG transparent ré-uploadé comme ASSET PROPRE (URL sans
// transformation dans le chemin) : il survit à la suppression de l'originale
// et peut être retouché / supprimé comme n'importe quelle photo.
// Pas de fallback « trim » : il rendait une image NON détourée (fond intact)
// et donnait l'impression que le détourage marchait. En cas d'échec on renvoie
// l'erreur Cloudinary → le client bascule sur le détourage navigateur.
app.post('/api/enhance-photo', async (req, res) => {
  try {
    const { filename } = req.body;
    if (!filename)    return res.status(400).json({ error: 'filename requis' });
    if (!cloudinary)  return res.status(503).json({ error: 'Cloudinary non configuré' });

    const publicId = await resolveCloudinaryPublicId(filename);

    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader.explicit(publicId, {
        type: 'upload',
        eager: [[
          { effect: 'background_removal' },
          // 1600 px max : le PNG brut d'une photo iPhone pèse ~10 Mo (limite
          // d'upload Cloudinary), alors que la pluie l'affiche à 400 px max.
          { width: 1600, height: 1600, crop: 'limit' },
          { fetch_format: 'png' }
        ]],
        eager_async: false
      }, (err, r) => err ? reject(err) : resolve(r));
    });
    const eagerUrl = result.eager?.[0]?.secure_url;
    if (!eagerUrl) throw new Error('Cloudinary n\'a pas renvoyé de PNG détouré');

    // Le détourage Cloudinary peut être encore en cours (HTTP 423) : on attend.
    let ready = false;
    for (let i = 0; i < 20 && !ready; i++) {
      const head = await fetch(eagerUrl, { method: 'HEAD' }).catch(() => null);
      if (head && head.ok) ready = true;
      else if (head && head.status !== 423) throw new Error(`PNG détouré indisponible (HTTP ${head.status})`);
      else await new Promise(r => setTimeout(r, 1500));
    }
    if (!ready) throw new Error('Détourage Cloudinary trop long (timeout)');

    const uploaded = await cloudinary.uploader.upload(eagerUrl, {
      public_id: `brocante-archive/cutout-${uuidv4()}`,
      resource_type: 'image',
      format: 'png'
    });
    res.json({ enhancedFilename: uploaded.secure_url, engine: 'cloudinary' });
  } catch (err) {
    const msg = err?.message || err?.error?.message || String(err);
    console.error('Enhance error:', msg);
    res.status(502).json({ error: msg });
  }
});

// ── Photo stylization — filtre analogique vintage ─────────────────────────────
app.post('/api/stylize-photo', async (req, res) => {
  try {
    const { filename, hexColor } = req.body;
    if (!filename)   return res.status(400).json({ error: 'filename requis' });
    if (!hexColor)   return res.status(400).json({ error: 'hexColor requis' });
    if (!cloudinary) return res.status(503).json({ error: 'Cloudinary non configuré' });

    const publicId  = await resolveCloudinaryPublicId(filename);
    const colorHex  = hexColor.replace('#', '');

    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader.explicit(publicId, {
        type: 'upload',
        eager: [[
          { effect: 'contrast:20' },
          { effect: 'saturation:20' },
          { effect: 'brightness:8' },
          { color: `rgb:${colorHex}`, effect: 'tint:22' },
          { quality: 'auto', fetch_format: 'auto' }
        ]],
        eager_async: false
      }, (err, r) => err ? reject(err) : resolve(r));
    });

    const stylizedFilename = result.eager?.[0]?.secure_url;
    if (!stylizedFilename) throw new Error('Cloudinary n\'a pas retourné d\'URL transformée');

    res.json({ stylizedFilename });
  } catch (err) { console.error('Stylize error:', err.message); res.status(500).json({ error: err.message }); }
});

// ── Trios sauvegardés ─────────────────────────────────────────────────────────
// ── Retouche « nappe blanche » (Gemini image) ─────────────────────────────────
// Reprend la consigne que Charlotte utilisait à la main dans Gemini : objet
// isolé, nettoyé, sur nappe blanche avec ombre légère, lumière naturelle,
// effet shooting sobre. L'objet lui-même ne doit pas être modifié.
// Modèles : env RETOUCH_MODELS (liste séparée par des virgules) sinon défauts.
const RETOUCH_PROMPT_DEFAULT = [
  "Supprime les éléments autres que l'objet au centre.",
  "Nettoie l'image : c'est pour une plateforme de vente.",
  "Ne modifie pas les propriétés de l'objet (forme, couleurs, matière, motifs, usure) mais améliore l'éclairage et les reflets si besoin.",
  "Remplace le fond par une nappe blanche avec une ombre légère.",
  "Améliore l'éclairage de l'image : naturel.",
  "Que ça donne un effet shooting d'objets, sans l'exagérer : pas de flou en arrière-plan, pas de ligne en arrière-plan.",
  "Garde l'objet entier, centré, avec de la marge autour."
].join('\n');
const RETOUCH_MODELS = (process.env.RETOUCH_MODELS || 'gemini-2.5-flash-image,gemini-3.1-flash-image')
  .split(',').map(s => s.trim()).filter(Boolean);

app.post('/api/retouch-photo', async (req, res) => {
  try {
    const { filename, prompt } = req.body;
    if (!filename) return res.status(400).json({ error: 'filename requis' });
    const key = process.env.GEMINI_API_KEY;
    if (!key) return res.status(503).json({ error: 'Clé Gemini absente : retouche indisponible' });

    const { buffer, mimeType } = await loadImageData(filename);
    const text = (typeof prompt === 'string' && prompt.trim()) ? prompt.trim() : RETOUCH_PROMPT_DEFAULT;

    let lastErr = null;
    for (const model of RETOUCH_MODELS) {
      try {
        const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ parts: [
              { text },
              { inlineData: { mimeType, data: buffer.toString('base64') } }
            ] }],
            generationConfig: { responseModalities: ['IMAGE'] }
          })
        });
        if (!resp.ok) throw new Error(`${model} : HTTP ${resp.status} ${(await resp.text()).slice(0, 300)}`);
        const json  = await resp.json();
        const parts = json.candidates?.[0]?.content?.parts || [];
        const img   = parts.find(p => p.inlineData?.data || p.inline_data?.data);
        const data  = img?.inlineData?.data || img?.inline_data?.data;
        if (!data) throw new Error(`${model} : pas d'image renvoyée`);
        const outMime = img.inlineData?.mimeType || img.inline_data?.mime_type || 'image/png';
        const outExt  = outMime.includes('jpeg') ? '.jpg' : '.png';
        const base    = filename.startsWith('http') ? `nappe-${uuidv4()}` : path.basename(filename, path.extname(filename));
        const saved   = await saveGeneratedImage(Buffer.from(data, 'base64'), base, 'nappe', `x${outExt}`);
        return res.json({ retouchedFilename: saved, model });
      } catch (e) {
        lastErr = e;
        console.warn('[retouch]', e.message);
      }
    }
    throw lastErr || new Error('Retouche impossible');
  } catch (err) {
    console.error('Retouch error:', err.message);
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/trios', requireDb, async (_, res) => {
  try {
    if (db) {
      const docs = await db.collection('saved_trios').find({}).sort({ createdAt: -1 }).toArray();
      res.json(docs.map(({ _id, ...t }) => t));
    } else { res.json([]); }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/trios', requireDb, async (req, res) => {
  try {
    const { objectIds } = req.body;
    if (!objectIds?.length) return res.status(400).json({ error: 'objectIds requis' });
    const trio = {
      id: uuidv4(),
      objectIds,
      createdAt: new Date().toISOString()
    };
    if (db) await db.collection('saved_trios').insertOne({ ...trio, _id: trio.id });
    res.json(trio);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/trios/:id', requireDb, async (req, res) => {
  try {
    if (db) await db.collection('saved_trios').deleteOne({ _id: req.params.id });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Expositions ───────────────────────────────────────────────────────────────
app.get('/api/expositions', requireDb, async (_, res) => {
  try { res.json(await readExpositions()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/expositions', requireDb, async (req, res) => {
  try {
    const expo = {
      id:          uuidv4(),
      title:       (req.body.title || 'Sans titre').trim(),
      description: (req.body.description || '').trim(),
      createdAt:   new Date().toISOString()
    };
    if (db) {
      await db.collection('expositions').insertOne({ ...expo, _id: expo.id });
    } else {
      const all = await readExpositions();
      all.unshift(expo);
      writeExpositionsFile(all);
    }
    res.json(expo);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/expositions/:id', requireDb, async (req, res) => {
  try {
    const id = req.params.id;
    const patch = { title: req.body.title, description: req.body.description };
    if (db) {
      const existing = await db.collection('expositions').findOne({ _id: id });
      if (!existing) return res.status(404).json({ error: 'Not found' });
      const updated = { ...existing, ...patch };
      await db.collection('expositions').replaceOne({ _id: id }, updated);
      const { _id, ...result } = updated;
      res.json(result);
    } else {
      const all = await readExpositions();
      const idx = all.findIndex(e => e.id === id);
      if (idx === -1) return res.status(404).json({ error: 'Not found' });
      all[idx] = { ...all[idx], ...patch };
      writeExpositionsFile(all);
      res.json(all[idx]);
    }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/expositions/:id', requireDb, async (req, res) => {
  try {
    const id = req.params.id;
    if (db) {
      await db.collection('expositions').deleteOne({ _id: id });
    } else {
      const all = await readExpositions();
      writeExpositionsFile(all.filter(e => e.id !== id));
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Keywords ──────────────────────────────────────────────────────────────────
app.get('/api/keywords', requireDb, async (_, res) => {
  try { res.json(await readKeywords()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Settings ──────────────────────────────────────────────────────────────────
app.get('/api/settings', requireDb, async (_, res) => {
  try { res.json(await readSettings()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/settings', requireDb, async (req, res) => {
  try { await writeSettings(req.body); res.json(req.body); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ── Export JSON ───────────────────────────────────────────────────────────────
app.get('/api/export', requireDb, async (req, res) => {
  const all = await readCollections();
  const collections = _isAdminReq(req) ? all : all.map(_publicView);
  const keywords    = await readKeywords();
  res.setHeader('Content-Disposition', `attachment; filename="brocante-archive-${Date.now()}.json"`);
  res.setHeader('Content-Type', 'application/json');
  res.json({ exportedAt: new Date().toISOString(), collections, keywords });
});

// ── Export CSV Shopify ────────────────────────────────────────────────────────
app.get('/api/export/shopify', requireDb, async (req, res) => {
  const collections = await readCollections();
  const host        = req.headers.host || `localhost:${PORT}`;
  const baseUrl     = `https://${host}`;

  const HEADERS = [
    'Title','URL handle','Description','Vendor','Product category','Type',
    'Tags','Published on online store','Status','SKU','Barcode',
    'Option1 name','Option1 value','Option1 Linked To',
    'Option2 name','Option2 value','Option2 Linked To',
    'Option3 name','Option3 value','Option3 Linked To',
    'Price','Compare-at price','Cost per item','Charge tax','Tax code',
    'Unit price total measure','Unit price total measure unit',
    'Unit price base measure','Unit price base measure unit',
    'Inventory tracker','Inventory quantity','Continue selling when out of stock',
    'Weight value (grams)','Weight unit for display','Requires shipping',
    'Fulfillment service','Product image URL','Image position','Image alt text',
    'Variant image URL','Gift card','SEO title','SEO description',
    'Color (product.metafields.shopify.color-pattern)',
    'Google Shopping / Google product category','Google Shopping / Gender',
    'Google Shopping / Age group','Google Shopping / Manufacturer part number (MPN)',
    'Google Shopping / Ad group name','Google Shopping / Ads labels',
    'Google Shopping / Condition','Google Shopping / Custom product',
    'Google Shopping / Custom label 0','Google Shopping / Custom label 1',
    'Google Shopping / Custom label 2','Google Shopping / Custom label 3',
    'Google Shopping / Custom label 4'
  ];

  const csvCell  = v => { const s = String(v ?? ''); return /[,"\n]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s; };
  const csvRow   = fields => fields.map(csvCell).join(',');
  const emptyBase = new Array(HEADERS.length).fill('');
  const rows = [csvRow(HEADERS)];
  const resolvePhotoUrl = ref => (ref?.startsWith('http') ? ref : `${baseUrl}/uploads/${ref}`);

  collections.filter(c => c.itemStatus !== 'Vendu' && c.itemStatus !== 'Brouillon').forEach(c => {
    const handle = (c.name || 'objet').toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'');
    const attrs    = c.attributes || {};
    const attrTags = Object.values(attrs).flat().filter(Boolean);
    const tags     = [c.category, c.subcategory !== 'Autre' ? c.subcategory : c.subcategoryCustom,
      ...(c.univers || []), ...(c.keywords || []), ...attrTags].filter(Boolean).join(', ');
    const status   = c.itemStatus === 'Réservé' ? 'draft' : 'active';
    const photos   = c.photos || [];
    const base     = [...emptyBase];
    base[HEADERS.indexOf('Title')]                     = c.name || '';
    base[HEADERS.indexOf('URL handle')]                = handle;
    base[HEADERS.indexOf('Description')]               = c.description || '';
    base[HEADERS.indexOf('Vendor')]                    = 'Charlotte Archive';
    base[HEADERS.indexOf('Product category')]          = c.category || '';
    base[HEADERS.indexOf('Type')]                      = c.subcategory || '';
    base[HEADERS.indexOf('Tags')]                      = tags;
    base[HEADERS.indexOf('Published on online store')] = 'TRUE';
    base[HEADERS.indexOf('Status')]                    = status;
    base[HEADERS.indexOf('Price')]                     = c.price ?? '';
    base[HEADERS.indexOf('Charge tax')]                = 'FALSE';
    base[HEADERS.indexOf('Inventory tracker')]         = 'shopify';
    base[HEADERS.indexOf('Inventory quantity')]        = '1';
    base[HEADERS.indexOf('Continue selling when out of stock')] = 'FALSE';
    base[HEADERS.indexOf('Weight unit for display')]   = 'kg';
    base[HEADERS.indexOf('Requires shipping')]         = 'TRUE';
    base[HEADERS.indexOf('Fulfillment service')]       = 'manual';
    base[HEADERS.indexOf('Gift card')]                 = 'FALSE';
    base[HEADERS.indexOf('SEO title')]                 = c.name || '';
    base[HEADERS.indexOf('SEO description')]           = c.description || '';
    base[HEADERS.indexOf('Google Shopping / Condition')] = 'used';
    if (!photos.length) { rows.push(csvRow(base)); }
    else {
      photos.forEach((photo, idx) => {
        const row = idx === 0 ? [...base] : [...emptyBase];
        row[HEADERS.indexOf('URL handle')]        = handle;
        row[HEADERS.indexOf('Product image URL')] = resolvePhotoUrl(photo);
        row[HEADERS.indexOf('Image position')]    = idx + 1;
        row[HEADERS.indexOf('Image alt text')]    = idx === 0 ? (c.name || '') : '';
        rows.push(csvRow(row));
      });
    }
  });

  res.setHeader('Content-Disposition', `attachment; filename="shopify-export-${Date.now()}.csv"`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.send('\uFEFF' + rows.join('\n'));
});

// ── Export photos ZIP ─────────────────────────────────────────────────────────
app.get('/api/export/photos-zip', requireDb, async (req, res) => {
  const collections = await readCollections();
  const archive = archiver('zip', { zlib: { level: 6 } });
  res.setHeader('Content-Disposition', `attachment; filename="photos-archive-${Date.now()}.zip"`);
  res.setHeader('Content-Type', 'application/zip');
  archive.pipe(res);
  for (const c of collections) {
    const allPhotos = [...(c.photos || [])];
    if (c.photoEnhanced) allPhotos.push(c.photoEnhanced);
    for (const ref of allPhotos) {
      if (!ref) continue;
      const safeName = (c.name || 'objet').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 40);
      if (ref.startsWith('http')) {
        try {
          const response = await fetch(ref);
          if (response.ok) {
            const buf = Buffer.from(await response.arrayBuffer());
            const ext = ref.split('?')[0].split('.').pop() || 'jpg';
            archive.append(buf, { name: `${safeName}_${uuidv4().slice(0,8)}.${ext}` });
          }
        } catch (e) { /* skip */ }
      } else {
        const p = path.join(UPLOADS_DIR, ref);
        if (fs.existsSync(p)) archive.file(p, { name: `${safeName}_${path.basename(ref)}` });
      }
    }
  }
  archive.finalize();
});

// ── Sélection AUTOMATIQUE des modèles IA vision ──────────────────────────────
// Pourquoi : les fournisseurs retirent régulièrement leurs modèles (panne du
// 14/12/2026 : Llama 4 / Gemini 2.0 / Llama 3.2 Vision tous retirés → 404).
// Au lieu d'une liste figée, le serveur interroge les catalogues de Groq,
// Gemini et OpenRouter (cache 6 h) et :
//   1. écarte les modèles préférés qui n'existent plus ;
//   2. ajoute automatiquement leurs successeurs vision (gratuits / rapides) ;
//   3. « blackliste » à chaud un modèle qui répond 404 / retiré, jusqu'au
//      prochain rafraîchissement du catalogue.
// Forçage manuel possible via la variable d'env AI_VISION_MODELS
//   ex. "groq:qwen/qwen3.8-27b,gemini:gemini-flash-latest,openrouter:xxx:free"
// Diagnostic : GET /api/ai-health (liste les modèles retenus + derniers résultats).
const AI_CATALOG_TTL = 6 * 3600 * 1000;
const AI_PROVIDERS = {
  groq:       { base: 'https://api.groq.com/openai/v1', env: 'GROQ_API_KEY' },
  openrouter: { base: 'https://openrouter.ai/api/v1',   env: 'OPENROUTER_API_KEY' },
  openai:     { base: 'https://api.openai.com/v1',      env: 'OPENAI_API_KEY' },
  gemini:     { env: 'GEMINI_API_KEY' }
};
// Préférences (ordre = priorité). Ignorées si absentes du catalogue.
const AI_PREFERRED = [
  'groq:qwen/qwen3.8-27b',
  'gemini:gemini-flash-lite-latest',
  'openrouter:nvidia/nemotron-3.5-super-vl:free',
  'openrouter:google/gemma-4-31b-it:free',
  'gemini:gemini-flash-latest',
  'openai:gpt-4o-mini'
];
const _aiState = { at: 0, list: [], catalogs: {}, dead: new Map(), stats: {} }; // dead : ref → date d'écart (24 h)
const _aiAlive = ref => { const t = _aiState.dead.get(ref); return !t || Date.now() - t > 24 * 3600 * 1000; };

async function _fetchJson(url, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { headers, signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Renvoie { ids:Set, vision:[ids triés par préférence] } ou null si catalogue illisible
async function _aiCatalog(provider) {
  const key = process.env[AI_PROVIDERS[provider].env];
  if (!key) return null;
  try {
    if (provider === 'gemini') {
      const j = await _fetchJson(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=500&key=${key}`);
      const ids = (j.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => m.name.replace(/^models\//, ''));
      const vision = ids.filter(id => /^gemini-.*flash/.test(id) && !/(tts|image|live|audio|transcribe|robotics|computer|embedding|preview)/.test(id));
      const ver = id => parseFloat((id.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
      vision.sort((a, b) => (/-latest$/.test(b) - /-latest$/.test(a)) || (/lite/.test(b) - /lite/.test(a)) || ver(b) - ver(a));
      return { ids: new Set(ids), vision: vision.slice(0, 3) };
    }
    if (provider === 'openrouter') {
      const j = await _fetchJson('https://openrouter.ai/api/v1/models');
      const all = j.data || [];
      const vision = all.filter(m =>
        (m.architecture?.input_modalities || []).includes('image') &&
        (m.architecture?.output_modalities || ['text']).includes('text') &&
        Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0
      ).map(m => m.id);
      return { ids: new Set(all.map(m => m.id)), vision: vision.slice(0, 4) };
    }
    // groq / openai : le catalogue ne dit pas qui lit les images → heuristique par nom
    const j = await _fetchJson(`${AI_PROVIDERS[provider].base}/models`, { Authorization: `Bearer ${key}` });
    const ids = (j.data || []).map(m => m.id);
    const vision = ids.filter(id => /(vision|-vl|scout|maverick|qwen|gemma|llama-4|gpt-4o|gpt-4\.1|gpt-5)/i.test(id) && !/(guard|whisper|tts|audio|realtime|transcribe|embed)/i.test(id));
    return { ids: new Set(ids), vision: vision.slice(0, 3) };
  } catch (e) {
    console.warn(`[ai] catalogue ${provider} illisible : ${e.message}`);
    return null;
  }
}

async function getVisionModels(force = false) {
  if (!force && _aiState.list.length && Date.now() - _aiState.at < AI_CATALOG_TTL) {
    return _aiState.list.filter(_aiAlive);
  }
  const provs = Object.keys(AI_PROVIDERS);
  const cats  = Object.fromEntries(await Promise.all(provs.map(async p => [p, await _aiCatalog(p)])));
  const override = (process.env.AI_VISION_MODELS || '').split(',').map(s => s.trim()).filter(Boolean);
  const out = [];
  const push = ref => {
    const p = ref.slice(0, ref.indexOf(':'));
    const model = ref.slice(ref.indexOf(':') + 1);
    if (!AI_PROVIDERS[p] || !process.env[AI_PROVIDERS[p].env]) return;  // pas de clé
    if (cats[p] && !cats[p].ids.has(model)) return;                      // modèle retiré
    if (!out.includes(ref)) out.push(ref);
  };
  override.forEach(push);
  AI_PREFERRED.forEach(push);
  // Successeurs découverts automatiquement (après les préférés)
  ['groq', 'gemini', 'openrouter'].forEach(p => (cats[p]?.vision || []).forEach(id => push(`${p}:${id}`)));
  _aiState.at = Date.now();
  _aiState.list = out;
  _aiState.catalogs = Object.fromEntries(provs.map(p => [p, cats[p] ? cats[p].vision : (process.env[AI_PROVIDERS[p].env] ? 'catalogue illisible' : 'pas de clé')]));
  return out.filter(_aiAlive);
}

// Une erreur « modèle introuvable / retiré » → on l'écarte jusqu'au prochain catalogue
function _isRetiredError(msg) {
  return /HTTP 404|model_not_found|does not exist|no longer available|decommissioned|deprecated|not found/i.test(msg);
}

app.get('/api/ai-health', async (req, res) => {
  const list = await getVisionModels(req.query.refresh === '1');
  res.json({
    models: list,
    discovered: _aiState.catalogs,
    retired: Object.fromEntries([..._aiState.dead].map(([k, t]) => [k, new Date(t).toISOString()])),
    stats: _aiState.stats,
    catalogAge: Math.round((Date.now() - _aiState.at) / 60000) + ' min'
  });
});

// ── Analyse photo IA → pré-remplissage fiche ──────────────────────────────────
app.post('/api/analyze-photo', async (req, res) => {
  try {
    const { filename } = req.body;
    if (!filename) return res.status(400).json({ error: 'filename requis' });

    const { buffer, mimeType } = await loadImageData(filename);

    const prompt = `Tu écris pour un carnet de bord de brocante au ton éditorial, laconique, poétique. Analyse cette image et retourne UNIQUEMENT un objet JSON valide (sans markdown, sans backticks, sans explication) avec exactement cette structure :

{
  "name": "nom bref et évocateur en français. Peut être une accroche poétique suivie d'un point puis d'une précision laconique (ex: 'Lézard rond. Vase à décor naïf.' / 'Pleine forêt. Théière trompe-l'œil.' / 'Boule cloutée. Pétanque lyonnaise.'). Jamais de majuscules inutiles.",
  "description": "1 à 2 phrases très courtes, en français. Ton : évocateur, sensoriel, affirmé — pas descriptif technique. Dis la matière, la forme, la couleur en effleurant. Fragments nominaux autorisés ('Col évasé, trois tubes latéraux.' / 'Glaçure brune sur fond crème.'). INTERDIT : les mots 'semble', 'paraît', 'supposé', 'incertaine', 'probablement' — affirme ou tais-toi. INTERDIT aussi : mentionner la période, la datation, l'état de conservation, la rareté, l'origine supposée. Ne liste pas les attributs : ils sont ailleurs. Vise 15 à 30 mots maximum.",
  "category": "une valeur parmi : S'entourer|Partager|S'étonner|Cacher|Raconter|Éclairer|Porter",
  "subcategory": "type précis de l'objet en français (ex: Vase, Lampe, Tableau, Miroir, Boîte, etc.)",
  "attributes": {
    "matieres": ["matière1", "matière2"],
    "couleurs": ["couleur1", "couleur2"],
    "etat_traces": ["bon état" ou "traces d'usure" ou "restauré" ou "à restaurer"],
    "usage": ["usage principal"],
    "origine": ["période ou pays d'origine supposé"],
    "taille": ["une valeur parmi : Miniature (<5cm)|Très petit (5-15cm)|Petit (15-30cm)|Moyen (30-60cm)|Grand (60-100cm)|Très grand (>100cm)"]
  },
  "keywords": ["mot-clé1", "mot-clé2", "mot-clé3", "mot-clé4"],
  "univers": ["ambiance1", "ambiance2"],
  "price": prix_suggéré_en_euros_nombre_entier
}

Pour "category", choisis le verbe qui correspond le mieux à la vocation émotionnelle de l'objet :
- S'entourer : objets décoratifs du quotidien, créant confort et cocon
- Partager : objets de convivialité, table, don, échange
- S'étonner : objets insolites, rares, surprenants, collectibles
- Cacher : objets mystérieux, intimes, boîtes, coffrets
- Raconter : objets porteurs d'histoire, portraits, narratifs
- Éclairer : luminaires, vitraux, transparents, objets lumineux
- Porter : bijoux, accessoires, sculptures à porter, habits

Pour les couleurs, utilise des noms simples : blanc, noir, gris, beige, crème, ivoire, marron, brun, rouge, rose, orange, jaune, doré, vert, bleu, violet, transparent.
Pour les matières, utilise : bois, métal, fer, cuivre, laiton, argent, or, céramique, faïence, porcelaine, verre, cristal, tissu, cuir, papier, pierre, marbre.
IMPORTANT : réponds uniquement avec le JSON brut, aucun texte avant ou après.`;

    // Extraction JSON robuste : gère traces <think>, markdown, virgules parasites
    function extractJson(text) {
      let s = text
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```\s*$/i, '')
        .trim();
      try { return JSON.parse(s); } catch {}
      const m = s.match(/\{[\s\S]*\}/);
      if (m) return JSON.parse(m[0].replace(/,(\s*[}\]])/g, '$1'));
      throw new Error('Aucun JSON trouvé dans la réponse');
    }

    // ── Helper : appel format OpenAI-compatible (OpenRouter, OpenAI…) ──────────
    async function callOpenAICompat({ baseUrl, apiKey, model, skipIfNoKey = true }) {
      if (skipIfNoKey && !apiKey) throw Object.assign(new Error('no_key'), { skip: true });
      const b64 = buffer.toString('base64');
      const body = {
        model,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${b64}`, detail: 'low' } }
          ]
        }],
        max_tokens: 2048,
        temperature: 0.2
      };
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          // OpenRouter exige un header HTTP-Referer pour identifier l'app
          ...(baseUrl.includes('openrouter') ? { 'HTTP-Referer': 'https://charchives.app', 'X-Title': 'Charchives' } : {})
        },
        body: JSON.stringify(body)
      });
      if (!resp.ok) { throw new Error(`HTTP ${resp.status} ${await resp.text()}`); }
      const json = await resp.json();
      return json.choices?.[0]?.message?.content || '';
    }

    // ── Provider Gemini (API directe) ──────────────────────────────────────────
    // On vise les alias « -latest » : Google les fait pointer vers le modèle
    // courant, ils ne disparaissent pas à chaque retrait de version (cause de la
    // panne de déc. 2026 : gemini-2.0-flash retiré → 404).
    async function callGemini(model) {
      if (!process.env.GEMINI_API_KEY) throw Object.assign(new Error('no_key'), { skip: true });
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const body = {
        contents: [{ role: 'user', parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeType, data: buffer.toString('base64') } }
        ]}],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      };
      const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!resp.ok) { throw new Error(`HTTP ${resp.status} ${await resp.text()}`); }
      const json = await resp.json();
      // Les modèles « thinking » peuvent renvoyer plusieurs parts : on garde le texte final.
      const parts = json.candidates?.[0]?.content?.parts || [];
      return parts.filter(p => !p.thought && p.text).map(p => p.text).join('');
    }

    // ── Cascade : modèles choisis automatiquement (voir getVisionModels) ──────
    const models = await getVisionModels();
    if (!models.length) throw new Error('Aucune clé IA configurée — ajoute GROQ_API_KEY, GEMINI_API_KEY ou OPENROUTER_API_KEY sur Render');

    let lastError;
    const tried = [];
    for (const ref of models) {
      const provider = ref.slice(0, ref.indexOf(':'));
      const model    = ref.slice(ref.indexOf(':') + 1);
      const st = _aiState.stats[ref] = _aiState.stats[ref] || { ok: 0, fail: 0 };
      try {
        console.log(`Analyze → essai : ${ref}`);
        const text = provider === 'gemini'
          ? await callGemini(model)
          : await callOpenAICompat({ baseUrl: AI_PROVIDERS[provider].base, apiKey: process.env[AI_PROVIDERS[provider].env], model });
        const data = extractJson(text);
        console.log(`Analyze → succès avec ${ref}`);
        st.ok++; st.lastOk = new Date().toISOString();
        return res.json(data);
      } catch (err) {
        if (err.skip) continue;
        const msg = (err.message || '').replace(/\s+/g, ' ');
        console.warn(`Analyze ${ref} échoué → suivant : ${msg.slice(0, 200)}`);
        st.fail++; st.lastError = msg.slice(0, 160);
        if (_isRetiredError(msg)) { _aiState.dead.set(ref, Date.now()); _aiState.at = 0; } // re-catalogue au prochain appel
        tried.push(ref);
        lastError = err;
        await new Promise(r => setTimeout(r, 200));
      }
    }
    throw new Error(`Tous les modèles IA ont échoué (${tried.join(', ')}) : ${(lastError?.message || '').slice(0, 200)}`);
  } catch (err) {
    console.error('Analyze error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Démarrage ─────────────────────────────────────────────────────────────────
connectMongo()
  .catch(err => {
    if (MONGO_REQUIRED) {
      // MongoDB requis mais non disponible → on démarre quand même le serveur
      // mais dbReady reste false → les routes /api/* répondent 503
      console.error(`✗ MongoDB connexion échouée (les routes API retourneront 503) : ${err.message}`);
    } else {
      console.warn(`MongoDB non connecté, mode fichiers JSON local : ${err.message}`);
    }
  })
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`✓ Serveur démarré → http://localhost:${PORT}`);
      console.log(`  Mode : ${MONGO_REQUIRED ? 'MongoDB (prod)' : 'JSON local (dev)'}`);
      console.log(`  Cloudinary : ${cloudinary ? 'activé' : 'inactif (stockage local)'}`);
      console.log(`  dbReady : ${dbReady}`);
      getVisionModels().then(m => console.log(`  IA vision : ${m.length ? m.join(' → ') : 'AUCUN modèle (clés manquantes ?)'}`)).catch(() => {});
      if (AUTH_ENABLED) {
        console.log(`  Auth Back-Office : ACTIVE (écritures protégées par ADMIN_PASSWORD)`);
      } else {
        console.warn(`  ⚠ Auth Back-Office : DÉSACTIVÉE — ADMIN_PASSWORD non défini, les écritures sont OUVERTES.`);
      }
    });
  });
