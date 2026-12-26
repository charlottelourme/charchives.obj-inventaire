// ══════════════════════════════════════════════════════════════════════════════
// RÔLE D'EXÉCUTION — architecture « Deux Portes » (Front public / Back admin).
// La porte est déclarée par <body data-app-role="public|admin"> :
//   index.html → "public" (vitrine, lecture seule + Panier)
//   admin.html → "admin"  (laboratoire : ajout, édition, exports, Diorama…)
// IS_ADMIN gate les init/bindings réservés au Back. on() sécurise tout binding
// dont l'élément peut être absent selon la porte → le Front ne plante jamais.
// ══════════════════════════════════════════════════════════════════════════════
const APP_ROLE = document.body.dataset.appRole || 'public';
const IS_ADMIN = APP_ROLE === 'admin';
// Noir unique du site — miroir JS de la variable CSS --noir (canvas, D3, styles inline).
const NOIR = '#3C3C3F';
const NOIR_RGB = '60,60,63';
const CAN_EDIT = IS_ADMIN;

// addEventListener tolérant : no-op si l'élément n'existe pas sur cette porte.
function on(id, evt, fn, opts) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(evt, fn, opts);
  return el;
}

// ── Auth Back-Office (admin uniquement) ───────────────────────────────────────
// Le secret est saisi par l'utilisatrice et conservé le temps de la session
// (sessionStorage : effacé à la fermeture de l'onglet). Il est injecté en en-tête
// `X-Admin-Password` sur chaque écriture par _apiFetch. Le Front n'a jamais de token.
const ADMIN_TOKEN_KEY = 'charchives_admin_token';
function getAdminToken() { return IS_ADMIN ? (sessionStorage.getItem(ADMIN_TOKEN_KEY) || '') : ''; }
function setAdminToken(t) {
  if (t) sessionStorage.setItem(ADMIN_TOKEN_KEY, t);
  else   sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  _syncAdminLockUI();
}
function promptAdminUnlock() {
  const t = window.prompt('Mot de passe administrateur pour débloquer l’édition :', '');
  if (t === null) return false;               // annulé
  setAdminToken(t.trim());
  // Les fiches chargées avant le déverrouillage n'ont pas leur partie privée :
  // on la récupère maintenant.
  setTimeout(_refreshPrivateData, 0);
  return true;
}
async function _refreshPrivateData() {
  if (!IS_ADMIN || !getAdminToken()) return;
  try {
    const fresh = await api.get('/api/collections');
    const byId = new Map((fresh || []).map(c => [c.id, c]));
    (state.collections || []).forEach(c => {
      const f = byId.get(c.id);
      if (f && f.private) c.private = f.private;
    });
  } catch (e) { /* pas grave : réessayé au prochain chargement */ }
}
function _syncAdminLockUI() {
  const btn = document.getElementById('adminLockBtn');
  if (!btn) return;
  const unlocked = !!getAdminToken();
  btn.classList.toggle('is-unlocked', unlocked);
  btn.title = unlocked
    ? 'Édition déverrouillée — cliquer pour verrouiller'
    : 'Déverrouiller l’édition (mot de passe)';
  btn.setAttribute('aria-label', unlocked ? 'Verrouiller l’édition' : 'Déverrouiller l’édition');
  // V27 — miroir dans le tiroir mobile de l'atelier
  const hd = document.getElementById('hdLockBtn');
  if (hd) hd.textContent = unlocked ? 'Verrouiller l’édition' : 'Déverrouiller l’édition';
}

// ══════════════════════════════════════════════════════════════════════════════
// PAGE_DESCRIPTIONS — textes par défaut des bandeaux de chaque page.
// L'utilisateur peut surcharger ces valeurs depuis la vue Paramètres ; les
// overrides sont stockés dans localStorage (clé : "charchives_pageDescriptions")
// et surchargent les défauts via pageDesc(key).
// ══════════════════════════════════════════════════════════════════════════════
const PAGE_DESCRIPTIONS_DEFAULTS = {
  inventaire:    'Exploration des gisements et du patrimoine archivé.',
  derive:        'Navigation cinétique et exploration des liens entre les objets.',
  nuee:          'Les objets dérivent en apesanteur. Survolez pour les accélérer.',
  constellation: 'Vos objets reliés par leurs intentions, matières ou identités.',
  triptyque:     'Sélection et composition de trois objets en regard.',
  diorama:       'Mise en scène d\'objets dans des intérieurs d\'archives.',
  oracle:        'Confiez une pensée. Trois objets entrent en résonance.',
  parametres:    'Les coulisses : verbes, familles, couleurs.',
};
// Proxy rétrocompat : PAGE_DESCRIPTIONS.xxx retourne l'override utilisateur si défini
const PAGE_DESCRIPTIONS = new Proxy({}, {
  get(_, key) { return pageDesc(key); }
});
function pageDesc(key) {
  const overrides = _loadPageDescOverrides();
  // Si l'utilisateur a posé un override (même vide), on le respecte strictement.
  // Seule absence de clé = fallback sur le défaut.
  if (Object.prototype.hasOwnProperty.call(overrides, key)) return overrides[key] || '';
  return PAGE_DESCRIPTIONS_DEFAULTS[key] || '';
}
function _loadPageDescOverrides() {
  try { return JSON.parse(localStorage.getItem('charchives_pageDescriptions') || '{}'); }
  catch(e) { return {}; }
}
function _savePageDescOverrides(overrides) {
  try { localStorage.setItem('charchives_pageDescriptions', JSON.stringify(overrides)); }
  catch(e) { /* ignore */ }
}
function updatePageDescription(key, newText) {
  const overrides = _loadPageDescOverrides();
  // Garde toujours la valeur saisie (même vide = description masquée explicite)
  overrides[key] = (newText || '').trim();
  _savePageDescOverrides(overrides);
  _refreshAllSectionHeaders();
}
function resetPageDescription(key) {
  const overrides = _loadPageDescOverrides();
  delete overrides[key];   // retire l'override → fallback sur le défaut
  _savePageDescOverrides(overrides);
  _refreshAllSectionHeaders();
}
function _refreshAllSectionHeaders() {
  const invDesc  = document.getElementById('inventaireDesc');
  const derDesc  = document.getElementById('deriveDesc');
  const triDesc  = document.getElementById('triosDesc');
  const dioDesc  = document.getElementById('dioramaDesc');
  if (invDesc) invDesc.textContent = pageDesc('inventaire');
  if (derDesc) derDesc.textContent = pageDesc(state.deriveMode === 'reseau' ? 'constellation' : 'nuee');
  if (triDesc) triDesc.textContent = pageDesc('triptyque');
  if (dioDesc) dioDesc.textContent = pageDesc('diorama');
}

// ── Static attribute definitions ──────────────────────────────────────────────
const ATTRIBUTES_DEF = {
  matieres: {
    label: 'Matières',
    options: [
      // Céramiques & verre
      'porcelaine','faïence','céramique','barbotine','majolique','émaux de Longwy',
      'verre','verre soufflé','cristal','cristal taillé','opaline',
      // Bois & végétal
      'bois','bois doré','loupe d\'orme','osier','rotin',
      // Métaux
      'métal','laiton','bronze','étain','argent','vermeil',
      // Minéraux & naturel
      'marbre','pierre','coquillage',
      // Textiles & papier
      'textile','cuir','papier'
    ],
    families: [
      { label: null, items: ['porcelaine','faïence','céramique','barbotine','majolique','émaux de Longwy'] },
      { label: null, items: ['verre','verre soufflé','cristal','cristal taillé','opaline'] },
      { label: null, items: ['bois','bois doré','loupe d\'orme','osier','rotin'] },
      { label: null, items: ['métal','laiton','bronze','étain','argent','vermeil'] },
      { label: null, items: ['marbre','pierre','coquillage'] },
      { label: null, items: ['textile','cuir','papier'] }
    ]
  },
  // V19 — « Style » = ex-« Identité » (origine). Mouvements + Époques + Vernaculaires
  //        mélangés dans UNE seule liste : l'utilisatrice choisit le plus parlant
  //        pour chaque objet.
  origine: {
    label: 'Style',
    options: [
      // Mouvements (10)
      'Art nouveau','Art déco','Mid-century','Scandinave','Memphis',
      'Japoniste','Postmoderne','Pop 60s','Minimaliste','Contemporain',
      // Époques pures (8)
      'XVIIIe siècle','XIXe siècle','1900',
      'Années 20','Années 50','Années 70','Années 80','Années 90',
      // Vernaculaires (4)
      'Rustique','Folk','Industriel','Populaire'
    ]
  },
  // V19 — « Tonalité » existe comme section dédiée (#universSection) qui stocke
  //       les valeurs dans c.univers (compat historique). Pas d'entrée ici dans
  //       ATTRIBUTES_DEF pour éviter le doublon d'affichage.
  motifs: {
    label: 'Motifs',
    options: [] // chargé depuis settings.motifs
  },
  usage: {
    label: 'Fonctions & Usages',
    options: ['décoratif','décor de table','rangement','contenant','mural','vitrine','rituel','service']
  },
  etat_traces: {
    label: 'États',
    options: [
      'patiné','usé','fissuré','restauré','fragment','incomplet','dans son jus','ancien','neuf','rare','unique','signé'
    ]
  },
  role: {
    label: 'Rôle & Symbole',
    options: [
      'rituel','offrande','souvenir','transmission','contemplation',
      'accumulation','protection','symbole','mémoire','médiation',
      'deuil','célébration','talisman','héritage'
    ]
  },
  couleurs: { label: 'Teintes', options: [] }, // loaded from settings
  taille: {
    label: 'Taille',
    options: ['Miniature (<5cm)','Très petit (5-15cm)','Petit (15-30cm)',
      'Moyen (30-60cm)','Grand (60-100cm)','Très grand (>100cm)'],
    single: true
  }
};

// Format groupé par défaut pour Matières
const MATIERES_GROUPS_DEFAULT = [
  { famille: 'Céramiques & Verre',  tags: ['porcelaine','faïence','céramique','barbotine','majolique','émaux de Longwy','verre','verre soufflé','cristal','cristal taillé','opaline'] },
  { famille: 'Bois & Végétal',      tags: ['bois','bois doré',"loupe d'orme",'osier','rotin'] },
  { famille: 'Métaux',              tags: ['métal','laiton','bronze','étain','argent','vermeil'] },
  { famille: 'Minéraux & Naturel',  tags: ['marbre','pierre','coquillage'] },
  { famille: 'Textiles & Papier',   tags: ['textile','cuir','papier'] }
];
const MOTIFS_GROUPS_DEFAULT = [
  { famille: 'Botanique',    tags: ['floral','feuillage','végétal','herbier'] },
  { famille: 'Figuratif',    tags: ['portrait','scène de genre','paysage','animalier'] },
  { famille: 'Géométrique',  tags: ['rayures','damier','losange','chevron','treillis'] },
  { famille: 'Ornements',    tags: ['arabesque','rinceaux','cartouche','médaillon','rocaille'] }
];

// Détection format groupé vs flat
function isGrouped(arr) {
  return Array.isArray(arr) && arr.length > 0 && arr[0] !== null && typeof arr[0] === 'object' && 'famille' in arr[0];
}
// Aplatir un tableau groupé en tableau de strings
function flattenGroups(arr) {
  return isGrouped(arr) ? arr.flatMap(g => g.tags || []) : (arr || []);
}
// Convertir [{famille, tags}] → [{label, items}] pour ATTRIBUTES_DEF.families
function toAttrFamilies(groups) {
  return groups.map(g => ({ label: g.famille, items: g.tags || [] }));
}

const COLOR_MAP = {
  'transparent': 'rgba(200,200,200,0.15)',
  'blanc': '#ffffff', 'écru': '#f5f0e8', 'beige': '#d4bc94',
  'doré': '#c9a227', 'argenté': '#b0b8c1', 'noir': NOIR,
  'bleu': '#3b6fd4', 'vert': '#2d7d46', 'rouge': '#c0392b',
  'rose': '#e88fa0', 'violet': '#7b4ea8', 'jaune': '#d4a017',
  'orange': '#d4621a', 'brun': '#7c5c3b', 'gris': '#9ca3af',
  'turquoise': '#0ea5a0', 'bordeaux': '#7c1d2b', 'marine': '#1a3a5c',
  'kaki': '#6b7c4e', 'ivoire': '#f8f4eb'
};

const DARK_COLORS = new Set(['noir','bleu','vert','rouge','violet','brun','marine','bordeaux']);

// V19 — « Tonalité » remplace « Atmosphère/Univers ». 22 tags validés par Charlotte.
// Les anciennes émotions (poétique, mélancolie…) ne sont plus proposées MAIS les
// objets qui en portent gardent leurs valeurs — rien n'est perdu.
const EMOTION_OPTIONS = [
  'Patiné','Brut','Délicat','Robuste','Candide','Cérémoniel',
  'Tendre','Austère','Baroque','Mélancolique','Vif','Mystique',
  'Scolaire','Domestique','Théâtral','Ludique','Fané','Noble',
  'Grinçant','Oublié','Chuchotant','Spongieux'
];

const STATUS_COLORS = {
  'Disponible':   '#22c55e',
  'Vendu':        '#9ca3af',
  'Pas à vendre': '#7c3aed',
  'Brouillon':    '#d1d5db',
};

// ── Catégories par TAILLE (V6) ───────────────────────────────────────────────
// 6 catégories calquées sur ATTRIBUTES_DEF.taille.options, dérivées de
// c.attributes.taille (champ d'édition) avec fallback sur tailleReelle (texte libre).
// L'intention (c.category) reste stockée mais n'est plus utilisée côté présentation.
const SIZE_CATEGORIES = [
  { key: 'miniature',  label: 'Miniature',   range: '< 5 cm',   bgColor: '#F5E6D3', textColor: '#B05B3F' }, // ocre terracotta
  { key: 'tres_petit', label: 'Très petit',  range: '5-15 cm',  bgColor: '#E8E0D5', textColor: '#8C6F58' }, // terre d'ombre
  { key: 'petit',      label: 'Petit',       range: '15-30 cm', bgColor: '#E1E6EB', textColor: '#2A3F54' }, // indigo
  { key: 'moyen',      label: 'Moyen',       range: '30-60 cm', bgColor: '#E3E8E3', textColor: '#556B58' }, // sauge
  { key: 'grand',      label: 'Grand',       range: '60-100 cm',bgColor: '#F7EFE1', textColor: '#C49A52' }, // safran
  { key: 'tres_grand', label: 'Très grand',  range: '> 100 cm', bgColor: '#E8E2E6', textColor: '#6B4C5A' }, // améthyste
];
const SIZE_CATEGORY_BY_KEY = Object.fromEntries(SIZE_CATEGORIES.map(s => [s.key, s]));

// Mappe c.attributes.taille (ou tailleReelle en fallback) → clé taille.
// Ordre : du plus spécifique au plus générique.
function _sizeCategoryKey(item) {
  const raw = item?.attributes?.taille || item?.attributes?.tailleReelle || '';
  const tr = String(raw).toLowerCase();
  if (!tr) return 'moyen'; // fallback neutre pour items sans taille
  if (tr.includes('très grand') || tr.includes('tres grand') || />\s*100/.test(tr)) return 'tres_grand';
  if (tr.includes('grand')      || tr.includes('60-100') || tr.includes('60-120')) return 'grand';
  if (tr.includes('moyen')      || tr.includes('30-60'))  return 'moyen';
  if (tr.includes('très petit') || tr.includes('tres petit') || tr.includes('5-15')) return 'tres_petit';
  if (tr.includes('miniature')  || tr.includes('<5') || tr.includes('< 5') || tr.includes('0-5')) return 'miniature';
  // Attention : "petit" après "très petit" pour que le très petit matche d'abord
  if (tr.includes('petit')      || tr.includes('15-30') || tr.includes('10-30')) return 'petit';
  return 'moyen';
}
function _sizeCategoryOf(item) { return SIZE_CATEGORY_BY_KEY[_sizeCategoryKey(item)]; }
function getSizeBgColor(item)   { return _sizeCategoryOf(item).bgColor; }
function getSizeTextColor(item) { return _sizeCategoryOf(item).textColor; }

const MONTHS = ['Jan','Fév','Mar','Avr','Mai','Juin','Juil','Aoû','Sep','Oct','Nov','Déc'];
const MONTHS_FULL = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const DAYS_SHORT = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
const CAL_MIN_YEAR = 2025;
const CAL_MIN_MONTH = 0; // janvier

// ── State ──────────────────────────────────────────────────────────────────────
const state = {
  collections: [],
  keywords:    [],
  settings:    {},
  view: 'grid',
  sortBy: 'chrono-desc',
  categoryFilter: '',
  sizeFilter: '',           // V5 : filtre par catégorie de taille (minuscule/petit/moyen/grand/xl)
  rainZoom: 0.7,            // V6 : zoom pluie défaut 70% (0.4 - 2.0)
  statusFilter: '',
  bookmarkFilter: false,
  activeKeywordFilters: new Set(),
  detailList: [],
  detailCurrentId: null,
  calendarYears: [],
  calendarActiveCategories: new Set(),
  cardPhotoIdx: new Map(),
  // edit state
  editId: null,
  editPhotos: [],
  editCutout: '',          // PNG détouré auto (séparé de photos[])
  _detouringCutout: false, // flag UI pendant détourage en cours
  editPrivatePhotos: [],
  editKeywords: [],
  editAttributes: {},
  editUnivers: [],
  editSubcategories: [],
  dpYear: new Date().getFullYear(),
  dpSelectedDate: '',
  typoFilter: '',          // filtre primaire par Typologie (barre Typologies)
  attrFilters: { subcat: [], matieres: [], origine: [], etat_traces: [], couleurs: [], univers: [], usage: [] },
  calDateType: 'dateAchat',
  calYear: 2025,
  calMonth: 0,
  dpAchatYear: new Date().getFullYear(),
  dpAchatSelectedDate: '',
  darkMode: false,
  tlMode: 'chrono',     // 'chrono' | 'origine'
  // settings edit
  settingsDraft: null,
  // Are.na
  expositions: [],
  editExpositions: [],
  breadcrumb: [],      // [{label, action}]
  activeExpoFilter: null,
  _formType: 'item',
  editFragmentBg: NOIR,
  deriveMode: 'nuee',   // 'nuee' | 'reseau' (legacy)
  inventoryMode: 'grid', // 'grid' | 'constellation' — toggle dans Inventaire
  galleryShuffled: false,
  _shuffleOrder: null,  // tableau d'ids mélangés
  gravityMode: false,   // true quand un verbe est actif → canvas orbital
  // Diorama — canvas interactif (collage façon "Les Sims")
  // mode : 'nouvelle' (scène + bibliothèques) | 'compositions' (galerie sauvegardes)
  // byBackdrop : { [slotId]: { items, nextZ } } — chaque fond a sa propre
  //   composition. `state.diorama.items` et `.nextZ` sont des GETTERS dynamiques
  //   bindés par _dioBindStateGetters() : ils pointent vers byBackdrop[backdropSlotId].
  // savedCompositions : { id, name, items, backdropSlotId, backdropCredit, savedAt }[]
  diorama: { backdrop: '', byBackdrop: {}, mode: 'nouvelle', savedCompositions: [] },
};

// ══ THÉSAURUS SÉMANTIQUE — dictionnaire de synonymes / alias ════════════════
// Clé = terme tapé par l'utilisateur (minuscules)
// Valeur = nom exact de la typologie ou de la catégorie à rechercher
const SEARCH_THESAURUS = {
  // ── Thé & Café ──
  'tasse':'Thé & Café','mug':'Thé & Café','théière':'Thé & Café','thé':'Thé & Café',
  'cafetière':'Thé & Café','café':'Thé & Café','expresso':'Thé & Café','bol':'Thé & Café',
  'tasse à thé':'Thé & Café','tasse à café':'Thé & Café','sous-tasse':'Thé & Café',
  'cappuccino':'Thé & Café','infusion':'Thé & Café','tisane':'Thé & Café',
  // ── Assiettes & Plats ──
  'assiette':'Assiettes & Plats','plat':'Assiettes & Plats','faïence':'Assiettes & Plats',
  'service':'Assiettes & Plats','assiette creuse':'Assiettes & Plats',
  'assiette plate':'Assiettes & Plats','terrine':'Assiettes & Plats','soupière':'Assiettes & Plats',
  'saladier':'Assiettes & Plats','bol salade':'Assiettes & Plats',
  // ── Couverts ──
  'couvert':'Couverts','fourchette':'Couverts','couteau':'Couverts',
  'cuillère':'Couverts','cuiller':'Couverts','argenterie':'Couverts',
  'louche':'Couverts','spatule':'Couverts','pince':'Couverts',
  // ── Verres ──
  'verre':'Verres','carafe':'Verres','flûte':'Verres','gobelet':'Verres',
  'pichet':'Verres','cruche':'Verres','décanteur':'Verres','carafon':'Verres',
  'shot':'Verres','verre à vin':'Verres','verre à eau':'Verres',
  // ── Plateaux ──
  'plateau':'Plateaux','plateau de service':'Plateaux','plateau décoratif':'Plateaux',
  // ── Autour de la table ──
  'nappe':'Autour de la table','serviette':'Autour de la table','set':'Autour de la table',
  'set de table':'Autour de la table','chemin de table':'Autour de la table',
  'rond de serviette':'Autour de la table','sous-verre':'Autour de la table',
  // ── Art de la table (terme parent) ──
  'art de la table':'Art de la table','table':'Art de la table',
  'vaisselle':'Art de la table','dîner':'Art de la table','repas':'Art de la table',
  // ── Bougeoirs & Chandeliers ──
  'bougeoir':'Bougeoirs & Chandeliers','chandelier':'Bougeoirs & Chandeliers',
  'candélabre':'Bougeoirs & Chandeliers','chandelle':'Bougeoirs & Chandeliers',
  'photophore':'Bougeoirs & Chandeliers','porte-bougie':'Bougeoirs & Chandeliers',
  // ── Bougies ──
  'bougie':'Bougies','cierge':'Bougies','bougie parfumée':'Bougies',
  // ── Lampes ──
  'lampe':'Lampes','luminaire':'Lampes','abat-jour':'Lampes','lumière':'Lampes',
  'suspension':'Lampes','applique':'Lampes','lampe de chevet':'Lampes',
  // ── Vases ──
  'vase':'Vases','soliflore':'Vases','potiche':'Vases','amphore':'Vases',
  'urne':'Vases','cache-pot':'Vases','jardinière':'Vases',
  // ── Sculptures & Figurines ──
  'sculpture':'Sculptures & Figurines','figurine':'Sculptures & Figurines',
  'statuette':'Sculptures & Figurines','statue':'Sculptures & Figurines',
  'buste':'Sculptures & Figurines','tête':'Sculptures & Figurines',
  'bronze':'Sculptures & Figurines','céramique':'Sculptures & Figurines',
  // ── Objets muraux ──
  'tableau':'Objets muraux','miroir':'Objets muraux','affiche':'Objets muraux',
  'gravure':'Objets muraux','estampe':'Objets muraux','photo':'Objets muraux',
  'photographie':'Objets muraux','plaque':'Objets muraux',
  // ── Tapisseries & Coussins ──
  'tapisserie':'Tapisseries & Coussins','coussin':'Tapisseries & Coussins',
  'tissu':'Tapisseries & Coussins','broderie':'Tapisseries & Coussins',
  'textile':'Tapisseries & Coussins','jeté':'Tapisseries & Coussins',
  'plaid':'Tapisseries & Coussins','housse':'Tapisseries & Coussins',
  // ── Boîtes & Coffrets ──
  'boîte':'Boîtes & coffrets','boite':'Boîtes & coffrets','coffret':'Boîtes & coffrets',
  'étui':'Boîtes & coffrets','cassette':'Boîtes & coffrets','trousse':'Boîtes & coffrets',
  'nécessaire':'Boîtes & coffrets',
  // ── Bonbonnières & Bocaux ──
  'bocal':'Bonbonnières & Bocaux','bonbonnière':'Bonbonnières & Bocaux',
  'pot':'Bonbonnières & Bocaux','jarre':'Bonbonnières & Bocaux',
  'boîte à sucre':'Bonbonnières & Bocaux','boîte à thé':'Bonbonnières & Bocaux',
  // ── Flacons ──
  'flacon':'Flacons','bouteille':'Flacons','fiole':'Flacons','parfum':'Flacons',
  'vaporisateur':'Flacons','atomiseur':'Flacons','ampoule':'Flacons',
  // ── Rangements ──
  'rangement':'Rangements','panier':'Rangements','corbeille':'Rangements',
  'tiroir':'Rangements','organisateur':'Rangements','vide-poche':'Rangements',
  // ── Bijoux ──
  'bijou':'Bijoux','collier':'Bijoux','bracelet':'Bijoux','bague':'Bijoux',
  'anneau':'Bijoux','pendentif':'Bijoux','boucle':'Bijoux','médaille':'Bijoux',
  'broche':'Bijoux','épingle':'Bijoux','barrette':'Bijoux','chaîne':'Bijoux',
  // ── Foulards ──
  'foulard':'Foulards','écharpe':'Foulards','châle':'Foulards','soie':'Foulards',
  'bandana':'Foulards','carré':'Foulards',
  // ── Accessoires ──
  'accessoire':'Accessoires','sac':'Accessoires','pochette':'Accessoires','ceinture':'Accessoires',
  'porte-monnaie':'Accessoires','gant':'Accessoires','chapeau':'Accessoires',
  // ── Livres ──
  'livre':'Livres','roman':'Livres','ouvrage':'Livres','encyclopédie':'Livres',
  'catalogue':'Livres','atlas':'Livres','dictionnaire':'Livres',
  'livre d\'art':'Livres','beau livre':'Livres',
  // ── Revues & Cartes postales ──
  'revue':'Revues & Cartes postales','magazine':'Revues & Cartes postales',
  'carte postale':'Revues & Cartes postales','carte':'Revues & Cartes postales',
  'journal':'Revues & Cartes postales','presse':'Revues & Cartes postales',
  // ── Cadres ──
  'cadre':'Cadres','encadrement':'Cadres','cadre photo':'Cadres',
  // ── Beaux arts & Arts graphiques ──
  'peinture':'Beaux arts & Arts graphiques','dessin':'Beaux arts & Arts graphiques',
  'lithographie':'Beaux arts & Arts graphiques','sérigraphie':'Beaux arts & Arts graphiques',
  'art':'Beaux arts & Arts graphiques','aquarelle':'Beaux arts & Arts graphiques',
  'huile':'Beaux arts & Arts graphiques','impression':'Beaux arts & Arts graphiques',
  // ── Minéraux & Fossiles ──
  'fossile':'Minéraux & Fossiles','minéral':'Minéraux & Fossiles','mineral':'Minéraux & Fossiles',
  'cristal':'Minéraux & Fossiles','pierre':'Minéraux & Fossiles','roche':'Minéraux & Fossiles',
  'caillou':'Minéraux & Fossiles','coquillage':'Minéraux & Fossiles','géode':'Minéraux & Fossiles',
  'ammonite':'Minéraux & Fossiles','silex':'Minéraux & Fossiles',
  // ── Objets scientifiques ──
  'instrument':'Objets scientifiques','loupe':'Objets scientifiques','compas':'Objets scientifiques',
  'mesure':'Objets scientifiques','scientifique':'Objets scientifiques',
  'thermomètre':'Objets scientifiques','baromètre':'Objets scientifiques',
  'balance':'Objets scientifiques','sablier':'Objets scientifiques',
  // ── Outils anciens ──
  'outil':'Outils anciens','clé':'Outils anciens','clef':'Outils anciens',
  'serrure':'Outils anciens','ancien':'Outils anciens','verrou':'Outils anciens',
  'cadenas':'Outils anciens','marteau':'Outils anciens',
  // ── Curiosités & Fragments ──
  'curiosité':'Curiosités & Fragments','fragment':'Curiosités & Fragments',
  'bizarre':'Curiosités & Fragments','rare':'Curiosités & Fragments','étrange':'Curiosités & Fragments',
  'trouvaille':'Curiosités & Fragments','morceau':'Curiosités & Fragments',
  // ── Coupes & Vide-poche ──
  'coupe':'Coupes & Vide-poche','coupelle':'Coupes & Vide-poche',
  'coupole':'Coupes & Vide-poche','vasque':'Coupes & Vide-poche',
  // ── Petits objets ──
  'miniature':'Petits objets','petit objet':'Petits objets','bibelot':'Petits objets',
  'breloque':'Petits objets','charm':'Petits objets',
  // ── Usages oubliés ──
  'mystère':'Usages oubliés','inconnu':'Usages oubliés','antique':'Usages oubliés',
  'objet non identifié':'Usages oubliés',
};

// ── Groupes parents de typologies — pour l'expansion intelligente ─────────────
// Quand une recherche aboutit à une typologie fille, on inclut aussi la catégorie
// parente afin de remonter les objets classés directement sous le groupe.
const PARENT_TYPOLOGIES = {
  'Thé & Café':              'Art de la table',
  'Assiettes & Plats':       'Art de la table',
  'Couverts':                'Art de la table',
  'Verres':                  'Art de la table',
  'Plateaux':                'Art de la table',
  'Autour de la table':      'Art de la table',
  'Bougeoirs & Chandeliers': 'Lumière',
  'Bougies':                 'Lumière',
  'Lampes':                  'Lumière',
  'Vases':                   'Décor végétal',
  'Boîtes & coffrets':       'Contenants',
  'Bonbonnières & Bocaux':   'Contenants',
  'Flacons':                 'Contenants',
  'Rangements':              'Contenants',
  'Coupes & Vide-poche':     'Contenants',
  'Bijoux':                  'Parure',
  'Foulards':                'Parure',
  'Accessoires':             'Parure',
  'Livres':                  'Papier & Imprimé',
  'Revues & Cartes postales':'Papier & Imprimé',
  'Cadres':                  'Papier & Imprimé',
  'Beaux arts & Arts graphiques': 'Art',
  'Sculptures & Figurines':  'Art',
  'Objets muraux':           'Art',
  'Minéraux & Fossiles':     'Cabinet de curiosités',
  'Objets scientifiques':    'Cabinet de curiosités',
  'Curiosités & Fragments':  'Cabinet de curiosités',
  'Outils anciens':          'Cabinet de curiosités',
  'Tapisseries & Coussins':  'Textile',
  'Petits objets':           'Objets du quotidien',
  'Usages oubliés':          'Cabinet de curiosités',
};

// ── Normalisation robuste (accents + casse) ──────────────────────────────────
function _normalize(s) {
  return (s || '').toLowerCase().trim()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // "Thé & Café" → "the & cafe" ; "tasse" → "tasse"
}

// ── Thésaurus personnalisé — stocké en localStorage ───────────────────────────
// Format : { "mot-clé": "Nom Typologie", ... }
let _customThesaurus = {};
try { _customThesaurus = JSON.parse(localStorage.getItem('charchives_thesaurus') || '{}'); } catch(e) {}

function _saveCustomThesaurus() {
  localStorage.setItem('charchives_thesaurus', JSON.stringify(_customThesaurus));
}

// Thésaurus runtime = base statique + entrées personnalisées
function _getRuntimeThesaurus() {
  return { ...SEARCH_THESAURUS, ..._customThesaurus };
}

// ── Lookup : retourne la liste des typologies mappées pour un terme ──────────
function _thesaurusLookup(q) {
  if (!q || q.length < 2) return [];
  const qn = _normalize(q);
  const thesaurus = _getRuntimeThesaurus();
  const cats = new Set();

  // 1. Correspondance exacte normalisée : "tasse" → "Thé & Café"
  Object.entries(thesaurus).forEach(([alias, target]) => {
    if (_normalize(alias) === qn) cats.add(target);
  });

  // 2. Préfixe (min 3 chars) : "bou" → "bougeoir"…
  if (qn.length >= 3) {
    Object.entries(thesaurus).forEach(([alias, target]) => {
      if (_normalize(alias).startsWith(qn)) cats.add(target);
    });
  }

  // 3. L'alias est un préfixe de q : "tasses" → alias "tasse"
  Object.entries(thesaurus).forEach(([alias, target]) => {
    const an = _normalize(alias);
    if (an.length >= 3 && qn.startsWith(an)) cats.add(target);
  });

  return [...cats];
}

// Rétrocompat pour l'index overlay
function _smartSearchExpand(q) {
  if (!q) return [q];
  return [q, ..._thesaurusLookup(q).map(t => t.toLowerCase())];
}

const LB = { photos: [], idx: 0 };
const TL = { zoom:1, panX:0, panY:0, isDragging:false, hasDragged:false, startX:0, startY:0, startPanX:0, startPanY:0 };
const _charts = {};
let _kwShowAll = false;
let _breadcrumbByView = {};    // breadcrumb persistant par vue
let _currentTrio     = null;  // dernier trio généré (modes auto)
let _triosActiveTab  = 'hasard'; // 'hasard' | 'regles' | 'manuel' | 'aleatoire'
let _triosManualSlots = [null, null, null]; // objets placés en mode manuel
let _triosDragItem   = null; // objet en cours de drag
let _triosLockedSlots = [false, false, false]; // verrous des slots en modes auto (Re-piocher préserve)
// Compositions sauvegardées — localStorage
let _savedTrios = JSON.parse(localStorage.getItem('charchives_saved_trios') || '[]');
// Panier constellation
let _conPanier = []; // IDs des objets mis de côté dans la constellation

// ── API helpers ────────────────────────────────────────────────────────────────
// _apiFetch : wrapper commun qui parse la réponse et lance une erreur typée
async function _apiFetch(url, opts = {}, _retried = false) {
  // Injecte le secret admin sur les écritures (Back-Office déverrouillé).
  const method = (opts.method || 'GET').toUpperCase();
  // (aussi sur les lectures : le serveur ne renvoie la partie privée des fiches
  // qu'à l'atelier déverrouillé)
  if (IS_ADMIN) {
    const tok = getAdminToken();
    if (tok) opts.headers = { ...(opts.headers || {}), 'X-Admin-Password': tok };
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch (networkErr) {
    // Erreur réseau pure (serveur down, cold start…)
    const e = new Error('network');
    e.type = 'network';
    throw e;
  }
  // 401 sur une écriture → demande (ou re-demande) le mot de passe et retente 1 fois.
  if (res.status === 401 && IS_ADMIN && !_retried) {
    if (promptAdminUnlock()) return _apiFetch(url, opts, true);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.message || data.error || `HTTP ${res.status}`);
    e.status = res.status;
    e.type   = data.error === 'starting' ? 'starting' : 'http';
    throw e;
  }
  return data;
}

const api = {
  get:  url        => _apiFetch(url),
  post: (url, b)   => _apiFetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(b) }),
  put:  (url, b)   => _apiFetch(url, { method:'PUT',  headers:{'Content-Type':'application/json'}, body:JSON.stringify(b) }),
  del:  url        => _apiFetch(url, { method:'DELETE' }),
  uploadPhotos: files => {
    const fd = new FormData();
    files.forEach(f => fd.append('photos', f));
    return _apiFetch('/api/upload', { method:'POST', body: fd });
  }
};

// ── Photo URL helper — handles both local refs and Cloudinary URLs ─────────────
function photoUrl(ref) {
  if (!ref) return '';
  if (ref.startsWith('http')) return ref;
  return `/uploads/${ref}`;
}

// ── Toast & demande : remplace alert() et confirm() avec le ton du site ───────
// V28 — bandeau maison en bas d'écran, charte Compagnon, cassant la rupture de
// ton des boîtes système. _toast('mot') pour un flash info. _ask('question', { ok, cancel })
// renvoie une Promise<boolean>. Appuyer sur Entrée = OK, Échap = annuler.
function _toast(msg, { kind = 'info', ms = 3400 } = '') {
  let el = document.getElementById('_toastHost');
  if (!el) {
    el = document.createElement('div');
    el.id = '_toastHost';
    document.body.appendChild(el);
  }
  const card = document.createElement('div');
  card.className = `_toast _toast-${kind}`;
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');
  card.textContent = msg;
  el.appendChild(card);
  requestAnimationFrame(() => card.classList.add('_toast-in'));
  const close = () => {
    card.classList.remove('_toast-in');
    setTimeout(() => card.remove(), 220);
  };
  card.addEventListener('click', close);
  setTimeout(close, ms);
}

function _ask(question, { ok = 'Oui', cancel = 'Non' } = {}) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = '_ask-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="_ask-card">
        <p class="_ask-q">${esc(question)}</p>
        <div class="_ask-actions">
          <button type="button" class="_ask-btn _ask-cancel">${esc(cancel)}</button>
          <button type="button" class="_ask-btn _ask-ok">${esc(ok)}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const okBtn = overlay.querySelector('._ask-ok');
    const cancelBtn = overlay.querySelector('._ask-cancel');
    const prevFocus = document.activeElement;
    const done = (val) => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (_) {}
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); done(false); }
      if (e.key === 'Enter' && document.activeElement !== cancelBtn) { e.preventDefault(); done(true); }
    };
    document.addEventListener('keydown', onKey);
    okBtn.addEventListener('click', () => done(true));
    cancelBtn.addEventListener('click', () => done(false));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) done(false); });
    requestAnimationFrame(() => {
      overlay.classList.add('_ask-in');
      okBtn.focus();
    });
  });
}

// ── Verbes & Typologies helpers ────────────────────────────────────────────────
// Lit 'verbes' en priorité, 'categories' comme fallback rétrocompat
function getVerbes() { return state.settings.verbes || state.settings.categories || []; }
function getCategories() { return getVerbes(); } // alias rétrocompat
function getVerbeBgColor(name) {
  const v = getVerbes().find(v => v.name === name);
  return v?.bgColor || v?.color || NOIR;
}
function getVerbeTextColor(name) {
  const v = getVerbes().find(v => v.name === name);
  return v?.textColor || '#F5F5F0';
}
// Garder getCategoryColor pour rétrocompat (utilisé dans quelques endroits)
function getCategoryColor(name) { return getVerbeBgColor(name); }
function getCategoryOrder() { return getVerbes().map(v => v.name); }
// Retourne les typologies d'un verbe (support ancien champ subcategories)
function getTypologies(verbe) { return verbe?.typologies || verbe?.subcategories || []; }
// Toutes les typologies à plat (toutes couleurs, toutes uniques)
function getAllTypologies() {
  const seen = new Set();
  const result = [];
  getVerbes().forEach(v => getTypologies(v).forEach(t => { if (!seen.has(t)) { seen.add(t); result.push({ name: t, verbeName: v.name, color: v.bgColor || v.color, textColor: v.textColor || '#F5F5F0' }); } }));
  return result;
}

// ── Sync labels personnalisés vers ATTRIBUTES_DEF ─────────────────────────────
function syncAttrLabels() {
  const labels = state.settings.attributeLabels || {};
  Object.entries(labels).forEach(([k, v]) => {
    if (ATTRIBUTES_DEF[k] && v) ATTRIBUTES_DEF[k].label = v;
  });
}

function applyAttributeOptions() {
  const opts = state.settings.attributeOptions || {};
  // matieres — supporte flat et groupé
  if (opts.matieres) {
    const flat = flattenGroups(opts.matieres);
    if (flat.length) ATTRIBUTES_DEF.matieres.options = flat;
    if (isGrouped(opts.matieres)) ATTRIBUTES_DEF.matieres.families = toAttrFamilies(opts.matieres);
  }
  // motifs — supporte flat et groupé
  const motifData = opts.motifs || (state.settings.motifs?.length ? state.settings.motifs : null);
  if (motifData) {
    const flat = flattenGroups(motifData);
    if (flat.length) ATTRIBUTES_DEF.motifs.options = flat;
    if (isGrouped(motifData)) ATTRIBUTES_DEF.motifs.families = toAttrFamilies(motifData);
  }
  if (opts.origine?.length)     ATTRIBUTES_DEF.origine.options     = flattenGroups(opts.origine);
  if (opts.etat_traces?.length) ATTRIBUTES_DEF.etat_traces.options = flattenGroups(opts.etat_traces);
  if (opts.usage?.length)       ATTRIBUTES_DEF.usage.options       = flattenGroups(opts.usage);
  if (opts.role?.length)        ATTRIBUTES_DEF.role.options        = flattenGroups(opts.role);
}

// ── Cold-start banner ─────────────────────────────────────────────────────────
function _getOrCreateStartBanner() {
  let el = document.getElementById('startingBanner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'startingBanner';
    el.className = 'starting-banner';
    document.body.appendChild(el);
  }
  return el;
}

function showStartingBanner(isRetry = false, attempt = 0) {
  const el = _getOrCreateStartBanner();
  const dots = '<span class="starting-dots"><span>.</span><span>.</span><span>.</span></span>';
  if (isRetry) {
    const remaining = Math.max(0, 12 - attempt);
    el.innerHTML = `
      <div class="starting-icon">◎</div>
      <div class="starting-title">On réveille le grenier${dots}</div>
      <div class="starting-sub">Patiente, ça arrive. (${attempt}/12)</div>
      <div class="starting-bar"><div class="starting-progress" style="width:${Math.min(100,(attempt/12)*100)}%"></div></div>`;
  } else {
    el.innerHTML = `
      <div class="starting-icon">◎</div>
      <div class="starting-title">Patiente${dots}</div>
      <div class="starting-sub">On ouvre les tiroirs…</div>`;
  }
  el.style.display = 'flex';
}

function hideStartingBanner() {
  const el = document.getElementById('startingBanner');
  if (el) el.style.display = 'none';
}

function showFatalBanner(msg) {
  const el = _getOrCreateStartBanner();
  el.innerHTML = `
    <div class="starting-icon" style="color:#D13F13">✕</div>
    <div class="starting-title" style="color:#D13F13">Le serveur fait la sieste</div>
    <div class="starting-sub">${msg}</div>
    <button class="starting-retry-btn" onclick="location.reload()">Recharger</button>`;
  el.style.display = 'flex';
}

// ── Init ───────────────────────────────────────────────────────────────────────
const _INIT_MAX_RETRIES = 14;   // ~70 secondes (cold start Render ~30-60s)
const _INIT_RETRY_DELAY = 5000; // 5 secondes entre chaque tentative

async function _loadAppData() {
  const [collections, keywords, settings, expositions] = await Promise.all([
    api.get('/api/collections'),
    api.get('/api/keywords'),
    api.get('/api/settings'),
    api.get('/api/expositions').catch(()=>[])
  ]);
  return { collections, keywords, settings, expositions };
}

async function init(attempt = 0) {
  if (attempt === 0) showStartingBanner(false, 0);

  try {
    const { collections, keywords, settings, expositions } = await _loadAppData();

    hideStartingBanner();
    // Vitrine publique : les brouillons (ex. objets ajoutés en lot, à compléter)
    // restent invisibles — seul l'atelier (admin) les voit.
    state.collections = IS_ADMIN ? collections : collections.filter(c => c.itemStatus !== 'Brouillon');
    state.keywords    = keywords;
    state.settings    = settings;
    state.expositions = expositions || [];

    // Populate color options from settings
    ATTRIBUTES_DEF.couleurs.options = state.settings.colors || [];
    ATTRIBUTES_DEF.motifs.options   = state.settings.motifs || [];
    syncAttrLabels();
    applyAttributeOptions();

    // Merge custom color hexes into COLOR_MAP
    const _initCustomColors = state.settings.customColorHexes || {};
    Object.entries(_initCustomColors).forEach(([name, hex]) => { COLOR_MAP[name] = hex; });

    // Apply site title
    document.getElementById('siteTitle').textContent = state.settings.siteTitle || 'chacharlatan';

    // Load Diorama state from localStorage
    _dioLoad();

    // V29 — Dark mode retiré. On force le retrait au boot au cas où le
    // localStorage d'un ancien visiteur gardait « darkMode: true ».
    state.darkMode = false;
    document.body.classList.remove('dark-mode');
    localStorage.removeItem('darkMode');

    // Calendar years
    const colYears  = state.collections.filter(c=>c.createdAt).map(c=>parseInt(c.createdAt)).filter(y=>!isNaN(y));
    const colYears2 = state.collections.filter(c=>c.date).map(c=>parseInt(c.date)).filter(y=>!isNaN(y));
    const allYears  = [...colYears, ...colYears2];
    const minY = Math.min(2020, ...(allYears.length ? allYears : [2020]));
    const maxY = Math.max(new Date().getFullYear(), ...(allYears.length ? allYears : [new Date().getFullYear()]));
    state.calendarYears = Array.from({ length: maxY - minY + 1 }, (_, i) => minY + i);
    getCategoryOrder().forEach(c => state.calendarActiveCategories.add(c));
    state.calendarActiveCategories.add('');

    buildTypologyFilterBar();
    buildCategoryFilterBar();
    buildSubcategoryBar();
    render();
    bindEvents();
    _syncTriosTabLabels();
    renderMobileFooterNav();

    // Oracle — précharge le thésaurus en arrière-plan (non bloquant).
    // Si l'utilisateur ouvre l'Oracle avant la fin du fetch, le fallback
    // (recherche sur mots exacts) prend le relai sans erreur.
    loadThesaurus();
    // Oracle — charge l'archive des lectures depuis localStorage (synchrone, instant).
    _loadOracleArchive();

  } catch (err) {
    const isRetryable = err.type === 'starting' || err.type === 'network' || err.status === 503 || err.status === 502;
    if (isRetryable && attempt < _INIT_MAX_RETRIES) {
      console.warn(`Init attempt ${attempt + 1}/${_INIT_MAX_RETRIES} — ${err.message} — retry in ${_INIT_RETRY_DELAY}ms`);
      showStartingBanner(true, attempt + 1);
      setTimeout(() => init(attempt + 1), _INIT_RETRY_DELAY);
    } else {
      console.error('Init fatal:', err);
      showFatalBanner('Impossible de joindre le serveur. Vérifiez votre connexion puis rechargez la page.');
    }
  }
}

// ── Build dynamic verbes filter bar ───────────────────────────────────────────
function buildCategoryFilterBar() {
  const bar = document.getElementById('categoryFilterBar');
  const verbes = getVerbes();
  // Label dynamique : "Intention" ou "Intention : Porter" si un verbe est sélectionné
  const activeLbl = state.categoryFilter
    ? `Intention : <em style="font-style:italic;color:var(--text);text-transform:none;letter-spacing:0;">${esc(state.categoryFilter)}</em>`
    : 'Intention';
  bar.innerHTML = `<span class="sfb-label" data-accordion-trigger="1">${activeLbl}</span>`;
  // Par défaut, sur mobile, la barre est "collapsed" si aucune intention active,
  // et "expanded" si une intention est déjà sélectionnée (pour que l'utilisateur
  // puisse voir quelle est son choix et le changer). Le toggle au clic est géré plus bas.
  if (window.matchMedia && window.matchMedia('(max-width: 520px)').matches) {
    if (!state.categoryFilter && !bar.dataset.userOpened) {
      bar.classList.add('collapsed');
    } else {
      bar.classList.remove('collapsed');
    }
  } else {
    bar.classList.remove('collapsed');
  }
  const all = document.createElement('button');
  all.className = 'sfb-pill' + (state.categoryFilter === '' ? ' active' : '');
  all.dataset.cat = '';
  all.textContent = 'Toutes';
  bar.appendChild(all);
  verbes.forEach(v => {
    const btn = document.createElement('button');
    const isActive = state.categoryFilter === v.name;
    const verbeColor  = v.bgColor || v.color || NOIR;
    const activeColor = _verbeActiveColor(v); // version sombre/saturée du duotone
    btn.className = 'sfb-pill sfb-pill-verbe' + (isActive ? ' active' : '');
    btn.dataset.cat = v.name;
    btn.dataset.bg = verbeColor;
    btn.dataset.active = activeColor;
    btn.dataset.fg = v.textColor || '#fff';
    if (isActive) {
      // Actif : typo = couleur saturée/sombre du duo (jamais le ton pastel)
      btn.style.color = activeColor;
      btn.style.fontWeight = '';
    }
    btn.textContent = v.name;
    bar.appendChild(btn);
  });
  bar.querySelectorAll('.sfb-pill').forEach(pill => {
    pill.addEventListener('mouseenter', () => {
      if (!pill.classList.contains('active')) {
        pill.style.color = '';  // monochrome — pas de tint couleur au survol
        pill.style.background = '';
        pill.style.borderColor = '';
      }
    });
    pill.addEventListener('mouseleave', () => {
      if (!pill.classList.contains('active')) {
        pill.style.color = '';
        pill.style.background = '';
        pill.style.borderColor = '';
      }
    });
    pill.addEventListener('click', () => {
      const cat = pill.dataset.cat;
      state.categoryFilter = cat;
      state.gravityMode = false;
      state.attrFilters.subcat = [];
      buildIndexTrigger();
      buildAttrFilterBar();
      // Fil d'Ariane : ajouter la catégorie sans effacer l'historique précédent
      if (cat) {
        pushBreadcrumb(cat, () => {
          if (state.view !== 'grid') setView('grid', true);
          state.categoryFilter = cat;
          state.attrFilters.subcat = [];
          buildCategoryFilterBar();
          buildIndexTrigger();
          buildAttrFilterBar();
          render();
        });
      } else {
        renderBreadcrumbBar();
      }
      render();
    });
  });
  // ── Accordion toggle (mobile) : clic sur le label "Intention" ouvre/ferme les pills
  const labelEl = bar.querySelector('.sfb-label[data-accordion-trigger]');
  if (labelEl) {
    labelEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!window.matchMedia || !window.matchMedia('(max-width: 520px)').matches) return;
      bar.classList.toggle('collapsed');
      bar.dataset.userOpened = bar.classList.contains('collapsed') ? '' : '1';
    });
  }
  buildIndexTrigger();
  buildAttrFilterBar();
}

// ── Barre Typologies — filtre primaire ────────────────────────────────────────
function buildTypologyFilterBar() {
  const bar = document.getElementById('typologyFilterBar');
  if (!bar) return;

  const typologies = getAllTypologies(); // [{name, verbeName, color, textColor}]
  // Tri alphabétique
  typologies.sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  let html = `<button class="tfb-all${!state.typoFilter ? ' active' : ''}" data-typo="">Tout</button>`;
  typologies.forEach(t => {
    const isActive = state.typoFilter === t.name;
    html += `<button class="tfb-pill${isActive ? ' active' : ''}" data-typo="${esc(t.name)}">${esc(t.name)}</button>`;
  });
  bar.innerHTML = html;

  bar.querySelectorAll('[data-typo]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.typoFilter    = btn.dataset.typo;
      state.categoryFilter = '';      // les deux filtres sont mutuellement exclusifs
      state.attrFilters.subcat = [];
      buildTypologyFilterBar();
      buildCategoryFilterBar();
      buildSubcategoryBar();
      buildAttrFilterBar();
      render();
    });
  });
}

// ── Build attribute filter bar ────────────────────────────────────────────────
// ── Multi-select filter dropdowns ──────────────────────────────────────────────
let _openMfId = null; // which dropdown is currently open
let _mfSearchTerms = {}; // persists search text per filter key

function buildAttrFilterBar() {
  const bar = document.getElementById('attrFilterBar');
  if (!bar) return;

  if (state.categoryFilter) {
    // Verbe actif : masquer la barre Matière/Origine/État/Couleur
    bar.style.display = 'none';
  } else {
    bar.style.display = '';
    buildMultiFilter('filterStylesWrap',   'origine',  'Identité', ATTRIBUTES_DEF.origine.options);
    buildMultiFilter('filterMatieresWrap', 'matieres', 'Matière', ATTRIBUTES_DEF.matieres.options);
    // État supprimé de l'interface
    buildMultiFilter('filterCouleursWrap', 'couleurs', 'Couleur', state.settings.colors||[]);
    // Ambiance : custom (settings.univers) + presets EMOTION_OPTIONS (cf. renderUniversChips).
    const ambianceOpts = [...new Set([
      ...(state.settings.univers || []),
      ...(typeof EMOTION_OPTIONS !== 'undefined' ? EMOTION_OPTIONS : [])
    ])];
    if (document.getElementById('filterUniversWrap')) {
      buildMultiFilter('filterUniversWrap', 'univers', 'Ambiance', ambianceOpts);
    }
    // Usages : préréglés ATTRIBUTES_DEF.usage.options.
    if (document.getElementById('filterUsagesWrap')) {
      buildMultiFilter('filterUsagesWrap', 'usage', 'Usages', ATTRIBUTES_DEF.usage.options);
    }
  }
  buildSubcategoryBar();
}

function buildSubcategoryBar() { buildIndexTrigger(); } // alias rétrocompat

// ══ INDEX "DIGGER" — barre typologies avec pills inline ══════════════════════
function buildIndexTrigger() {
  const bar = document.getElementById('subcategoryFilterBar');
  if (!bar) return;
  bar.style.background = '';

  const activeTypos = state.attrFilters.subcat;
  bar.style.display = '';

  // Typologies : uniquement si un verbe est sélectionné
  let typologies = [];
  if (state.categoryFilter) {
    const verbe = getVerbes().find(v => v.name === state.categoryFilter);
    if (verbe) typologies = getTypologies(verbe).map(t => ({
      name: t, color: verbe.bgColor || verbe.color || NOIR, fg: verbe.textColor || '#fff'
    }));
    typologies.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  // Pills de typologies
  const pillsHtml = typologies.map(({ name: t, color, fg }) => {
    const isActive = activeTypos.includes(t);
    return `<button class="sfb-pill sfb-pill-typo${isActive ? ' active' : ''}" data-typo="${esc(t)}"
      style="${isActive ? `background:${color};color:${fg};border-color:${color}` : `border:1.5px solid ${color}40`}">${esc(t)}</button>`;
  }).join('');

  // Verbe actif : masquer toute la barre (recherche + pills dans le titre grid suffisent)
  if (state.categoryFilter) {
    bar.style.display = 'none';
    return;
  }
  bar.style.display = '';

  // Chip pour le filtre typo actif (sélectionné depuis l'overlay)
  const typoChip = state.typoFilter
    ? `<button class="idx-active-chip" id="idxClearTypoBtn">${esc(state.typoFilter)} ×</button>`
    : '';

  bar.innerHTML = `
    <span class="sfb-label sfb-label-clickable" id="sfbObjetsLabel" data-accordion-trigger="1" role="button" tabindex="0" style="cursor:pointer;">Objets</span>
    <button class="idx-trigger-btn" id="idxTriggerBtn">
      <em class="idx-trigger-hint">Typologies</em>
    </button>
    ${typoChip}
    <div class="idx-inline-wrap">
      <input type="text" class="idx-inline-input" id="idxInlineInput" placeholder="Rechercher" autocomplete="off" spellcheck="false">
      <div class="idx-inline-drop" id="idxInlineDrop" style="display:none"></div>
    </div>
  `;

  document.getElementById('idxTriggerBtn')?.addEventListener('click', openIndexOverlay);

  // ── Accordion "Objets" (mobile) ─────────────────────────────────────────
  //   État initial : collapsed sur mobile (on ne montre que le label)
  //   Au 1er clic : expand (révèle le bouton Typologies + input de recherche)
  //   Au 2e clic : si déjà ouvert → ouvre l'overlay complet des typologies
  const objetsLabel = document.getElementById('sfbObjetsLabel');
  if (objetsLabel) {
    const isMobile = window.matchMedia && window.matchMedia('(max-width: 520px)').matches;
    if (isMobile && !bar.dataset.userOpened) bar.classList.add('collapsed');
    objetsLabel.addEventListener('click', (e) => {
      e.stopPropagation();
      const isMob = window.matchMedia && window.matchMedia('(max-width: 520px)').matches;
      if (!isMob) { openIndexOverlay(); return; }
      // Mobile : si fermé → ouvrir l'accordion ; si ouvert → ouvrir l'overlay
      if (bar.classList.contains('collapsed')) {
        bar.classList.remove('collapsed');
        bar.dataset.userOpened = '1';
      } else {
        openIndexOverlay();
      }
    });
    objetsLabel.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); objetsLabel.click(); }
    });
  }
  // Effacer le filtre typo actif
  document.getElementById('idxClearTypoBtn')?.addEventListener('click', () => {
    state.typoFilter = '';
    buildTypologyFilterBar();
    buildIndexTrigger();
    render();
  });

  // ── Recherche inline avec autocomplete ──
  const inp = document.getElementById('idxInlineInput');
  const drop = document.getElementById('idxInlineDrop');
  if (inp && drop) {
    // Construit et affiche les suggestions (toutes si q vide, filtrées sinon)
    const showSuggestions = () => {
      const q = inp.value.toLowerCase().trim();
      // Toutes les typologies triées alphabétiquement, filtrées si requête
      const all = getAllTypologies()
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      const matches = q
        ? all.filter(m => m.name.toLowerCase().includes(q))
        : all;
      const footerHTML = `<div class="search-index-footer">
        <button class="search-index-link idx-dd-footer-btn">+ Parcourir les typologies</button>
      </div>`;
      if (!matches.length) {
        drop.innerHTML = '<div class="idx-dd-empty">Aucune typologie</div>' + footerHTML;
        drop.style.display = 'block';
        drop.querySelector('.idx-dd-footer-btn')?.addEventListener('mousedown', e => {
          e.preventDefault(); drop.style.display = 'none'; openIndexOverlay();
        });
        return;
      }
      drop.innerHTML = matches.slice(0, 14).map(m => {
        const verbe = getVerbes().find(v => v.name === m.verbeName);
        const darkColor = _verbeActiveColor(verbe);
        return `<button class="idx-dd-item" data-typo="${esc(m.name)}" style="--dd-dark:${darkColor}">
          <span class="idx-dd-name"><span class="idx-dd-dot" style="background:${darkColor}"></span>${esc(m.name)}</span>
          <em class="idx-dd-verbe">${esc(m.verbeName)}</em>
        </button>`;
      }).join('') + footerHTML;
      drop.style.display = 'block';
      drop.querySelectorAll('.idx-dd-item').forEach(btn => {
        btn.addEventListener('mousedown', e => {
          e.preventDefault();
          const t = btn.dataset.typo;
          state.typoFilter = t;
          state.categoryFilter = '';
          state.attrFilters.subcat = [];
          inp.value = '';
          drop.style.display = 'none';
          buildTypologyFilterBar();
          buildCategoryFilterBar();
          buildIndexTrigger();
          render();
        });
      });
      drop.querySelector('.idx-dd-footer-btn')?.addEventListener('mousedown', e => {
        e.preventDefault(); drop.style.display = 'none'; openIndexOverlay();
      });
    };

    inp.addEventListener('focus', showSuggestions);
    inp.addEventListener('input', showSuggestions);
    inp.addEventListener('blur', () => setTimeout(() => { drop.style.display = 'none'; }, 160));
    inp.addEventListener('keydown', e => {
      if (e.key === 'Escape') { inp.value = ''; drop.style.display = 'none'; inp.blur(); }
    });
  }

  // Pills inline — toggle sélection
  bar.querySelectorAll('.sfb-pill-typo').forEach(pill => {
    const t = pill.dataset.typo;
    const vParent = getVerbes().find(v => getTypologies(v).includes(t));
    const col = vParent ? (vParent.bgColor || vParent.color || NOIR) : NOIR;
    const fg  = vParent?.textColor || '#fff';
    pill.addEventListener('mouseenter', () => {
      if (!pill.classList.contains('active')) {
        pill.style.background = col + '22';
        pill.style.color = col;
        pill.style.borderColor = col + '55';
      }
    });
    pill.addEventListener('mouseleave', () => {
      if (!pill.classList.contains('active')) {
        pill.style.background = '';
        pill.style.color = '';
        pill.style.borderColor = col + '40';
      }
    });
    pill.addEventListener('click', () => {
      const idx = state.attrFilters.subcat.indexOf(t);
      if (idx >= 0) state.attrFilters.subcat.splice(idx, 1);
      else state.attrFilters.subcat.push(t);
      buildIndexTrigger(); render();
    });
  });
}

// ── Index Overlay ─────────────────────────────────────────────────────────────
// L'Index typologies a été déplacé dans le déroulé "Objets" de l'Inventaire.
// openIndexOverlay() redirige donc vers l'ouverture du déroulé Objets ; tous
// les anciens triggers (header search, etc.) continuent de fonctionner sans modif.
function openIndexOverlay() {
  const pillarObjet = document.getElementById('invPillarObjet');
  const ddObjet     = document.getElementById('invDropdownObjet');
  if (!pillarObjet || !ddObjet) {
    // Fallback : si le déroulé n'est pas dans la page, on ne peut rien faire.
    return;
  }
  // S'assurer qu'on est en vue Inventaire pour que le bandeau soit visible
  if (state.view !== 'grid' && typeof setView === 'function') setView('grid');
  // Ouvre le déroulé Objets et donne le focus à l'input recherche
  document.getElementById('invDropdownIntention').hidden = true;
  document.getElementById('invPillarIntention')?.setAttribute('aria-expanded', 'false');
  ddObjet.hidden = false;
  pillarObjet.setAttribute('aria-expanded', 'true');
  document.body.classList.add('inv-dropdown-open');
  const inp = document.getElementById('idxSearchInput');
  if (inp) {
    inp.value = '';
    // Idempotent : on évite de doubler le listener à chaque ouverture
    if (!inp._idxBound) {
      inp.addEventListener('input', _buildIndexGroups);
      inp._idxBound = true;
    }
    setTimeout(() => inp.focus(), 60);
  }
  _buildIndexGroups();
}

function closeIndexOverlay() {
  // Ferme le déroulé Objets de l'Inventaire (et l'éventuel ancien overlay vide).
  const ddObjet = document.getElementById('invDropdownObjet');
  if (ddObjet) ddObjet.hidden = true;
  document.getElementById('invPillarObjet')?.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('inv-dropdown-open');
  const overlay = document.getElementById('indexOverlay');
  if (overlay) { overlay.classList.remove('idx-overlay-open'); overlay.style.display = 'none'; }
}

function _buildIndexGroups() {
  const q = (document.getElementById('idxSearchInput')?.value || '').toLowerCase().trim();
  const groups = document.getElementById('idxGroups');
  if (!groups) return;
  const selected = state.attrFilters.subcat;

  // Collecter toutes les typologies avec leurs métadonnées verbe
  let allTypos = [];
  getVerbes().forEach(verbe => {
    // Couleur foncée du duotone (textColor des Paramètres) pour les pastilles
    const color = _verbeActiveColor(verbe);
    getTypologies(verbe).forEach(t => {
      if (!q || t.toLowerCase().includes(q) || verbe.name.toLowerCase().includes(q)
             || _smartSearchExpand(q).some(term => t.toLowerCase().includes(term))) {
        allTypos.push({ t, color, verbeName: verbe.name });
      }
    });
  });

  if (!allTypos.length) {
    groups.innerHTML = '<p class="idx-empty">Aucune typologie trouvée.</p>';
    return;
  }

  // Trier alphabétiquement et grouper par première lettre
  allTypos.sort((a, b) => a.t.localeCompare(b.t, 'fr'));
  const byLetter = {};
  allTypos.forEach(item => {
    const letter = item.t[0].toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    if (!byLetter[letter]) byLetter[letter] = [];
    byLetter[letter].push(item);
  });

  let html = '<div class="idx-alpha-grid">';
  Object.entries(byLetter).sort(([a],[b]) => a.localeCompare(b,'fr')).forEach(([letter, items]) => {
    html += `<div class="idx-alpha-section">
      <div class="idx-alpha-letter">${letter}</div>
      <div class="idx-alpha-pills">
        ${items.map(({ t, color, verbeName }) => {
          const isActive = selected.includes(t);
          // textColor pour la fg : blanc si couleur sombre, texte sinon
          const fg = '#fff';
          return `<button class="idx-alpha-pill${isActive ? ' active' : ''}" data-typo="${esc(t)}"
            title="${esc(verbeName)}"
            style="--pill-col:${color};--pill-fg:${fg}">${esc(t)}</button>`;
        }).join('')}
      </div>
    </div>`;
  });
  html += '</div>';
  groups.innerHTML = html;

  groups.querySelectorAll('.idx-alpha-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.typo;
      const idx = state.attrFilters.subcat.indexOf(t);
      if (idx >= 0) state.attrFilters.subcat.splice(idx, 1);
      else state.attrFilters.subcat.push(t);
      buildIndexTrigger();
      render();
      closeIndexOverlay();
    });
  });
}

// ══ MENU ÉVENTAIL — panneaux au survol ═══════════════════════════════════════
// Inventaire → aperçu de l'index des typologies (A→Z), clic = filtre l'Inventaire
// sur cette typologie. Triptyque → sous-étiquettes Collisions / Assemblage / Oracle.
// L'ouverture est purement CSS (:hover / :focus-within) ; le JS remplit et câble.
// ── Éventails par lettre (proposition B validée) ────────────────────────────
// Affichage commun des catégories : une petite pile d'étiquettes papier par
// lettre, comme le menu éventail haut-gauche. Utilisé par le survol
// « Inventaire » (haut-gauche) ET le menu « Toutes catégories » de l'Inventaire.
const _LFAN_POSE = [[-2.5, 0], [-0.8, 7], [1.4, 3], [-1.6, 5], [1, 1], [-2, 4], [0.8, 2]];
function _letterFansHTML(names, activeName, itemClass) {
  const uniq = [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  if (!uniq.length) return '<p class="lfan-empty">index vide</p>';
  const byLetter = {};
  uniq.forEach(t => {
    const l = t[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    (byLetter[l] = byLetter[l] || []).push(t);
  });
  return '<div class="lfan-grid">' + Object.entries(byLetter).map(([l, ts]) =>
    `<div class="lfan"><span class="lfan-letter">${esc(l)}</span><div class="lfan-stack">${
      ts.map((t, i) => {
        const [rot, dx] = _LFAN_POSE[i % _LFAN_POSE.length];
        return `<button type="button" class="lfan-tag ${itemClass}${t === activeName ? ' active' : ''}" data-typo="${esc(t)}"
          style="--lf-rot:${rot}deg; --lf-dx:${dx}px; z-index:${ts.length - i}">${esc(t)}</button>`;
      }).join('')
    }</div></div>`).join('') + '</div>';
}

function _buildFanIndex() {
  const box = document.getElementById('fanIndexFlyout');
  if (!box) return;
  const all = [];
  getVerbes().forEach(verbe => getTypologies(verbe).forEach(t => all.push(t)));
  box.innerHTML = `<div class="fan-idx-panel">${_letterFansHTML(all, state.typoFilter, 'fan-idx-typo')}</div>`;
}

function _setupFanFlyouts() {
  const invItem = document.querySelector('.fan-item-inv');
  invItem?.addEventListener('mouseenter', _buildFanIndex);
  // Uniquement quand le focus arrive sur l'étiquette elle-même : reconstruire le
  // panneau pendant un clic sur une typologie (qui prend le focus) détruisait
  // l'élément cliqué avant le « click » → le filtre ne s'appliquait jamais.
  invItem?.addEventListener('focusin', e => { if (e.target.id === 'viewInventaire') _buildFanIndex(); });
  document.getElementById('fanIndexFlyout')?.addEventListener('click', e => {
    const a = e.target.closest('.fan-idx-typo');
    if (!a) return;
    const t = a.dataset.typo;
    const already = state.typoFilter === t;
    // Repart de l'Inventaire « propre » (même reset que le clic sur l'étiquette)
    document.getElementById('viewInventaire')?.click();
    // Même filtre que le bouton « Toutes catégories » de la barre Inventaire
    // (son libellé affiche alors la catégorie + bouton ← Retour).
    if (!already) {
      state.typoFilter = t;
      render();
    }
    _buildFanIndex();
    document.activeElement?.blur?.();
  });
  document.querySelectorAll('.fan-subtag').forEach(sub => {
    sub.addEventListener('click', () => {
      document.getElementById('viewAtelier')?.click();
      document.querySelector(`.trios-fan-tag[data-tab="${sub.dataset.triosTab}"]`)?.click();
      sub.blur();
    });
  });
  // Après un clic dans un panneau : on le referme jusqu'à ce que la souris quitte l'étiquette
  document.querySelectorAll('.fan-item').forEach(item => {
    item.querySelector('.fan-flyout')?.addEventListener('click', e => {
      if (e.target.closest('[role="button"], button')) item.classList.add('fan-suppress');
    });
    item.addEventListener('mouseleave', () => item.classList.remove('fan-suppress'));
  });
  // Entrée au clavier sur les liens-boutons des panneaux
  document.querySelectorAll('.fan-flyout').forEach(f => f.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('[role="button"]')) { e.preventDefault(); e.target.click(); }
  }));
}

// ══ MODE GRAVITÉ — canvas D3 orbital ═════════════════════════════════════════
let _gravSim = null;

function exitGravityMode() {
  if (_gravSim) { _gravSim.stop(); _gravSim = null; }
  const pane = document.getElementById('gravityPane');
  const grid = document.getElementById('gridView');
  const footer = document.getElementById('gridExportFooter');
  if (pane) { pane.classList.remove('gravity-active'); pane.innerHTML = ''; }
  if (grid) grid.classList.remove('gravity-hidden');
  if (footer) footer.classList.remove('gravity-hidden');
}

function renderGravity(items) {
  if (!window.d3) { exitGravityMode(); renderGrid(items); return; }
  if (_gravSim) { _gravSim.stop(); _gravSim = null; }

  const pane = document.getElementById('gravityPane');
  const grid = document.getElementById('gridView');
  const footer = document.getElementById('gridExportFooter');
  if (!pane) return;

  grid.classList.add('gravity-hidden');
  if (footer) footer.classList.add('gravity-hidden');
  pane.innerHTML = '';
  // Déclencher le reflow pour l'animation
  pane.classList.remove('gravity-active');
  requestAnimationFrame(() => pane.classList.add('gravity-active'));

  const W = pane.clientWidth  || 900;
  const H = pane.clientHeight || 640;
  const cx = W / 2, cy = H / 2;
  const R = 38;
  const orbitR = Math.min(W, H) * 0.30;

  const verbe = getVerbes().find(v => v.name === state.categoryFilter);
  const bgColor = verbe ? (verbe.bgColor || verbe.color || NOIR) : NOIR;

  const svg = d3.select(pane).append('svg')
    .attr('viewBox', `0 0 ${W} ${H}`)
    .attr('preserveAspectRatio', 'xMidYMid meet')
    .style('width', '100%').style('height', '100%');

  // Defs : clipPaths photo
  const defs = svg.append('defs');
  items.forEach(item => {
    defs.append('clipPath').attr('id', `grav-clip-${item.id}`)
      .append('circle').attr('r', R);
  });

  // Aura centrale
  svg.append('circle').attr('cx', cx).attr('cy', cy).attr('r', 80)
    .attr('fill', bgColor).attr('fill-opacity', 0.07);

  // Label verbe central — Spectral italic
  svg.append('text')
    .attr('class', 'grav-verb-label')
    .attr('x', cx).attr('y', cy)
    .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
    .attr('fill', bgColor)
    .text(state.categoryFilter);

  // Sous-label : nombre d'objets
  svg.append('text')
    .attr('class', 'grav-verb-count')
    .attr('x', cx).attr('y', cy + 34)
    .attr('text-anchor', 'middle')
    .attr('fill', bgColor)
    .text(`${items.length} objet${items.length !== 1 ? 's' : ''}`);

  // Nodes data
  const nodes = items.map(item => ({
    id: item.id, name: item.name,
    photo: item.photos?.[0] ? photoUrl(item.photos[0]) : null,
    x: cx + (Math.random() - 0.5) * 160,
    y: cy + (Math.random() - 0.5) * 160,
  }));

  // Fils du centre
  const linksG = svg.append('g');
  const lineEls = linksG.selectAll('line').data(nodes).join('line')
    .attr('stroke', bgColor).attr('stroke-opacity', 0.10)
    .attr('stroke-width', 1).attr('stroke-dasharray', '2 6');

  // Groupes de nœuds
  const nodesG = svg.append('g');
  const nodeEls = nodesG.selectAll('g.grav-node').data(nodes).join('g')
    .attr('class', 'grav-node').style('cursor', 'pointer');

  nodeEls.each(function(d) {
    const g = d3.select(this);
    g.append('circle').attr('r', R)
      .attr('fill', 'var(--bg)').attr('stroke', bgColor)
      .attr('stroke-width', 2).attr('stroke-opacity', 0.65);
    if (d.photo) {
      g.append('image')
        .attr('href', d.photo).attr('x', -R).attr('y', -R)
        .attr('width', R * 2).attr('height', R * 2)
        .attr('clip-path', `url(#grav-clip-${d.id})`)
        .attr('preserveAspectRatio', 'xMidYMid slice');
    }
    g.append('circle').attr('r', R).attr('fill', 'none')
      .attr('stroke', bgColor).attr('stroke-width', 1.5).attr('stroke-opacity', 0.4);
    g.append('text').attr('class', 'grav-node-label')
      .attr('y', R + 14).attr('text-anchor', 'middle')
      .text(d.name.length > 18 ? d.name.slice(0, 16) + '…' : d.name);
  });

  // Drag + click
  const drag = d3.drag()
    .on('start', (ev, d) => { if (!ev.active) _gravSim.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y; })
    .on('drag',  (ev, d) => { d.fx = ev.x; d.fy = ev.y; })
    .on('end',   (ev, d) => { if (!ev.active) _gravSim.alphaTarget(0); d.fx = null; d.fy = null; });
  nodeEls.call(drag).on('click', (ev, d) => { ev.stopPropagation(); openDetail(d.id); });

  // Simulation orbitale
  _gravSim = d3.forceSimulation(nodes)
    .force('radial',  d3.forceRadial(orbitR, cx, cy).strength(0.55))
    .force('collide', d3.forceCollide(R + 16).strength(0.9))
    .force('charge',  d3.forceManyBody().strength(-50))
    .alphaDecay(0.016)
    .velocityDecay(0.38)
    .on('tick', () => {
      const pad = R + 6;
      nodes.forEach(n => {
        n.x = Math.max(pad, Math.min(W - pad, n.x));
        n.y = Math.max(pad, Math.min(H - pad, n.y));
      });
      lineEls.attr('x1', cx).attr('y1', cy).attr('x2', d => d.x).attr('y2', d => d.y);
      nodeEls.attr('transform', d => `translate(${d.x},${d.y})`);
    });
}

function buildMultiFilter(wrapId, key, label, options) {
  const wrap = document.getElementById(wrapId); if (!wrap) return;
  const selected = state.attrFilters[key] || [];
  const count = selected.length;
  const btnLabel = count > 0 ? `${label} <span class="mf-count">${count}</span>` : label;
  const isOpen = _openMfId === wrapId;
  const hasSearch = key === 'matieres' || key === 'origine';
  const searchTerm = hasSearch ? (_mfSearchTerms[key] || '').toLowerCase() : '';

  // Build panel items
  let panelItems = '';
  if (isOpen) {
    if (options.length === 0) {
      panelItems = '<div class="mf-empty">Aucune option</div>';
    } else if (key === 'matieres' && !searchTerm) {
      // Family-grouped display
      const families = ATTRIBUTES_DEF.matieres.families || [];
      families.forEach((fam, fi) => {
        if (fi > 0) panelItems += '<div class="mf-family-sep"></div>';
        fam.items.forEach(opt => {
          panelItems += `<label class="mf-item">
            <input type="checkbox" value="${esc(opt)}" data-key="${key}" ${selected.includes(opt)?'checked':''}>
            <span>${esc(opt)}</span>
          </label>`;
        });
      });
    } else {
      // Flat list (optionally filtered by search)
      const filtered = searchTerm ? options.filter(o => o.toLowerCase().includes(searchTerm)) : options;
      if (filtered.length === 0) {
        panelItems = '<div class="mf-empty">Aucun résultat</div>';
      } else {
        panelItems = filtered.map(opt => `
          <label class="mf-item">
            <input type="checkbox" value="${esc(opt)}" data-key="${key}" ${selected.includes(opt)?'checked':''}>
            <span>${esc(opt)}</span>
          </label>`).join('');
      }
    }
  }

  wrap.innerHTML = `
    <button class="mf-btn${count>0?' mf-active':''}${isOpen?' mf-open':''}" data-wrap="${wrapId}">
      ${btnLabel} <span class="mf-arrow">${isOpen?'▾':'›'}</span>
    </button>
    ${isOpen ? `<div class="mf-panel" data-wrap="${wrapId}">
      ${hasSearch ? `<div class="mf-search-wrap"><input type="search" class="mf-search" placeholder="Rechercher…" value="${esc(searchTerm)}"></div>` : ''}
      <div class="mf-items-list">${panelItems}</div>
      ${count>0?`<button class="mf-clear" data-key="${key}">Tout effacer</button>`:''}
    </div>` : ''}
  `;

  // Toggle open/close
  wrap.querySelector('.mf-btn').addEventListener('click', e => {
    e.stopPropagation();
    _openMfId = isOpen ? null : wrapId;
    if (!isOpen) delete _mfSearchTerms[key]; // reset search on open
    buildAttrFilterBar();
  });

  if (isOpen) {
    // Search input
    if (hasSearch) {
      const searchInput = wrap.querySelector('.mf-search');
      if (searchInput) {
        searchInput.addEventListener('click', e => e.stopPropagation());
        searchInput.addEventListener('input', e => {
          _mfSearchTerms[key] = e.target.value;
          buildMultiFilter(wrapId, key, label, options);
        });
        // Focus search input
        setTimeout(() => searchInput.focus(), 0);
      }
    }
    // Checkbox changes
    wrap.querySelectorAll('input[type=checkbox]').forEach(cb => {
      cb.addEventListener('change', () => {
        const k = cb.dataset.key;
        if (cb.checked) { if (!state.attrFilters[k].includes(cb.value)) state.attrFilters[k].push(cb.value); }
        else { state.attrFilters[k] = state.attrFilters[k].filter(v=>v!==cb.value); }
        buildMultiFilter(wrapId, key, label, options);
        render();
      });
    });
    // Clear button
    const clearBtn = wrap.querySelector('.mf-clear');
    if (clearBtn) clearBtn.addEventListener('click', e => {
      e.stopPropagation();
      state.attrFilters[clearBtn.dataset.key] = [];
      buildAttrFilterBar(); render();
    });
  }
}

// Close open dropdown when clicking outside
document.addEventListener('click', e => {
  if (_openMfId && !document.getElementById(_openMfId)?.contains(e.target)) {
    _openMfId = null;
    buildAttrFilterBar();
  }
});

// ── View switching ─────────────────────────────────────────────────────────────
const VIEW_LABELS = {
  grid: 'Catalogue', archives: 'Archives', derive: 'Journal',
  trios: 'Composition',  diorama: 'Diorama',
  calendar: 'Calendrier', catalogue: 'Catalogue', stats: 'Stats'
};

// Met à jour l'indicateur de page dans le coin droit du header (mobile).
// Appelée à chaque setView et au boot.
function updatePageIndicator() {
  const el = document.getElementById('currentPageIndicator');
  if (!el) return;
  el.textContent = VIEW_LABELS[state.view] || '';
}

function setView(v, _silent = false) {
  if (v === 'timeline')       v = 'calendar';   // frise fusionnée
  if (v === 'gallery')        { v = 'derive'; state.deriveMode = 'nuee'; }
  if (v === 'constellation')  { v = 'derive'; state.deriveMode = 'reseau'; }
  state.view = v;
  // Reflet de l'état de vue dans le DOM — utilisé par CSS (ex: bouton flottant Inventaire only)
  document.body.dataset.view = v;

  // V26 — Archives partage le conteneur gridWrapper avec la pluie du Catalogue :
  // le filtre `state.view === 'archives'` dans getFiltered() ne garde que les
  // itemStatus === 'Vendu'. On déduplique les ids pour que gridWrapper ne soit
  // pas caché par une boucle qui le viserait deux fois.
  const views = {
    grid: 'gridWrapper', derive: 'deriveView',
    trios: 'triosView',  diorama: 'dioramaView',
    calendar: 'calendarView', catalogue: 'catalogueView', stats: 'statsView',
    archives: 'gridWrapper'
  };
  const visibleId = views[v];
  new Set(Object.values(views)).forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = id === visibleId ? '' : 'none';
  });

  // .fan-tag inclus : sinon chaque étiquette visitée restait noire (une seule active à la fois).
  document.querySelectorAll('.view-tab, .nav-link, .fan-tag').forEach(btn => {
    btn.classList.remove('active');
    btn.removeAttribute('aria-current');
  });
  // Une vue peut avoir plusieurs boutons miroirs (header desktop + footer mobile).
  // Tous reçoivent .active simultanément.
  const tabs = {
    grid:      ['viewInventaire'],      // Catalogue (vivant)
    archives:  ['viewArchives'],        // V20 — Archives (vendus)
    derive:    ['viewDerive'],
    trios:     ['viewAtelier'],
    diorama:   ['viewDiorama'],
    calendar:  ['viewCalendar', 'mfnViewCalendar'],
    catalogue: ['viewCatalogue', 'mfnViewCatalogue'],
    stats:     ['viewStats', 'mfnViewStats']
  };
  (tabs[v] || []).forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.classList.add('active'); el.setAttribute('aria-current', 'page'); }
  });

  // Si on entre dans Diorama → reset les suggestions pour qu'elles soient
  // re-shufflées au prochain renderDiorama (sinon elles persistent entre visites).
  if (v === 'diorama') {
    const sug = document.getElementById('dioSuggestions');
    if (sug) sug.innerHTML = '';
    const search = document.getElementById('dioSearch');
    if (search) search.value = '';
  }

  // Si on entre dans Dérive → réinitialiser tous les filtres Inventaire
  if (v === 'derive') {
    state.categoryFilter    = '';
    state.typoFilter        = '';
    state.attrFilters       = { subcat: [], matieres: [], origine: [], etat_traces: [], couleurs: [], motifs: [], usage: [], role: [] };
    state.statusFilter      = '';
    state.searchQuery       = '';
    state.activeKeywordFilters = new Set();
    state.detailList        = [];
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.value = '';
    document.body.classList.remove('verbe-active');
    document.body.style.removeProperty('--page-verbe-bg');
    document.body.style.removeProperty('--page-verbe-text');
    buildTypologyFilterBar();
    buildCategoryFilterBar();
    buildAttrFilterBar();
    renderSearchActiveTags();
    _applyDeriveMode(state.deriveMode, true);
  }

  // Breadcrumb — historique persistant cross-vues (jamais réinitialisé)
  if (!_silent && VIEW_LABELS[v]) {
    pushBreadcrumb(VIEW_LABELS[v], () => setView(v, true));
  }
  render();
  // Le padding-bottom du header dépend de data-view (Diorama plus serré).
  // On re-mesure après changement de vue pour synchroniser body padding-top
  // avec la nouvelle hauteur réelle du header. Sinon le contenu apparaît
  // décalé verticalement après switch entrant/sortant du Diorama.
  if (typeof updateHeaderHeightVar === 'function') {
    requestAnimationFrame(updateHeaderHeightVar);
  }
  // Coin droit du header (mobile) : nom de la page courante
  if (typeof updatePageIndicator === 'function') updatePageIndicator();
}

// ── La Dérive : sub-mode Nuée / Constellation ──────────────────────────────
function _applyDeriveMode(mode, skipRender = false) {
  state.deriveMode = mode;
  // Mise à jour de la description selon le sous-mode
  const descEl = document.getElementById('deriveDesc');
  if (descEl) descEl.textContent = pageDesc(mode === 'reseau' ? 'constellation' : 'nuee');
  // Toggle panes with fade
  const nuee   = document.getElementById('deriveNueePane');
  const reseau = document.getElementById('deriveReseauPane');
  if (nuee)   nuee.classList.toggle('derive-pane-hidden',   mode !== 'nuee');
  if (reseau) reseau.classList.toggle('derive-pane-hidden', mode !== 'reseau');
  // Shuffle + zoom slider Nuée: visibles uniquement en Nuée
  const shuffleBtn = document.getElementById('deriveShuffleBtn');
  if (shuffleBtn) shuffleBtn.classList.toggle('hidden', mode !== 'nuee');
  const zoomWrap = document.getElementById('nueeZoomWrap');
  if (zoomWrap) zoomWrap.style.display = mode === 'nuee' ? '' : 'none';
  // Zoom slider Constellation: visible uniquement en réseau
  const conZoomWrap = document.getElementById('conZoomWrap');
  if (conZoomWrap) conZoomWrap.style.display = mode === 'reseau' ? '' : 'none';
  // Active button
  document.querySelectorAll('.derive-seg-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.mode === mode));
  // Animate thumb
  _updateDeriveThumb();
  if (!skipRender) render();
}

function _updateDeriveThumb() {
  const seg    = document.getElementById('deriveSegmented');
  const thumb  = document.getElementById('deriveSegThumb');
  const active = seg?.querySelector('.derive-seg-btn.active');
  if (!seg || !thumb || !active) return;
  const segRect = seg.getBoundingClientRect();
  const btnRect = active.getBoundingClientRect();
  thumb.style.width     = btnRect.width + 'px';
  thumb.style.transform = `translateX(${btnRect.left - segRect.left - 3}px)`;
}

// ── Filters & sort ─────────────────────────────────────────────────────────────
// ── Score de pertinence pour le tri des résultats de recherche ──────────────
// Hiérarchie : Typologie exacte > Thésaurus→Typo > Matière > Nom > Verbe > reste
function _searchScore(c, q) {
  if (!q || q.length < 2) return 0;
  const qn = _normalize(q);

  const objTypos = [
    c.subcategory, c.subcategoryCustom,
    ...(Array.isArray(c.subcategories) ? c.subcategories : [])
  ].filter(Boolean);

  // 1 — Typologie : correspondance exacte normalisée → priorité maximale
  if (objTypos.some(t => _normalize(t) === qn)) return 100;
  // 1b — Début de mot : "assise" → "Assises"
  if (objTypos.some(t => _normalize(t).startsWith(qn) || qn.startsWith(_normalize(t)))) return 88;

  // 2 — Thésaurus → Typologie (ex: "tasse" → "Thé & Café")
  const mappedTypos = _thesaurusLookup(q);
  if (mappedTypos.length) {
    const expandedTypos = new Set(mappedTypos.map(_normalize));
    mappedTypos.forEach(typo => {
      const parent = PARENT_TYPOLOGIES[typo];
      if (parent) expandedTypos.add(_normalize(parent));
    });
    if ([...expandedTypos].some(m =>
      objTypos.some(t => _normalize(t) === m) || _normalize(c.category || '') === m
    )) return 80;
  }

  // 3 — Matière exacte (ex: "porcelaine", "laiton")
  const matieres = c.attributes?.matieres || [];
  if (matieres.some(m => _normalize(m) === qn)) return 72;
  if (matieres.some(m => _normalize(m).includes(qn))) return 60;

  // 4 — Nom de l'objet
  const nameN = _normalize(c.name || '');
  if (nameN === qn)               return 55;
  if (nameN.startsWith(qn))       return 48;
  if (nameN.includes(qn))         return 40;

  // 5 — Verbe/catégorie
  const catN = _normalize(c.category || '');
  if (catN === qn || catN.includes(qn)) return 32;

  // 6 — Autres champs (description, mots-clés, etc.)
  return 10;
}

function getFiltered() {
  const q = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();
  const activeKws = [...state.activeKeywordFilters];

  const filtered = state.collections.filter(c => {
    // Les notes et photos de Journal n'appartiennent pas au Catalogue
    if (c.type === 'note' || c.type === 'journal-photo') return false;
    // ── V22 — Catalogue = TOUT, Archives = vue dédiée aux vendus ──────────
    //   state.view === 'archives' : uniquement les pièces vendues
    //   state.view === 'grid'     : tous les objets (dispos, vendus, pas à vendre)
    //   Le tri par statut se fait via le filtre statusFilter.
    if (state.view === 'archives') {
      if (c.itemStatus !== 'Vendu') return false;
    }
    // ── Filtre primaire : Typologie sélectionnée dans la barre Typologies ──
    if (state.typoFilter) {
      const objTypos = [
        c.subcategory, c.subcategoryCustom,
        ...(Array.isArray(c.subcategories) ? c.subcategories : [])
      ].filter(Boolean);
      if (!objTypos.includes(state.typoFilter)) return false;
    }
    // ── Filtres classiques ──
    if (state.categoryFilter && c.category !== state.categoryFilter) return false;
    if (state.statusFilter   && c.itemStatus !== state.statusFilter)  return false;
    if (state.bookmarkFilter && !c.bookmarked) return false;
    if (state.activeExpoFilter && !(c.expositions||[]).includes(state.activeExpoFilter)) return false;
    if (activeKws.length && !activeKws.every(kw => (c.keywords||[]).includes(kw))) return false;
    const af = state.attrFilters;
    const subcatList = Array.isArray(c.subcategories) && c.subcategories.length
      ? c.subcategories
      : (c.subcategory && c.subcategory !== 'Autre' ? [c.subcategory] : (c.subcategoryCustom ? [c.subcategoryCustom] : []));
    if (af.subcat.length && !af.subcat.some(s => subcatList.includes(s))) return false;
    if (af.matieres.length && !af.matieres.some(v=>(c.attributes?.matieres||[]).includes(v))) return false;
    if (af.origine.length && !af.origine.some(v=>(c.attributes?.origine||[]).includes(v))) return false;
    if (af.etat_traces.length && !af.etat_traces.some(v=>(c.attributes?.etat_traces||[]).includes(v))) return false;
    if (af.couleurs.length && !af.couleurs.some(v=>(c.attributes?.couleurs||[]).includes(v))) return false;
    // Ambiance : stockée dans c.univers (top-level), pas dans c.attributes.
    if ((af.univers||[]).length && !af.univers.some(v=>(c.univers||[]).includes(v))) return false;
    // Usages : c.attributes.usage
    if ((af.usage||[]).length && !af.usage.some(v=>(c.attributes?.usage||[]).includes(v))) return false;
    if (!q) return true;

    // ── PASSE A : correspondance textuelle directe ──────────────────────────
    const textStr = [
      c.name, c.description, c.category, c.subcategory, c.subcategoryCustom,
      ...(Array.isArray(c.subcategories) ? c.subcategories : []),
      ...(c.keywords||[]), ...(c.univers||[]),
      ...(Object.values(c.attributes||{}).flat()), c.itemStatus
    ].filter(Boolean).join(' ').toLowerCase();
    if (textStr.includes(q)) return true;

    // ── PASSE B : thésaurus → expansion typologique ─────────────────────────
    const mappedTypos = _thesaurusLookup(q);
    if (mappedTypos.length) {
      const expandedTypos = new Set(mappedTypos.map(_normalize));
      mappedTypos.forEach(typo => {
        const parent = PARENT_TYPOLOGIES[typo];
        if (parent) expandedTypos.add(_normalize(parent));
      });
      const objTypos = [c.subcategory, c.subcategoryCustom,
        ...(Array.isArray(c.subcategories) ? c.subcategories : [])].filter(Boolean);
      if ([...expandedTypos].some(mapped =>
        objTypos.some(t => _normalize(t) === mapped) || _normalize(c.category||'') === mapped
      )) return true;
    }
    return false;
  });

  // ── Tri sémantique quand une requête est active ─────────────────────────
  // Remplace le tri utilisateur : la Typologie exacte remonte en premier
  if (q.length >= 2) {
    return filtered.sort((a, b) => _searchScore(b, q) - _searchScore(a, q));
  }
  return applySortTo(filtered);
}

function applySortTo(items) {
  return [...items].sort((a,b) => {
    switch(state.sortBy) {
      case 'chrono':      return (a.date||'').localeCompare(b.date||'');
      case 'chrono-desc': return (b.date||'').localeCompare(a.date||'');
      case 'alpha':       return a.name.localeCompare(b.name,'fr');
      case 'price-asc':   return (a.price||0)-(b.price||0);
      case 'price-desc':  return (b.price||0)-(a.price||0);
      case 'date-ajout-desc': return (b.createdAt||'').localeCompare(a.createdAt||'');
      case 'date-ajout-asc':  return (a.createdAt||'').localeCompare(b.createdAt||'');
      case 'date-achat-desc': return (b.private?.dateAchat||'').localeCompare(a.private?.dateAchat||'');
      case 'date-achat-asc':  return (a.private?.dateAchat||'').localeCompare(b.private?.dateAchat||'');
      case 'category': {
        const order = getCategoryOrder();
        const ia = order.indexOf(a.category||''), ib = order.indexOf(b.category||'');
        if (ia!==ib) return (ia===-1?99:ia)-(ib===-1?99:ib);
        return (b.createdAt||b.date||'').localeCompare(a.createdAt||a.date||'');
      }
      default: return 0;
    }
  });
}

// Extrait les N premières phrases d'un texte (split sur . ! ? … suivi
// d'un espace). Utilisé par cardHTML pour l'aperçu de description au hover.
function _firstSentences(text, n = 2) {
  if (!text || typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/(?<=[.!?…])\s+/);
  return parts.slice(0, n).join(' ').trim();
}

// Convertit un hex en RGB pour composer des rgba() avec alpha dynamique
function _hexToRgb(hex) {
  if (!hex) return null;
  const h = hex.replace('#','');
  if (h.length < 6) return null;
  return {
    r: parseInt(h.slice(0,2),16),
    g: parseInt(h.slice(2,4),16),
    b: parseInt(h.slice(4,6),16)
  };
}
function _toRgbaStr(hex, alpha) {
  const c = _hexToRgb(hex);
  if (!c) return `rgba(${NOIR_RGB},${alpha})`;
  return `rgba(${c.r},${c.g},${c.b},${alpha})`;
}

function applyVerbePageTheme() {
  const root = document.documentElement;
  const radialLayer = document.querySelector('#bgLayers .bg-radial');

  if (state.view === 'grid' && state.categoryFilter) {
    const verbe = getVerbes().find(v => v.name === state.categoryFilter);
    if (verbe) {
      // Duotone : bgColor = couleur CLAIRE (fond), textColor = couleur FONCÉE (texte)
      const lightColor = verbe.bgColor   || '#E8E4DE';
      const darkColor  = verbe.textColor || _verbeActiveColor(verbe);

      // ── DÉGRADÉ LATÉRAL (gauche + droite — bandes colorées qui fondent vers le centre) ──
      // Light mode : bgColor (version claire pastel du duotone) — bandes douces sur fond crème.
      // Dark mode  : textColor (version foncée saturée) — visible et identitaire sur fond zinc-950.
      if (radialLayer) {
        const isDark = document.body.classList.contains('dark-mode');
        const edgeColor = isDark
          ? _toRgbaStr(darkColor, 1.0)
          : _toRgbaStr(lightColor, 1.0);
        radialLayer.style.background =
          `linear-gradient(to right, ${edgeColor} 0%, ${edgeColor} 8%, transparent 25%, transparent 75%, ${edgeColor} 92%, ${edgeColor} 100%)`;
      }

      // Variables typographiques (toujours utiles pour les textes teintés)
      root.style.setProperty('--page-verbe-main', lightColor);
      root.style.setProperty('--page-verbe-typo', darkColor);
      root.style.setProperty('--page-verbe-text', darkColor);
      root.style.setProperty('--page-verbe-bg',   lightColor + '2E');
      // Alias conservés pour rétrocompatibilité (autres règles CSS)
      root.style.setProperty('--page-verbe-strong', lightColor);
      root.style.setProperty('--page-verbe-mid',    lightColor);
      root.style.setProperty('--page-verbe-soft',   lightColor);
      root.style.setProperty('--page-verbe-soft-dk', lightColor);
      // Duotone normalisé par luminance (idem .card) — robuste quelle que soit
      // la config bgColor/textColor du verbe (clair-sur-foncé OU foncé-sur-clair).
      // Utilisé par les halos latéraux body.verbe-active::before.
      const _lumA = _luminance(lightColor);
      const _lumB = _luminance(darkColor);
      const verbeLightSrc = _lumA > _lumB ? lightColor : darkColor;
      const verbeDarkSrc  = _lumA > _lumB ? darkColor  : lightColor;
      root.style.setProperty('--page-verbe-light', verbeLightSrc);
      root.style.setProperty('--page-verbe-dark',  verbeDarkSrc);

      document.body.classList.add('verbe-active');
      return;
    }
  }
  // Désactivation : reset de la couche radiale + classe
  if (radialLayer) radialLayer.style.background = '';
  document.body.classList.remove('verbe-active');
  ['--page-verbe-bg','--page-verbe-text','--page-verbe-main',
   '--page-verbe-strong','--page-verbe-mid',
   '--page-verbe-soft','--page-verbe-soft-dk','--page-verbe-typo',
   '--page-verbe-light','--page-verbe-dark']
    .forEach(k => root.style.removeProperty(k));
}

// ── Applique le bon layout sur chaque .grid selon le nombre d'objets ──
// Peu d'objets (≤ nbCols) → CSS Grid (colonnes fiables)
// Beaucoup d'objets → CSS colonnes (effet masonry)
function _applyGridCols() {
  const slider = document.getElementById('cardSizeSlider');
  if (!slider) return;
  const min   = parseFloat(slider.min)   || 140;
  const max   = parseFloat(slider.max)   || 480;
  const ratio = (parseFloat(slider.value) - min) / (max - min);
  // Spec masonry stricte : breakpoints CSS (480/768/1024) — le slider n'agit
  // que sur la plage desktop+ (≥1025). Mobile-first : 1 / 2 / 3 / slider(2..5).
  const w = window.innerWidth;
  let cols;
  if      (w <= 480)  cols = 1;
  else if (w <= 768)  cols = 2;
  else if (w <= 1024) cols = 3;
  else                cols = Math.max(2, Math.round(5 - ratio * 3));
  document.documentElement.style.setProperty('--grid-cols', String(cols));
  document.querySelectorAll('#gridView .grid').forEach(g => {
    g.classList.remove('grid-css');
    g.style.gridTemplateColumns = '';
    g.style.columnCount         = '';
    g.style.webkitColumnCount   = '';
    g.style.columnFill          = '';
    g.style.height              = '';
    const itemCount = g.querySelectorAll(':scope > .card').length;
    // Cap local : si la grille contient MOINS d'items que de colonnes, on
    // réduit cols au nb d'items (évite des colonnes vides en bout).
    // EXCEPTION : quand on est dans un cluster .cat-group (tri par intention),
    // on garde la pleine valeur de cols → toutes les sous-grilles ont la
    // même taille de carte, cohérent avec la vue inventaire classique. Sans
    // cette exception, un cluster avec 2 cartes les afficherait sur 2 colonnes
    // = cartes énormes (« trop gros, trop zoomé »).
    const isInCatGroup = !!g.closest('.cat-group');
    const effective = isInCatGroup
      ? cols
      : Math.max(1, Math.min(cols, itemCount || cols));
    g.style.setProperty('--grid-cols', String(effective));
  });
}

function render() {
  _applyGridCols();
  _renderHeaderSelection();
  // Update category filter pills — typo sombre/saturée à l'actif (data-active set par buildCategoryFilterBar)
  document.querySelectorAll('#categoryFilterBar .sfb-pill').forEach(p => {
    const isActive = p.dataset.cat === state.categoryFilter;
    p.classList.toggle('active', isActive);
    if (isActive && p.classList.contains('sfb-pill-verbe')) {
      p.style.color = p.dataset.active || p.dataset.bg || '';
      p.style.fontWeight = '';
      p.style.background = '';
      p.style.borderColor = '';
    } else if (!isActive) {
      p.style.background = '';
      p.style.color = '';
      p.style.borderColor = '';
      p.style.borderBottomColor = '';
    }
  });
  document.querySelectorAll('#statusFilterBar .sfb-pill').forEach(p => {
    if (p.dataset.bookmark) p.classList.toggle('active', state.bookmarkFilter);
    else p.classList.toggle('active', p.dataset.status === state.statusFilter);
  });

  applyVerbePageTheme();

  // Mode plein écran HUD : actif uniquement dans Inventaire/Constellation.
  // Active la classe globale qui (1) détache #conCanvas en position:fixed 100vw/vh
  // (2) transforme header/footer/bandeau en HUD (pointer-events filtrés).
  const _isConFullscreen = (state.view === 'grid' && state.inventoryMode === 'constellation');
  document.body.classList.toggle('con-fullscreen', _isConFullscreen);

  const filtered = getFiltered();
  state.detailList = filtered;
  const countText = `${filtered.length} objet${filtered.length!==1?'s':''}`;
  document.getElementById('countLabel').textContent = countText;
  const mabCountEl = document.getElementById('mabCount');
  if (mabCountEl) mabCountEl.textContent = countText;
  // Cartouche Inventaire : description fixe (pas le compteur — il est déjà dans la toolbar)
  const invDesc = document.getElementById('inventaireDesc');
  if (invDesc && !invDesc.textContent) invDesc.textContent = PAGE_DESCRIPTIONS.inventaire;

  if (state.view==='grid' || state.view==='archives') {
    exitGravityMode();
    // V20 — Catalogue (grid) et Archives partagent le même rendu (pluie de PNG
    //       détourés). La partition par statut est déjà faite dans getFiltered().
    renderInventoryRain(filtered);
  } else if (state.view==='derive') {
    // Journal : masonry statique de photos + notes (plus de Nuée/Constellation)
    renderJournal(filtered);
  }
  else if (state.view==='diorama')     renderDiorama();
  else if (state.view==='trios')      renderTrios();
  else if (state.view==='calendar')   renderCalendar(filtered);
  else if (state.view==='catalogue')  renderCatalogue(filtered);
  else if (state.view==='stats')      renderStats();
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function esc(str) {
  return String(str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
// Returns perceived luminance 0–1 for a hex color string
function _luminance(hex) {
  const h = hex.replace('#','');
  if (h.length < 6) return 0.5;
  const r = parseInt(h.slice(0,2),16)/255;
  const g = parseInt(h.slice(2,4),16)/255;
  const b = parseInt(h.slice(4,6),16)/255;
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
// Darken a hex color by scaling RGB channels — utilisé pour obtenir la version
// saturée/sombre d'une couleur pastel (Intention active plus contrastée)
function _darken(hex, factor = 0.5) {
  if (!hex) return NOIR;
  const h = hex.replace('#','');
  if (h.length < 6) return hex;
  const r = Math.round(parseInt(h.slice(0,2),16) * factor);
  const g = Math.round(parseInt(h.slice(2,4),16) * factor);
  const b = Math.round(parseInt(h.slice(4,6),16) * factor);
  return '#' + [r,g,b].map(x => Math.max(0,Math.min(255,x)).toString(16).padStart(2,'0')).join('');
}
// Retourne la couleur "TEXTE" définie dans Paramètres (la plus foncée du duotone
// renseigné par l'utilisateur). Fallback : dérive une version sombre de bgColor.
function _verbeActiveColor(verbe) {
  if (!verbe) return NOIR;
  // Priorité absolue à textColor s'il est défini (c'est la couleur "TEXTE" des Paramètres)
  if (verbe.textColor) return verbe.textColor;
  const bg = verbe.bgColor || verbe.color;
  if (!bg) return NOIR;
  // Pas de textColor → dériver une version sombre/saturée de bgColor
  return _darken(bg, 0.48);
}
function formatDate(d) {
  if (!d) return '';
  const [y,m]=d.split('-');
  return m ? `${MONTHS[parseInt(m)-1]||m} ${y}` : y;
}
function formatRelativeDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  const now = new Date();
  const days = Math.floor((now - d) / 86400000);
  if (days === 0) return 'aujourd\'hui';
  if (days === 1) return 'hier';
  if (days < 7)  return `il y a ${days}j`;
  if (days < 30) return `il y a ${Math.floor(days/7)}sem`;
  return d.toLocaleDateString('fr-FR', {day:'numeric',month:'short',year:'numeric'});
}

// ═════════════════════════════════════════════════════════════════════════════
// INVENTAIRE — PLUIE (canvas flottant de PNG détourés, dérive sinusoïdale)
// Phase 2 de la refonte DA : collage aéré, 5 tailles discrètes, packing initial
// sans chevauchement, puis dérive libre ±15px. Clic → étiquette-miroir.
// Items sans cutout sont EXCLUS (incite à détourer).
// ═════════════════════════════════════════════════════════════════════════════

// Phase V6 — 6 tailles, marges nulles, zoom 70% par défaut, pas de superposition.
const RAIN_SIZES_BASE = [120, 180, 240, 320, 420, 540];
// Ordre : miniature / tres_petit / petit / moyen / grand / tres_grand
const RAIN_WEIGHTS    = [0.05, 0.12, 0.22, 0.30, 0.22, 0.09];
const RAIN_MARGIN  = 0;        // zéro marge : objets collés
const RAIN_DENSITY = 0.32;     // très serré
const RAIN_DRIFT_AMP = 10;     // dérive plus discrète (moins de risque de superposition)
const RAIN_DRIFT_FX  = 0.00025;
const RAIN_DRIFT_FY  = 0.00032;
const RAIN_ZOOM_MIN = 0.4;
const RAIN_ZOOM_MAX = 2.0;
const RAIN_ZOOM_DEFAULT = 0.7;

function _rainZoom() {
  const z = state.rainZoom;
  if (typeof z !== 'number' || isNaN(z)) return RAIN_ZOOM_DEFAULT;
  return Math.max(RAIN_ZOOM_MIN, Math.min(RAIN_ZOOM_MAX, z));
}
function _rainSizes() {
  const z = _rainZoom();
  return RAIN_SIZES_BASE.map(s => Math.round(s * z));
}
// Mappe taille catégorie → taille pixel dans la pluie
function _rainSizeForItem(item) {
  const SIZES = _rainSizes();
  switch (_sizeCategoryKey(item)) {
    case 'tres_grand': return SIZES[5];
    case 'grand':      return SIZES[4];
    case 'moyen':      return SIZES[3];
    case 'petit':      return SIZES[2];
    case 'tres_petit': return SIZES[1];
    case 'miniature':  return SIZES[0];
    default:           return SIZES[3]; // moyen
  }
}

// V9 — Parse les dimensions réelles d'un objet (champ attributes.tailleReelle)
// Ex: "H: 24cm / L: 12cm" → 24 ; "8 cm" → 8 ; "" → null
// On prend la dimension max (hauteur ou largeur) pour piloter la taille d'affichage.
function _realSizeInCm(item) {
  const tr = String(item?.attributes?.tailleReelle || '').trim();
  if (!tr) return null;
  const matches = tr.match(/(\d+(?:[,.]\d+)?)\s*cm/gi);
  if (!matches || !matches.length) return null;
  const nums = matches.map(m => parseFloat(m.replace(',', '.').replace(/\s*cm/i, '')));
  const max = Math.max(...nums.filter(n => !isNaN(n) && n > 0));
  return isFinite(max) && max > 0 ? max : null;
}

// V9 — Taille d'affichage réelle en px pour la grille pluie.
// Dérive des cm réels si dispo, sinon fallback sur la catégorie de taille.
// Mapping logarithmique : 1cm → 90px, 10cm → 240px, 100cm → 480px (au zoom 1).
// Multiplié par le zoom et un facteur global (×2 vs V8 pour taille généreuse).
// V29 — boost taille quand peu d'objets (vue intention filtrée) pour que la
// pluie respire au lieu de laisser des miniatures perdues en haut de page.
function _itemSizePx(item, zoom) {
  let SCALE = 2.0;
  const n = (state.detailList && state.detailList.length) || (state.collections || []).length;
  if (n > 0 && n <= 8)       SCALE = 3.0;
  else if (n > 0 && n <= 16) SCALE = 2.5;
  const cm = _realSizeInCm(item);
  let basePx;
  if (cm) {
    // 0.5cm → 60, 1cm → 90, 5cm → 180, 10cm → 240, 30cm → 330, 60cm → 400, 100cm → 480, 150cm → 525
    basePx = 90 + Math.log10(Math.max(0.5, cm)) * 150;
    basePx = Math.max(60, Math.min(560, basePx));
  } else {
    // Fallback catégorie
    const key = _sizeCategoryKey(item);
    const bykey = { miniature: 70, tres_petit: 110, petit: 160, moyen: 230, grand: 320, tres_grand: 440 };
    basePx = bykey[key] || 230;
  }
  return Math.round(basePx * zoom * SCALE);
}

let _rainDriftRAF = null;
let _rainPlacements = [];
let _rainCurrentLabel = null;
let _rainCurrentItemEl = null;
let _rainScrollHandler = null;

function _pickRainSize() {
  const SIZES = _rainSizes();
  const r = Math.random();
  let acc = 0;
  for (let i = 0; i < SIZES.length; i++) {
    acc += RAIN_WEIGHTS[i];
    if (r < acc) return SIZES[i];
  }
  return SIZES[SIZES.length - 1];
}

// V6 — packing strict SANS superposition : étend worldHeight si nécessaire.
// Retourne { placements, worldH } (le worldH peut avoir été augmenté).
function _rainPack(items, worldW, initialWorldH) {
  const MAX_TRIES = 250;
  const MAX_EXPANSIONS = 10;
  const DRIFT_PAD = RAIN_DRIFT_AMP + 2; // marge pour la dérive sinusoïdale

  const prepared = items.map(c => ({
    item: c,
    size: _rainSizeForItem(c),
    cutoutRef: c.cutout || _dioPhotoFor(c)
  })).sort((a, b) => b.size - a.size);

  const tryPlace = (sz, placements, worldH) => {
    for (let t = 0; t < MAX_TRIES; t++) {
      const x = RAIN_MARGIN + Math.random() * Math.max(1, worldW - sz - RAIN_MARGIN * 2);
      const y = RAIN_MARGIN + Math.random() * Math.max(1, worldH - sz - RAIN_MARGIN * 2);
      let collides = false;
      for (const p of placements) {
        // AABB strict avec padding dérive (empêche overlap après animation)
        if (
          x < p.x + p.size + DRIFT_PAD &&
          x + sz + DRIFT_PAD > p.x &&
          y < p.y + p.size + DRIFT_PAD &&
          y + sz + DRIFT_PAD > p.y
        ) { collides = true; break; }
      }
      if (!collides) return { x, y };
    }
    return null;
  };

  let worldH = initialWorldH;
  for (let exp = 0; exp < MAX_EXPANSIONS; exp++) {
    const placements = [];
    let allPlaced = true;
    for (const entry of prepared) {
      let sz = entry.size;
      let pos = tryPlace(sz, placements, worldH);
      // Réduction progressive avant d'étendre le monde
      while (!pos && sz > 80) {
        sz = Math.max(80, Math.round(sz * 0.92));
        pos = tryPlace(sz, placements, worldH);
      }
      if (pos) {
        placements.push({ ...entry, size: sz, x: pos.x, y: pos.y, phase: Math.random() * Math.PI * 2 });
      } else {
        allPlaced = false;
        break;
      }
    }
    if (allPlaced) return { placements, worldH };
    // Échec : étend le monde de 40% et recommence un passage complet
    worldH = Math.round(worldH * 1.4);
  }
  // Dernier recours (rare) : accepte un packing non-strict pour ne rien perdre
  return _rainPackLoose(prepared, worldW, worldH);
}

// Fallback ultime (non-strict) — ne se déclenche qu'après 10 expansions ratées.
function _rainPackLoose(prepared, worldW, worldH) {
  const placements = [];
  const MAX_TRIES = 120;
  for (const entry of prepared) {
    let sz = Math.max(80, Math.round(entry.size * 0.5));
    let bestPos = null;
    for (let t = 0; t < MAX_TRIES; t++) {
      const x = RAIN_MARGIN + Math.random() * Math.max(1, worldW - sz - RAIN_MARGIN * 2);
      const y = RAIN_MARGIN + Math.random() * Math.max(1, worldH - sz - RAIN_MARGIN * 2);
      let collides = false;
      for (const p of placements) {
        if (x < p.x + p.size && x + sz > p.x && y < p.y + p.size && y + sz > p.y) { collides = true; break; }
      }
      if (!collides) { bestPos = { x, y }; break; }
    }
    const pos = bestPos || {
      x: RAIN_MARGIN + Math.random() * Math.max(1, worldW - sz - RAIN_MARGIN * 2),
      y: RAIN_MARGIN + Math.random() * Math.max(1, worldH - sz - RAIN_MARGIN * 2)
    };
    placements.push({ ...entry, size: sz, x: pos.x, y: pos.y, phase: Math.random() * Math.PI * 2 });
  }
  return { placements, worldH };
}

function _startRainDrift() {
  if (_rainDriftRAF) cancelAnimationFrame(_rainDriftRAF);
  const t0 = performance.now();
  function tick(t) {
    const elapsed = t - t0;
    const nodes = document.querySelectorAll('.rain-item');
    _rainPlacements.forEach((p, i) => {
      const el = nodes[i];
      if (!el) return;
      const dx = Math.sin(elapsed * RAIN_DRIFT_FX + p.phase) * RAIN_DRIFT_AMP;
      const dy = Math.cos(elapsed * RAIN_DRIFT_FY + p.phase * 1.3) * RAIN_DRIFT_AMP;
      el.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    _rainDriftRAF = requestAnimationFrame(tick);
  }
  _rainDriftRAF = requestAnimationFrame(tick);
}

function _stopRainDrift() {
  if (_rainDriftRAF) { cancelAnimationFrame(_rainDriftRAF); _rainDriftRAF = null; }
}

function _closeRainLabel() {
  if (_rainCurrentLabel) { _rainCurrentLabel.remove(); _rainCurrentLabel = null; }
  if (_rainCurrentItemEl) { _rainCurrentItemEl.classList.remove('rain-item-active'); _rainCurrentItemEl = null; }
}

function _openRainLabel(itemEl, placement) {
  _closeRainLabel();
  const c = placement.item;
  const cutout = placement.cutoutRef;

  // V22 — Ordi + mobile : plus d'étape intermédiaire. Un clic sur un objet
  //       ouvre directement la fiche produit (openDetail). L'étiquette-miroir
  //       n'est plus utilisée au clic ; la carte survol reste disponible si
  //       jamais une version hover est réintroduite plus tard.
  if (typeof openDetail === 'function') {
    openDetail(c.id);
    return;
  }

  // V15 — Retour aux cartes avec halo flou coloré + grain papier (fini la
  // silhouette aplat dont les contours flous n'étaient pas beaux).
  const sizeCat = _sizeCategoryOf(c);
  const dotColor = sizeCat.textColor;
  const haloColor = sizeCat.bgColor;      // version claire du duotone (halo doux)

  const desc = _firstSentences(c.description || '', 3);
  const statusCls = (c.itemStatus || 'disponible').toLowerCase().replace(/[^a-z]/g, '');
  const sub = (c.subcategory && c.subcategory !== 'Autre' ? c.subcategory : c.subcategoryCustom) || '';
  const metaLine = [c.category, sub].filter(Boolean).join(' · ');

  const LABEL_W = 420;
  const LABEL_H = 560;
  const label = document.createElement('div');
  label.className = 'rain-label rain-label-card';
  label.style.setProperty('--rl-w', `${LABEL_W}px`);
  label.style.setProperty('--rl-h', `${LABEL_H}px`);
  label.style.setProperty('--rl-halo', haloColor);
  label.innerHTML = `
    <div class="rain-label-halo" aria-hidden="true"></div>
    <div class="rain-label-grain" aria-hidden="true"></div>
    <div class="rain-label-photo">
      ${cutout ? `<img src="${photoUrl(cutout)}" alt="" draggable="false">` : ''}
    </div>
    <div class="rain-label-body">
      <div class="rain-label-dots">
        <span class="rain-dot" style="background:${dotColor}" title="${esc(sizeCat.label)}"></span>
        <span class="rain-dot rain-dot-${statusCls}" title="${esc(c.itemStatus || '')}"></span>
      </div>
      ${metaLine ? `<div class="rain-label-meta">${esc(metaLine)}</div>` : ''}
      <div class="rain-label-name">${esc(c.name || 'Sans titre')}</div>
      ${desc ? `<p class="rain-label-desc">${esc(desc)}</p>` : ''}
      <button class="rain-label-more" type="button">Ouvrir la fiche</button>
    </div>
  `;
  // Positionnement : clamp pour garder l'étiquette dans la viewport (V15 : W et H distincts)
  const rect = itemEl.getBoundingClientRect();
  const winW = window.innerWidth;
  const winH = window.innerHeight;
  const GAP  = 12;
  const MARGIN = 10;
  let left = rect.right + GAP;
  let top  = rect.top;
  if (left + LABEL_W + MARGIN > winW) left = rect.left - LABEL_W - GAP;
  if (left < MARGIN) left = Math.max(MARGIN, (winW - LABEL_W) / 2);
  if (top + LABEL_H + MARGIN > winH) top = winH - LABEL_H - MARGIN;
  if (top < MARGIN) top = MARGIN;

  label.style.position = 'fixed';
  label.style.left = `${left}px`;
  label.style.top  = `${top}px`;

  document.body.appendChild(label);
  _rainCurrentLabel = label;
  _rainCurrentItemEl = itemEl;
  itemEl.classList.add('rain-item-active');

  label.querySelector('.rain-label-more')?.addEventListener('click', e => {
    e.stopPropagation();
    _closeRainLabel();
    if (typeof openDetail === 'function') openDetail(c.id);
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// INVENTAIRE V7 — GRILLE MASONRY (fini la pluie random)
// Vraie planche scientifique : colonnes régulières + échelle par catégorie.
// ═══════════════════════════════════════════════════════════════════════════
function renderInventoryRain(items) {
  const el = document.getElementById('gridView');
  if (!el) return;

  _stopRainDrift();
  _closeRainLabel();
  el.classList.remove('inv-constellation-mode', 'grid-css');
  el.classList.add('inv-rain-mode');

  // Lance l'alpha-check sur les PNG candidats
  items.forEach(c => {
    (c.photos || []).forEach(p => {
      if (p && p.toLowerCase().endsWith('.png') && !_dioAlphaCache.has(p)) {
        _dioCheckTransparent(p).then(() => render());
      }
    });
  });

  // V22 — Catalogue exhaustif : on affiche TOUS les objets qui ont une photo,
  //       pas seulement les détourés. Les non-détourés tombent en fallback sur
  //       c.photos[0] (rectangle « photo brute ») — moins poétique, mais rien
  //       n'est caché en silence : Charlotte doit voir chaque objet.
  const rainItems = items.filter(c => {
    if (!c || c.type === 'note' || c.type === 'journal-photo') return false;
    const anyPhoto = c.cutout || _dioPhotoFor(c) || (Array.isArray(c.photos) && c.photos[0]);
    if (!anyPhoto) return false;
    if (state.sizeFilter && _sizeCategoryKey(c) !== state.sizeFilter) return false;
    if (state.typoFilter) {
      const sub = c.subcategory || c.subcategoryCustom || '';
      if (sub !== state.typoFilter) return false;
    }
    return true;
  });

  // V9 : minimum 4 colonnes, parfois 5. Objets plus gros (×2 vs V8).
  const zoom = _rainZoom();
  const nCols = Math.max(4, Math.min(6, Math.round(3.5 / zoom)));

  // Labels pour les boutons éventail
  // V29 — bandeau unique « Chiner : par taille / par typologie / par intention ».
  const activeSizeLabel = state.sizeFilter
    ? (SIZE_CATEGORY_BY_KEY[state.sizeFilter]?.label || 'par taille')
    : 'par taille';
  const activeTypoLabel = state.typoFilter || 'par typologie';
  const activeIntLabel  = state.categoryFilter || 'par intention';
  // V30 — nouveau filtre couleur (state.attrFilters.couleurs — on l'utilise en
  // mode mono pour le bandeau : un clic remplace, un deuxième vide).
  const activeColor = (state.attrFilters.couleurs || [])[0] || '';
  const activeColorLabel = activeColor || 'par couleur';

  // Menu éventail Taille
  const sizeFanItems = SIZE_CATEGORIES.map((s, i) => {
    const rot = (i - 2) * 1.5; // léger éventail (-3° à +4.5°)
    return `<button type="button" class="rain-fan-item${state.sizeFilter === s.key ? ' active' : ''}"
       data-size="${s.key}" style="--fan-rot:${rot}deg; --fan-color:${s.textColor}; --fan-bg:${s.bgColor}">
       <span class="rain-fan-dot" style="background:${s.textColor}"></span>${esc(s.label)}
       <span class="rain-fan-range">${esc(s.range)}</span>
     </button>`;
  }).join('');

  // Menu éventail Catégorie
  const typos = (typeof getAllTypologies === 'function' ? getAllTypologies() : [])
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const typoFanItems = _letterFansHTML(typos.map(t => t.name), state.typoFilter, 'rain-fan-pick');

  // Bouton retour : visible dès qu'un filtre est actif
  const hasFilter = !!(state.sizeFilter || state.typoFilter);
  const backBtnHTML = hasFilter
    ? `<button type="button" class="rain-back-btn" id="rainBackBtn" title="Revenir à toute la pluie">← Retour</button>`
    : '';

  const currentSearch = (document.getElementById('searchInput')?.value || '').trim();

  // V23 — Compteur total : nb d'objets réellement rendus (tient compte des
  // filtres Catalogue/Archives, taille, typologie, etc.). Les notes et photos
  // Journal sont déjà exclues en amont.
  const countN = items.filter(c => c && c.type !== 'note' && c.type !== 'journal-photo').length;
  const countLabel = countN > 1 ? 'objets' : 'objet';

  // V29 — Menu éventail Intention : 7 verbes (ex-bandeau devenu dropdown).
  const verbes = typeof getVerbes === 'function' ? getVerbes() : [];
  const intFanItems = verbes.map(v => {
    const isActive = state.categoryFilter === v.name;
    return `<button type="button" class="rain-fan-item${isActive ? ' active' : ''}"
       data-intention="${esc(v.name)}" style="--fan-color:${v.textColor || 'currentColor'}">
       <span class="rain-fan-dot" style="background:${v.textColor || v.bgColor || 'currentColor'}"></span>${esc(v.name)}
     </button>`;
  }).join('');

  // V30 — Menu Couleurs : liste des couleurs du dictionnaire settings, chacune
  // avec sa pastille (si le dictionnaire la nomme). Mono-select pour le bandeau.
  const colorsDef = state.settings?.colors || [];
  const colorsList = colorsDef.map(c => (typeof c === 'string' ? { name: c } : c))
    .filter(c => c && c.name);
  const colorFanItems = colorsList.map(c => {
    const isActive = activeColor === c.name;
    const dot = c.hex || c.color || c.bgColor || 'currentColor';
    return `<button type="button" class="rain-fan-item${isActive ? ' active' : ''}"
       data-color="${esc(c.name)}">
       <span class="rain-fan-dot" style="background:${esc(dot)}"></span>${esc(c.name)}
     </button>`;
  }).join('');

  const barHTML = `
    <div class="rain-size-bar rain-size-bar--unified">
      <div class="rain-count" aria-label="Nombre d'objets affichés">
        ${countN} ${countLabel}
      </div>
      <span class="rain-chiner-label">Chiner :</span>
      ${backBtnHTML}
      <div class="rain-fan" data-kind="size">
        <button type="button" class="rain-fan-toggle${state.sizeFilter ? ' active' : ''}" id="rainFanSize">
          ${esc(activeSizeLabel)} ▾
        </button>
        <div class="rain-fan-menu" id="rainFanSizeMenu" hidden>
          <button type="button" class="rain-fan-item${!state.sizeFilter ? ' active' : ''}" data-size="">toutes les tailles</button>
          ${sizeFanItems}
        </div>
      </div>
      <div class="rain-fan" data-kind="typo">
        <button type="button" class="rain-fan-toggle${state.typoFilter ? ' active' : ''}" id="rainFanTypo">
          ${esc(activeTypoLabel)} ▾
        </button>
        <div class="rain-fan-menu rain-fan-menu-typo" id="rainFanTypoMenu" hidden>
          <button type="button" class="lfan-all rain-fan-pick${!state.typoFilter ? ' active' : ''}" data-typo="">toutes les typologies</button>
          ${typoFanItems}
        </div>
      </div>
      <div class="rain-fan" data-kind="intention">
        <button type="button" class="rain-fan-toggle${state.categoryFilter ? ' active' : ''}" id="rainFanInt">
          ${esc(activeIntLabel)} ▾
        </button>
        <div class="rain-fan-menu rain-fan-menu-int" id="rainFanIntMenu" hidden>
          <button type="button" class="rain-fan-item${!state.categoryFilter ? ' active' : ''}" data-intention="">toutes les intentions</button>
          ${intFanItems}
        </div>
      </div>
      <div class="rain-fan" data-kind="color">
        <button type="button" class="rain-fan-toggle${activeColor ? ' active' : ''}" id="rainFanColor">
          ${esc(activeColorLabel)} ▾
        </button>
        <div class="rain-fan-menu rain-fan-menu-color" id="rainFanColorMenu" hidden>
          <button type="button" class="rain-fan-item${!activeColor ? ' active' : ''}" data-color="">toutes les couleurs</button>
          ${colorFanItems}
        </div>
      </div>
      <input type="search" class="rain-search-input" id="rainSearchInput"
        placeholder="Chiner…" value="${esc(currentSearch)}" autocomplete="off">
    </div>`;

  // Message vide (plus de "pluie vide")
  if (!rainItems.length) {
    el.innerHTML = `
      ${barHTML}
      <div class="rain-empty">
        <p class="rain-empty-title">aucun objet ici pour le moment</p>
      </div>
      <div class="rain-zoom-widget">
        <button type="button" class="rain-zoom-btn" id="rainZoomOut">−</button>
        <span class="rain-zoom-value" id="rainZoomValue">${Math.round(zoom*100)}%</span>
        <button type="button" class="rain-zoom-btn" id="rainZoomIn">+</button>
      </div>
    `;
    _bindRainBar(items);
    return;
  }

  // Tri : conserve l'ordre de l'inventaire (par nom, ou date) pour stabilité
  const sorted = rainItems.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr'));

  // Mémorise les placements pour _openRainLabel (index → item + cutout)
  //   V22 : fallback sur photos[0] si pas de détourage disponible.
  _rainPlacements = sorted.map(c => ({
    item: c,
    cutoutRef: c.cutout || _dioPhotoFor(c) || (Array.isArray(c.photos) ? c.photos[0] : null),
    isCutout: !!(c.cutout || _dioPhotoFor(c))
  }));

  // V9 — taille dérivée des DIMENSIONS RÉELLES (c.attributes.tailleReelle, en cm)
  // avec mapping log pour que l'écart miniature↔grand reste lisible. Fallback
  // sur la catégorie taille si tailleReelle vide/non parsable.
  const itemsHTML = _rainPlacements.map((p, i) => {
    const px = _itemSizePx(p.item, zoom);
    const dur = 6 + (i % 5) * 1.3;
    const delay = -((i * 0.47) % dur);
    // V30 — Décalages réduits (±15 v / ±6 h au lieu de ±30 / ±12) : les images
    // ne se chevauchent plus avec les voisines. Le column-gap a été augmenté
    // à 24 px pour laisser respirer les cutouts aux silhouettes larges.
    const offY = Math.round(((i * 97) % 30) - 15);
    const offX = Math.round(((i * 53) % 12) - 6);
    const noCutClass = p.isCutout ? '' : ' rain-item--raw';
    return `
      <div class="rain-item${noCutClass}" data-i="${i}" data-id="${esc(p.item.id)}"
           role="button" tabindex="0" aria-label="${esc(p.item.name || 'Sans titre')}"
           style="--item-px:${px}px; --float-dur:${dur}s; --float-delay:${delay}s; --off-x:${offX}px; --off-y:${offY}px">
        <img src="${photoUrl(p.cutoutRef)}" alt="" draggable="false" loading="lazy">
      </div>`;
  }).join('');

  el.innerHTML = `
    ${barHTML}
    <div class="rain-world" id="rainWorld" style="--rain-cols:${nCols}">
      ${itemsHTML}
    </div>
    <div class="rain-zoom-widget">
      <button type="button" class="rain-zoom-btn" id="rainZoomOut">−</button>
      <span class="rain-zoom-value" id="rainZoomValue">${Math.round(zoom*100)}%</span>
      <button type="button" class="rain-zoom-btn" id="rainZoomIn">+</button>
    </div>
  `;

  _bindRainBar(items);

  // Clics objet → étiquette
  const world = document.getElementById('rainWorld');
  world?.addEventListener('click', e => {
    const item = e.target.closest('.rain-item');
    if (item) {
      e.stopPropagation();
      _openRainLabel(item, _rainPlacements[+item.dataset.i]);
    } else {
      _closeRainLabel();
    }
  });
  // V27 — clavier : Entrée / Espace sur un objet focalisé ouvre sa fiche
  world?.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const item = e.target.closest('.rain-item');
    if (!item) return;
    e.preventDefault();
    _openRainLabel(item, _rainPlacements[+item.dataset.i]);
  });

  // Ferme étiquette au scroll
  if (_rainScrollHandler) {
    document.removeEventListener('scroll', _rainScrollHandler, true);
    window.removeEventListener('scroll', _rainScrollHandler);
  }
  _rainScrollHandler = () => _closeRainLabel();
  window.addEventListener('scroll', _rainScrollHandler, { passive: true });
  document.addEventListener('scroll', _rainScrollHandler, true);
}

// Bindings de la barre (bouton retour, menus éventail, zoom) — factorisés pour
// la vue pluie et la vue vide.
function _bindRainBar(items) {
  const el = document.getElementById('gridView');

  // Bouton retour : reset tous les filtres
  on('rainBackBtn', 'click', () => {
    state.sizeFilter = '';
    state.typoFilter = '';
    render();
  });

  // Menus éventail : toggle + items
  const setupFan = (toggleId, menuId, applyFn) => {
    const toggle = document.getElementById(toggleId);
    const menu   = document.getElementById(menuId);
    if (!toggle || !menu) return;
    toggle.addEventListener('click', e => {
      e.stopPropagation();
      // Ferme l'autre menu
      document.querySelectorAll('.rain-fan-menu').forEach(m => { if (m !== menu) m.hidden = true; });
      menu.hidden = !menu.hidden;
    });
    menu.querySelectorAll('.rain-fan-item, .rain-fan-pick').forEach(it => {
      it.addEventListener('click', e => {
        e.stopPropagation();
        applyFn(it);
        menu.hidden = true;
        render();
      });
    });
  };
  setupFan('rainFanSize', 'rainFanSizeMenu', (it) => { state.sizeFilter = it.dataset.size || ''; });
  setupFan('rainFanTypo', 'rainFanTypoMenu', (it) => { state.typoFilter = it.dataset.typo || ''; });
  // V29 — Nouveau dropdown Intention (ex-bandeau 7 verbes). Les trois filtres
  // sont désormais sur la même ligne « Chiner : par taille / typologie / intention ».
  setupFan('rainFanInt', 'rainFanIntMenu', (it) => {
    state.categoryFilter = it.dataset.intention || '';
    // Intention et typologie restent mutuellement exclusives.
    if (state.categoryFilter) state.typoFilter = '';
  });
  // V30 — Dropdown Couleur : mono-select. On remplit state.attrFilters.couleurs
  // avec 0 ou 1 élément (le filtre getFiltered gère déjà les multi-valeurs).
  setupFan('rainFanColor', 'rainFanColorMenu', (it) => {
    const c = it.dataset.color || '';
    state.attrFilters.couleurs = c ? [c] : [];
  });

  // V23 — Bandeau Intentions : clic sur un verbe filtre, clic sur le verbe
  // actif remet à zéro (pas besoin d'un bouton « tout »).
  document.querySelectorAll('.rain-intention-link').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const intention = btn.dataset.intention || '';
      state.categoryFilter = (state.categoryFilter === intention) ? '' : intention;
      // Les intentions et les typologies sont mutuellement exclusives (comme
      // dans la logique historique) — reset le filtre typologie si on change
      // d'intention.
      if (state.categoryFilter) state.typoFilter = '';
      render();
    });
  });

  // V10 — Recherche inline : debounce 300ms + restauration focus/caret après render
  // pour qu'on puisse taper un mot entier sans perdre le focus à chaque lettre.
  const rsi = document.getElementById('rainSearchInput');
  const gsi = document.getElementById('searchInput');
  if (rsi) {
    rsi.addEventListener('input', e => {
      const v = e.target.value;
      const pos = e.target.selectionStart;
      if (gsi) gsi.value = v;
      state.searchQuery = v;
      clearTimeout(rsi._debounce);
      rsi._debounce = setTimeout(() => {
        render();
        // Après render, retrouve le nouvel input et restaure focus + position du curseur
        const newInput = document.getElementById('rainSearchInput');
        if (newInput) {
          newInput.focus();
          try { newInput.setSelectionRange(pos, pos); } catch(_) {}
        }
      }, 300);
    });
    rsi.addEventListener('click', e => e.stopPropagation()); // ne pas fermer les menus
  }
  // Clic ailleurs ferme les menus
  document.addEventListener('click', ev => {
    if (!ev.target.closest('.rain-fan')) {
      document.querySelectorAll('.rain-fan-menu').forEach(m => m.hidden = true);
    }
  }, { once: true });

  // Zoom
  const setZoom = (z) => {
    state.rainZoom = Math.max(RAIN_ZOOM_MIN, Math.min(RAIN_ZOOM_MAX, z));
    renderInventoryRain(items);
  };
  on('rainZoomIn',  'click', () => setZoom(_rainZoom() + 0.15));
  on('rainZoomOut', 'click', () => setZoom(_rainZoom() - 0.15));
  if (el && !el._wheelZoomBound) {
    el.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(_rainZoom() + (e.deltaY < 0 ? 0.1 : -0.1));
    }, { passive: false });
    el._wheelZoomBound = true;
  }
}

// ── Grid ───────────────────────────────────────────────────────────────────────
// ══ INVENTAIRE — Vue Constellation ════════════════════════════════════════
// Réutilise la D3 force-directed simulation existante (renderConstellation)
// et injecte la barre d'affinités (Intention / Matière / Identité) + le canvas
// dans le conteneur #gridView de l'Inventaire.
function renderInventoryConstellation(items) {
  const el = document.getElementById('gridView');
  if (!el) return;
  el.classList.add('inv-constellation-mode');
  el.classList.remove('grid-css');

  // Si la structure n'existe pas encore, on l'injecte
  if (!el.querySelector('.inv-con-toolbar')) {
    el.innerHTML = `
      <div class="inv-con-toolbar">
        <div class="con-aff-bar">
          <button class="con-aff-btn" data-aff="intention">Intention</button>
          <button class="con-aff-btn" data-aff="matiere">Matière</button>
          <button class="con-aff-btn" data-aff="identite">Identité</button>
        </div>
      </div>
      <div id="conCanvas" class="con-canvas"></div>
    `;
  }
  // Délègue le rendu D3 à la fonction existante (clusters par affinité)
  if (typeof renderConstellation === 'function') {
    renderConstellation(items);
  }
}

function renderGrid(items) {
  const el = document.getElementById('gridView');

  // Notes : EXCLUSIVEMENT visibles dans le Journal (state.view === 'derive').
  // L'Inventaire ne les intercale plus — on garde la mécanique
  // (`_intercalateNotes(items, false)`) pour ne rien casser ailleurs, mais
  // on coupe l'opt-in ici.
  const notesVisible = false;
  const notes = [];

  if (!items.length && !notes.length) {
    el.innerHTML='<div class="empty-state grid-empty">Aucun objet.</div>'; return;
  }

  if (state.sortBy==='category') {
    // Tri par catégorie : notes en tête (si visibles), puis groupes
    const groups = new Map();
    getCategoryOrder().forEach(c => groups.set(c,[]));
    groups.set('',[]);
    items.forEach(c => { const k=c.category||''; if(!groups.has(k))groups.set(k,[]); groups.get(k).push(c); });
    let html = notes.length
      ? `<div class="grid">${notes.map(c=>cardHTML(c)).join('')}</div>`
      : '';
    groups.forEach((cards,cat)=>{
      if (!cards.length) return;
      const bgColor = getVerbeBgColor(cat);
      const txtColor = getVerbeTextColor(cat);
      html += `<div class="cat-group">
        <div class="category-header" style="background:${bgColor};color:${txtColor}">
          <div class="cat-hdr-inner">
            <span class="cat-hdr-name">${esc(cat||'Sans catégorie')}</span>
          </div>
          <span class="cat-hdr-count">${cards.length} objet${cards.length>1?'s':''}</span>
        </div>
        <div class="grid">${cards.map(c=>cardHTML(c)).join('')}</div>
      </div>`;
    });
    el.innerHTML=html;
    _applyGridCols();
  } else {
    // Titre verbe — nom en grand + pills typologies interactives en dessous
    let titleHTML = '';
    if (state.categoryFilter) {
      const verbe = getVerbes().find(v => v.name === state.categoryFilter);
      if (verbe) {
        const typos = getTypologies(verbe);
        const col         = verbe.bgColor || verbe.color || NOIR;
        const fg          = verbe.textColor || '#fff';
        const activeColor = _verbeActiveColor(verbe);
        const pillsHTML = typos.map(t => {
          const isActive = state.attrFilters.subcat.includes(t);
          return `<button class="vpt-pill${isActive ? ' active' : ''}" data-typo="${esc(t)}"
            style="--vpt-col:${activeColor};--vpt-fg:${fg}">${esc(t)}</button>`;
        }).join('');
        titleHTML = `<div class="verbe-page-title">
          <div class="vpt-top">
            <h1 class="vpt-name" style="color:${activeColor}">${esc(verbe.name)}</h1>
            <span class="vpt-count">${items.length}&nbsp;objet${items.length!==1?'s':''}</span>
          </div>
          ${typos.length ? `<div class="vpt-pills">${pillsHTML}</div>` : ''}
        </div>`;
      }
    }
    // Intercaler les notes parmi les objets
    const combined = _intercalateNotes(items, notesVisible);
    el.innerHTML = titleHTML + `<div class="grid">${combined.map(c=>cardHTML(c)).join('')}</div>`;
    // Pills typologies dans le titre — toggle filtre
    el.querySelectorAll('.vpt-pill').forEach(pill => {
      pill.addEventListener('click', e => {
        e.stopPropagation();
        const t = pill.dataset.typo;
        const idx = state.attrFilters.subcat.indexOf(t);
        if (idx >= 0) state.attrFilters.subcat.splice(idx, 1);
        else state.attrFilters.subcat.push(t);
        buildIndexTrigger();
        render();
      });
    });
  }
  bindCardEvents(el);
  _initNoteDragDrop(el, items);
  // Applique column-count inline après injection du DOM — contourne tout problème de cascade
  _applyGridCols();
}

function cardHTML(c) {
  // ── Note intercalaire ──
  if (c.type === 'note') {
    const bg       = c.backgroundColor || '#F5E6D3';
    const lum      = _luminance(bg);
    const fg       = lum > 0.35 ? NOIR : '#f5f5f0';
    const fontCls  = c.noteFont  === 'terrain'  ? 'font-terrain'  : 'font-poetic';
    const wideCls  = c.noteWidth === 'wide'      ? ' note-wide'    : '';
    const sizeCls  = c.noteSize  === 'small'     ? ' note-size-sm'
                   : c.noteSize  === 'large'      ? ' note-size-lg' : '';
    return `<div class="card-note${wideCls}" data-id="${c.id}"
      style="--note-bg:${bg};color:${fg}" draggable="true">
      <div class="card-note-drag-handle" title="Déplacer">⠿</div>
      <div class="card-note-inner">
        <div class="card-note-text ${fontCls}${sizeCls}">${esc(c.content || '')}</div>
      </div>
      <button class="card-note-menu-btn" title="Modifier la note">···</button>
    </div>`;
  }

  // ── Fragment card ──
  if (c.type === 'fragment') {
    const bg  = c.backgroundColor || NOIR;
    const lum = _luminance(bg);
    const fg  = lum > 0.35 ? NOIR : '#f5f5f0';
    const verbeLabel = c.category ? `<span class="card-verbe-label">${esc(c.category)}</span>` : '';
    return `<div class="card card-fragment" data-id="${c.id}" style="background:${bg};color:${fg}">
      <div class="card-top-badges"><span>${verbeLabel}</span></div>
      <div class="frag-text">${esc(c.textContent||'')}</div>
    </div>`;
  }

  const photos = c.photos||[];
  const idx = Math.min(state.cardPhotoIdx.get(c.id)||0, Math.max(0,photos.length-1));
  const photo = photos[idx];
  const hasMultiple = photos.length>1;
  const bgColor = getVerbeBgColor(c.category);
  const textColor = getVerbeTextColor(c.category);
  const statusColor = STATUS_COLORS[c.itemStatus];
  const statusBadge = statusColor ? `<span class="card-status-badge" style="background:${statusColor}"></span>` : '';
  // Support both new subcategories[] array and legacy subcategory string
  const subcats = Array.isArray(c.subcategories) && c.subcategories.length
    ? c.subcategories
    : (c.subcategory && c.subcategory !== 'Autre' ? [c.subcategory] : (c.subcategoryCustom ? [c.subcategoryCustom] : []));
  const typoText = subcats.join(' · ');
  // Micro-labels dans le body
  // Verbe : première lettre maj, reste minuscule — italic via CSS
  const verbeName = c.category
    ? c.category.charAt(0).toUpperCase() + c.category.slice(1).toLowerCase()
    : '';
  const verbeLabel = verbeName ? `<span class="card-verbe-label">${esc(verbeName)}</span>` : '';
  const typoLabel = typoText ? `<span class="card-typo-label">${esc(typoText)}</span>` : '';
  const metaRow = (verbeLabel || typoLabel) ? `<div class="card-meta-row">${verbeLabel}${typoLabel}</div>` : '';
  const priceBadge = c.price != null && c.price !== '' ? `<span class="card-price">${c.price} €</span>` : '';
  const addedDate = c.createdAt ? `<div class="card-added-date">${formatRelativeDate(c.createdAt)}</div>` : '';
  // Halo Directionnel — couleur du verbe pour le blob ::before
  // Si l'objet a une catégorie mappée à un verbe avec couleur propre, on l'utilise.
  // Sinon, fallback chaud neutre (évite un halo anthracite sur fond blanc).
  const verbeHasColor = c.category && getVerbes().some(v => v.name === c.category && (v.bgColor || v.color));
  const haloAccent = verbeHasColor ? bgColor : 'rgba(198,188,175,0.8)';
  const haloColor = verbeHasColor ? bgColor + '55' : `rgba(${NOIR_RGB},0.08)`;
  // Duotone normalisé : --verbe-dark = la moins lumineuse, --verbe-light = la plus
  // lumineuse. Robuste quelle que soit la palette (light-on-dark ou dark-on-light).
  const _bgL = bgColor ? _luminance(bgColor) : 0;
  const _txL = textColor ? _luminance(textColor) : 1;
  const verbeDark  = _bgL < _txL ? (bgColor   || textColor || NOIR) : (textColor || bgColor || NOIR);
  const verbeLight = _bgL < _txL ? (textColor || bgColor   || '#FAFAF8') : (bgColor   || textColor || '#FAFAF8');
  const accentStyle = ` style="--verbe-accent:${haloAccent};--card-halo:${haloColor};--verbe-text:${textColor};--verbe-dark:${verbeDark};--verbe-light:${verbeLight}"`;

  // ── imageMode : portrait (3:4) | landscape (4:3) | cutout (explicite uniquement) ──
  // Pas d'auto-détection cutout sur .png — la plupart des PNG du projet ont un fond
  // blanc cassé (~245 alpha 255) plutôt qu'un vrai canal alpha, ce qui dessine un
  // rectangle visible avec multiply. Le mode cutout doit être explicite via
  // c.imageMode === 'cutout' (futur toggle dans la fiche objet).
  const imageMode = c.imageMode || 'portrait';
  const thumbAreaMod = imageMode === 'cutout'    ? ' card-thumb-area--cutout'
                     : imageMode === 'landscape' ? ' card-thumb-area--landscape'
                     : ''; // portrait par défaut

  return `
  <div class="card" data-id="${c.id}"${accentStyle}>
    <div class="card-thumb-area${thumbAreaMod}">
      <button class="card-bookmark-btn${c.bookmarked ? ' bookmarked' : ''}" data-id="${c.id}" title="${c.bookmarked ? 'Retirer des favoris' : 'Coup de cœur'}" onclick="event.stopPropagation();toggleBookmark('${c.id}')">${_asteriskSVG()}</button>
      <div class="card-grain" aria-hidden="true"></div>
      ${photo
        ? (() => {
            // Inventaire / Grille : on n'affiche QUE la photo standard (photos[idx]),
            // jamais le PNG détouré. Le détourage est réservé à la Constellation
            // (qui pioche elle-même via _dioPhotoFor sur photos[]) et au Diorama.
            // Vaut pour light mode ET dark mode — pas de swap conditionnel.
            const standardImg = `<img class="card-thumb img-standard" src="${photoUrl(photo)}" alt="" loading="lazy">`;
            const mainSlide = `<div class="swipe-slide swipe-slide-main">${standardImg}</div>`;
            const poemSlide = (c.description && c.description.trim())
              ? `<div class="swipe-slide poem-slide" data-intention="${esc(c.category||'')}"><p class="swipe-poem-text">${esc(c.description)}</p></div>`
              : '';
            // Slides additionnels (mobile swipe) = toutes les autres photos, y
            // compris le PNG détouré (pour qu'il soit accessible via swipe en light mode).
            const extraSlides = photos
              .filter((p, i) => i !== idx)
              .map(p => `<div class="swipe-slide swipe-slide-extra"><img src="${photoUrl(p)}" alt="" loading="lazy"></div>`)
              .join('');
            return `<div class="card-swipe-container">${mainSlide}${poemSlide}${extraSlides}</div>`;
          })()
        : `<div class="card-thumb-placeholder">◻</div>`}
      ${hasMultiple ? `<div class="card-nav">
        <button class="card-prev" data-id="${c.id}">‹</button>
        <span class="card-photo-count">${idx+1} / ${photos.length}</span>
        <button class="card-next" data-id="${c.id}">›</button>
      </div>` : ''}
      <div class="card-drop-hint">Déposer les photos ici</div>
      <!-- Aperçu description AU SURVOL — tronqué aux 2 premières phrases,
           superposé sur le 1/3 bas de l'image (à l'intérieur du card-thumb-area). -->
      ${c.description && c.description.trim()
        ? `<div class="card-poem-overlay" aria-hidden="true"><p class="card-poem-text">${esc(_firstSentences(c.description, 2))}</p></div>`
        : ''}
    </div>
    <div class="card-body">
      ${metaRow}
      <div class="card-name">${esc(c.name)}</div>
      <div class="card-footer-row">
        <div class="card-price-status">
          ${statusColor ? `<span class="card-status-dot" style="background:${statusColor}"></span>` : ''}
          ${priceBadge}
        </div>
        ${addedDate}
      </div>
    </div>
  </div>`;
}

function bindCardEvents(el) {
  // Fallback image cassée — marque .card-thumb-area pour afficher le placeholder
  // CSS coloré (verbe). Persiste à travers les changements de src (carousel).
  el.querySelectorAll('img.card-thumb').forEach(img => {
    const area = img.closest('.card-thumb-area');
    if (!area) return;
    if (img.complete && img.naturalWidth === 0) area.classList.add('card-thumb-area--broken');
    img.addEventListener('error', () => area.classList.add('card-thumb-area--broken'));
    img.addEventListener('load',  () => area.classList.remove('card-thumb-area--broken'));
  });

  el.querySelectorAll('.card').forEach(card => {
    const id = card.dataset.id;
    card.addEventListener('dragover', e=>{ e.preventDefault(); card.classList.add('drag-over'); });
    card.addEventListener('dragleave', ()=>card.classList.remove('drag-over'));
    card.addEventListener('drop', async e=>{
      e.preventDefault(); card.classList.remove('drag-over');
      const files=[...e.dataTransfer.files].filter(f=>f.type.startsWith('image/'));
      if (!files.length) return;
      const {filenames}=await api.uploadPhotos(files);
      const col=state.collections.find(c=>c.id===id);
      const updated=await api.put(`/api/collections/${id}`,{...col,photos:[...col.photos,...filenames]});
      Object.assign(col,updated); render();
    });
    card.addEventListener('click', ()=>openDetail(id));
  });
  el.querySelectorAll('.card-prev').forEach(btn=>{
    btn.addEventListener('click',e=>{ e.stopPropagation();
      const c=state.collections.find(x=>x.id===btn.dataset.id); if(!c?.photos.length) return;
      const cur=state.cardPhotoIdx.get(btn.dataset.id)||0;
      const next=(cur-1+c.photos.length)%c.photos.length;
      state.cardPhotoIdx.set(btn.dataset.id,next); updateCardThumb(el,btn.dataset.id,c.photos,next);
    });
  });
  el.querySelectorAll('.card-next').forEach(btn=>{
    btn.addEventListener('click',e=>{ e.stopPropagation();
      const c=state.collections.find(x=>x.id===btn.dataset.id); if(!c?.photos.length) return;
      const cur=state.cardPhotoIdx.get(btn.dataset.id)||0;
      const next=(cur+1)%c.photos.length;
      state.cardPhotoIdx.set(btn.dataset.id,next); updateCardThumb(el,btn.dataset.id,c.photos,next);
    });
  });
}

// L'overlay description est désormais en superposition INTERNE à la carte
// (1/3 bas, position:absolute dans .card-thumb-area) — plus besoin de
// calculer un débord vers la droite/gauche du viewport. Stub conservé
// pour la rétrocompatibilité d'appel et le resize listener.
function _positionPoemOverlays() { /* no-op : overlay interne à la carte */ }

// ── Constellation full-screen : re-render au resize de la fenêtre pour
//    redistribuer les nœuds sur les nouvelles dimensions du viewport. ──
let _conResizeTimer = null;
window.addEventListener('resize', () => {
  if (state.view !== 'grid' || state.inventoryMode !== 'constellation') return;
  clearTimeout(_conResizeTimer);
  _conResizeTimer = setTimeout(() => {
    if (state.view === 'grid' && state.inventoryMode === 'constellation') {
      renderConstellation(state.detailList.length ? state.detailList : state.collections);
    }
  }, 200);
});

// ══════════════════════════════════════════════════════════════
// NOTES INTERCALAIRES — Blocs de texte narratifs
// ══════════════════════════════════════════════════════════════

// ── Intercalation des notes dans la liste d'objets ────────────
function _intercalateNotes(items, includeNotes = true) {
  if (!includeNotes) return items;
  const notes = state.collections
    .filter(c => c.type === 'note')
    .sort((a, b) => (a.notePos ?? 9999) - (b.notePos ?? 9999));
  if (!notes.length) return items;
  const result = [...items];
  // Insère depuis la fin pour préserver les indices
  [...notes].reverse().forEach(note => {
    const pos = Math.min(Math.max(0, Math.round(note.notePos ?? result.length)), result.length);
    result.splice(pos, 0, note);
  });
  return result;
}

// ── Drag & drop — repositionner une note dans la grille ───────
function _initNoteDragDrop(el, items) {
  let _dragNoteId = null;

  el.querySelectorAll('.card-note').forEach(noteEl => {
    noteEl.addEventListener('dragstart', e => {
      _dragNoteId = noteEl.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-note-id', _dragNoteId);
      // Defer class add — adding it synchronously in dragstart cancels the drag in Chrome
      requestAnimationFrame(() => noteEl.classList.add('note-dragging'));
    });
    noteEl.addEventListener('dragend', () => {
      noteEl.classList.remove('note-dragging');
      el.querySelectorAll('.note-drop-after').forEach(t => t.classList.remove('note-drop-after'));
      _dragNoteId = null;
    });
    noteEl.addEventListener('click', e => {
      if (!e.defaultPrevented) openNoteModal(noteEl.dataset.id);
    });
    noteEl.querySelector('.card-note-menu-btn')?.addEventListener('click', e => {
      e.stopPropagation();
      openNoteModal(noteEl.dataset.id);
    });
  });

  // Drop targets : tous les cards (objets + autres notes)
  // Indicateur : ligne horizontale au-dessus ou en-dessous selon la position de la souris
  el.querySelectorAll('.card, .card-note').forEach(card => {
    card.addEventListener('dragover', e => {
      if (!_dragNoteId) return;
      if (card.dataset.id === _dragNoteId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = card.getBoundingClientRect();
      const isAbove = e.clientY < rect.top + rect.height / 2;
      el.querySelectorAll('.note-drop-above, .note-drop-below')
        .forEach(t => t.classList.remove('note-drop-above', 'note-drop-below'));
      card.classList.add(isAbove ? 'note-drop-above' : 'note-drop-below');
      card.dataset.dropPos = isAbove ? 'above' : 'below';
    });
    card.addEventListener('dragleave', () => {
      card.classList.remove('note-drop-above', 'note-drop-below');
      delete card.dataset.dropPos;
    });
    card.addEventListener('drop', async e => {
      if (!_dragNoteId) return;
      if (!e.dataTransfer.types.includes('application/x-note-id')) return;
      e.preventDefault();
      const dropPos = card.dataset.dropPos || 'below';
      card.classList.remove('note-drop-above', 'note-drop-below');
      delete card.dataset.dropPos;

      const dropTargetId = card.dataset.id;
      const itemIdx = items.findIndex(c => c.id === dropTargetId);
      let newPos;
      if (itemIdx >= 0) {
        // Déposé sur un objet — au-dessus = notePos=idx, en-dessous = notePos=idx+1
        newPos = dropPos === 'above' ? itemIdx : itemIdx + 1;
      } else {
        // Déposé sur une autre note — ±0.5 autour de sa position
        const targetNote = state.collections.find(c => c.id === dropTargetId && c.type === 'note');
        const pos = targetNote?.notePos ?? 0;
        newPos = dropPos === 'above' ? pos - 0.5 : pos + 0.5;
      }

      const note = state.collections.find(c => c.id === _dragNoteId);
      if (note) {
        note.notePos = newPos;
        try { await api.put(`/api/collections/${_dragNoteId}`, { notePos: newPos }); }
        catch(err) { console.warn('Note drag save failed:', err); }
        render();
      }
    });
  });
}

// ── Couleurs disponibles pour les notes ──────────────────────
// Palette restreinte : les 7 duotones "Matières Brutes" + anthracite (gris foncé).
// Si l'utilisatrice a personnalisé les verbes avec d'autres couleurs, elles ne
// sont PAS exposées ici (la palette reste stable pour la cohérence éditoriale).
function _noteColors() {
  return [
    { hex: '#F5E6D3', label: 'Ocre' },
    { hex: '#E3E8E3', label: 'Sauge' },
    { hex: '#E1E6EB', label: 'Indigo' },
    { hex: '#F3E8E4', label: 'Plâtre' },
    { hex: '#F7EFE1', label: 'Safran' },
    { hex: '#E5E5E7', label: 'Ardoise' },
    { hex: '#E8E2E6', label: 'Améthyste' },
    { hex: NOIR, label: 'Anthracite' },
  ];
}

// ── État de la modale note ────────────────────────────────────
let _noteEditId        = null;
let _noteSelectedColor = '#F5E6D3';
let _noteSelectedFont  = 'poetic';
let _noteSelectedWidth = 'single';
let _noteSelectedSize  = 'standard';

function openNoteModal(id) {
  _noteEditId = id || null;
  const titleEl   = document.getElementById('noteModalTitle');
  const contentEl = document.getElementById('nContent');
  const deleteBtn = document.getElementById('noteDeleteBtn');

  if (id) {
    const note = state.collections.find(c => c.id === id);
    if (!note) return;
    titleEl.textContent  = 'Modifier la note';
    contentEl.value      = note.content || '';
    _noteSelectedColor   = note.backgroundColor || '#F5E6D3';
    _noteSelectedFont    = note.noteFont  || 'poetic';
    _noteSelectedWidth   = note.noteWidth || 'single';
    _noteSelectedSize    = note.noteSize  || 'standard';
    deleteBtn.style.display = '';
  } else {
    titleEl.textContent  = 'Nouvelle note';
    contentEl.value      = '';
    _noteSelectedColor   = '#F5E6D3';
    _noteSelectedFont    = 'poetic';
    _noteSelectedWidth   = 'single';
    _noteSelectedSize    = 'standard';
    deleteBtn.style.display = 'none';
  }
  _renderNoteColorSwatches();
  _syncNoteOptBtns();
  _updateNotePreview();
  document.getElementById('noteModal').style.display = 'flex';
  setTimeout(() => contentEl.focus(), 60);
}

function closeNoteModal() {
  document.getElementById('noteModal').style.display = 'none';
}

// ── Modale d'agrandissement des photos Journal ──────────────────────────────
// Reprend les proportions de la modale Inventaire (.modal-lg). Affiche la photo
// en grand + une caption optionnelle (nom de l'objet d'inventaire).
function openJournalPhotoModal(id) {
  const item = state.collections.find(c => c.id === id);
  if (!item || !item.photos?.[0]) return;
  const modal = document.getElementById('journalPhotoModal');
  const img   = document.getElementById('journalPhotoModalImg');
  const cap   = document.getElementById('journalPhotoModalCaption');
  if (!modal || !img || !cap) return;
  img.src = photoUrl(item.photos[0]);
  img.alt = item.name || '';
  // Caption visible uniquement pour les objets d'inventaire (pas pour les journal-photo)
  cap.textContent = (item.type !== 'journal-photo' && item.name) ? item.name : '';
  modal.style.display = 'flex';
}

function closeJournalPhotoModal() {
  const modal = document.getElementById('journalPhotoModal');
  if (modal) modal.style.display = 'none';
}

function _renderNoteColorSwatches() {
  const wrap   = document.getElementById('noteColorSwatches');
  const colors = _noteColors();
  wrap.innerHTML = colors.map(c => {
    const isLight = c.hex === '#E5E5E5' || c.hex === '#F5E6D3' || c.hex === '#EDE8E0'
                  || c.hex === '#E8EEF4' || c.hex === '#E8F4EF' || _luminance(c.hex) > 0.75;
    return `<button class="note-swatch${c.hex === _noteSelectedColor ? ' selected' : ''}"
      style="background:${c.hex};${isLight ? 'border-color:var(--border)' : ''}"
      data-hex="${c.hex}" title="${esc(c.label)}"></button>`;
  }).join('');
  wrap.querySelectorAll('.note-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      _noteSelectedColor = btn.dataset.hex;
      wrap.querySelectorAll('.note-swatch').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      _updateNotePreview();
    });
  });
}

function _syncNoteOptBtns() {
  // Picker police supprimé : une seule police (Compagnon italique)
  document.querySelectorAll('#noteWidthGroup [data-width]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.width === _noteSelectedWidth);
  });
  // Tailles : seulement 'standard' et 'large'. Si une vieille note a 'small',
  // on retombe sur 'standard' visuellement (mais sans modifier la donnée).
  const effectiveSize = _noteSelectedSize === 'large' ? 'large' : 'standard';
  document.querySelectorAll('#noteSizeGroup [data-size]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.size === effectiveSize);
  });
}

function _updateNotePreview() {
  const preview = document.getElementById('notePreview');
  const textEl  = document.getElementById('notePreviewText');
  if (!preview || !textEl) return;
  const bg  = _noteSelectedColor;
  const lum = _luminance(bg);
  const fg  = lum > 0.35 ? NOIR : '#f5f5f0';
  preview.style.background = bg;
  preview.style.color      = fg;
  const sizeCls = _noteSelectedSize === 'large' ? ' note-size-lg' : '';
  // Police unique (Compagnon italique) — plus de switch poetic/terrain
  textEl.className = 'note-preview-text' + sizeCls;
  const content = document.getElementById('nContent')?.value || '';
  textEl.textContent = content || '—';
}

async function saveNote() {
  const content = (document.getElementById('nContent')?.value || '').trim();
  if (!content) { document.getElementById('nContent')?.focus(); return; }

  const payload = {
    type: 'note',
    content,
    backgroundColor: _noteSelectedColor,
    noteFont:  _noteSelectedFont,
    noteWidth: _noteSelectedWidth,
    noteSize:  _noteSelectedSize,
  };

  try {
    if (_noteEditId) {
      const updated = await api.put(`/api/collections/${_noteEditId}`, payload);
      const idx = state.collections.findIndex(c => c.id === _noteEditId);
      if (idx >= 0) state.collections[idx] = { ...state.collections[idx], ...updated };
    } else {
      // notePos = fin de la liste d'objets courante
      payload.notePos = getFiltered().length;
      const created = await api.post('/api/collections', payload);
      state.collections.unshift(created);
    }
    closeNoteModal();
    render();
  } catch(err) {
    _toast('Ça a glissé. On réessaie ? — ' + err.message, { kind: 'warn' });
  }
}

async function deleteNote(id) {
  if (!await _ask('Rayer cette note pour toujours\u00a0?', { ok: 'Oui, rayer', cancel: 'Non' })) return;
  try {
    await api.del(`/api/collections/${id}`);
    state.collections = state.collections.filter(c => c.id !== id);
    closeNoteModal();
    render();
  } catch(err) {
    _toast('Ça a glissé. On réessaie ? — ' + err.message, { kind: 'warn' });
  }
}

function updateCardThumb(el,id,photos,idx) {
  const card=el.querySelector(`.card[data-id="${id}"]`); if(!card) return;
  // Met à jour la photo standard (carrousel < ›). Le PNG détouré (img-cutout)
  // n'est PAS modifié — il représente la version sans fond, pas une variante
  // du carrousel. C'est volontaire : en dark mode, on continue à voir le PNG
  // détouré « principal » de l'objet, indépendamment de l'index courant.
  const img=card.querySelector('.card-thumb.img-standard') || card.querySelector('.card-thumb');
  if (img) {
    img.closest('.card-thumb-area')?.classList.remove('card-thumb-area--broken');
    img.src = photoUrl(photos[idx]);
  }
  const counter=card.querySelector('.card-photo-count'); if(counter) counter.textContent=`${idx+1} / ${photos.length}`;
}

// ── Calendar ───────────────────────────────────────────────────────────────────
// ══ CONSTELLATION — Graphe de connexions D3 ══════════════════════════════════

let _conSim         = null;   // d3 simulation instance
let _conZoom        = null;   // d3 zoom behavior
let _conSvgSel      = null;   // d3 selection de l'élément SVG (pour zoom.scaleTo)
let _conAffinityType = 'intention'; // 'intention' | 'matiere' | 'identite'

// ── Graph data builder ────────────────────────────────────────────────────────
function _buildConGraph(items, affinityType) {
  // Deep-copy so D3 can mutate positions
  const nodes = items.map(c => ({
    id: c.id, name: c.name || '—', category: c.category || '',
    photos: c.photos || [], attributes: c.attributes || {},
    imageMode: c.imageMode || null
  }));

  const links = [];
  const seen  = new Set();

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      let strength = 0;

      if (affinityType === 'intention') {
        if (a.category && a.category === b.category) strength = 1;
      } else if (affinityType === 'matiere') {
        const mA = a.attributes?.matieres || [];
        const mB = b.attributes?.matieres || [];
        strength = mA.filter(m => mB.includes(m)).length;
      } else { // identite (ex-époque) — même origine / même période
        const oA = (a.attributes?.origine || [])[0];
        const oB = (b.attributes?.origine || [])[0];
        if (oA && oA === oB) strength = 1;
      }

      if (strength > 0) {
        const key = `${a.id}__${b.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({ source: a.id, target: b.id, strength });
        }
      }
    }
  }

  return { nodes, links };
}

// ── Main render ───────────────────────────────────────────────────────────────
// ── Design System helpers ────────────────────────────────────────────────────
function _sectionHeaderHTML(title, desc) {
  return `<div class="section-header">
    <h2 class="section-header-title">${esc(title)}</h2>
    ${desc ? `<p class="section-header-desc">${esc(desc)}</p>` : ''}
  </div>`;
}

function renderConstellation(filtered) {
  const canvas = document.getElementById('conCanvas');
  if (!canvas) return;

  // Stop & clear previous simulation
  if (_conSim) { _conSim.stop(); _conSim = null; }
  canvas.innerHTML = '';

  const rawItems = filtered || state.collections;

  // ── Constellation = exclusivement les images détourées (PNG sans fond) ──
  // Réutilise la même logique que le Diorama : on lance les checks alpha
  // pour les PNG pas encore vérifiés, puis on re-render quand c'est terminé
  // pour faire apparaître les nouveaux items détourés validés.
  const pendingChecks = [];
  rawItems.forEach(c => {
    if (!c || c.type === 'note' || c.type === 'fragment' || c.type === 'journal-photo') return;
    if (c.imageMode === 'cutout') return; // tag explicite, bypass
    (c.photos || []).forEach(p => {
      if (p && p.toLowerCase().endsWith('.png') && !_dioAlphaCache.has(p)) {
        pendingChecks.push(_dioCheckTransparent(p));
      }
    });
  });
  if (pendingChecks.length > 0) {
    Promise.all(pendingChecks).then(() => {
      if (state.view === 'grid' && state.inventoryMode === 'constellation') {
        renderConstellation(state.detailList.length ? state.detailList : state.collections);
      }
    });
  }

  // Ne garder que les objets avec un PNG détouré disponible
  const items = rawItems.filter(c =>
    c && c.type !== 'note' && c.type !== 'fragment' && c.type !== 'journal-photo' &&
    !!_dioPhotoFor(c)
  );

  if (!items.length) {
    canvas.innerHTML = '<div class="con-empty">Aucun objet détouré à afficher.</div>';
    return;
  }

  const { nodes, links } = _buildConGraph(items, _conAffinityType);
  _drawConGraph(canvas, nodes, links);

  // Affinity pill bindings
  document.querySelectorAll('.con-aff-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.aff === _conAffinityType);
    btn.onclick = () => {
      _conAffinityType = btn.dataset.aff;
      renderConstellation(state.detailList.length ? state.detailList : state.collections);
    };
  });
}

// ── D3 drawing — zoom/pan natif ───────────────────────────────────────────────
function _drawConGraph(canvas, nodes, links) {
  if (!window.d3) { canvas.innerHTML = '<div class="con-empty">D3.js non chargé.</div>'; return; }

  // ── Immersion full-screen : si body.con-fullscreen est actif, on bascule
  //    sur les dimensions du viewport entier (le canvas est en position:fixed
  //    100vw/100vh via CSS). Sinon on garde la taille mesurée du conteneur.
  const _conFullscreen = document.body.classList.contains('con-fullscreen');
  const W = _conFullscreen ? window.innerWidth  : (canvas.clientWidth  || 800);
  const H = _conFullscreen ? window.innerHeight : (canvas.clientHeight || 600);

  // ── Taille image : moodboard flottant ──
  const IMG  = 72;
  const HALF = IMG / 2;

  // SVG remplit entièrement le canvas — D3 zoom gère le pan et le zoom.
  // (Précédemment on partait à opacity:0 puis on faisait un fade-in via 2 RAF —
  //  parfois le 2e RAF ne firait pas et la constellation restait invisible.
  //  On supprime ce fade pour garantir l'affichage.)
  const svg = d3.select(canvas).append('svg')
    .attr('width',  W)
    .attr('height', H)
    .style('display', 'block');

  // Calque transformé par d3.zoom — tout le contenu est ici
  const zoomLayer = svg.append('g').attr('class', 'con-zoom-layer');

  // ── Couleur des liens ──
  function linkColor(d) {
    const src = nodes.find(n => n.id === (d.source.id || d.source));
    if (!src) return '#9ca3af';
    if (_conAffinityType === 'intention') return getVerbeBgColor(src.category) || '#9ca3af';
    return '#9ca3af';
  }

  // ── Liens : retirés du visuel — les regroupements par zone (clusters
  //   horizontaux par intention) suffisent à montrer l'affinité. On garde
  //   `linkEl` comme sélection vide pour ne pas casser le tick (qui itérait
  //   `linkEl.attr('x1'…)`). */
  const linksG = zoomLayer.append('g').attr('class', 'con-links-group');
  const linkEl = linksG.selectAll('line').data([]).join('line');
  void linkColor; // référence retirée mais on garde la fonction au cas où

  // ── Halos Soft Block conditionnels (affinité = intention uniquement) ──
  const halosG = zoomLayer.append('g').attr('class', 'con-halos-group');
  const showHalos = _conAffinityType === 'intention';
  const haloEl = showHalos ? halosG.selectAll('circle.con-halo')
    .data(nodes)
    .join('circle')
    .attr('class', 'con-halo')
    .attr('r', HALF + 22)
    .attr('fill', d => getVerbeBgColor(d.category) || '#e5e7eb')
    .attr('fill-opacity', 0.55)
    .attr('filter', 'url(#con-halo-blur)')
    .attr('pointer-events', 'none')
    : d3.select(null);
  // Filtre blur SVG (une seule instance)
  if (showHalos && svg.select('#con-halo-blur').empty()) {
    const defs = svg.append('defs');
    defs.append('filter').attr('id', 'con-halo-blur')
      .attr('x', '-50%').attr('y', '-50%').attr('width', '200%').attr('height', '200%')
      .append('feGaussianBlur').attr('stdDeviation', 16);
  }

  // ── Nœuds — images brutes, sans cercles ──
  const nodesG = zoomLayer.append('g').attr('class', 'con-nodes-group');
  const nodeEl = nodesG.selectAll('g.con-node')
    .data(nodes)
    .join('g')
    .attr('class', 'con-node');

  nodeEl.each(function(d) {
    const g   = d3.select(this);
    const bg  = getVerbeBgColor(d.category) || '#9ca3af';
    // Constellation = exclusivement les PNG détourés (sans fond), comme le Diorama.
    const cutoutPath = _dioPhotoFor(d);
    const src = cutoutPath ? photoUrl(cutoutPath) : null;

    const drawFallbackRect = () => {
      g.append('rect')
        .attr('class', 'con-node-fallback')
        .attr('x', -HALF * 0.6).attr('y', -HALF * 0.6)
        .attr('width', IMG * 0.6).attr('height', IMG * 0.6)
        .attr('fill', bg).attr('fill-opacity', 0.28)
        .attr('stroke', bg).attr('stroke-width', 1);
    };

    if (src) {
      const imgEl = g.append('image')
        .attr('class', 'con-node-photo')
        .attr('href', src)
        .attr('x', -HALF).attr('y', -HALF)
        .attr('width', IMG).attr('height', IMG)
        .attr('preserveAspectRatio', 'xMidYMid meet');
      // Fallback : si l'image est introuvable (404, ref orpheline), on
      // remplace par un rect coloré aux couleurs du verbe — pas d'icône cassée.
      imgEl.on('error', function() {
        imgEl.remove();
        drawFallbackRect();
      });
    } else {
      drawFallbackRect();
    }

    // Bouton "Coup de cœur" — unifié avec la Sélection (favoris bookmarks)
    // Design : fond blanc + "+" foncé par défaut ; inversé (fond noir + "+" blanc) à l'actif
    const isBookmarked = !!d.bookmarked;
    const addG = g.append('g')
      .attr('class', 'con-add-btn')
      .attr('transform', `translate(${Math.round(HALF * 0.72)},${Math.round(-HALF * 0.72)})`)
      .style('opacity', isBookmarked ? 1 : 0)
      .style('cursor', 'pointer');
    addG.append('circle').attr('r', 8.5)
      .attr('fill', isBookmarked ? NOIR : '#ffffff')
      .attr('stroke', NOIR)
      .attr('stroke-width', 1);
    // Croix "+" — 2 branches verticale + horizontale (viewBox 24×24 rendu à 10×10 centré)
    const astColor = isBookmarked ? '#ffffff' : NOIR; // actif = inversé
    const astG = addG.append('g').attr('class', 'con-ast-icon').attr('transform', 'scale(0.4167)');
    const astLines = [
      [12, 4, 12, 20],   // verticale
      [4, 12, 20, 12]    // horizontale
    ];
    astLines.forEach(([x1, y1, x2, y2]) => {
      astG.append('line')
        .attr('x1', x1 - 12).attr('y1', y1 - 12)
        .attr('x2', x2 - 12).attr('y2', y2 - 12)
        .attr('stroke', astColor)
        .attr('stroke-width', 1.4 / 0.4167)
        .attr('stroke-linecap', 'round');
    });
    addG.on('click', async (event) => {
      event.stopPropagation();
      await toggleBookmark(d.id);
      const nowBookmarked = !!d.bookmarked;
      // Actif = inversé : fond noir, "+" blanc
      addG.select('circle').attr('fill', nowBookmarked ? NOIR : '#ffffff');
      astG.selectAll('line').attr('stroke', nowBookmarked ? '#ffffff' : NOIR);
      addG.style('opacity', nowBookmarked ? 1 : 0);
    });

    g.append('text')
      .attr('class', 'con-label')
      .attr('y', HALF + 12)
      .text(d.name.length > 18 ? d.name.slice(0, 16) + '…' : d.name);
  });

  // ── Interactions hover ──
  nodeEl
    .on('mouseenter', function(event, d) {
      const neighbors  = new Set();
      const connLinks  = new Set();
      links.forEach((l, i) => {
        const sid = l.source.id ?? l.source;
        const tid = l.target.id ?? l.target;
        if (sid === d.id || tid === d.id) {
          neighbors.add(sid === d.id ? tid : sid);
          connLinks.add(i);
        }
      });
      linksG.classed('con-has-hover', true);
      linkEl
        .classed('con-link-lit', (l, i) => connLinks.has(i))
        .attr('stroke-opacity', (l, i) => connLinks.has(i) ? 0.85 : 0.06);
      nodesG.classed('con-has-hover', true);
      nodeEl
        .classed('con-node-focus',    nd => nd.id === d.id)
        .classed('con-node-neighbor', nd => neighbors.has(nd.id));
      const haloColor = getVerbeBgColor(d.category) || '#9ca3af';
      nodeEl.style('filter', function(nd) {
        if (nd.id === d.id) return `drop-shadow(0 0 10px ${haloColor})`;
        if (neighbors.has(nd.id)) return `drop-shadow(0 0 5px ${haloColor}88)`;
        return null;
      });
      nodeEl.selectAll('text.con-label')
        .attr('opacity', function() {
          const nd = d3.select(this.parentNode).datum();
          return (neighbors.has(nd.id) || nd.id === d.id) ? 1 : 0;
        });
      nodeEl.selectAll('g.con-add-btn').style('opacity', function() {
        const nd = d3.select(this.parentNode).datum();
        // Visible au survol du nœud OU si l'objet est favori (reste fixe)
        return (nd.id === d.id || nd.bookmarked) ? 1 : 0;
      });
    })
    .on('mouseleave', function() {
      linksG.classed('con-has-hover', false);
      linkEl.classed('con-link-lit', false).attr('stroke-opacity', 0.38);
      nodesG.classed('con-has-hover', false);
      nodeEl.classed('con-node-focus', false).classed('con-node-neighbor', false);
      nodeEl.style('filter', null);
      nodeEl.selectAll('text.con-label').attr('opacity', 0);
      // Les favoris gardent leur bouton visible ; les autres le cachent
      nodeEl.selectAll('g.con-add-btn').style('opacity', function() {
        const nd = d3.select(this.parentNode).datum();
        return nd.bookmarked ? 1 : 0;
      });
    })
    .on('click', (event, d) => openDetail(d.id))
    // ── Mobile : touchend de secours pour ouvrir la fiche objet ──
    // Sur mobile, le `click` synthétique peut ne pas être dispatché si la
    // chaîne touchstart → drag passe par stopImmediatePropagation. On bind
    // explicitement touchend (sans mouvement) → openDetail.
    .on('touchend', function(event, d) {
      const tch = event.changedTouches?.[0];
      const start = this._touchStart;
      if (!tch || !start) { this._touchStart = null; return; }
      const dx = tch.clientX - start.x;
      const dy = tch.clientY - start.y;
      const moved = Math.hypot(dx, dy) > 8;            // seuil tap = 8px
      this._touchStart = null;
      if (moved) return;                                // c'était un drag, pas un tap
      // Empêche le click synthétique d'ouvrir une 2e fois
      event.preventDefault();
      openDetail(d.id);
    })
    .on('touchstart', function(event) {
      const tch = event.touches?.[0];
      if (tch) this._touchStart = { x: tch.clientX, y: tch.clientY };
    });

  // ── Labels de cluster (titre verbe en majuscules) ──
  // CRÉÉ EN DERNIER → rendu AU-DESSUS de tout (liens, halos, images)
  const labelsG = zoomLayer.append('g').attr('class', 'con-labels-group');

  // ── Drag nœuds — repositionner sans déclencher le pan ──
  const drag = d3.drag()
    // Filtre standard : bouton gauche, pas de Ctrl
    .filter(event => !event.ctrlKey && !event.button)
    .on('start', (event, d) => {
      // stopImmediatePropagation empêche d3.zoom de recevoir le même mousedown
      event.sourceEvent?.stopImmediatePropagation();
      if (!event.active) _conSim.alphaTarget(0.25).restart();
      d.fx = d.x; d.fy = d.y;
    })
    .on('drag',  (event, d) => { d.fx = event.x; d.fy = event.y; })
    .on('end',   (event, d) => { if (!event.active) _conSim.alphaTarget(0); d.fx = null; d.fy = null; });
  nodeEl.call(drag);

  // ── D3 zoom — pan (glisser), zoom (molette / trackpad / slider) ──
  const INITIAL_SCALE = 1.15;  // plus zoomé au chargement (avant 0.75)
  const zoom = d3.zoom()
    .scaleExtent([0.08, 4])
    // Filtre : toujours accepter wheel ; pour mousedown ET touchstart, refuser
    // les nœuds (sinon le tap mobile est capturé par le pan et le click ne
    // se synthétise pas → la fiche objet ne s'ouvre pas).
    .filter(event => {
      if (event.type === 'wheel')      return true;
      if (event.type === 'touchstart') {
        if (event.target?.closest?.('.con-node')) return false; // nœud → tap/drag
        return true;
      }
      if (event.type === 'mousedown') {
        if (event.button !== 0)       return false;
        if (event.target?.closest?.('.con-node')) return false; // nœud → drag
      }
      return !event.ctrlKey;
    })
    .on('start', (event) => {
      // Appliquer le curseur "main fermée" seulement pour un pan (pas wheel)
      if (event.sourceEvent?.type === 'mousedown') {
        canvas.classList.add('is-panning');
      }
    })
    .on('zoom', (event) => {
      zoomLayer.attr('transform', event.transform);
      // Sync slider ↔ zoom (bidirectionnel)
      const slider = document.getElementById('conZoomSlider');
      if (slider) slider.value = Math.round(event.transform.k * 100);
    })
    .on('end', () => {
      canvas.classList.remove('is-panning');
    });

  svg.call(zoom)
     .on('dblclick.zoom', null); // désactiver le double-clic pour zoomer

  // Centrage initial : scale 0.75 centré sur le milieu du canvas
  // d3.zoomIdentity.translate(tx, ty).scale(k) satisfait :
  //   screen_x = tx + k * svg_x  →  pour (W/2, H/2) fixe : tx = W/2*(1-k)
  const INIT_K = INITIAL_SCALE;
  svg.call(
    zoom.transform,
    d3.zoomIdentity.translate(W / 2 * (1 - INIT_K), H / 2 * (1 - INIT_K)).scale(INIT_K)
  );

  // Stocker les références pour le slider externe
  _conZoom   = zoom;
  _conSvgSel = svg;

  // ── Simulation — grappes serrées ──
  const R_collide = HALF + 6;

  // ── Distribution horizontale des clusters par intention (calculée AVANT
  //    le spawn pour pouvoir initialiser chaque nœud près de SA colonne X). */
  // On distribue par catégorie d'intention quel que soit l'affinityType
  // (matière/identité affinent les liens, mais le cluster spatial reste par
  // verbe pour garder la lecture en zones).
  const _conCategories = (() => {
    const seen = new Set();
    const ordered = [];
    nodes.forEach(n => {
      const cat = n.category || '__nocat__';
      if (!seen.has(cat)) { seen.add(cat); ordered.push(cat); }
    });
    return ordered;
  })();
  const _conCatX = new Map();
  if (_conCategories.length) {
    // Padding 5% en mode fullscreen pour exploiter tout l'écran, 3% sinon.
    const padX = _conFullscreen ? Math.max(40, W * 0.05) : Math.min(40, W * 0.03);
    const usableW = Math.max(W - padX * 2, 200);
    _conCategories.forEach((cat, i) => {
      const x = padX + (i + 0.5) * (usableW / _conCategories.length);
      _conCatX.set(cat, x);
    });
  }

  // Spawn initial proche du cluster X de la catégorie — on force la position
  // à chaque rendu (et plus seulement si undefined) pour que les changements
  // d'affinité, de filtre, ou la première sortie de scope mode toggle
  // repositionnent correctement les nœuds dans leur colonne.
  // En mode fullscreen : spread vertical = 70% de H (les objets peuvent
  //   passer derrière le logo header / footer breadcrumb).
  // En mode boxé : ancien comportement (±100px autour de H/2).
  const _verticalSpread = _conFullscreen ? (H * 0.7) : 200;
  nodes.forEach(n => {
    const cat = n.category || '__nocat__';
    const initX = _conCatX.get(cat) ?? W / 2;
    n.x = initX + (Math.random() - 0.5) * 80;
    n.y = H / 2 + (Math.random() - 0.5) * _verticalSpread;
    n.vx = 0; n.vy = 0;
    n.fx = null; n.fy = null;
  });

  // Nœud-aimant répulsif invisible à la position de chaque titre de cluster
  // → les images s'écartent naturellement pour laisser le titre respirer.
  const TITLE_OFFSET = 90;
  const TITLE_SHIELD_X = 120; // demi-largeur de la zone protégée (label peut être long)
  const TITLE_SHIELD_Y = 55;  // demi-hauteur (label fait ~22px de haut)
  function titleRepulsion() {
    if (_conAffinityType !== 'intention') return;
    const clusterTitles = new Map();
    const groups = new Map();
    for (const n of nodes) {
      if (!n.category) continue;
      if (!groups.has(n.category)) groups.set(n.category, []);
      groups.get(n.category).push(n);
    }
    for (const [name, arr] of groups) {
      const cx = arr.reduce((s, n) => s + (n.x || 0), 0) / arr.length;
      const minY = arr.reduce((m, n) => Math.min(m, n.y || 0), Infinity);
      clusterTitles.set(name, { x: cx, y: minY - TITLE_OFFSET });
    }
    // Shield elliptique autour de chaque titre : les nœuds à l'intérieur sont éjectés
    for (const n of nodes) {
      for (const [, t] of clusterTitles) {
        const dx = n.x - t.x, dy = n.y - t.y;
        // Distance normalisée dans l'ellipse (≤ 1 = dans la zone protégée)
        const ndx = dx / TITLE_SHIELD_X;
        const ndy = dy / TITLE_SHIELD_Y;
        const nd = Math.hypot(ndx, ndy);
        if (nd < 1 && nd > 0) {
          // Pousse radialement hors de l'ellipse, force proportionnelle à la pénétration
          const push = (1 - nd) * 12;
          const len = Math.hypot(dx, dy) || 1;
          n.vx += (dx / len) * push;
          n.vy += (dy / len) * push;
        }
      }
    }
  }

  // ── SIMULATION STATIQUE ─────────────────────────────────────────────────
  // Avant : la simulation D3 tournait visuellement (alpha=1 → 0) → les images
  // « tremblaient » pour s'organiser à l'arrivée. Ce n'était pas le but.
  // Maintenant on PRÉ-TICK la simulation 300 fois en mémoire pour qu'elle
  // converge vers son état d'équilibre, puis on la stoppe (alpha=0) et on
  // applique les positions finales en UNE fois → grille libre figée, sans
  // animation au render. Le drag utilisateur déclenchera de nouveau la sim
  // au besoin (alphaTarget(0.25) dans le drag start handler).
  _conSim = d3.forceSimulation(nodes)
    .force('link',    d3.forceLink(links).id(d => d.id).distance(60).strength(0.15))
    .force('charge',  d3.forceManyBody().strength(-90).distanceMax(220))
    .force('y',       d3.forceY(H / 2).strength(0.04))
    .force('x',       d3.forceX(d => _conCatX.get(d.category || '__nocat__') ?? W / 2).strength(0.18))
    .force('collide', d3.forceCollide(R_collide).strength(1))
    .force('titleShield', titleRepulsion)
    .alphaDecay(0.022)
    .velocityDecay(0.35)
    .on('tick', () => {
      linkEl.attr('x1', d => d.source.x).attr('y1', d => d.source.y)
            .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
      nodeEl.attr('transform', d => `translate(${d.x},${d.y})`);
      if (_conAffinityType === 'intention') {
        haloEl.attr('cx', d => d.x).attr('cy', d => d.y);
        _updateClusterLabels(labelsG, nodes);
      }
    });
  // Pré-tick synchrone pour atteindre l'équilibre AVANT le premier paint.
  // 300 ticks = bien au-delà du seuil de convergence (alphaMin=0.001 atteint
  // vers ~150 ticks avec alphaDecay=0.022). Aucun rendu n'est forcé pendant
  // les ticks (le tick handler est attaché après le warmup).
  _conSim.stop();
  for (let i = 0; i < 300; i++) _conSim.tick();
  // Maintenant on déclenche UNE fois le tick handler pour positionner le DOM
  nodeEl.attr('transform', d => `translate(${d.x},${d.y})`);
  if (_conAffinityType === 'intention') {
    haloEl.attr('cx', d => d.x).attr('cy', d => d.y);
    _updateClusterLabels(labelsG, nodes);
  }
}

// ── Labels de cluster Constellation — Cormorant italique
//    Rendu SVG simple : un seul <text> coloré aux couleurs du verbe, cliquable.
//    Pas de contour/halo : le label se pose directement sur le fond.
function _updateClusterLabels(labelsG, nodes) {
  const groups = new Map();
  for (const n of nodes) {
    if (!n.category) continue;
    if (!groups.has(n.category)) groups.set(n.category, []);
    groups.get(n.category).push(n);
  }
  const TITLE_OFFSET = 90;
  const clusters = Array.from(groups.entries())
    .filter(([_, arr]) => arr.length >= 1)
    .map(([name, arr]) => {
      const cx   = arr.reduce((s, n) => s + (n.x || 0), 0) / arr.length;
      const minY = arr.reduce((m, n) => Math.min(m, n.y || 0), Infinity);
      return { name, x: cx, y: minY - TITLE_OFFSET };
    });

  const applyTypo = (sel) => sel
    .attr('text-anchor', 'middle')
    .attr('dominant-baseline', 'middle')
    .style('font-family', "'Compagnon', serif")
    .style('font-style', 'italic')
    .style('font-size', '22px')
    .style('font-weight', '400')
    .style('letter-spacing', '.02em')
    .style('text-transform', 'none');

  // FILL — texte couleur verbe, cliquable, sans contour
  const fillSel = labelsG.selectAll('text.con-cluster-label').data(clusters, d => d.name);
  const fillEnter = fillSel.enter().append('text').attr('class', 'con-cluster-label')
    .style('cursor', 'pointer')
    .style('pointer-events', 'all');
  applyTypo(fillEnter);
  fillEnter.on('click', (e, d) => {
    e.stopPropagation();
    state.categoryFilter = d.name;
    state.attrFilters.subcat = [];
    if (state.view !== 'grid') setView('grid');
    buildCategoryFilterBar();
    buildIndexTrigger();
    pushBreadcrumb(d.name, () => {
      state.categoryFilter = d.name;
      buildCategoryFilterBar();
      render();
    });
    render();
  });
  fillEnter.merge(fillSel)
    .attr('x', d => d.x).attr('y', d => d.y)
    .style('fill', d => {
      const verbe = getVerbes().find(v => v.name === d.name);
      return _verbeActiveColor(verbe);
    })
    .text(d => d.name);
  fillSel.exit().remove();
}

// ══ NUÉE — Installation cinétique ═══════════════════════════════════════════
// Fond blanc, objets flottants avec vélocité, collisions murs + entre eux.
// Hover = boost de vitesse (x3), relâche = retour fluide.
// Moteur : requestAnimationFrame + element.style.transform (aucun state React).
// Pause automatique quand la fiche produit est ouverte.
// ══════════════════════════════════════════════════════════════════════════════

let _galleryItems = [];
let _galleryRafId = null;
let _nueeBodies = [];      // [{ el, x, y, vx, vy, w, h, rot, scale, boost }]
let _nueeViewport = null;
let _nueeZoom = 1;         // zoom visuel global (piloté par le slider) — appliqué à chaque carte

// Pose déterministe (rotation + scale stables par id, pour look varié)
function _galleryPose(id) {
  const hash = (seed) => [...(id || 'x')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, seed);
  const norm = (h) => (Math.abs(h) % 100000) / 100000;
  const rot = (norm(hash(97)) - 0.5) * 10;      // −5° à +5°
  const scale = 0.82 + norm(hash(173)) * 0.28;  // 0.82 à 1.10
  return { rot, scale };
}

function _gallerySize() { return 'g-md'; }

function _shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ══ JOURNAL — Spatial Canvas avec grille magnétique ══════════════════════
// Plus de masonry CSS columns. Chaque item est en `position: absolute` dans
// un canvas (#galleryGrid.journal-canvas) avec un fond quadrillé invisible.
// - Tailles aléatoires (3 classes basées sur multiples du grid-step de 40px)
// - Positions aléatoires snappées sur la grille au premier render, puis
//   persistées dans `c.journalCanvas = { x, y, size }` côté serveur.
// - Drag-and-drop souris avec snap permanent à 40px.
// - Mobile (< 768px) : fallback en stack relatif (transformé via CSS).
const _JOURNAL_GRID_STEP = 40;
const _JOURNAL_SIZE_WIDTHS = {
  'size-1': 240,    // 6 × 40
  'size-2': 320,    // 8 × 40
  'size-3': 480,    // 12 × 40
  'size-4': 640,    // 16 × 40
};
const _JOURNAL_SIZE_KEYS = Object.keys(_JOURNAL_SIZE_WIDTHS);

function _journalSnap(v) {
  return Math.round(v / _JOURNAL_GRID_STEP) * _JOURNAL_GRID_STEP;
}

// Génère des paramètres canvas (taille + position snap) pour un nouvel item.
// `idx` est l'ordre d'apparition (0 = premier nouveau de ce render). Les nouveaux
// items s'affichent TOUJOURS en haut du canvas. Au-delà de 4 items, on passe à
// la "rangée" suivante (par incréments de ~280px) pour éviter les empilements
// massifs lors d'un upload batch ou d'une première initialisation.
function _generateJournalCanvasParams(canvasWidth, idx) {
  const size = _JOURNAL_SIZE_KEYS[Math.floor(Math.random() * _JOURNAL_SIZE_KEYS.length)];
  const w = _JOURNAL_SIZE_WIDTHS[size];
  const maxX = Math.max(0, canvasWidth - w);
  const x = _journalSnap(Math.random() * maxX);
  // Y : ancrage en haut + rangée optionnelle si plusieurs items à placer
  const row = Math.floor(idx / 4);
  const yBase = 40 + row * 280;
  const y = _journalSnap(yBase + Math.random() * 80);
  return { x, y, size };
}

function renderJournal(filtered) {
  const grid = document.getElementById('galleryGrid');
  if (!grid) return;

  // Stop toute physique en cours (héritée de l'ancienne Nuée)
  _galleryItems = [];
  if (_galleryRafId) { cancelAnimationFrame(_galleryRafId); _galleryRafId = null; }

  // Source du Journal (V30 — Charlotte veut re-ouvrir Inventaire → Journal) :
  //  - TOUTES les notes (type 'note')
  //  - TOUTES les photos de contexte (type 'journal-photo')
  //  - Objets d'inventaire QUI ONT été posés sur le canvas (c.journalCanvas défini)
  //  - Objets d'inventaire DONT la case « dans le Journal » est cochée (c.inJournal === true)
  //    → admin coche depuis la fiche objet, public voit le résultat
  const items = state.collections.filter(c =>
    c.type === 'note' ||
    c.type === 'journal-photo' ||
    (c.type !== 'note' && c.type !== 'journal-photo' && c.journalCanvas && typeof c.journalCanvas.x === 'number') ||
    (c.type !== 'note' && c.type !== 'journal-photo' && c.inJournal === true)
  );

  // Tri : items déjà placés sur le canvas viennent d'abord (plus stables),
  // puis les nouveaux par createdAt desc.
  items.sort((a, b) => {
    const aPlaced = a.journalCanvas && typeof a.journalCanvas.x === 'number' ? 0 : 1;
    const bPlaced = b.journalCanvas && typeof b.journalCanvas.x === 'number' ? 0 : 1;
    if (aPlaced !== bPlaced) return aPlaced - bPlaced;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  if (!items.length) {
    grid.classList.remove('journal-canvas');
    grid.innerHTML = '<div class="gallery-empty">Aucun élément dans le Journal pour le moment.</div>';
    return;
  }

  // Mode mobile : fallback stack — pas de canvas, items en flux relatif
  const isMobile = window.innerWidth < 768;
  grid.classList.add('journal-mode');
  grid.classList.toggle('journal-canvas', !isMobile);
  grid.innerHTML = '';

  // Largeur du canvas pour générer les positions initiales (desktop uniquement)
  const canvasWidth = !isMobile ? Math.max(grid.clientWidth, 800) : 0;
  const itemsToPersist = [];
  let maxY = 0;
  let newOnlyIdx = 0;     // compteur séparé pour les NOUVEAUX items uniquement → ils
                          // s'étalent dans le haut du canvas indépendamment du nombre
                          // d'items déjà placés en bas

  items.forEach((c, idx) => {
    const item = document.createElement('div');
    item.className = 'journal-item';
    item.dataset.id = c.id;

    // Taille + position : récupère ou génère
    if (!isMobile) {
      let cv = c.journalCanvas;
      if (!cv || typeof cv.x !== 'number' || typeof cv.y !== 'number') {
        cv = _generateJournalCanvasParams(canvasWidth, newOnlyIdx);
        newOnlyIdx++;
        c.journalCanvas = cv;
        itemsToPersist.push(c);
      }
      const sizeCls = _JOURNAL_SIZE_KEYS.includes(cv.size) ? cv.size : 'size-2';
      item.classList.add(sizeCls);
      item.style.transform = `translate(${cv.x}px, ${cv.y}px)`;
      item.dataset.canvasX = cv.x;
      item.dataset.canvasY = cv.y;
      const itemH = 320;    // approximation pour étendre min-height (note : la hauteur réelle dépend de l'image)
      if (cv.y + itemH > maxY) maxY = cv.y + itemH;
      // Applique le z-index persisté (premier plan/arrière plan)
      if (typeof cv.z === 'number') {
        item.style.zIndex = cv.z;
      }
    }

    // Picker de taille (4 dots) + bouton "premier plan" — visible uniquement en canvas mode (desktop)
    const sizePickerHTML = !isMobile
      ? `<div class="journal-size-picker" aria-label="Modifier la taille">
          ${_JOURNAL_SIZE_KEYS.map((s, i) =>
            `<button type="button" class="jsp-dot${s === (c.journalCanvas?.size || 'size-2') ? ' active' : ''}" data-size="${s}" aria-label="Taille ${i + 1} sur 4" title="Taille ${i + 1}/4"></button>`
          ).join('')}
          <span class="jsp-sep" aria-hidden="true"></span>
          <button type="button" class="jsp-front" aria-label="Mettre au premier plan" title="Premier plan">
            <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M8 12V3M4 7l4-4 4 4"/>
            </svg>
          </button>
        </div>`
      : '';

    if (c.type === 'note') {
      const bg = c.backgroundColor || '#fbe7bc';
      const isDark = _luminance(bg) < 0.5;
      const text = (c.content || c.textContent || '').replace(/\n/g, '<br>');
      // Taille du texte : applique la classe note-size-lg si "Grand", sinon défaut (Standard)
      const textSizeCls = c.noteSize === 'large' ? ' note-size-lg' : '';
      item.classList.add('journal-note');
      item.innerHTML = `
        ${sizePickerHTML}
        <div class="journal-note-inner" style="background:${bg};color:${isDark ? '#F4F4F5' : NOIR}">
          <div class="journal-note-text${textSizeCls}">${text}</div>
        </div>`;
    } else {
      const isContext = c.type === 'journal-photo';
      const isObject  = !isContext; // objet d'inventaire déposé
      // Phase 4 : pour les objets d'inventaire, utiliser le cutout (PNG détouré)
      // si disponible, sinon fallback sur photos[0].
      const src = isObject
        ? (c.cutout ? photoUrl(c.cutout) : (_dioPhotoFor(c) ? photoUrl(_dioPhotoFor(c)) : (c.photos?.[0] ? photoUrl(c.photos[0]) : null)))
        : (c.photos?.[0] ? photoUrl(c.photos[0]) : null);
      if (!src) return;
      item.classList.add(isContext ? 'journal-photo-ctx' : 'journal-photo-obj');
      // V30 — Admin peut retirer n'importe quel élément du Journal :
      // - une photo de contexte → supprimée côté collection
      // - un objet d'inventaire → passe c.inJournal à false ET nettoie c.journalCanvas,
      //   l'objet reste dans le Catalogue, il quitte juste le Journal.
      const removeBtn = IS_ADMIN
        ? `<button class="journal-remove-btn" data-id="${c.id}" title="Retirer du Journal" aria-label="Retirer">×</button>`
        : '';
      item.innerHTML = `
        ${removeBtn}
        ${IS_ADMIN ? sizePickerHTML : ''}
        <img src="${src}" alt="${esc(c.name || '')}" loading="lazy" draggable="false">
        ${(!isContext && c.name) ? `<div class="journal-caption">${esc(c.name)}</div>` : ''}`;
    }
    grid.appendChild(item);
  });

  // Étend la hauteur du canvas si nécessaire pour englober tous les items
  if (!isMobile && maxY > 0) {
    grid.style.minHeight = Math.max(maxY + 200, window.innerHeight * 2) + 'px';
  } else {
    grid.style.minHeight = '';
  }

  // Persiste les positions générées en arrière-plan (PUT parallèle)
  itemsToPersist.forEach(c => {
    api.put(`/api/collections/${c.id}`, { journalCanvas: c.journalCanvas })
       .catch(err => console.error('Persist journalCanvas failed for', c.id, err));
  });

  // Si de nouveaux items viennent d'être placés (upload, note, première init),
  // scroll en haut pour les rendre immédiatement visibles
  if (!isMobile && itemsToPersist.length > 0) {
    setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 100);
  }

  // Clic : ouvre note ou modale photo (désactivé pendant un drag)
  grid.querySelectorAll('.journal-item').forEach(el => {
    el.addEventListener('click', (e) => {
      if (_journalDragJustEnded) return;
      if (e.target.closest('.journal-remove-btn')) return;
      if (e.target.closest('.journal-size-picker')) return;     // ne pas ouvrir la modale au resize
      const id = el.dataset.id;
      const obj = state.collections.find(c => c.id === id);
      if (!obj) return;
      if (obj.type === 'note') openNoteModal(id);
      else openJournalPhotoModal(id);
    });
  });

  // Drag canvas (desktop + ADMIN seulement — public = lecture figée)
  if (!isMobile && IS_ADMIN) _bindJournalCanvasDrag(grid);

  // Picker de taille : clic sur un dot change la taille de l'item + persiste
  grid.querySelectorAll('.journal-size-picker .jsp-dot').forEach(dot => {
    // mousedown stoppé pour empêcher le drag de démarrer
    dot.addEventListener('mousedown', e => e.stopPropagation());
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      const item = dot.closest('.journal-item');
      if (!item) return;
      const newSize = dot.dataset.size;
      const id = item.dataset.id;
      const obj = state.collections.find(c => c.id === id);
      if (!obj || !_JOURNAL_SIZE_KEYS.includes(newSize)) return;
      // Reset toutes les classes size-* puis ajoute la nouvelle
      _JOURNAL_SIZE_KEYS.forEach(s => item.classList.remove(s));
      item.classList.add(newSize);
      // Mets à jour les dots actifs
      item.querySelectorAll('.jsp-dot').forEach(d =>
        d.classList.toggle('active', d.dataset.size === newSize)
      );
      // Clamp X si l'item dépasse maintenant le canvas (élargissement)
      const newW = _JOURNAL_SIZE_WIDTHS[newSize];
      const canvasW = grid.clientWidth;
      const currentX = parseFloat(item.dataset.canvasX) || 0;
      const currentY = parseFloat(item.dataset.canvasY) || 0;
      const maxX = Math.max(0, canvasW - newW);
      const clampedX = currentX > maxX ? _journalSnap(maxX) : currentX;
      if (clampedX !== currentX) {
        item.style.transform = `translate(${clampedX}px, ${currentY}px)`;
        item.dataset.canvasX = clampedX;
      }
      // Persiste {size, x clampé, y inchangé}
      obj.journalCanvas = {
        ...(obj.journalCanvas || {}),
        size: newSize,
        x: clampedX,
        y: currentY,
      };
      api.put(`/api/collections/${id}`, { journalCanvas: obj.journalCanvas })
         .catch(err => console.error('Persist resize failed for', id, err));
    });
  });

  // Bouton "premier plan" : passe l'item au-dessus de tous les autres (z-index max + 1)
  grid.querySelectorAll('.journal-size-picker .jsp-front').forEach(btn => {
    btn.addEventListener('mousedown', e => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const item = btn.closest('.journal-item');
      if (!item) return;
      const id = item.dataset.id;
      const obj = state.collections.find(c => c.id === id);
      if (!obj) return;
      // Cherche le z max parmi tous les items du Journal
      const allZ = state.collections
        .filter(x => x.journalCanvas && typeof x.journalCanvas.z === 'number')
        .map(x => x.journalCanvas.z);
      const newZ = (allZ.length ? Math.max(...allZ) : 0) + 1;
      item.style.zIndex = newZ;
      obj.journalCanvas = { ...(obj.journalCanvas || {}), z: newZ };
      api.put(`/api/collections/${id}`, { journalCanvas: obj.journalCanvas })
         .catch(err => console.error('Persist z failed for', id, err));
    });
  });

  // Bouton "×" sur les photos de contexte → suppression
  grid.querySelectorAll('.journal-remove-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id;
      const target = state.collections.find(c => c.id === id);
      if (!target) return;
      const isContext = target.type === 'journal-photo';
      const msg = isContext
        ? 'Retirer cette photo du Journal\u00a0?'
        : 'Retirer cet objet du Journal\u00a0? Il reste dans le Catalogue.';
      if (!await _ask(msg, { ok: 'Oui, retirer', cancel: 'Non' })) return;
      try {
        if (isContext) {
          // Photo de contexte : supprimée côté collections (plus d'autre usage).
          await api.del(`/api/collections/${id}`);
          state.collections = state.collections.filter(c => c.id !== id);
        } else {
          // V30 — Objet d'inventaire : on le retire juste du Journal, pas du Catalogue.
          await api.put(`/api/collections/${id}`, { inJournal: false, journalCanvas: null });
          target.inJournal = false;
          target.journalCanvas = null;
        }
        render();
      } catch (err) {
        console.error('Retirer du Journal failed:', err);
        _toast('\u00c7a a glissé. On réessaie\u2009? — ' + (err?.message || ''), { kind: 'warn' });
      }
    });
  });
}

// ── Drag-and-drop CANVAS du Journal (souris + snap 40px) ──────────────────
// Architecture : un mousedown sur un item démarre un drag potentiel.
// Un mousemove > 5px de seuil active le mode drag réel. mouseup persiste la
// nouvelle position si un drag a eu lieu, sinon laisse le clic naturel.
let _journalDragJustEnded = false;
let _journalCanvasDragInited = false;

// État du drag courant (module-level pour partage entre handlers)
let _jcDrag = {
  el: null,
  startMouseX: 0,
  startMouseY: 0,
  startItemX: 0,
  startItemY: 0,
  isDragging: false,
};

function _onJournalItemMouseDown(e) {
  if (e.button !== 0) return;
  if (e.target.closest('.journal-remove-btn')) return;
  if (e.target.closest('.journal-size-picker')) return;     // ne pas démarrer le drag depuis le picker
  const el = e.currentTarget;
  _jcDrag.el = el;
  _jcDrag.startMouseX = e.clientX;
  _jcDrag.startMouseY = e.clientY;
  _jcDrag.startItemX = parseFloat(el.dataset.canvasX) || 0;
  _jcDrag.startItemY = parseFloat(el.dataset.canvasY) || 0;
  _jcDrag.isDragging = false;
  // Empêche la sélection texte / le drag natif d'image
  e.preventDefault();
}

function _onJournalDocMouseMove(e) {
  if (!_jcDrag.el) return;
  const dx = e.clientX - _jcDrag.startMouseX;
  const dy = e.clientY - _jcDrag.startMouseY;
  if (!_jcDrag.isDragging && Math.hypot(dx, dy) > 5) {
    _jcDrag.isDragging = true;
    _jcDrag.el.classList.add('journal-dragging');
    document.body.style.userSelect = 'none';
  }
  if (_jcDrag.isDragging) {
    const rawX = _jcDrag.startItemX + dx;
    const rawY = _jcDrag.startItemY + dy;
    const snapX = _journalSnap(rawX);
    const snapY = _journalSnap(Math.max(0, rawY));
    _jcDrag.el.style.transform = `translate(${snapX}px, ${snapY}px)`;
    _jcDrag.el.dataset.canvasX = snapX;
    _jcDrag.el.dataset.canvasY = snapY;
  }
}

function _onJournalDocMouseUp() {
  if (!_jcDrag.el) return;
  if (_jcDrag.isDragging) {
    const id = _jcDrag.el.dataset.id;
    const x = parseFloat(_jcDrag.el.dataset.canvasX);
    const y = parseFloat(_jcDrag.el.dataset.canvasY);
    const obj = state.collections.find(c => c.id === id);
    if (obj) {
      obj.journalCanvas = { ...(obj.journalCanvas || { size: 'size-2' }), x, y };
      api.put(`/api/collections/${id}`, { journalCanvas: obj.journalCanvas })
         .catch(err => console.error('Persist drag failed for', id, err));
    }
    _jcDrag.el.classList.remove('journal-dragging');
    document.body.style.userSelect = '';
    _journalDragJustEnded = true;
    setTimeout(() => { _journalDragJustEnded = false; }, 200);
  }
  _jcDrag.el = null;
  _jcDrag.isDragging = false;
}

function _bindJournalCanvasDrag(grid) {
  // Bind item-level mousedown sur les nouveaux .journal-item
  grid.querySelectorAll('.journal-item').forEach(el => {
    el.addEventListener('mousedown', _onJournalItemMouseDown);
  });
  // Bind document-level move/up une seule fois
  if (!_journalCanvasDragInited) {
    document.addEventListener('mousemove', _onJournalDocMouseMove);
    document.addEventListener('mouseup', _onJournalDocMouseUp);
    _journalCanvasDragInited = true;
  }
}

function renderGallery(filtered) {
  const grid = document.getElementById('galleryGrid');
  if (!grid) return;

  // Stop previous parallax loop
  _galleryItems = [];
  if (_galleryRafId) { cancelAnimationFrame(_galleryRafId); _galleryRafId = null; }

  // Les notes ne sont plus affichées dans la Dérive — exclusivement des objets
  let items = (filtered || state.collections).filter(c => c.type !== 'note');

  // Shuffle si actif — réordonner selon l'ordre mémorisé ou en créer un nouveau
  if (state.galleryShuffled) {
    if (state._shuffleOrder && state._shuffleOrder.length) {
      // Réappliquer l'ordre mémorisé (filtre peut réduire le tableau)
      const idxMap = new Map(state._shuffleOrder.map((id, i) => [id, i]));
      items = [...items].sort((a, b) => (idxMap.get(a.id) ?? 9999) - (idxMap.get(b.id) ?? 9999));
    } else {
      items = _shuffleArray(items);
      state._shuffleOrder = items.map(c => c.id);
    }
  }

  // Mettre à jour le bouton shuffle
  const shuffleBtn = document.getElementById('deriveShuffleBtn');
  if (shuffleBtn) shuffleBtn.classList.toggle('active', state.galleryShuffled);
  if (!items.length) {
    grid.innerHTML = '<div class="gallery-empty">Aucun objet à afficher.</div>';
    return;
  }

  grid.classList.remove('g-has-hover');
  grid.innerHTML = '';

  items.forEach(c => {
    const item = document.createElement('div');
    item.className = 'gallery-item';
    item.dataset.id = c.id;
    item.dataset.cat = c.category || '';

    const pose = _galleryPose(c.id);
    item.style.setProperty('--nr', `${pose.rot}deg`);
    item.style.setProperty('--ns', pose.scale);

    const src = c.photos?.[0] ? photoUrl(c.photos[0]) : null;
    const bookmarkBtn = `<button class="card-bookmark-btn gallery-bookmark-btn${c.bookmarked ? ' bookmarked' : ''}" data-id="${c.id}" title="${c.bookmarked ? 'Retirer des favoris' : 'Coup de cœur'}">${_asteriskSVG()}</button>`;
    if (src) {
      const isPng = c.photos[0].toLowerCase().endsWith('.png') || c.photos[0].includes('detour');
      if (isPng) item.classList.add('g-detoured');
      item.innerHTML = `${bookmarkBtn}<img src="${src}" alt="${esc(c.name||'')}" draggable="false">`;
    } else {
      const bg = getVerbeBgColor(c.category);
      item.innerHTML = `${bookmarkBtn}<div class="gallery-ph" style="background:${bg}18">◻</div>`;
    }

    grid.appendChild(item);
    _galleryItems.push({ el: item, id: c.id, category: c.category || '', rot: pose.rot });
  });

  _bindGalleryEvents();
  // Démarre immédiatement la physique — les dimensions seront re-mesurées via les img.onload
  _initNueePhysics();
}

// ══ Moteur physique Nuée ═══════════════════════════════════════════════════
// Accès DOM direct via style.transform, aucun state React, ~60fps.
// Pause automatique quand #detailModal est ouvert.
// ═══════════════════════════════════════════════════════════════════════════
function _initNueePhysics() {
  const viewport = document.getElementById('galleryScroll');
  const surface  = document.getElementById('galleryGrid');
  if (!viewport || !surface) return;
  _nueeViewport = viewport;
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;

  // Construire les corps physiques à partir des .gallery-item (hors notes)
  _nueeBodies = [];
  const nodes = surface.querySelectorAll('.gallery-item:not(.g-note)');
  nodes.forEach((el) => {
    // Taille réduite de moitié sur mobile pour que la nuée fonctionne dans un petit viewport
    const isMobile = window.innerWidth < 520;
    const w = isMobile ? 100 : 200, h = isMobile ? 100 : 200;
    const x = Math.random() * Math.max(10, vw - w);
    const y = Math.random() * Math.max(10, vh - h);
    // Vélocité de base augmentée avec plancher — aucun objet ne reste figé
    const MIN_V = 0.35;
    const rawVx = (Math.random() - 0.5) * 2.0;
    const rawVy = (Math.random() - 0.5) * 2.0;
    const vx = Math.abs(rawVx) < MIN_V ? (rawVx >= 0 ? MIN_V : -MIN_V) : rawVx;
    const vy = Math.abs(rawVy) < MIN_V ? (rawVy >= 0 ? MIN_V : -MIN_V) : rawVy;
    const rot   = parseFloat(el.style.getPropertyValue('--nr')) || 0;
    const scale = parseFloat(el.style.getPropertyValue('--ns')) || 1;
    const body = { el, x, y, vx, vy, w, h, rot, scale, boost: 1 };
    _nueeBodies.push(body);
    el.style.position = 'absolute';
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.transform = `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${scale * _nueeZoom})`;

    // Hover = boost ; mouseleave géré par le decay du tick
    el.addEventListener('mouseenter', () => { body.boost = 3.5; });
  });

  // Mesure la taille réelle de chaque body après que les images sont chargées
  const measureAll = () => {
    _nueeBodies.forEach((b) => {
      const r = b.el.getBoundingClientRect();
      if (r.width && r.height) { b.w = r.width; b.h = r.height; }
    });
  };
  // Deux passes : maintenant + après chargement des images
  measureAll();
  surface.querySelectorAll('img').forEach((img) => {
    if (!img.complete) img.addEventListener('load', measureAll, { once: true });
  });

  // Démarrer la boucle
  if (_galleryRafId) cancelAnimationFrame(_galleryRafId);
  _galleryRafId = requestAnimationFrame(_nueeTick);
}

function _nueeTick() {
  _galleryRafId = requestAnimationFrame(_nueeTick);
  if (!_nueeViewport || !_nueeBodies.length) return;
  // Pause quand la fiche produit est ouverte
  const detail = document.getElementById('detailModal');
  if (detail && detail.style.display !== 'none' && detail.style.display !== '') return;

  const vw = _nueeViewport.clientWidth  || window.innerWidth;
  const vh = _nueeViewport.clientHeight || window.innerHeight;
  const M  = 150;

  // 1. Avance chaque corps + wrap-around hors-champ (stable, simple)
  for (const b of _nueeBodies) {
    if (b.boost > 1) b.boost = Math.max(1, 1 + (b.boost - 1) * 0.94);

    b.x += b.vx * b.boost;
    b.y += b.vy * b.boost;

    // Wrap-around : sort d'un côté → réapparaît de l'autre
    if (b.x > vw + M)       b.x = -M;
    else if (b.x < -M)      b.x = vw + M;
    if (b.y > vh + M)       b.y = -M;
    else if (b.y < -M)      b.y = vh + M;
  }

  // 2. Collisions AABB entre paires — échange des vélocités
  const n = _nueeBodies.length;
  for (let i = 0; i < n; i++) {
    const a = _nueeBodies[i];
    for (let j = i + 1; j < n; j++) {
      const b = _nueeBodies[j];
      if (a.x < b.x + b.w && a.x + a.w > b.x &&
          a.y < b.y + b.h && a.y + a.h > b.y) {
        // Échange des vélocités (rebond élastique simplifié)
        const tvx = a.vx, tvy = a.vy;
        a.vx = b.vx; a.vy = b.vy;
        b.vx = tvx;  b.vy = tvy;
        // Sépare légèrement pour éviter le collage
        const cxA = a.x + a.w / 2, cyA = a.y + a.h / 2;
        const cxB = b.x + b.w / 2, cyB = b.y + b.h / 2;
        const dx = cxA - cxB, dy = cyA - cyB;
        const mag = Math.hypot(dx, dy) || 1;
        const push = 0.6;
        a.x += (dx / mag) * push; a.y += (dy / mag) * push;
        b.x -= (dx / mag) * push; b.y -= (dy / mag) * push;
      }
    }
  }

  // 3. Applique au DOM (une seule écriture par corps) — scale = pose × zoom global
  for (const b of _nueeBodies) {
    b.el.style.transform = `translate(${b.x}px, ${b.y}px) rotate(${b.rot}deg) scale(${b.scale * _nueeZoom})`;
  }
}

function _stopNueePhysics() {
  if (_galleryRafId) { cancelAnimationFrame(_galleryRafId); _galleryRafId = null; }
  _nueeBodies = [];
}

function _bindGalleryEvents() {
  _galleryItems.forEach(({ el, id }) => {
    el.addEventListener('click', (e) => {
      // Ignorer les clics sur le bouton bookmark (géré séparément)
      if (e.target.closest('.gallery-bookmark-btn')) return;
      openDetail(id);
    });
    const bmBtn = el.querySelector('.gallery-bookmark-btn');
    if (bmBtn) {
      bmBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await toggleBookmark(id);
        // Mise à jour visuelle immédiate
        const col = state.collections.find(c => c.id === id);
        if (col) {
          bmBtn.classList.toggle('bookmarked', !!col.bookmarked);
          bmBtn.title = col.bookmarked ? 'Retirer des favoris' : 'Coup de cœur';
        }
      });
    }
  });
}

// ── Notes dans la Dérive Nuée : Drag & Drop + Édition + Suppression ──
// Réutilise les mêmes fonctions (openNoteModal, saveNote, deleteNote) que l'Inventaire
// → state partagé, sync automatique via render()
function _initGalleryNoteInteractions(grid, items) {
  let _dragNoteId = null;

  grid.querySelectorAll('.gallery-item.g-note').forEach(noteEl => {
    // Drag start — marquer la note comme en cours de drag
    noteEl.addEventListener('dragstart', e => {
      _dragNoteId = noteEl.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-note-id', _dragNoteId);
      requestAnimationFrame(() => noteEl.classList.add('note-dragging'));
    });
    noteEl.addEventListener('dragend', () => {
      noteEl.classList.remove('note-dragging');
      grid.querySelectorAll('.note-drop-after').forEach(t => t.classList.remove('note-drop-after'));
      _dragNoteId = null;
    });
    // Clic sur la note = ouvre la modale d'édition (comme en Inventaire)
    noteEl.addEventListener('click', e => {
      if (e.target.closest('.card-note-drag-handle')) return; // ignorer clic sur poignée
      if (!e.defaultPrevented) openNoteModal(noteEl.dataset.id);
    });
    // Bouton ··· = ouvre la modale
    noteEl.querySelector('.card-note-menu-btn')?.addEventListener('click', e => {
      e.stopPropagation();
      openNoteModal(noteEl.dataset.id);
    });
  });

  // Drop targets : tous les gallery-item (objets + autres notes)
  // Indicateur unifié : ligne horizontale au-dessus ou en-dessous de la cible
  grid.querySelectorAll('.gallery-item').forEach(galItem => {
    galItem.addEventListener('dragover', e => {
      if (!_dragNoteId) return;
      if (galItem.dataset.id === _dragNoteId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = galItem.getBoundingClientRect();
      const isAbove = e.clientY < rect.top + rect.height / 2;
      grid.querySelectorAll('.note-drop-above, .note-drop-below')
        .forEach(t => t.classList.remove('note-drop-above', 'note-drop-below'));
      galItem.classList.add(isAbove ? 'note-drop-above' : 'note-drop-below');
      galItem.dataset.dropPos = isAbove ? 'above' : 'below';
    });
    galItem.addEventListener('dragleave', () => {
      galItem.classList.remove('note-drop-above', 'note-drop-below');
      delete galItem.dataset.dropPos;
    });
    galItem.addEventListener('drop', async e => {
      if (!_dragNoteId) return;
      if (!e.dataTransfer.types.includes('application/x-note-id')) return;
      e.preventDefault();
      const dropPos = galItem.dataset.dropPos || 'below';
      galItem.classList.remove('note-drop-above', 'note-drop-below');
      delete galItem.dataset.dropPos;

      const dropTargetId = galItem.dataset.id;
      const itemIdx = items.findIndex(c => c.id === dropTargetId);
      let newPos;
      if (itemIdx >= 0 && items[itemIdx]?.type !== 'note') {
        newPos = dropPos === 'above' ? itemIdx : itemIdx + 1;
      } else {
        const targetNote = state.collections.find(c => c.id === dropTargetId && c.type === 'note');
        const pos = targetNote?.notePos ?? 0;
        newPos = dropPos === 'above' ? pos - 0.5 : pos + 0.5;
      }

      const note = state.collections.find(c => c.id === _dragNoteId);
      if (note) {
        note.notePos = newPos;
        try { await api.put(`/api/collections/${_dragNoteId}`, { notePos: newPos }); }
        catch(err) { console.warn('Gallery note drag save failed:', err); }
        render();
      }
    });
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// DIORAMA — Canvas interactif façon "Les Sims"
// L'utilisateur glisse des PNG détourés de sa bibliothèque sur des décors
// d'intérieurs historiques. Manipulation : move, resize, rotate, z-index.
// Pan+Zoom via D3 (même pattern que Constellation). Persistance localStorage.
// ══════════════════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════════════
// DIORAMA — Gestionnaire de collection persistante (IndexedDB)
// 20 slots sauvegardés + 1 fond temporaire (URL.createObjectURL, non persisté).
// ══════════════════════════════════════════════════════════════════════════
const DIO_SLOT_COUNT = 20;
const DIO_DB_NAME = 'charchives_diorama_db';
const DIO_DB_VERSION = 1;
const DIO_STORE = 'slots';
let _dioDB = null;
const _dioSlotURLs = new Map();   // id → objectURL (libéré au déchargement)
let _dioTempURL = null;            // URL du fond temporaire courant

function _dioOpenDB() {
  if (_dioDB) return Promise.resolve(_dioDB);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DIO_DB_NAME, DIO_DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(DIO_STORE)) {
        db.createObjectStore(DIO_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => { _dioDB = req.result; resolve(_dioDB); };
    req.onerror = () => reject(req.error);
  });
}
async function _dioSlotPut(id, blob) {
  const db = await _dioOpenDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DIO_STORE, 'readwrite');
    tx.objectStore(DIO_STORE).put({ id, blob, savedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function _dioSlotGet(id) {
  const db = await _dioOpenDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DIO_STORE, 'readonly');
    const req = tx.objectStore(DIO_STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
async function _dioSlotDelete(id) {
  const db = await _dioOpenDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DIO_STORE, 'readwrite');
    tx.objectStore(DIO_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function _dioSlotsAll() {
  const db = await _dioOpenDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DIO_STORE, 'readonly');
    const req = tx.objectStore(DIO_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// Fabrique un objectURL pour un blob stocké, en le cachant le temps de la session
function _dioSlotURL(id, blob) {
  if (_dioSlotURLs.has(id)) return _dioSlotURLs.get(id);
  const url = URL.createObjectURL(blob);
  _dioSlotURLs.set(id, url);
  return url;
}

// Petite notification toast (design brutalisme, éphémère)
function _dioToast(msg) {
  let t = document.getElementById('dioToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'dioToast';
    t.className = 'dio-toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._hideTimer);
  t._hideTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// Compat : legacy code référencait DIORAMA_DECORS (sélecteur statique). Conservé vide.
const DIORAMA_DECORS = [];

let _dioZoom = null;
let _dioSelectedItem = null;

// Bind des getters/setters dynamiques sur state.diorama.items et .nextZ.
// Ils pointent vers state.diorama.byBackdrop[backdropSlotId || '__temp__'] :
// chaque fond a sa propre composition, transparente pour tout le code existant
// qui lit/écrit state.diorama.items ou .nextZ directement.
function _dioBindStateGetters() {
  if (!state.diorama) return;
  // Si déjà bindé, ne rien faire (idempotent)
  const desc = Object.getOwnPropertyDescriptor(state.diorama, 'items');
  if (desc && desc.get) return;

  // S'assure que byBackdrop existe
  state.diorama.byBackdrop = state.diorama.byBackdrop || {};

  function ensureSlot(self) {
    const k = self.backdropSlotId || '__temp__';
    self.byBackdrop = self.byBackdrop || {};
    if (!self.byBackdrop[k]) self.byBackdrop[k] = { items: [], nextZ: 1 };
    return self.byBackdrop[k];
  }

  Object.defineProperty(state.diorama, 'items', {
    configurable: true,
    enumerable: true,
    get() { return ensureSlot(this).items; },
    set(v) { ensureSlot(this).items = v; }
  });
  Object.defineProperty(state.diorama, 'nextZ', {
    configurable: true,
    enumerable: true,
    get() { return ensureSlot(this).nextZ; },
    set(v) { ensureSlot(this).nextZ = v; }
  });
}

function _dioLoad() {
  try { const s = localStorage.getItem('charchives_diorama'); if (s) state.diorama = JSON.parse(s); }
  catch(e) { /* ignore */ }
  if (!state.diorama) state.diorama = {};
  // Défauts pour les anciens states
  if (!state.diorama.mode) state.diorama.mode = 'nouvelle';
  if (!Array.isArray(state.diorama.savedCompositions)) state.diorama.savedCompositions = [];
  if (!state.diorama.byBackdrop) state.diorama.byBackdrop = {};
  // Migration : ancien state avec items/nextZ flat → on les pousse dans
  // byBackdrop[currentSlot]. Évite la perte des compositions existantes.
  if (Array.isArray(state.diorama.items)) {
    const key = state.diorama.backdropSlotId || '__temp__';
    if (!state.diorama.byBackdrop[key]) {
      state.diorama.byBackdrop[key] = {
        items: state.diorama.items,
        nextZ: state.diorama.nextZ || 1
      };
    }
    delete state.diorama.items;
    delete state.diorama.nextZ;
  }
  _dioBindStateGetters();
}

function _dioSave() {
  try {
    // On exclut items/nextZ du JSON (ce sont des GETTERS pointant vers
    // byBackdrop[currentSlot]) — sinon doublon et désynchro au reload.
    const out = {};
    for (const k of Object.keys(state.diorama)) {
      if (k === 'items' || k === 'nextZ') continue;
      out[k] = state.diorama[k];
    }
    localStorage.setItem('charchives_diorama', JSON.stringify(out));
  } catch(e) { /* ignore */ }
}

// ─────────────────────────────────────────────────────────────
// DIORAMA — Détection automatique de transparence (PNG détouré)
//
// Le filtre par extension `.png` ne suffit pas : "la plupart des PNG du projet
// ont un fond" (cf. commentaire sur imageMode plus haut). On vérifie donc le
// canal alpha en samplant l'image dans un canvas 64×64. Un PNG est considéré
// "détouré" s'il a au moins 5% de pixels alpha < 250.
//
// Le résultat est mis en cache (Map en mémoire) pour éviter de re-tester à
// chaque render. La cache stocke soit une Promise (vérif en cours), soit un
// boolean (résultat final).
//
// Si imageMode === 'cutout' (tag explicite dans les données), on bypasse le
// test et on fait confiance à photos[0].
const _dioAlphaCache = new Map(); // filename → Promise<bool> | bool

function _dioCheckTransparent(filename) {
  const cached = _dioAlphaCache.get(filename);
  if (cached !== undefined) return Promise.resolve(cached);
  const url = photoUrl(filename);
  const promise = new Promise(resolve => {
    const img = new Image();
    // crossOrigin uniquement si URL externe (Cloudinary). Pour /uploads/ on
    // est same-origin et activer crossOrigin déclencherait une requête CORS
    // potentiellement bloquée par le serveur.
    if (url.startsWith('http') && !url.startsWith(location.origin)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const W = 64, H = 64;
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
        const data = ctx.getImageData(0, 0, W, H).data;
        let transparent = 0;
        const total = W * H;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 250) transparent++;
        }
        resolve(transparent / total > 0.05);
      } catch (e) {
        // Canvas tainted (CORS) ou autre erreur → on assume "avec fond"
        // (plus safe d'exclure que d'inclure une image douteuse)
        console.warn('[diorama] alpha check failed:', filename, e);
        resolve(false);
      }
    };
    img.onerror = () => resolve(false);
    img.src = url;
  }).then(result => {
    _dioAlphaCache.set(filename, result);
    return result;
  });
  _dioAlphaCache.set(filename, promise);
  return promise;
}

// Helper sync : retourne la photo "détourée" d'un objet pour le Diorama.
// - imageMode === 'cutout' → photos[0] (tag explicite, on fait confiance)
// - sinon → le premier PNG dont la transparence a été VÉRIFIÉE (cache hit
//   avec valeur === true). Les PNG non encore vérifiés ou opaques sont
//   ignorés. La vérif est lancée par renderDiorama() qui re-rend ensuite.
function _dioPhotoFor(c) {
  // Nouveau : c.cutout (PNG détouré auto) est prioritaire et bypass l'alpha check.
  if (c && c.cutout) return c.cutout;
  const photos = (c && c.photos) || [];
  if (!photos.length) return null;
  if (c.imageMode === 'cutout') return photos[0];
  for (const p of photos) {
    if (!p || !p.toLowerCase().endsWith('.png')) continue;
    if (_dioAlphaCache.get(p) === true) return p;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────
// Match étendu pour la barre "Filtrer" du Diorama : on cherche dans le nom,
// l'intention (category), la sous-catégorie, les mots-clés, et tous les
// attributs (matières/couleurs/origine/etc.). Permet aux suggestions
// (matière/couleur/intention) de réellement filtrer la lib.
function _dioMatchSearch(c, q) {
  if (!q) return true;
  const a = c.attributes || {};
  const haystack = [
    c.name,
    c.category,
    c.subcategory,
    ...(c.keywords || []),
    ...(a.matieres   || []),
    ...(a.couleurs   || []),
    ...(a.origine    || []),
    ...(a.etat_traces|| []),
    ...(a.usage      || []),
    ...(a.motifs     || []),
  ].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(q);
}

// Collecte tous les termes uniques exploitables comme suggestions, depuis
// les objets effectivement présents dans la lib Diorama (PNG sans fond).
function _dioCollectTerms() {
  const set = new Set();
  state.collections.forEach(c => {
    if (c.type === 'note' || c.type === 'fragment' || c.type === 'journal-photo') return;
    if (!_dioPhotoFor(c)) return;
    const push = v => {
      if (!v) return;
      const t = String(v).trim();
      if (t.length >= 2) set.add(t);
    };
    push(c.category);
    push(c.subcategory);
    (c.keywords || []).forEach(push);
    const a = c.attributes || {};
    (a.matieres   || []).forEach(push);
    (a.couleurs   || []).forEach(push);
    (a.origine    || []).forEach(push);
    (a.etat_traces|| []).forEach(push);
    (a.usage      || []).forEach(push);
    (a.motifs     || []).forEach(push);
  });
  return [...set];
}

// Pioche 6 suggestions au hasard et les rend dans #dioSuggestions.
// Le rendu n'est fait qu'une fois par session de vue (skip si déjà rempli)
// pour ne pas re-shuffler à chaque keystroke dans la barre Filtrer.
function _dioRenderSuggestions() {
  const container = document.getElementById('dioSuggestions');
  if (!container) return;
  if (container.children.length) return; // déjà rendu

  const terms = _dioCollectTerms();
  if (!terms.length) { container.innerHTML = ''; return; }

  // Mélange Fisher-Yates (suffisant pour 50-200 termes)
  const shuffled = terms.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const picks = shuffled.slice(0, 6);

  container.innerHTML = picks
    .map(t => `<button class="diorama-sidebar-suggestion" type="button" data-term="${esc(t)}">${esc(t)}</button>`)
    .join('');

  container.querySelectorAll('.diorama-sidebar-suggestion').forEach(btn => {
    btn.addEventListener('click', () => {
      const search = document.getElementById('dioSearch');
      if (search) {
        search.value = btn.dataset.term;
        renderDiorama();
      }
    });
  });
}

// ─────────────────────────────────────────────────────────────
// Preview agrandie (6×) de l'objet de la bibliothèque latérale.
// Au clic sur une vignette → l'image détourée s'affiche au centre de l'écran,
// flottant sur le fond translucide — PAS de card/rectangle blanc derrière,
// uniquement le PNG sans fond. L'image est draggable : on peut la glisser
// directement vers la scène depuis cet état agrandi (l'overlay se masque
// au début du drag pour laisser voir la scène).
// Click ailleurs / Escape / drag → ferme.
function _dioShowLibPreview(col, photoSrc, sourceWidth) {
  _dioHideLibPreview(); // ferme un éventuel preview précédent
  const overlay = document.createElement('div');
  overlay.className = 'dio-lib-preview-overlay';
  overlay.innerHTML = `
    <button class="dio-lib-preview-close" type="button" aria-label="Fermer">×</button>
    <img class="dio-lib-preview-img" src="${esc(photoSrc)}" alt="${esc(col.name||'')}" draggable="true">
    <div class="dio-lib-preview-name">${esc(col.name||'')}</div>`;
  // Largeur cible = 6× la vignette source
  overlay.style.setProperty('--dio-preview-w', `${Math.round((sourceWidth || 100) * 6)}px`);
  document.body.appendChild(overlay);
  // Click sur l'overlay (mais PAS sur l'image elle-même) → ferme
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.classList.contains('dio-lib-preview-close')) {
      _dioHideLibPreview();
    }
  });
  // Drag de l'image depuis la preview → drop sur la scène crée l'objet.
  // On masque l'overlay au tick suivant (le browser a déjà capturé le ghost
  // image pour le drag visuel).
  const img = overlay.querySelector('.dio-lib-preview-img');
  if (img) {
    img.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', col.id);
      e.dataTransfer.effectAllowed = 'copy';
      requestAnimationFrame(() => _dioHideLibPreview());
    });
  }
  // Esc → ferme
  const escHandler = (e) => {
    if (e.key === 'Escape') {
      _dioHideLibPreview();
      window.removeEventListener('keydown', escHandler);
    }
  };
  window.addEventListener('keydown', escHandler);
  overlay._escHandler = escHandler;
}

function _dioHideLibPreview() {
  const overlay = document.querySelector('.dio-lib-preview-overlay');
  if (!overlay) return;
  if (overlay._escHandler) window.removeEventListener('keydown', overlay._escHandler);
  overlay.remove();
}

// ─────────────────────────────────────────────────────────────
// Compositions enregistrées — persistées avec state.diorama dans localStorage
// via _dioSave. Pas d'IndexedDB (les compositions sont des objets JSON légers :
// uniquement les positions/scales des items, pas les images elles-mêmes).
function _dioSaveComposition() {
  state.diorama.savedCompositions = state.diorama.savedCompositions || [];
  const defaultName = `Composition ${state.diorama.savedCompositions.length + 1}`;
  const name = prompt('Nom de la composition ?', defaultName);
  if (name === null) return; // user annulé
  const finalName = (name || '').trim() || defaultName;
  state.diorama.savedCompositions.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: finalName,
    items: JSON.parse(JSON.stringify(state.diorama.items)),
    backdropSlotId: state.diorama.backdropSlotId || null,
    backdropCredit: state.diorama.backdropCredit || '',
    nextZ: state.diorama.nextZ || 1,
    savedAt: Date.now()
  });
  _dioSave();
  _dioToast(`Composition "${finalName}" enregistrée`);
}

async function _dioRenderGallery() {
  const gallery = document.getElementById('dioGallery');
  if (!gallery) return;
  const saves = state.diorama.savedCompositions || [];
  if (!saves.length) {
    gallery.innerHTML = `<div class="diorama-gallery-empty">Aucune composition enregistrée pour le moment.<br>Crée une scène en mode "Nouvelle composition" puis clique sur "Enregistrer".</div>`;
    return;
  }
  // Plus récentes en premier
  const sorted = saves.slice().sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

  // Construit les cards en parallèle (récupération async des backdrops IndexedDB).
  // Affiche un placeholder en attendant que toutes les previews soient prêtes.
  gallery.innerHTML = `<div class="diorama-gallery-empty">Chargement…</div>`;
  const cards = await Promise.all(sorted.map(_dioBuildGalleryCard));
  gallery.innerHTML = '';
  cards.forEach(card => gallery.appendChild(card));

  gallery.querySelectorAll('.diorama-gallery-restore').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.closest('.diorama-gallery-card').dataset.id;
      _dioRestoreComposition(id);
    });
  });
  gallery.querySelectorAll('.diorama-gallery-delete').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.closest('.diorama-gallery-card').dataset.id;
      _dioDeleteComposition(id);
    });
  });
}

// Construit une card de galerie avec preview visuelle : fond (récupéré depuis
// IndexedDB) + objets posés (en positionnement absolu, % du backdrop natural
// pour rester proportionnel à l'image source quel que soit le zoom de la card).
async function _dioBuildGalleryCard(save) {
  const card = document.createElement('div');
  card.className = 'diorama-gallery-card';
  card.dataset.id = save.id;

  // Récupère le blob du backdrop depuis IndexedDB + ses dimensions naturelles
  let bdUrl = null, bdW = 1200, bdH = 800;
  if (save.backdropSlotId) {
    try {
      const slot = await _dioSlotGet(save.backdropSlotId);
      if (slot?.blob) {
        bdUrl = _dioSlotURL(save.backdropSlotId, slot.blob);
        // Mesure les dimensions natives via Image preload
        await new Promise(resolve => {
          const img = new Image();
          img.onload = () => {
            if (img.naturalWidth)  bdW = img.naturalWidth;
            if (img.naturalHeight) bdH = img.naturalHeight;
            resolve();
          };
          img.onerror = resolve; // fallback dims par défaut
          img.src = bdUrl;
        });
      }
    } catch (e) { /* ignore — preview sans backdrop */ }
  }

  // Reproduit chaque item en position absolute, exprimé en % du backdrop.
  // Comme le backdrop dans la card est à width:100%, les % collent au scaling.
  const itemsHTML = save.items.map(item => {
    const col = state.collections.find(c => c.id === item.collectionId);
    const photo = col ? _dioPhotoFor(col) : null;
    if (!col || !photo) return '';
    const widthScene = 120 * item.scale;        // largeur en coords scène
    return `<img class="dgcp-item" src="${photoUrl(photo)}" alt="" style="
      left:${(item.x / bdW) * 100}%;
      top:${(item.y / bdH) * 100}%;
      width:${(widthScene / bdW) * 100}%;
      transform:rotate(${item.rotation || 0}deg);
      z-index:${item.zIndex || 1};
    ">`;
  }).join('');

  const date = new Date(save.savedAt).toLocaleDateString('fr-FR', {
    day: '2-digit', month: 'short', year: 'numeric'
  });

  card.innerHTML = `
    <div class="dgcp" style="aspect-ratio: ${bdW} / ${bdH};">
      ${bdUrl
        ? `<img class="dgcp-backdrop" src="${bdUrl}" alt="" loading="lazy">`
        : `<div class="dgcp-empty">Fond manquant</div>`
      }
      ${itemsHTML}
    </div>
    <div class="diorama-gallery-name">${esc(save.name)}</div>
    <div class="diorama-gallery-meta">${save.items.length} objet${save.items.length > 1 ? 's' : ''} · ${date}</div>
    <div class="diorama-gallery-actions">
      <button class="diorama-gallery-restore" type="button">Restaurer</button>
      <button class="diorama-gallery-delete" type="button">Supprimer</button>
    </div>
  `;
  return card;
}

function _dioRestoreComposition(id) {
  const save = (state.diorama.savedCompositions || []).find(s => s.id === id);
  if (!save) return;
  // IMPORTANT : on change le backdropSlotId AVANT d'assigner items/nextZ,
  // car ces deux sont des GETTERS qui pointent vers byBackdrop[backdropSlotId].
  // Sans ça, les items iraient dans l'ancien slot.
  state.diorama.backdropSlotId = save.backdropSlotId || null;
  state.diorama.backdropCredit = save.backdropCredit || '';
  state.diorama.items = JSON.parse(JSON.stringify(save.items));
  state.diorama.nextZ = save.nextZ || 1;
  state.diorama.mode = 'nouvelle'; // bascule vers la scène
  _dioSave();
  // Force le re-rendu de la décor bar (pour re-sélectionner le bon slot)
  const decBar = document.getElementById('dioDecorBar');
  if (decBar) decBar.innerHTML = ''; // forcera _dioRenderDecorBar dans renderDiorama
  renderDiorama();
  _dioToast(`Composition "${save.name}" restaurée`);
}

async function _dioDeleteComposition(id) {
  const save = (state.diorama.savedCompositions || []).find(s => s.id === id);
  if (!save) return;
  if (!await _ask(`Oublier la composition « ${save.name} »\u00a0?`, { ok: 'Oui, oublier', cancel: 'Non' })) return;
  state.diorama.savedCompositions = (state.diorama.savedCompositions || []).filter(s => s.id !== id);
  _dioSave();
  _dioRenderGallery();
  _dioToast('Composition oubliée');
}

// Crée un élément `.diorama-lib-item` cliquable + draggable pour la sidebar.
// Factorisé pour pouvoir le réutiliser dans la sidebar gauche ET la droite.
function _dioMakeLibItem(c) {
  const photo = _dioPhotoFor(c);
  const el = document.createElement('div');
  el.className = 'diorama-lib-item';
  el.draggable = true;
  el.innerHTML = `<img src="${photoUrl(photo)}" alt="${esc(c.name||'')}"><div class="dio-lib-name">${esc(c.name||'')}</div>`;
  const imgEl = el.querySelector('img');
  el.addEventListener('dragstart', e => {
    e.dataTransfer.setData('text/plain', c.id);
    e.dataTransfer.effectAllowed = 'copy';
    // Ghost image = juste le PNG détouré, sans le label ni le cadre de la card.
    // Sinon le browser capture toute la card (image + texte) → un rectangle
    // apparaît pendant le drag (bug rapporté Charlotte).
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      const r = imgEl.getBoundingClientRect();
      try {
        e.dataTransfer.setDragImage(imgEl, r.width / 2, r.height / 2);
      } catch (_) { /* certains browsers refusent — fallback : ghost par défaut */ }
    }
    requestAnimationFrame(() => el.classList.add('dragging'));
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  // Click sur la vignette → preview 6× (HTML5 : click n'est PAS émis après
  // un drag réussi, donc pas de conflit avec le drag-and-drop vers la scène).
  el.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    _dioShowLibPreview(c, photoUrl(photo), rect.width);
  });
  return el;
}

// Rend la liste des objets dans une sidebar, organisée en sections par
// intention. `verbeNames` est la liste ordonnée des intentions à afficher
// dans cette colonne. Les objets sans intention reconnue sont regroupés
// sous "Autres" en fin de colonne (uniquement dans la dernière sidebar).
function _dioRenderSidebarList(container, items, verbeNames, includeOrphans) {
  if (!container) return;
  container.innerHTML = '';
  // Group items by intention
  const byIntention = new Map();
  const orphans = [];
  items.forEach(c => {
    const cat = c.category;
    if (cat && verbeNames.includes(cat)) {
      if (!byIntention.has(cat)) byIntention.set(cat, []);
      byIntention.get(cat).push(c);
    } else if (!verbeNames.length || !cat) {
      orphans.push(c);
    } else {
      // l'objet appartient à une autre colonne, on l'ignore ici
    }
  });
  // Render section par section dans l'ordre des verbes
  verbeNames.forEach(name => {
    const itemsOfIntent = byIntention.get(name);
    if (!itemsOfIntent || !itemsOfIntent.length) return;
    const section = document.createElement('div');
    section.className = 'diorama-lib-section';
    section.innerHTML = `<h3 class="diorama-lib-section-title">${esc(name)}</h3>`;
    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'diorama-lib-section-items';
    itemsOfIntent.forEach(c => itemsWrap.appendChild(_dioMakeLibItem(c)));
    section.appendChild(itemsWrap);
    container.appendChild(section);
  });
  // Section "Autres" (objets sans intention reconnue) — affichée uniquement
  // dans la colonne marquée includeOrphans (typiquement la droite).
  if (includeOrphans && orphans.length) {
    const section = document.createElement('div');
    section.className = 'diorama-lib-section';
    section.innerHTML = `<h3 class="diorama-lib-section-title">Autres</h3>`;
    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'diorama-lib-section-items';
    orphans.forEach(c => itemsWrap.appendChild(_dioMakeLibItem(c)));
    section.appendChild(itemsWrap);
    container.appendChild(section);
  }
}

function renderDiorama() {
  const decBar       = document.getElementById('dioDecorBar');
  const scene        = document.getElementById('dioScene');
  const backdrop     = document.getElementById('dioBackdrop');
  const leftList     = document.getElementById('dioLibListLeft');
  const rightList    = document.getElementById('dioLibListRight');
  const modeNouvelle = document.getElementById('dioModeNouvelle');
  const modeCompos   = document.getElementById('dioModeCompositions');
  if (!decBar || !scene) return;

  // ── Mode courant : 'nouvelle' (scène + bibliothèques) | 'compositions' (galerie) ──
  const mode = state.diorama.mode || 'nouvelle';
  state.diorama.mode = mode;

  // Toggle visibilité selon mode
  if (modeNouvelle) modeNouvelle.hidden = mode !== 'nouvelle';
  if (modeCompos)   modeCompos.hidden   = mode !== 'compositions';
  if (decBar)       decBar.style.display = mode === 'nouvelle' ? '' : 'none';
  document.querySelectorAll('.diorama-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.mode === mode);
  });

  // Bind onglets (idempotent)
  document.querySelectorAll('.diorama-tab').forEach(tab => {
    if (tab.dataset.bound === '1') return;
    tab.dataset.bound = '1';
    tab.addEventListener('click', () => {
      state.diorama.mode = tab.dataset.mode;
      _dioSave();
      renderDiorama();
    });
  });

  // Mode compositions → galerie + return
  if (mode === 'compositions') {
    _dioRenderGallery();
    return;
  }

  // ── Mode "Nouvelle composition" ──────────────────────────────────────
  // Gestionnaire de collection (20 slots persistés IndexedDB)
  if (!decBar.children.length) {
    _dioRenderDecorBar(decBar, backdrop);
  }

  // ── Vérification transparence (async) ──
  // Pour chaque PNG candidat pas encore vérifié, lance le test alpha en
  // arrière-plan. Quand tous les checks pending sont terminés, re-render
  // pour faire apparaître les nouveaux items détourés validés.
  const pendingChecks = [];
  state.collections.forEach(c => {
    if (c.type === 'note' || c.type === 'fragment' || c.type === 'journal-photo') return;
    if (c.imageMode === 'cutout') return; // bypass : tag explicite
    (c.photos || []).forEach(p => {
      if (p && p.toLowerCase().endsWith('.png') && !_dioAlphaCache.has(p)) {
        pendingChecks.push(_dioCheckTransparent(p));
      }
    });
  });
  if (pendingChecks.length > 0) {
    Promise.all(pendingChecks).then(() => {
      if (state.view === 'diorama') renderDiorama();
    });
  }

  // ── Bibliothèques (gauche + droite) — objets répartis par intention ──
  // Toute la bibliothèque d'Inventaire, mais uniquement la version PNG
  // sans fond (sélectionnée auto via _dioPhotoFor + alpha-check).
  const pngItems = state.collections.filter(c =>
    c.type !== 'note' && c.type !== 'fragment' && c.type !== 'journal-photo' &&
    !!_dioPhotoFor(c)
  );
  // Suggestions aléatoires (matières / couleurs / intentions / etc.)
  _dioRenderSuggestions();

  const searchQ = (document.getElementById('dioSearch')?.value || '').toLowerCase().trim();
  const filtered = searchQ ? pngItems.filter(c => _dioMatchSearch(c, searchQ)) : pngItems;

  // Répartit les intentions en deux moitiés : gauche / droite
  const allVerbes = (typeof getVerbes === 'function' ? getVerbes() : []).map(v => v.name);
  const half = Math.ceil(allVerbes.length / 2);
  const leftVerbes  = allVerbes.slice(0, half);
  const rightVerbes = allVerbes.slice(half);

  // Sidebar gauche → première moitié des intentions
  _dioRenderSidebarList(leftList, filtered, leftVerbes, /* orphans */ false);
  // Sidebar droite → seconde moitié + section "Autres" (objets sans intention)
  _dioRenderSidebarList(rightList, filtered, rightVerbes, /* orphans */ true);

  // Recherche live (idempotent)
  const searchInput = document.getElementById('dioSearch');
  if (searchInput && !searchInput.dataset.bound) {
    searchInput.dataset.bound = '1';
    searchInput.addEventListener('input', () => renderDiorama());
  }

  // Bind bouton "Enregistrer" (idempotent)
  const saveBtn = document.getElementById('dioSaveBtn');
  if (saveBtn && !saveBtn.dataset.bound) {
    saveBtn.dataset.bound = '1';
    saveBtn.addEventListener('click', _dioSaveComposition);
  }

  // ── Rendu items placés ──
  _dioRenderItems(scene);

  // ── Drop zone ──
  const wrap = document.getElementById('dioSceneWrap');
  if (wrap && !wrap.dataset.dropBound) {
    wrap.dataset.dropBound = '1';
    wrap.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; wrap.classList.add('drag-over'); });
    wrap.addEventListener('dragleave', () => wrap.classList.remove('drag-over'));
    wrap.addEventListener('drop', e => {
      e.preventDefault();
      wrap.classList.remove('drag-over');
      const colId = e.dataTransfer.getData('text/plain');
      if (!colId) return;
      // Convert screen coords → scene-local (D3 zoom inverse transform)
      const rect = wrap.getBoundingClientRect();
      let sx = e.clientX - rect.left;
      let sy = e.clientY - rect.top;
      if (_dioZoom) {
        const t = d3.zoomTransform(wrap);
        const inv = t.invert([sx, sy]);
        sx = inv[0]; sy = inv[1];
      }
      // ── Auto-fit : l'objet posé fait ~12% de la largeur du backdrop ──
      // Sans ce calcul, l'objet ferait toujours 120 unités scène → ridiculement
      // petit sur un backdrop 4000px, ridiculement grand sur un 600px.
      // Min 80 unités pour rester manipulable même sur petits backdrops.
      const bdrop = document.getElementById('dioBackdrop');
      const bdW = bdrop?.naturalWidth || 1200;
      const targetW = Math.max(80, bdW * 0.12);
      const initialScale = targetW / 120; // 120 = baseline width à scale 1
      state.diorama.items.push({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        collectionId: colId,
        // Centre l'objet sur le curseur (approximation : on suppose ratio ~1
        // car la vraie height dépend du PNG et n'est connue qu'au render)
        x: sx - targetW / 2,
        y: sy - targetW / 2,
        scale: initialScale,
        rotation: 0,
        zIndex: state.diorama.nextZ++
      });
      _dioSave();
      _dioRenderItems(scene);
    });
    // Deselect on scene click
    wrap.addEventListener('pointerdown', e => {
      if (!e.target.closest('.diorama-item')) {
        _dioDeselectAll(scene);
      }
    });
  }

  // ── D3 zoom ──
  _dioInitZoom(wrap);
}

async function _dioRenderDecorBar(decBar, backdrop /*, _unused */) {
  // Charge tous les slots depuis IndexedDB
  let slots = [];
  try { slots = await _dioSlotsAll(); } catch (e) { console.warn('IDB load failed:', e); }
  const slotMap = new Map(slots.map(s => [s.id, s]));

  // Construit la grille 20 slots + bouton "Tester un fond (temporaire)"
  decBar.innerHTML = '';
  decBar.classList.add('diorama-slot-grid');

  let firstFilledUrl = null, firstFilledId = null;

  for (let i = 0; i < DIO_SLOT_COUNT; i++) {
    const id = `slot${i + 1}`;
    const slot = slotMap.get(id);
    const cell = document.createElement('div');
    cell.className = 'dio-slot' + (slot ? ' filled' : ' empty');
    cell.dataset.slotId = id;

    if (slot && slot.blob) {
      const url = _dioSlotURL(id, slot.blob);
      if (!firstFilledUrl) { firstFilledUrl = url; firstFilledId = id; }
      const isActive = state.diorama.backdropSlotId === id;
      if (isActive) cell.classList.add('active');
      cell.innerHTML = `
        <img class="dio-slot-thumb" src="${url}" alt="${id}">
        <button class="dio-slot-del" title="Supprimer ce fond">×</button>`;
      cell.querySelector('.dio-slot-thumb').addEventListener('click', () => {
        state.diorama.backdropSlotId = id;
        _dioApplyBackdrop(url, `Slot ${i + 1}`, backdrop);
        decBar.querySelectorAll('.dio-slot, .dio-temp-btn').forEach(c => c.classList.remove('active'));
        cell.classList.add('active');
      });
      // Supprime le slot (pour remplacer un fond : supprimer + ré-ajouter via le +).
      cell.querySelector('.dio-slot-del').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!await _ask(`Vider le slot ${i + 1}\u00a0?`, { ok: 'Oui, vider', cancel: 'Non' })) return;
        await _dioSlotDelete(id);
        if (_dioSlotURLs.has(id)) { URL.revokeObjectURL(_dioSlotURLs.get(id)); _dioSlotURLs.delete(id); }
        _dioToast(`Slot ${i + 1} vidé`);
        _dioRenderDecorBar(decBar, backdrop);
      });
    } else {
      cell.innerHTML = `
        <label class="dio-slot-add" title="Ajouter un fond au slot ${i + 1}">
          <span class="dio-slot-plus">+</span>
          <input type="file" accept="image/*" class="dio-slot-input" hidden>
        </label>`;
      const input = cell.querySelector('.dio-slot-input');
      input.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          await _dioSlotPut(id, file);
          _dioToast(`Image sauvegardée dans le slot ${i + 1}`);
          _dioRenderDecorBar(decBar, backdrop);
        } catch (err) {
          console.warn('IDB save failed:', err);
          _toast('Ça a glissé. On réessaie ? — ' + err.message, { kind: 'warn' });
        }
      });
    }
    decBar.appendChild(cell);
  }

  // Bouton "Tester un fond (temporaire)" — séparé, design inversé
  const tempLabel = document.createElement('label');
  tempLabel.className = 'dio-temp-btn';
  tempLabel.innerHTML = `
    <span>TESTER UN FOND (TEMPORAIRE)</span>
    <input type="file" accept="image/*" class="dio-temp-input" hidden>`;
  tempLabel.querySelector('.dio-temp-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Révoque l'ancienne URL temporaire si existante
    if (_dioTempURL) URL.revokeObjectURL(_dioTempURL);
    _dioTempURL = URL.createObjectURL(file);
    state.diorama.backdropSlotId = null;  // fond temporaire = pas de slot
    _dioApplyBackdrop(_dioTempURL, 'Fond temporaire', backdrop);
    decBar.querySelectorAll('.dio-slot').forEach(c => c.classList.remove('active'));
    tempLabel.classList.add('active');
    _dioToast('Fond temporaire appliqué (non sauvegardé)');
  });
  decBar.appendChild(tempLabel);

  // Applique le fond initial : slot actif précédent > premier slot rempli > rien
  const activeSlot = state.diorama.backdropSlotId;
  if (activeSlot && slotMap.has(activeSlot)) {
    const url = _dioSlotURL(activeSlot, slotMap.get(activeSlot).blob);
    _dioApplyBackdrop(url, `Slot ${activeSlot.replace('slot', '')}`, backdrop);
  } else if (firstFilledUrl) {
    state.diorama.backdropSlotId = firstFilledId;
    _dioApplyBackdrop(firstFilledUrl, `Slot ${firstFilledId.replace('slot', '')}`, backdrop);
    decBar.querySelector(`[data-slot-id="${firstFilledId}"]`)?.classList.add('active');
  } else {
    // Aucun slot rempli — fond vide, message dans le canvas
    state.diorama.backdropSlotId = null;
    backdrop.removeAttribute('src');
    _dioUpdateCredits('');
  }
}

// Applique une URL comme fond du Diorama + persiste la sélection (pas le fichier).
// On retire la classe `dio-ready` avant le changement de src : le backdrop
// passe en opacity 0 le temps que la nouvelle image charge et que `applyCover`
// soit appelé (déclenché par 'load'). Empêche le flash où la nouvelle image
// apparaît brièvement à sa taille naturelle avant que le cover ne s'applique.
function _dioApplyBackdrop(url, credit, backdropEl) {
  state.diorama.backdrop = url;
  state.diorama.backdropCredit = credit || '';
  if (backdropEl) {
    backdropEl.classList.remove('dio-ready');  // hide pendant load
    backdropEl.src = url;                       // déclenche 'load' → applyCover → re-add dio-ready
  }
  _dioUpdateCredits(credit || '');
  _dioSave();
  // Re-render les items associés au backdrop courant : chaque slot a sa
  // propre composition (via byBackdrop[backdropSlotId]). Les getters
  // state.diorama.items/.nextZ pointent désormais vers le nouveau slot.
  const scene = document.getElementById('dioScene');
  if (scene) _dioRenderItems(scene);
}

function _dioUpdateCredits(text) {
  const scene = document.getElementById('dioScene');
  if (!scene) return;
  let el = scene.querySelector('.diorama-credit');
  if (!el) {
    el = document.createElement('div');
    el.className = 'diorama-credit';
    scene.appendChild(el);
  }
  el.textContent = text || '';
  el.style.display = text ? '' : 'none';
}

function _dioRenderItems(scene) {
  // Diff-based: add missing, remove stale, update positions
  const existing = new Map();
  scene.querySelectorAll('.diorama-item').forEach(el => existing.set(el.dataset.dioId, el));

  state.diorama.items.forEach(item => {
    const col = state.collections.find(c => c.id === item.collectionId);
    const photo = col ? _dioPhotoFor(col) : null;
    if (!col || !photo) return;
    let el = existing.get(item.id);
    if (!el) {
      // Create new
      el = document.createElement('div');
      el.className = 'diorama-item';
      el.dataset.dioId = item.id;
      // draggable=false sur le wrapper ET l'image — sinon Chrome déclenche un
      // drag natif HTML5 lors du pointerdown, qui peint un "ghost" rectangle
      // gris à la place du PNG transparent (= bug "carrés gris" rapporté).
      el.draggable = false;
      el.innerHTML = `
        <img src="${photoUrl(photo)}" alt="${esc(col.name||'')}" draggable="false">
        <div class="dio-handle dio-handle-nw"></div>
        <div class="dio-handle dio-handle-ne"></div>
        <div class="dio-handle dio-handle-sw"></div>
        <div class="dio-handle dio-handle-se"></div>
        <div class="dio-handle-rot"></div>`;
      scene.appendChild(el);
      // Bloque tout dragstart natif résiduel (filet de sécurité multi-browser)
      el.addEventListener('dragstart', e => e.preventDefault());
      _dioMakeMovable(el, item);
      _dioMakeResizable(el, item);
      _dioMakeRotatable(el, item);
      el.addEventListener('pointerdown', e => {
        if (e.target.closest('.dio-handle, .dio-handle-rot')) return;
        item.zIndex = state.diorama.nextZ++;
        el.style.zIndex = item.zIndex;
        _dioSelectItem(scene, el);
        _dioSave();
      });
      // Double-click = remove
      el.addEventListener('dblclick', e => {
        e.stopPropagation();
        state.diorama.items = state.diorama.items.filter(i => i.id !== item.id);
        el.remove();
        _dioSave();
      });
    }
    // Update transform
    el.style.left = item.x + 'px';
    el.style.top = item.y + 'px';
    el.style.width = Math.round(120 * item.scale) + 'px';
    el.style.transform = `rotate(${item.rotation}deg)`;
    el.style.zIndex = item.zIndex;
    existing.delete(item.id);
  });
  // Remove stale
  existing.forEach(el => el.remove());
}

function _dioSelectItem(scene, el) {
  scene.querySelectorAll('.diorama-item').forEach(i => i.classList.remove('dio-selected'));
  el.classList.add('dio-selected');
  _dioSelectedItem = el;
}
function _dioDeselectAll(scene) {
  scene.querySelectorAll('.diorama-item').forEach(i => i.classList.remove('dio-selected'));
  _dioSelectedItem = null;
}

// Supprime l'objet sélectionné de la scène (clavier Delete/Backspace).
function _dioDeleteSelectedItem() {
  if (!_dioSelectedItem) return false;
  const dioId = _dioSelectedItem.dataset.dioId;
  if (!dioId) return false;
  state.diorama.items = state.diorama.items.filter(i => i.id !== dioId);
  _dioSelectedItem.remove();
  _dioSelectedItem = null;
  _dioSave();
  return true;
}

// Bind clavier global (idempotent — un seul listener par session).
// Delete / Backspace sur Diorama avec item sélectionné → suppression.
if (!window._dioKeyboardBound) {
  window._dioKeyboardBound = true;
  window.addEventListener('keydown', e => {
    if (state.view !== 'diorama') return;
    if (!_dioSelectedItem) return;
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    // Ne pas intercepter si l'utilisateur tape dans un champ texte
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;
    e.preventDefault();
    _dioDeleteSelectedItem();
  });
}

function _dioMakeMovable(el, item) {
  let startX, startY, origX, origY;
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('.dio-handle, .dio-handle-rot')) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    startX = e.clientX; startY = e.clientY;
    origX = item.x; origY = item.y;
    const zoomK = _dioZoom ? d3.zoomTransform(document.getElementById('dioSceneWrap')).k : 1;
    const onMove = ev => {
      item.x = origX + (ev.clientX - startX) / zoomK;
      item.y = origY + (ev.clientY - startY) / zoomK;
      el.style.left = item.x + 'px';
      el.style.top = item.y + 'px';
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      _dioSave();
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  });
}

function _dioMakeResizable(el, item) {
  el.querySelectorAll('.dio-handle').forEach(handle => {
    handle.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      const startDist = _dioDistFromCenter(el, e);
      const origScale = item.scale;
      const onMove = ev => {
        const dist = _dioDistFromCenter(el, ev);
        // ── Plancher : 0.7 (~84px à baseline 120) — l'objet reste visible.
        // ── Plafond DYNAMIQUE : la hauteur affichée de l'objet ne dépasse
        //    jamais 2/3 de la hauteur du backdrop (cf. brief Charlotte).
        //    h_obj = 120 * scale * (nh / nw)
        //    Contrainte : h_obj <= bdH * 2/3
        //    → scale_max = (bdH * 2/3) * nw / (120 * nh)
        const bdrop = document.getElementById('dioBackdrop');
        const bdH = bdrop?.naturalHeight || 800;
        const imgEl = el.querySelector('img');
        const nw = (imgEl?.naturalWidth)  || 1;
        const nh = (imgEl?.naturalHeight) || 1;
        const maxScale = (bdH * (2/3)) * nw / (120 * nh);
        item.scale = Math.max(0.7, Math.min(maxScale, origScale * (dist / startDist)));
        el.style.width = Math.round(120 * item.scale) + 'px';
      };
      const onUp = () => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        _dioSave();
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
    });
  });
}

function _dioMakeRotatable(el, item) {
  const rotHandle = el.querySelector('.dio-handle-rot');
  if (!rotHandle) return;
  rotHandle.addEventListener('pointerdown', e => {
    e.preventDefault();
    e.stopPropagation();
    rotHandle.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI);
    const origRot = item.rotation;
    const onMove = ev => {
      const angle = Math.atan2(ev.clientY - cy, ev.clientX - cx) * (180 / Math.PI);
      item.rotation = origRot + (angle - startAngle);
      el.style.transform = `rotate(${item.rotation}deg)`;
    };
    const onUp = () => {
      rotHandle.removeEventListener('pointermove', onMove);
      rotHandle.removeEventListener('pointerup', onUp);
      _dioSave();
    };
    rotHandle.addEventListener('pointermove', onMove);
    rotHandle.addEventListener('pointerup', onUp);
  });
}

function _dioDistFromCenter(el, e) {
  const r = el.getBoundingClientRect();
  return Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
}

function _dioInitZoom(wrap) {
  if (!window.d3 || _dioZoom) return;
  const scene   = document.getElementById('dioScene');
  const bdrop   = document.getElementById('dioBackdrop');

  // Calcule le zoom "CONTAIN" : l'image entière est toujours visible (avec
  // d'éventuelles bandes letterbox sur les côtés ou en haut/bas selon le
  // ratio image/viewport). Indispensable pour les photos PORTRAIT dans une
  // viewport landscape : en mode cover elles seraient coupées en haut/bas.
  // Le user peut toujours zoomer plus (jusqu'à 4×) ; le plancher garantit
  // simplement que l'image entière reste accessible visuellement.
  function containScale() {
    const vw = wrap.clientWidth  || 800;
    const vh = wrap.clientHeight || 600;
    const iw = bdrop?.naturalWidth  || 1200;
    const ih = bdrop?.naturalHeight || 800;
    return Math.min(vw / iw, vh / ih);
  }

  _dioZoom = d3.zoom()
    .scaleExtent([0.1, 4])  // borne basse permissive — sera contrainte dynamiquement
    .filter(event => {
      if (event.type === 'wheel') return true;
      if (event.type === 'touchstart') return true;
      if (event.type === 'mousedown') {
        if (event.button !== 0) return false;
        if (event.target.closest('.diorama-item')) return false;
      }
      return !event.ctrlKey;
    })
    .on('zoom', event => {
      let { x, y, k } = event.transform;
      // Plancher de zoom = contain (image entière visible).
      const cs = containScale();
      k = Math.max(k, cs);

      const vw = wrap.clientWidth;
      const vh = wrap.clientHeight;
      const iw = (bdrop?.naturalWidth  || 1200) * k;
      const ih = (bdrop?.naturalHeight || 800)  * k;

      // Contraintes de pan : si l'image (scaled) est PLUS PETITE que la
      // viewport sur un axe → on la CENTRE (typique : portrait dans viewport
      // landscape, ou inverse). Sinon, l'image reste collée aux bords du
      // viewport (cas d'un zoom > contain où le user veut explorer).
      if (iw <= vw) {
        x = (vw - iw) / 2;
      } else {
        x = Math.min(0, Math.max(x, vw - iw));
      }
      if (ih <= vh) {
        y = (vh - ih) / 2;
      } else {
        y = Math.min(0, Math.max(y, vh - ih));
      }

      scene.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
      // Synchronise le transform D3 réel pour que le prochain événement parte du bon état
      event.transform.x = x;
      event.transform.y = y;
      event.transform.k = k;
    });
  d3.select(wrap).call(_dioZoom);

  // Au chargement / changement de décor : applique le scale contain initial.
  // L'image entière est visible, centrée. Le pan est aligné automatiquement
  // par le handler on('zoom') via les branches iw<=vw / ih<=vh.
  // On rajoute la classe `dio-ready` APRÈS application du transform → le
  // backdrop apparaît en fade-in une fois bien positionné (anti-flash).
  function applyContain() {
    const cs = containScale();
    d3.select(wrap).call(_dioZoom.transform, d3.zoomIdentity.scale(cs));
    bdrop?.classList.add('dio-ready');
  }
  bdrop?.addEventListener('load', applyContain);
  if (bdrop?.complete && bdrop.naturalWidth) applyContain();
}

function _initGalleryParallax() {
  // Parallax désactivé en mode colonnes masonry — translateY crée des marges visibles
  return;
  _galleryScrollEl = document.getElementById('galleryScroll');
  if (!_galleryScrollEl) return;
  // Remove any previous listener then re-attach
  _galleryScrollEl.removeEventListener('scroll', _onGalleryScroll);
  _galleryScrollEl.addEventListener('scroll', _onGalleryScroll, { passive: true });
  // Run once to position images at load
  _onGalleryScroll();
}

function _onGalleryScroll() {
  if (_galleryRafId) return;
  _galleryRafId = requestAnimationFrame(() => {
    _galleryRafId = null;
    if (!_galleryScrollEl) return;
    const scrollTop  = _galleryScrollEl.scrollTop;
    const vpH        = _galleryScrollEl.clientHeight;
    const vpMid      = scrollTop + vpH / 2;

    _galleryItems.forEach(({ el, span }) => {
      const img = el.firstElementChild;
      if (!img) return;
      // Distance of item center from viewport center (in px)
      const itemMid = el.offsetTop + el.offsetHeight / 2;
      const dist    = itemMid - vpMid;
      // Large items (span 3) = slow (depth illusion), small = slightly faster
      const speed   = span === 3 ? 0.012 : span === 2 ? 0.020 : 0.030;
      const offset  = dist * speed; // subtle drift: ±4–10px max
      img.style.transform = `translateY(${offset}px)`;
    });
  });
}

// ── Mini calendar state ─────────────────────────────────────────────────────
let _calMiniYear = new Date().getFullYear();
let _calMiniData = {}; // { 'YYYY-MM': count }

// ── Calendrier : frise horizontale ────────────────────────────────────────────
function renderCalendar(filtered) {
  const track = document.getElementById('calHorizTrack');
  if (!track) return;

  const items = filtered || state.collections;

  // Group by YYYY-MM
  const byMonth = {};
  items.forEach(c => {
    const raw = state.calDateType === 'dateAchat'
      ? (c.private?.dateAchat || '')
      : (c.createdAt || c.date || '');
    if (!raw || raw.length < 7) return;
    const key = raw.slice(0, 7);
    if (!byMonth[key]) byMonth[key] = [];
    byMonth[key].push(c);
  });

  // Update mini-calendar data
  _calMiniData = {};
  Object.entries(byMonth).forEach(([k, v]) => { _calMiniData[k] = v.length; });
  const popup = document.getElementById('calMiniPopup');
  if (popup && popup.style.display !== 'none') renderCalMiniPopup();

  const monthKeys = Object.keys(byMonth).sort();
  if (!monthKeys.length) {
    const hint = state.calDateType === 'dateAchat'
      ? 'Renseignez une <strong>date d\'acquisition</strong> (onglet Privé) dans les fiches pour les faire apparaître ici.'
      : 'Renseignez une <strong>date d\'ajout</strong> dans les fiches pour les faire apparaître ici.';
    track.innerHTML = `<div class="cal-h-empty">Aucun objet avec une date valide.<br>${hint}</div>`;
    return;
  }

  // Generate all months from first to last (including empty months)
  let [fy, fm] = monthKeys[0].split('-').map(Number);
  const [ly, lm] = monthKeys[monthKeys.length - 1].split('-').map(Number);
  const allMonths = [];
  while (fy < ly || (fy === ly && fm <= lm)) {
    allMonths.push(`${fy}-${String(fm).padStart(2, '0')}`);
    fm++;
    if (fm > 12) { fm = 1; fy++; }
  }

  track.innerHTML = allMonths.map(key => {
    const [y, m] = key.split('-');
    const monthLabel = `${MONTHS[parseInt(m) - 1]} ${y}`;
    const monthItems = byMonth[key] || [];

    const thumbsHTML = monthItems.map(c => {
      const src = c.photos?.[0] ? photoUrl(c.photos[0]) : null;
      if (src) {
        return `<img class="cal-h-thumb" src="${src}" alt="${esc(c.name || '')}" data-id="${c.id}" title="${esc(c.name || '')}">`;
      }
      return `<div class="cal-h-placeholder" data-id="${c.id}" title="${esc(c.name || '')}">◻</div>`;
    }).join('');

    return `<div class="cal-h-col" id="cal-h-col-${key}">
      <div class="cal-h-col-items">${thumbsHTML}</div>
      <div class="cal-h-col-label">${monthLabel}</div>
    </div>`;
  }).join('');

  track.querySelectorAll('[data-id]').forEach(el => {
    el.addEventListener('click', () => openDetail(el.dataset.id));
  });
}

function renderCalMiniPopup() {
  const yearLabel = document.getElementById('calMiniYearLabel');
  if (yearLabel) yearLabel.textContent = _calMiniYear;

  const allYears = [...new Set(Object.keys(_calMiniData).map(k => parseInt(k.slice(0, 4))))].sort((a, b) => a - b);
  const minYear = allYears[0] ?? _calMiniYear;
  const maxYear = allYears[allYears.length - 1] ?? _calMiniYear;
  const prevBtn = document.getElementById('calMiniPrevYear');
  const nextBtn = document.getElementById('calMiniNextYear');
  if (prevBtn) prevBtn.disabled = _calMiniYear <= minYear;
  if (nextBtn) nextBtn.disabled = _calMiniYear >= maxYear;

  const now = new Date();
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const monthsEl = document.getElementById('calMiniMonths');
  if (!monthsEl) return;
  monthsEl.innerHTML = MONTHS.map((name, i) => {
    const key = `${_calMiniYear}-${String(i + 1).padStart(2, '0')}`;
    const count = _calMiniData[key] || 0;
    const hasItems = count > 0;
    const isCurrent = key === currentKey;
    return `<button class="cal-mini-month-btn${hasItems ? ' has-items' : ''}${isCurrent ? ' current-month' : ''}" data-key="${key}">
      ${name}${hasItems ? `<span class="cal-mini-month-count">${count}</span>` : ''}
    </button>`;
  }).join('');

  monthsEl.querySelectorAll('.cal-mini-month-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const col = document.getElementById(`cal-h-col-${btn.dataset.key}`);
      if (col) {
        const scroll = document.getElementById('calHorizScroll');
        if (scroll) scroll.scrollTo({ left: col.offsetLeft - 56, behavior: 'smooth' });
        else col.scrollIntoView({ behavior: 'smooth', inline: 'start' });
      }
      document.getElementById('calMiniPopup').style.display = 'none';
      document.getElementById('calJumpBtn')?.classList.remove('active');
    });
  });
}

function bindCalendarEvents() {
  const sel = document.getElementById('calDateTypeSelect');
  if (sel) sel.addEventListener('change', e => { state.calDateType = e.target.value; render(); });

  const jumpBtn = document.getElementById('calJumpBtn');
  if (jumpBtn) {
    jumpBtn.addEventListener('click', e => {
      e.stopPropagation();
      const popup = document.getElementById('calMiniPopup');
      if (!popup) return;
      const isVisible = popup.style.display !== 'none';
      popup.style.display = isVisible ? 'none' : '';
      jumpBtn.classList.toggle('active', !isVisible);
      if (!isVisible) {
        const dataYears = Object.keys(_calMiniData).map(k => parseInt(k.slice(0, 4)));
        _calMiniYear = dataYears.length ? Math.min(...dataYears) : new Date().getFullYear();
        renderCalMiniPopup();
      }
    });
  }

  document.getElementById('calMiniPrevYear')?.addEventListener('click', e => {
    e.stopPropagation(); _calMiniYear--; renderCalMiniPopup();
  });
  document.getElementById('calMiniNextYear')?.addEventListener('click', e => {
    e.stopPropagation(); _calMiniYear++; renderCalMiniPopup();
  });

  // Close popup on outside click
  document.addEventListener('click', e => {
    const popup = document.getElementById('calMiniPopup');
    const btn = document.getElementById('calJumpBtn');
    if (popup && popup.style.display !== 'none' && !popup.contains(e.target) && e.target !== btn) {
      popup.style.display = 'none';
      btn?.classList.remove('active');
    }
  });
}

// ── Catalogue view ─────────────────────────────────────────────────────────────
function renderCatalogue(items) {
  const el = document.getElementById('catalogueContent');
  const count = document.getElementById('catalogueCountLabel');
  count.textContent = `${items.length} objet${items.length!==1?'s':''}`;
  if (!items.length) { el.innerHTML='<div class="empty-state">Aucun objet.</div>'; return; }

  const groups = new Map();
  getCategoryOrder().forEach(c=>groups.set(c,[]));
  groups.set('',[]);
  items.forEach(c=>{ const k=c.category||''; if(!groups.has(k))groups.set(k,[]); groups.get(k).push(c); });

  let html='';
  groups.forEach((cards,cat)=>{
    if (!cards.length) return;
    const color=getCategoryColor(cat)||'var(--border-strong)';
    html+=`<div class="cat-group" data-cat="${esc(cat)}">
      <div class="cat-group-header" style="border-left:4px solid ${color}">
        <label class="cat-group-check-label">
          <input type="checkbox" class="cat-group-checkbox" data-cat="${esc(cat)}">
          ${esc(cat||'Sans catégorie')}
        </label>
        <span class="category-count">${cards.length}</span>
      </div>
      <div class="catalogue-rows">`;
    cards.forEach(c=>{
      const thumb=c.photos?.[0]?`<img src="${photoUrl(c.photos[0])}" alt="">`:
        `<div class="cat-row-placeholder">◻</div>`;
      const statusColor=STATUS_COLORS[c.itemStatus]||'#9ca3af';
      const sub=(c.subcategory&&c.subcategory!=='Autre'?c.subcategory:c.subcategoryCustom)||'';
      html+=`<div class="cat-row" data-id="${c.id}">
        <input type="checkbox" class="cat-row-check" data-id="${c.id}">
        <div class="cat-row-thumb">${thumb}</div>
        <div class="cat-row-info">
          <div class="cat-row-name">${esc(c.name)}</div>
          ${sub?`<div class="cat-row-sub">${esc(sub)}</div>`:''}
        </div>
        <div class="cat-row-right">
          ${c.price!=null&&c.price!==''?`<div class="cat-row-price">${c.price} €</div>`:''}
          <div class="cat-row-status" style="color:${statusColor}">${esc(c.itemStatus||'—')}</div>
        </div>
      </div>`;
    });
    html+='</div></div>';
  });
  el.innerHTML=html;

  el.querySelectorAll('.cat-row').forEach(row=>{
    row.addEventListener('click',e=>{
      if(e.target.type==='checkbox') return;
      openDetail(row.dataset.id);
    });
  });

  el.querySelectorAll('.cat-group-checkbox').forEach(cb=>{
    cb.addEventListener('change',()=>{
      const group=cb.closest('.cat-group');
      group.querySelectorAll('.cat-row-check').forEach(c=>c.checked=cb.checked);
    });
  });
}

function catalogueSelectAll(checked) {
  document.querySelectorAll('.cat-row-check,.cat-group-checkbox').forEach(c=>c.checked=checked);
}

function cataloguePrint() {
  const selected=new Set([...document.querySelectorAll('.cat-row-check:checked')].map(c=>c.dataset.id));
  if (!selected.size) { _toast('Il en faut au moins un.', { kind: 'warn' }); return; }
  const items=state.collections.filter(c=>selected.has(c.id));
  const groups=new Map();
  getCategoryOrder().forEach(c=>groups.set(c,[]));
  groups.set('',[]);
  items.forEach(c=>{ const k=c.category||''; if(!groups.has(k))groups.set(k,[]); groups.get(k).push(c); });

  let body='';
  groups.forEach((cards,cat)=>{
    if(!cards.length) return;
    const color=getCategoryColor(cat)||'#333';
    body+=`<h2 style="border-left:4px solid ${color};padding-left:10px;margin:24px 0 12px;font-size:15px">${esc(cat||'Sans catégorie')}</h2>`;
    cards.forEach(c=>{
      const thumb=c.photos?.[0]?`<img src="${photoUrl(c.photos[0])}" style="width:80px;height:80px;object-fit:cover;border-radius:4px">`:
        `<div style="width:80px;height:80px;background:#f0ede8;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:28px;color:#aaa">◻</div>`;
      const sub=(c.subcategory&&c.subcategory!=='Autre'?c.subcategory:c.subcategoryCustom)||'';
      const attrs=Object.values(c.attributes||{}).flat().filter(Boolean).join(', ');
      body+=`<div style="display:flex;gap:14px;padding:12px 0;border-bottom:1px solid #e5e3df;break-inside:avoid">
        ${thumb}
        <div style="flex:1;min-width:0">
          <div style="font-weight:600;font-size:13px">${esc(c.name)}</div>
          ${sub?`<div style="font-size:11px;color:#6b6760">${esc(sub)}</div>`:''}
          ${c.description?`<div style="font-size:12px;color:#6b6760;margin-top:4px">${esc(c.description).replace(/\n/g,'<br>')}</div>`:''}
          ${attrs?`<div style="font-size:11px;color:#9e9b96;margin-top:4px">${esc(attrs)}</div>`:''}
        </div>
        <div style="text-align:right;white-space:nowrap">
          ${c.price!=null&&c.price!==''?`<div style="font-weight:600;font-size:13px">${c.price} €</div>`:''}
          <div style="font-size:11px;color:#6b6760;margin-top:4px">${esc(c.itemStatus||'')}</div>
        </div>
      </div>`;
    });
  });

  const win=window.open('','_blank');
  win.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Catalogue Brocante</title>
    <style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:${NOIR};padding:24px;max-width:800px;margin:auto}@page{margin:1.5cm}</style>
    </head><body>
    <h1 style="font-size:18px;margin-bottom:4px">Catalogue</h1>
    <p style="font-size:11px;color:#9e9b96;margin-bottom:24px">${new Date().toLocaleDateString('fr-FR')} · ${items.length} objet${items.length!==1?'s':''}</p>
    ${body}</body></html>`);
  win.document.close();
  setTimeout(()=>win.print(),400);
}

// ── Timeline ───────────────────────────────────────────────────────────────────
function renderTimeline(items) {
  const mode = state.tlMode || 'chrono';
  document.querySelectorAll('.tl-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));

  const chronoScroll = document.getElementById('tlChronoScroll');
  const wrap = document.getElementById('timelineWrap');
  let origineView = document.getElementById('tlOrigineView');

  if (mode === 'origine') {
    chronoScroll.style.display = 'none';
    wrap.style.display = 'none';
    if (!origineView) {
      origineView = document.createElement('div');
      origineView.id = 'tlOrigineView';
      origineView.className = 'tl-origine-view';
      document.getElementById('timelineView').appendChild(origineView);
    }
    origineView.style.display = '';
    _renderTimelineOrigine(items, origineView);
    return;
  }

  if (origineView) origineView.style.display = 'none';
  wrap.style.display = 'none';
  chronoScroll.style.display = '';

  // ── Chrono mode : axe vertical alterné ──────────────────────────────────────
  const sorted = [...items].sort((a,b) => (a.createdAt||a.date||'').localeCompare(b.createdAt||b.date||''));
  const el = document.getElementById('tlChronoItems');

  if (!sorted.length) {
    el.innerHTML = `<div class="tl-none-label">Aucun objet à afficher sur cette frise.</div>`;
    return;
  }

  // Group by month (YYYY-MM)
  const groups = [];
  let lastKey = null;
  sorted.forEach(c => {
    const raw = c.createdAt || c.date || '';
    const key = raw.slice(0, 7); // YYYY-MM
    if (key !== lastKey) {
      groups.push({ key, items: [] });
      lastKey = key;
    }
    groups[groups.length - 1].items.push(c);
  });

  // Populate jump select
  const jumpSel = document.getElementById('tlJumpSelect');
  if (jumpSel) {
    jumpSel.innerHTML = '<option value="">Aller à…</option>';
    groups.forEach(({ key }) => {
      let label = key;
      if (key && key.length >= 7) {
        const [y, m] = key.split('-');
        label = `${MONTHS_FULL[parseInt(m) - 1] || m} ${y}`;
      }
      const opt = document.createElement('option');
      opt.value = `tl-sep-${key}`;
      opt.textContent = label;
      jumpSel.appendChild(opt);
    });
    jumpSel.onchange = () => {
      if (!jumpSel.value) return;
      const target = document.getElementById(jumpSel.value);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      jumpSel.value = '';
    };
  }

  let html = '';
  let globalIdx = 0; // for left/right alternation across months

  groups.forEach(({ key, items: groupItems }) => {
    // Month/year separator
    let sepLabel = '—';
    if (key && key.length >= 7) {
      const [y, m] = key.split('-');
      const mNum = parseInt(m) - 1;
      sepLabel = `${MONTHS_FULL[mNum] || m} ${y}`;
    }
    html += `<div class="tl-sep" id="tl-sep-${key}"><span class="tl-sep-label">${sepLabel}</span></div>`;

    groupItems.forEach(c => {
      const isLeft = (globalIdx % 2 === 0);
      globalIdx++;
      const bg = getVerbeBgColor(c.category);
      const fg = getVerbeTextColor(c.category);
      const imgHTML = c.photos?.[0]
        ? `<img class="tl-card-img" src="${photoUrl(c.photos[0])}" alt="">`
        : `<div class="tl-card-img-placeholder">◻</div>`;
      const pillHTML = c.category
        ? `<span class="tl-card-pill" style="background:${bg};color:${fg}">${esc(c.category)}</span>`
        : '';
      const card = `<div class="tl-card" data-id="${c.id}">
        ${imgHTML}
        <div class="tl-card-body">
          <div class="tl-card-name">${esc(c.name)}</div>
          ${pillHTML}
        </div>
      </div>`;

      html += `<div class="tl-card-row">
        <div class="tl-card-slot-left">${isLeft ? card : ''}</div>
        <div class="tl-card-center">
          <div class="tl-card-dot" style="background:${bg}"></div>
        </div>
        <div class="tl-card-slot-right">${!isLeft ? card : ''}</div>
      </div>`;
    });
  });

  el.innerHTML = html;
  el.querySelectorAll('.tl-card').forEach(card => {
    card.addEventListener('click', () => openDetail(card.dataset.id));
  });
}

function _renderTimelineOrigine(items, container) {
  // Période = première valeur de attributes.origine (sinon "Sans période")
  const PERIODE_ORDER = [
    'Antiquité','Moyen Âge','Renaissance','XVIe siècle','XVIIe siècle','XVIIIe siècle',
    'XIXe siècle','Empire','Napoléon III','Belle Époque','Art nouveau','Art déco','Bauhaus',
    'Années 40-50','Années 60-70','Années 80-90','Contemporain','Création','Sans période'
  ];
  const groups = {};
  items.forEach(c => {
    const orig = (c.attributes?.origine || []);
    const période = orig.length > 0 ? orig[0] : 'Sans période';
    if (!groups[période]) groups[période] = [];
    groups[période].push(c);
  });
  // Sort groups by canonical period order
  const sorted = Object.keys(groups).sort((a, b) => {
    const ia = PERIODE_ORDER.indexOf(a), ib = PERIODE_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1; if (ib === -1) return -1;
    return ia - ib;
  });
  if (sorted.length === 0) {
    container.innerHTML = `<div class="tl-none-label">Aucun objet à afficher sur cette frise.</div>`; return;
  }
  container.innerHTML = sorted.map(période => {
    const chips = groups[période].map(c => {
      const bg = getVerbeBgColor(c.category);
      return `<span class="tl-origine-chip" data-id="${c.id}">
        <span class="tl-origine-chip-dot" style="background:${bg}"></span>
        ${esc(c.name)}
      </span>`;
    }).join('');
    return `<div class="tl-origine-group">
      <div class="tl-origine-axis"><span class="tl-origine-label">${esc(période)}</span></div>
      <div class="tl-origine-items">${chips}</div>
    </div>`;
  }).join('');
  container.querySelectorAll('.tl-origine-chip').forEach(chip =>
    chip.addEventListener('click', () => openDetail(chip.dataset.id)));
}

function positionFloatPreview() {} // plus utilisé

function applyTLTransform() {
  const inner = document.getElementById('timelineInner'); if (!inner) return;
  inner.style.transform = `translate(${TL.panX}px,${TL.panY}px) scale(${TL.zoom})`;
}

function initTimelineZoom() {
  // Zoom/pan désactivé — nouvelle frise verticale avec scroll natif
}

// ── Detail Modal — Vue Portrait éditoriale ────────────────────────────────────
// ── V27 — Accessibilité clavier : helpers partagés ─────────────────────────
// Onglet actif : classe .active + aria-current (annoncé par les lecteurs d'écran).
function _setTabActive(el, isActive) {
  el.classList.toggle('active', !!isActive);
  if (isActive) el.setAttribute('aria-current', 'true');
  else el.removeAttribute('aria-current');
}
// Éléments atteignables au Tab dans un conteneur (visibles uniquement).
function _focusables(root) {
  if (!root) return [];
  return [...root.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter(el => el.offsetParent !== null || el.getClientRects().length > 0);
}
// Piège Tab / Maj+Tab dans `root` (modales).
function _trapTab(e, root) {
  const els = _focusables(root);
  if (!els.length) { e.preventDefault(); root?.focus(); return; }
  const first = els[0], last = els[els.length - 1];
  const inside = root.contains(document.activeElement);
  if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
}
// Élément à re-focaliser à la fermeture de la fiche objet.
let _detailReturnFocus = null;

function openDetail(id) {
  const c = state.collections.find(x => x.id === id); if (!c) return;
  const _dm = document.getElementById('detailModal');
  const _wasOpen = _dm && _dm.style.display !== 'none';
  if (!_wasOpen) _detailReturnFocus = document.activeElement;
  state.detailCurrentId = id;
  const list = state.detailList.length ? state.detailList : state.collections;
  const pos  = list.findIndex(x => x.id === id);
  const total = list.length;
  document.getElementById('detailNavPos').textContent = `${pos+1} / ${total}`;
  document.getElementById('detailPrev').style.visibility = total > 1 ? 'visible' : 'hidden';
  document.getElementById('detailNext').style.visibility = total > 1 ? 'visible' : 'hidden';
  document.getElementById('detailTitle').textContent = c.name;

  const body      = document.getElementById('detailBody');
  const bgColor   = getVerbeBgColor(c.category);
  const fgColor   = getVerbeTextColor(c.category);
  const statusColor = STATUS_COLORS[c.itemStatus] || '#9ca3af';
  const sub = (c.subcategory && c.subcategory !== 'Autre' ? c.subcategory : c.subcategoryCustom) || '';
  const photos = c.photos || [];

  // ── Photo column ──
  // V4 — Refonte DA : le PNG détouré (cutout) est la 1ère photo visualisée.
  // Derrière : un halo coloré (dans la forme du cutout, flou élargi) qui crée
  // le "contour filaire" qui longe l'objet. La photo standard reste accessible
  // via les thumbs. Pas de silhouette en aplat plein.
  const cutoutRef = c.cutout || (c.photos?.[0] && _dioPhotoFor(c) !== c.photos[0] ? _dioPhotoFor(c) : null);
  const hasCutout = !!cutoutRef;
  // Séquence de photos : PNG cutout en 1er, puis photos standards (sans doublon)
  const photoSequence = hasCutout
    ? [cutoutRef, ...photos.filter(p => p !== cutoutRef)]
    : photos.slice();
  // V11 — plus d'aplat couleur : uniquement un contour filaire (outline) qui
  // englobera toute la fiche (photo + texte). Positionné au niveau de
  // .portrait-split via `sheetOutlineHTML` plus bas.
  const sizeCat = _sizeCategoryOf(c);
  const haloColor = sizeCat.textColor;
  const sheetOutlineHTML = hasCutout
    ? `<div class="portrait-sheet-outline" aria-hidden="true" style="--co-color:${haloColor}; --co-mask:url('${photoUrl(cutoutRef)}')"></div>
       <div class="portrait-sheet-glow" aria-hidden="true" style="--cg-color:${haloColor}"></div>`
    : '';
  const mainPhotoHTML = photoSequence.length > 0
    ? `<img src="${photoUrl(photoSequence[0])}" alt="${esc(c.name || 'Sans titre')}" data-idx="0" class="portrait-main-img" style="cursor:zoom-in">`
    : `<div class="portrait-no-photo">◻</div>`;
  // V27 — vignettes atteignables au clavier (Entrée / Espace), nom = vue n
  const thumbsHTML = photoSequence.length > 1
    ? `<div class="portrait-thumbs">${photoSequence.map((p,i) =>
        `<img src="${photoUrl(p)}" alt="${esc((c.name || 'Sans titre').replace(/[.\s]+$/, ''))}, vue ${i+1}" data-idx="${i}" role="button" tabindex="0" aria-pressed="${i===0}" class="portrait-thumb${i===0?' active':''}">`).join('')}</div>`
    : '';

  // ── Attributes — V19 : affichage réduit à Matière · Style · Taille.
  //    La Tonalité est affichée séparément en bas (via c.univers), pas dans
  //    cette boucle. Les anciens attributs (motifs/couleurs/usage/etat_traces/
  //    role/identite/ambiance) ne sont plus affichés mais leurs valeurs
  //    restent en base — rien n'est effacé.
  const order = ['matieres', 'origine', 'taille'];
  const attrKeys = [];
  order.forEach(entry => {
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && entry.group) return;
    if (Array.isArray(entry)) entry.forEach(k => attrKeys.push(k));
    else attrKeys.push(entry);
  });
  const attrs = c.attributes || {};
  // V20 — on affiche TOUS les attributs présents (y compris les clés legacy comme
  //       "ambiance" en base) mais avec un label propre (jamais en MAJUSCULES, jamais
  //       "AMBIANCE"). Overrides V19 pour "origine" → "Style".
  const _attrLabel = (k) => {
    if (k === 'origine')  return 'Style';
    if (k === 'tonalite') return 'Tonalité';
    const raw = ATTRIBUTES_DEF[k]?.label || k;
    // Normalise : 1ère lettre en haut, reste en bas (évite "AMBIANCE" en dur)
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  };
  // On liste d'abord les clés de `order` (ordre voulu), puis toutes les clés
  // restantes de `attrs` (legacy), pour ne jamais perdre une info stockée.
  const seen = new Set(attrKeys);
  const legacyKeys = Object.keys(attrs).filter(k => !seen.has(k));
  const attrRowsHTML = [...attrKeys, ...legacyKeys].map(k => {
    const vals = attrs[k];
    if (!vals || (Array.isArray(vals) ? vals.length === 0 : !vals)) return '';
    const label = _attrLabel(k);
    const arr = Array.isArray(vals) ? vals : [vals];
    return `<div class="portrait-attr-row">
      <span class="portrait-attr-label">${esc(label)}</span>
      <div class="portrait-attr-pills">${arr.filter(Boolean).map(v=>`<span class="portrait-attr-pill">${esc(v)}</span>`).join('')}</div>
    </div>`;
  }).filter(Boolean).join('');

  // Label dynamique depuis Paramètres (tombe sur "Atmosphère" par défaut si non défini)
  const universLabel = 'Tonalité';  // V19 — force la nouvelle valeur
  const universHTML = (c.univers||[]).length
    ? `<div class="portrait-attr-row"><span class="portrait-attr-label">${esc(universLabel)}</span>
        <div class="portrait-attr-pills">${(c.univers||[]).map(u=>`<span class="portrait-attr-pill portrait-pill-univers">${esc(u)}</span>`).join('')}</div>
       </div>` : '';
  const kwHTML = (c.keywords||[]).length
    ? `<div class="portrait-attr-row"><span class="portrait-attr-label">Mots-clés</span>
        <div class="portrait-attr-pills">${(c.keywords||[]).map(k=>`<span class="portrait-attr-pill">${esc(k)}</span>`).join('')}</div>
       </div>` : '';

  // ── Header pills ──
  // Verbe : italique flottant, sans fond — cohérent avec les cartes
  const verbePill = c.category
    ? `<span class="portrait-verbe-pill">${esc(c.category)}</span>` : '';
  const typoPill = sub
    ? `<span class="portrait-typo-pill">${esc(sub)}</span>` : '';

  // ── Meta line ── statut dynamique filtré sur valeurs réelles (exclut "Tous" et vide)
  const isValidStatus = c.itemStatus && ['Disponible','Vendu','Pas à vendre','Brouillon'].includes(c.itemStatus);
  const metaHTML = [
    isValidStatus ? `<span class="portrait-status-dot" style="background:${statusColor}"></span><span class="portrait-status-text">${esc(c.itemStatus)}</span>` : '',
    (c.price != null && c.price !== '') ? `<span class="portrait-price">${c.price} €</span>` : '',
    c.depotVente ? `<span class="portrait-meta-tag">Dépôt-vente${c.depotVenteName?' · '+esc(c.depotVenteName):''}</span>` : '',
    c.artiste    ? `<span class="portrait-meta-tag">Création${c.artisteName?' · '+esc(c.artisteName):''}</span>` : ''
  ].filter(Boolean).join('');

  const expoChipsHTML = ''; // section Expositions supprimée

  // V5 : couleur halo rectangulaire du modal = bgColor de la TAILLE (plus l'intention)
  const portraitHaloColor = sizeCat.bgColor;
  document.getElementById('detailModal').style.setProperty('--portrait-verbe-accent', portraitHaloColor);

  // Fragment modal variant
  if (c.type === 'fragment') {
    const bg  = c.backgroundColor || NOIR;
    const lum = _luminance(bg);
    const fg  = lum > 0.35 ? NOIR : '#f5f5f0';
    body.innerHTML = `
      <div class="portrait-split portrait-sheet-mode" style="--portrait-verbe-accent:${portraitHaloColor}">
        ${sheetOutlineHTML}
        <div class="portrait-photo-col" style="display:flex;align-items:center;justify-content:center;min-height:200px;padding:32px">
          <p style="font-family:'Spectral',Georgia,serif;font-style:italic;font-size:20px;line-height:1.7;color:${lum > 0.35 ? NOIR : '#f5f5f0'};text-align:center;max-width:360px">${esc(c.textContent||'')}</p>
        </div>
        <div class="portrait-info-col">
          ${(verbePill||typoPill) ? `<div class="portrait-pills-row">${verbePill}${typoPill}</div>` : ''}
          <h2 class="portrait-title" id="detailHeading">${esc(c.name||'Fragment')}</h2>
          ${metaHTML ? `<div class="portrait-meta">${metaHTML}</div>` : ''}
          ${expoChipsHTML}
        </div>
      </div>`;
  } else {
    body.innerHTML = `
      <div class="portrait-split portrait-sheet-mode" style="--portrait-verbe-accent:${portraitHaloColor}">
        ${sheetOutlineHTML}
        <div class="portrait-photo-col">
          <div class="portrait-main-wrap">${mainPhotoHTML}</div>
          ${thumbsHTML}
        </div>
        <div class="portrait-info-col">
          ${(verbePill||typoPill) ? `<div class="portrait-pills-row">${verbePill}${typoPill}</div>` : ''}
          <h2 class="portrait-title" id="detailHeading">${esc(c.name)}</h2>
          ${metaHTML ? `<div class="portrait-meta">${metaHTML}</div>` : ''}
          <div class="portrait-sep"></div>
          ${c.description ? `<p class="portrait-desc">${esc(c.description).replace(/\n/g,'<br>')}</p><div class="portrait-sep"></div>` : ''}
          <div class="portrait-attrs">
            ${attrRowsHTML}
            ${universHTML}
            ${kwHTML}
          </div>
          ${expoChipsHTML}
        </div>
      </div>`;
  }

  // Lightbox + bascule photo via thumbs (séquence cutout → photos standards)
  body.querySelectorAll('.portrait-main-img').forEach(img => {
    img.addEventListener('click', () => {
      LB.photos = photoSequence;
      LB.idx = parseInt(img.dataset.idx)||0;
      showLightbox();
    });
  });
  body.querySelectorAll('.portrait-thumb').forEach(thumb => {
    thumb.addEventListener('click', () => {
      const idx = parseInt(thumb.dataset.idx)||0;
      const main = body.querySelector('.portrait-main-img');
      if (main) { main.src = photoUrl(photoSequence[idx]); main.dataset.idx = idx; }
      body.querySelectorAll('.portrait-thumb').forEach(t => {
        const on = parseInt(t.dataset.idx)===idx;
        t.classList.toggle('active', on);
        t.setAttribute('aria-pressed', on);
      });
    });
    thumb.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); thumb.click(); }
    });
  });

  // Breadcrumb: push item name
  pushBreadcrumb(c.name || 'Détail', () => {
    closeDetail();
  });
  renderBreadcrumbBar();

  // « Modifier » n'existe que dans l'atelier (retiré de la vitrine en V26).
  if (IS_ADMIN) document.getElementById('detailEditBtn').onclick = () => { closeDetail(); openEdit(id); };
  // V4 : on retire le mode silhouette (plus d'aplat géant), le halo original fait le job
  document.getElementById('detailModal').classList.remove('silhouette-mode');
  // Injecte (une seule fois) le filter SVG d'outline utilisé par .portrait-cutout-outline
  if (!document.getElementById('portraitOutlineFilterSvg')) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'portraitOutlineFilterSvg';
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    svg.innerHTML = `
      <defs>
        <filter id="portraitOutlineFilter" x="-20%" y="-20%" width="140%" height="140%">
          <!-- V11 : contour plus épais (3px) pour une fenêtre filaire marquée -->
          <feMorphology in="SourceGraphic" operator="dilate" radius="3" result="dilated"/>
          <feComposite in="dilated" in2="SourceGraphic" operator="out"/>
        </filter>
      </defs>`;
    document.body.appendChild(svg);
  }
  document.getElementById('detailModal').style.display = 'flex';
  // V27 — le focus entre dans la fiche (le lecteur d'écran annonce le titre)
  if (!_wasOpen) _dm.querySelector('.modal[role="dialog"]')?.focus({ preventScroll: true });
}

function detailNav(dir) {
  const list=state.detailList.length?state.detailList:state.collections;
  const pos=list.findIndex(x=>x.id===state.detailCurrentId); if(pos===-1) return;
  openDetail(list[(pos+dir+list.length)%list.length].id);
}
function closeDetail() {
  const dm = document.getElementById('detailModal');
  if (dm.style.display === 'none') return;
  dm.style.display = 'none';
  // V27 — retour du focus : l'objet affiché en dernier s'il est à l'écran
  // (après ‹ ›), sinon l'élément qui avait ouvert la fiche.
  const id = state.detailCurrentId;
  const sel = id != null ? `[data-id="${String(id).replace(/["\\]/g, '\\$&')}"]` : null;
  const opener = _detailReturnFocus && document.contains(_detailReturnFocus) ? _detailReturnFocus : null;
  const candidates = sel ? [...document.querySelectorAll(sel)].filter(el => el.tabIndex >= 0 && el.getClientRects().length) : [];
  // Ordre : l'ouvreur s'il montre encore cet objet, puis l'objet dans la page
  // (pluie, grille), puis ailleurs (vignettes épinglées), sinon l'ouvreur.
  const main = document.getElementById('mainArea');
  const back = (opener && candidates.includes(opener) && opener)
    || candidates.find(el => main?.contains(el))
    || candidates[0]
    || opener;
  _detailReturnFocus = null;
  back?.focus({ preventScroll: true });
}

// ── Trios Generator ────────────────────────────────────────────────────────────
function _fingerprint(c) {
  const tags = new Set();
  (c.univers||[]).forEach(u => tags.add('u:'+u));
  (c.keywords||[]).forEach(k => tags.add('k:'+k));
  if (c.category) tags.add('v:'+c.category);
  const attrs = c.attributes || {};
  Object.entries(attrs).forEach(([key, vals]) => {
    (Array.isArray(vals)?vals:[vals]).filter(Boolean).forEach(v => tags.add(`a:${key}:${v}`));
  });
  return tags;
}
function _sharedTags(fpA, fpB) { return [...fpA].filter(t => fpB.has(t)); }
function _tagLabel(t) {
  // 'u:mélancolique' → 'mélancolique', 'a:matieres:laiton' → 'laiton', 'v:Raconter' → 'Raconter'
  const parts = t.split(':');
  return parts[parts.length-1];
}

// Helper central : construit un trio depuis un pool en respectant les slots verrouillés.
// - prevObjects / locked : si fournis, les slots verrouillés (locked[i] === true) gardent prevObjects[i].
// - pickStrategy(available, n) : optionnelle, choisit `n` objets parmi `available`. Défaut = shuffle.
function _fillTrioWithLocks(pool, prevObjects, locked, pickStrategy) {
  const result = [null, null, null];
  const usedIds = new Set();
  if (prevObjects && locked) {
    for (let i = 0; i < 3; i++) {
      if (locked[i] && prevObjects[i]) {
        result[i] = prevObjects[i];
        usedIds.add(prevObjects[i].id);
      }
    }
  }
  const needed = result.filter(r => !r).length;
  if (needed === 0) return result.slice();
  const available = pool.filter(c => !usedIds.has(c.id));
  if (available.length < needed) return null;
  const picks = pickStrategy
    ? pickStrategy(available, needed)
    : [...available].sort(() => Math.random() - 0.5).slice(0, needed);
  if (!picks || picks.length < needed) return null;
  let pi = 0;
  for (let i = 0; i < 3; i++) {
    if (!result[i]) result[i] = picks[pi++];
  }
  return result;
}

// ── Trios helpers ─────────────────────────────────────────────────────────────

// Mode Affinités : règle + valeur précise (ou aléatoire si value vide)
function _generateTrioByRule(rule, value, prevObjects, locked) {
  // V14 — pioche dans les épinglés d'abord, fallback toute la collection
  const base = state.collections.filter(c => c.type !== 'note' && c.type !== 'journal-photo');
  const pinned = base.filter(c => c.bookmarked);
  const cols = pinned.length >= 3 ? pinned : base;
  const _buildMap = getter => {
    const map = {};
    cols.forEach(c => (getter(c)||[]).forEach(v => { if (!map[v]) map[v]=[]; map[v].push(c); }));
    return map;
  };
  const _pick = (map, label) => {
    let key = value || '';
    if (!key || !map[key] || map[key].length < 3) {
      const keys = Object.keys(map).filter(k => map[k].length >= 3).sort(() => Math.random() - 0.5);
      if (!keys.length) return null;
      key = keys[0];
    }
    const objects = _fillTrioWithLocks(map[key], prevObjects, locked);
    if (!objects) return null;
    return { objects, linkTags: [key], ruleLabel: `${label} — ${key}`, _rule: rule, _ruleValue: key };
  };
  switch (rule) {
    case 'monochrome': return _pick(_buildMap(c => c.attributes?.couleurs), 'Couleur');
    case 'epoque':     return _pick(_buildMap(c => c.attributes?.origine),  'Style');
    case 'matiere':    return _pick(_buildMap(c => c.attributes?.matieres), 'Matière');
    // V19 — « Tonalité » lit d'abord c.univers (ancienne clé Atmosphère toujours
    //       utilisée en stockage), puis c.attributes?.tonalite en secours.
    case 'tonalite':   return _pick(_buildMap(c => (c.univers && c.univers.length) ? c.univers : (c.attributes?.tonalite || [])), 'Tonalité');
    default: return null;
  }
}

// Peuple le dropdown d'une pill Affinités avec les valeurs ayant ≥3 objets,
// précédées d'une option « (au hasard) » qui laisse le tirage piocher.
// Nuancier basique (nom couleur → hex) pour afficher les swatches
const _TRIOS_COLOR_HEX = {
  'blanc': '#FFFFFF', 'noir': '#1A1A1A', 'gris': '#9CA3AF', 'beige': '#E8DCC4',
  'crème': '#F5EBD8', 'écru': '#E8E0CF', 'marron': '#8B5A3C', 'chocolat': '#4E342E',
  'rouge': '#C94A3C', 'rose': '#E8A4B0', 'orange': '#D97A45', 'ocre': '#C8984B',
  'jaune': '#E9C66B', 'safran': '#D4A64A', 'moutarde': '#B88A2E',
  'vert': '#5C8A5C', 'sauge': '#9CAE9B', 'kaki': '#6E6E4A', 'olive': '#7A7A48',
  'bleu': '#4A6B8A', 'indigo': '#3A4A6B', 'turquoise': '#5FA8A5', 'cyan': '#6BA8B8',
  'violet': '#7A5A8A', 'améthyste': '#8B6B8C', 'mauve': '#9C8AA8', 'lilas': '#B8A8C8',
  'doré': '#C9A54A', 'argenté': '#B8B8B8', 'laiton': '#B88E3A', 'cuivre': '#A66B3A'
};
function _triosColorFor(name) {
  const k = String(name || '').toLowerCase().trim();
  if (_TRIOS_COLOR_HEX[k]) return _TRIOS_COLOR_HEX[k];
  // fuzzy match : première paire couleur connue qui matche
  for (const [key, hex] of Object.entries(_TRIOS_COLOR_HEX)) {
    if (k.includes(key)) return hex;
  }
  return '#C4C0B8';
}

function _populateTriosRuleDropdown(rule) {
  const dd = document.querySelector(`.trios-rule-dropdown[data-rule="${rule}"]`);
  if (!dd) return;
  const cols = state.collections.filter(c => c.type !== 'note' && c.type !== 'journal-photo');
  let getter, placeholder;
  if (rule === 'monochrome') { getter = c => c.attributes?.couleurs; placeholder = 'Toutes les teintes (au hasard)'; }
  else if (rule === 'epoque')  { getter = c => c.attributes?.origine;  placeholder = 'Toutes les époques (au hasard)'; }
  else if (rule === 'matiere') { getter = c => c.attributes?.matieres; placeholder = 'Toutes les matières (au hasard)'; }
  else { dd.innerHTML = ''; return; }
  const counts = {};
  cols.forEach(c => (getter(c)||[]).forEach(v => { counts[v] = (counts[v]||0) + 1; }));
  const eligible = Object.entries(counts).filter(([_, n]) => n >= 3).sort((a, b) => a[0].localeCompare(b[0], 'fr'));
  // V12 — Pour "Couleur", nuancier éventail (pastilles rondes)
  if (rule === 'monochrome') {
    const swatchesHTML = eligible.map(([v, n]) =>
      `<button type="button" class="trios-color-swatch trios-rule-option" data-rule="${rule}" data-value="${esc(v)}"
               style="background:${_triosColorFor(v)}" title="${esc(v)} (${n})" aria-label="${esc(v)}"></button>`
    ).join('');
    dd.innerHTML = `
      <button type="button" class="trios-rule-option" data-rule="${rule}" data-value="" style="display:block;margin-bottom:6px;font-style:italic">${esc(placeholder)}</button>
      <div class="trios-color-fan">${swatchesHTML}</div>`;
    return;
  }
  dd.innerHTML =
    `<button type="button" class="trios-rule-option" data-rule="${rule}" data-value="">${esc(placeholder)}</button>` +
    eligible.map(([v, n]) =>
      `<button type="button" class="trios-rule-option" data-rule="${rule}" data-value="${esc(v)}">${esc(v)}<span class="trios-rule-option-count">(${n})</span></button>`
    ).join('');
}

// Ferme tous les dropdowns Affinités (utilisé sur clic dehors / changement d'onglet / sélection).
function _closeTriosRuleDropdowns() {
  document.querySelectorAll('.trios-rule-pill').forEach(p => p.setAttribute('aria-expanded', 'false'));
  document.querySelectorAll('.trios-rule-dropdown').forEach(d => { d.hidden = true; });
}

// V12 — Labels unifiés : "Style" + "Matière" (ancien "Même Époque" / "Même Matière")
const TRIOS_DEFAULT_RULE_LABELS = {
  monochrome: 'Couleur',
  epoque: 'Style',
  matiere: 'Matière',
  tonalite: 'Tonalité'   // V19 — 5e règle : trio par atmosphère commune
};

// Affiche la valeur sélectionnée (ex: "Années 70") sur la pill ; vide → restaure le label par défaut.
function _updateTriosRulePillLabel(rule, value) {
  const pill = document.querySelector(`.trios-rule-pill[data-rule="${rule}"]`);
  if (!pill) return;
  const txt = pill.querySelector('.trios-rule-pill-text');
  if (!txt) return;
  txt.textContent = value || TRIOS_DEFAULT_RULE_LABELS[rule] || txt.textContent;
}

// Restaure le texte par défaut des 3 pills (changement d'onglet, reset).
function _resetTriosRulePillLabels() {
  Object.entries(TRIOS_DEFAULT_RULE_LABELS).forEach(([rule, label]) => {
    const txt = document.querySelector(`.trios-rule-pill[data-rule="${rule}"] .trios-rule-pill-text`);
    if (txt) txt.textContent = label;
  });
}

// Reset des verrous (slots) — appelé sur changement d'onglet, Composer, Tirer, changement de pill.
function _resetTriosLocks() {
  _triosLockedSlots = [false, false, false];
}

// SVG cadenas — brutaliste, stroke 2 round, traits francs.
// Dimensionné 10×10 pour matcher le SVG `+` du bouton .card-bookmark-btn,
// afin que le cadenas (gauche) et le + (droite) se répondent en vis-à-vis.
function _lockSvg(closed) {
  if (closed) {
    return `<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="6" y="11" width="12" height="9"/>
      <path d="M9 11V7a3 3 0 0 1 6 0v4"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="6" y="11" width="12" height="9"/>
    <path d="M9 11V7a3 3 0 0 1 6 0v2"/>
  </svg>`;
}

// Affiche / masque la barre d'actions (Re-piocher + Sauvegarder) selon onglet et présence d'un trio.
// - Modes auto (hasard/regles) : Re-piocher visible + Sauvegarder visible si _currentTrio existe.
// - Mode manuel (Assemblage) : Re-piocher caché, Sauvegarder visible si 3 slots remplis.
function _renderTriosActions() {
  const actions  = document.getElementById('triosActions');
  if (!actions) return;
  const repick   = document.getElementById('triosRepickBtn');
  const save     = document.getElementById('triosSaveBtn');
  const result   = document.getElementById('triosResult');
  const isAuto  = _triosActiveTab === 'hasard';
  const hasTrio = !!_currentTrio && result && result.style.display !== 'none';

  if (!isAuto || !hasTrio) {
    actions.style.display = 'none';
    return;
  }
  actions.style.display = '';

  // V14 — Re-piocher utilise le même picto shuffle que la wordbox Oracle (vocabulaire visuel unifié)
  if (repick) {
    repick.style.display = '';
    const lockedCount = _triosLockedSlots.filter(Boolean).length;
    const allLocked = lockedCount === 3;
    repick.disabled = allLocked;
    repick.classList.add('trios-repick-icon');
    repick.setAttribute('aria-label', allLocked
      ? 'Tout est fixé'
      : (lockedCount > 0 ? `Re-piocher ${3 - lockedCount} objet${3 - lockedCount > 1 ? 's' : ''}` : 'Mélanger'));
    repick.setAttribute('title', repick.getAttribute('aria-label'));
    // V30 — icône + label texte visible pour sortir du mystère « ⇄ ».
    repick.innerHTML = SHUFFLE_ICON_SVG + '<span class="trios-repick-label">Mélanger</span>';
  }
  // Sauvegarder (toujours visible avec un trio courant)
  if (save) {
    save.style.display = '';
    save.disabled = false;
    save.textContent = 'Sauvegarder';
  }
}

// Message inline (remplace les alert() bloquants) — affiché dans la link bar avec ton discret.
function _showTriosToast(msg) {
  const bar = document.getElementById('triosLinkBar');
  if (!bar) return;
  bar.innerHTML = `<span class="trios-link-pre" style="color:var(--text-3)">${esc(msg)}</span>`;
}

// Re-pioche le trio courant en respectant les verrous et les paramètres stockés (filtres / règle).
function _regenerateTrio() {
  if (!_currentTrio) return;
  if (_triosLockedSlots.every(Boolean)) return;
  const prev = _currentTrio.objects;
  const locked = _triosLockedSlots;
  let trio = null;
  if (_triosActiveTab === 'hasard') {
    // Collisions fusionné : si une règle est en mémoire, re-pioche par règle ;
    // sinon, pioche aléatoire dans tout l'inventaire.
    if (_currentTrio._rule) {
      trio = _generateTrioByRule(_currentTrio._rule, _currentTrio._ruleValue || '', prev, locked);
    } else {
      trio = _generateAleatoireTrio(prev, locked);
    }
  }
  if (!trio) {
    _showTriosToast('Pas assez d\'objets pour re-piocher.');
    return;
  }
  _currentTrio = trio;
  _setTriosLinkBar(_currentTrio);
  _renderTriosCards(_currentTrio.objects);
  _renderTriosActions();
}

/// Rendu des 3 cartes — utilise cardHTML() (composant universel de la Grille)
function _renderTriosCards(objects) {
  const grid = document.getElementById('triosGrid');
  if (!grid) return;

  // Slot vide — même ratio que la carte (aspect-ratio 1:1 image + body)
  const emptySlotHTML = i => `
    <div class="trios-slot-wrap trios-drop-zone empty" data-slot="${i}">
      <div class="trios-empty-slot">
        <span class="trios-empty-icon">＋</span>
        <span class="trios-empty-label">Emplacement libre</span>
        <span class="trios-empty-hint">Glisser un objet</span>
      </div>
    </div>`;

  if (_triosActiveTab === 'manuel') {
    grid.innerHTML = _triosManualSlots.map((obj, i) => {
      if (obj) {
        // Carte pleine avec bouton retirer superposé
        return `<div class="trios-slot-wrap filled" data-slot="${i}">
          ${cardHTML(obj)}
          <button class="trios-slot-remove" data-slot="${i}" title="Retirer">×</button>
        </div>`;
      }
      return emptySlotHTML(i);
    }).join('');

    // Drop sur toute la slot-wrap (vide ou remplie)
    grid.querySelectorAll('.trios-slot-wrap').forEach(wrap => {
      wrap.addEventListener('dragover', e => { e.preventDefault(); wrap.classList.add('drag-over'); });
      wrap.addEventListener('dragleave', e => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('drag-over'); });
      wrap.addEventListener('drop', e => {
        e.preventDefault(); wrap.classList.remove('drag-over');
        if (_triosDragItem) { _triosManualSlots[+wrap.dataset.slot] = _triosDragItem; _renderTriosManualState(); }
      });
    });
    // Boutons retirer
    grid.querySelectorAll('.trios-slot-remove').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); _triosManualSlots[+btn.dataset.slot] = null; _renderTriosManualState(); });
    });
    // Clic sur carte remplie → fiche détail
    grid.querySelectorAll('.trios-slot-wrap.filled .card').forEach(card => {
      card.addEventListener('click', e => { if (!e.target.closest('.trios-slot-remove')) openDetail(card.dataset.id); });
    });
  } else {
    // Modes Hasard / Règles / Aléatoire — verrou injecté DANS .card-thumb-area
    // (l'image est décalée à droite via width: 85% + margin-left: auto sur .card-thumb-area,
    //  donc positionner le bouton dans le wrap le placerait à gauche de l'image visible).
    grid.innerHTML = objects.map((c, i) => {
      const isLocked = !!_triosLockedSlots[i];
      return `<div class="trios-slot-wrap auto${isLocked ? ' locked' : ''}" data-slot="${i}">
        ${cardHTML(c)}
      </div>`;
    }).join('');
    grid.querySelectorAll('.trios-slot-wrap.auto').forEach(wrap => {
      const i = +wrap.dataset.slot;
      const isLocked = !!_triosLockedSlots[i];
      const lockTitle = isLocked ? 'Libérer cet objet' : 'Fixer cet objet';
      const thumbArea = wrap.querySelector('.card-thumb-area');
      if (!thumbArea) return;
      thumbArea.insertAdjacentHTML('afterbegin',
        `<button class="trios-slot-lock" data-slot="${i}" title="${lockTitle}" aria-label="${lockTitle}" aria-pressed="${isLocked}" onclick="event.stopPropagation();">${_lockSvg(isLocked)}</button>`
      );
    });
    grid.querySelectorAll('.trios-slot-wrap.auto .card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('.trios-slot-lock')) return;
        openDetail(card.dataset.id);
      });
    });
    grid.querySelectorAll('.trios-slot-lock').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const i = +btn.dataset.slot;
        _triosLockedSlots[i] = !_triosLockedSlots[i];
        const wrap = btn.closest('.trios-slot-wrap');
        const nowLocked = _triosLockedSlots[i];
        if (wrap) wrap.classList.toggle('locked', nowLocked);
        const title = nowLocked ? 'Libérer cet objet' : 'Fixer cet objet';
        btn.setAttribute('title', title);
        btn.setAttribute('aria-label', title);
        btn.setAttribute('aria-pressed', String(nowLocked));
        btn.innerHTML = _lockSvg(nowLocked);
        _renderTriosActions();
      });
    });
  }
}

// Inventaire miniature (Assemblage) — limité à la sélection (bookmarked)
function _renderInventoryStrip() {
  const strip = document.getElementById('triosInventoryStrip');
  if (!strip) return;
  // Source : uniquement les objets sélectionnés via "+" (bookmarked)
  const selected = state.collections.filter(c => c.bookmarked);
  const emptyEl = document.getElementById('triosEmptySelection');
  const infoEl  = document.getElementById('triosSelectionInfo');
  if (selected.length === 0) {
    strip.innerHTML = '';
    if (emptyEl) emptyEl.style.display = '';
    if (infoEl)  infoEl.textContent = '';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';
  if (infoEl)  infoEl.textContent = `${selected.length} objet${selected.length > 1 ? 's' : ''} sélectionné${selected.length > 1 ? 's' : ''}`;
  const items = selected;
  strip.innerHTML = items.map(c => {
    const img = c.photos?.[0] ? photoUrl(c.photos[0]) : null;
    const inSlot = _triosManualSlots.some(s => s?.id === c.id);
    return `<div class="trios-inv-item${inSlot?' in-slot':''}" draggable="true" data-id="${c.id}" title="${esc(c.name)}">
      ${img ? `<img src="${img}" alt="">` : `<div class="trios-inv-placeholder"></div>`}
      <span class="trios-inv-name">${esc(c.name)}</span>
    </div>`;
  }).join('');
  strip.querySelectorAll('.trios-inv-item').forEach(item => {
    item.addEventListener('dragstart', e => {
      _triosDragItem = state.collections.find(c => c.id === item.dataset.id) || null;
      e.dataTransfer.effectAllowed = 'copy';
      item.classList.add('dragging');
    });
    item.addEventListener('dragend', () => { _triosDragItem = null; item.classList.remove('dragging'); });
  });
}

// V12 — "Triptyque lié par" supprimé : seule la règle (si une filtre est active)
// reste comme sous-titre discret au-dessus des 3 objets.
function _setTriosLinkBar(trio) {
  const bar = document.getElementById('triosLinkBar');
  if (!bar) return;
  if (trio?.ruleLabel) {
    bar.innerHTML = `<span class="trios-link-pre">${esc(trio.ruleLabel)}</span>`;
  } else {
    bar.innerHTML = '';
  }
}

// V13 — Mode Assemblage : atelier de collage libre, espace 2:3.
// - Bande des épinglés (PNG détourés) à gauche
// - Canvas 2:3 à droite pour composer
// - Drag depuis la bande vers le canvas → pose l'objet
// - Clic-drag dans le canvas déplace ; molette redimensionne ; double-clic retire
let _triosAssemblyItems = []; // [{id, x%, y%, w%}]
let _triosAsmDragSrc = null;
try { _triosAssemblyItems = JSON.parse(localStorage.getItem('charchives_assembly') || '[]'); } catch(e) {}

function _saveAssembly() {
  try { localStorage.setItem('charchives_assembly', JSON.stringify(_triosAssemblyItems)); } catch(e) {}
}
function _assemblyCutoutFor(c) {
  if (!c) return null;
  return c.cutout || (typeof _dioPhotoFor === 'function' ? _dioPhotoFor(c) : null) || c.photos?.[0];
}

function _renderTriosManualState() {
  const panel = document.getElementById('triosPanelManuel');
  if (!panel) return;
  // Masque les résidus de l'ancien mode slots
  const resultEl = document.getElementById('triosResult');
  if (resultEl) resultEl.style.display = 'none';
  const bar = document.getElementById('triosLinkBar');
  if (bar) bar.innerHTML = '';

  // Injecte le layout assembly si absent (préserve état pendant renders)
  if (!panel.querySelector('.trios-assembly-root')) {
    panel.innerHTML = `
      <div class="trios-manual-header">
        <span class="trios-selection-info" id="triosSelectionInfo"></span>
        <div class="trios-assembly-actions">
          <button class="trios-assembly-clear" id="triosAssemblyClear" type="button">Vider le collage</button>
        </div>
      </div>
      <div class="trios-assembly-root">
        <div class="trios-assembly-strip" id="triosAssemblyStrip" aria-label="Objets épinglés (glisser-déposer)"></div>
        <div class="trios-assembly-canvas-wrap">
          <div class="trios-assembly-canvas" id="triosAssemblyCanvas" aria-label="Espace de collage 2:3"></div>
        </div>
      </div>
      <div class="trios-empty-selection" id="triosEmptySelection" style="display:none">
        <p>Aucun objet dans votre sélection.</p>
        <p class="trios-empty-hint">Épinglez des objets depuis le Catalogue (★).</p>
      </div>
    `;
    _bindTriosAssembly();
  }
  _renderTriosAssemblyStrip();
  _renderTriosAssemblyCanvas();
  _renderTriosActions();
}

function _renderTriosAssemblyStrip() {
  const strip = document.getElementById('triosAssemblyStrip');
  if (!strip) return;
  const selected = state.collections.filter(c => c.bookmarked && c.type !== 'note' && c.type !== 'journal-photo');
  const emptyEl = document.getElementById('triosEmptySelection');
  const infoEl  = document.getElementById('triosSelectionInfo');
  if (selected.length === 0) {
    strip.innerHTML = '';
    if (emptyEl) emptyEl.style.display = '';
    if (infoEl)  infoEl.textContent = '';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';
  if (infoEl)  infoEl.textContent = `${selected.length} objet${selected.length > 1 ? 's' : ''} épinglé${selected.length > 1 ? 's' : ''}`;
  strip.innerHTML = selected.map(c => {
    const img = _assemblyCutoutFor(c);
    const url = img ? photoUrl(img) : null;
    return `<div class="trios-asm-strip-item" draggable="true" data-id="${esc(c.id)}" title="${esc(c.name || '')}">
      ${url ? `<img src="${url}" alt="" draggable="false">` : `<div class="trios-asm-strip-placeholder">◻</div>`}
    </div>`;
  }).join('');
  strip.querySelectorAll('.trios-asm-strip-item').forEach(el => {
    el.addEventListener('dragstart', e => {
      _triosAsmDragSrc = el.dataset.id;
      e.dataTransfer.effectAllowed = 'copy';
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => {
      _triosAsmDragSrc = null;
      el.classList.remove('dragging');
    });
    // Alt : clic ajoute au centre si pas drag
    el.addEventListener('click', () => {
      _addAssemblyItem(el.dataset.id, 50, 50);
    });
  });
}

function _addAssemblyItem(id, xPct, yPct) {
  if (!id) return;
  _triosAssemblyItems.push({ id, x: xPct, y: yPct, w: 22 });
  _saveAssembly();
  _renderTriosAssemblyCanvas();
}

function _renderTriosAssemblyCanvas() {
  const canvas = document.getElementById('triosAssemblyCanvas');
  if (!canvas) return;
  canvas.innerHTML = _triosAssemblyItems.map((it, i) => {
    const c = state.collections.find(x => x.id === it.id);
    if (!c) return '';
    const img = _assemblyCutoutFor(c);
    const url = img ? photoUrl(img) : '';
    const rot = it.r || 0;
    // V16 — Poignées visibles : coin bas-droit = redim, coin haut-droit = rotation
    return `<div class="trios-asm-canvas-item" data-i="${i}" data-id="${esc(it.id)}"
       style="left:${it.x}%; top:${it.y}%; width:${it.w}%; --rot:${rot}deg"
       title="${esc(c.name || '')}">
       <img src="${url}" alt="" draggable="false">
       <span class="trios-asm-handle trios-asm-handle-rotate" data-role="rotate" aria-label="Pivoter" title="Pivoter">
         <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
           <path d="M4 12a8 8 0 1 0 2.3-5.7"/>
           <path d="M4 4v4h4"/>
         </svg>
       </span>
       <span class="trios-asm-handle trios-asm-handle-resize" data-role="resize" aria-label="Redimensionner" title="Redimensionner">
         <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
           <path d="M20 20L8 20L8 8"/>
           <path d="M20 20L20 8L8 8"/>
         </svg>
       </span>
       <button class="trios-asm-handle trios-asm-handle-close" data-role="close" type="button" aria-label="Retirer" title="Retirer">×</button>
     </div>`;
  }).join('');
  _bindCanvasItems();
}

function _bindCanvasItems() {
  const canvas = document.getElementById('triosAssemblyCanvas');
  if (!canvas) return;
  canvas.querySelectorAll('.trios-asm-canvas-item').forEach(el => {
    const i = +el.dataset.i;

    // V16 — Croix de suppression
    el.querySelector('[data-role="close"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      _triosAssemblyItems.splice(i, 1);
      _saveAssembly();
      _renderTriosAssemblyCanvas();
    });

    // V16 — Poignée de rotation (coin haut-droit) : angle au centre
    el.querySelector('[data-role="rotate"]')?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
      const origRot = _triosAssemblyItems[i].r || 0;
      const move = (ev) => {
        const a = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI;
        _triosAssemblyItems[i].r = origRot + (a - startAngle);
        el.style.setProperty('--rot', _triosAssemblyItems[i].r + 'deg');
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        _saveAssembly();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });

    // V16 — Poignée de redim (coin bas-droit) : distance du centre pilote la largeur
    el.querySelector('[data-role="resize"]')?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      const canvasRect = canvas.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const startDist = Math.hypot(e.clientX - cx, e.clientY - cy);
      const origW = _triosAssemblyItems[i].w || 22;
      const move = (ev) => {
        const d = Math.hypot(ev.clientX - cx, ev.clientY - cy);
        const ratio = d / (startDist || 1);
        _triosAssemblyItems[i].w = Math.max(6, Math.min(90, origW * ratio));
        el.style.width = _triosAssemblyItems[i].w + '%';
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        _saveAssembly();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });

    // Déplacement — sur l'élément lui-même (pas sur les poignées)
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.trios-asm-handle')) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const rect = canvas.getBoundingClientRect();
      const startX = e.clientX, startY = e.clientY;
      const origX = _triosAssemblyItems[i].x, origY = _triosAssemblyItems[i].y;
      const move = (ev) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;
        _triosAssemblyItems[i].x = Math.max(0, Math.min(100, origX + dxPct));
        _triosAssemblyItems[i].y = Math.max(0, Math.min(100, origY + dyPct));
        el.style.left = _triosAssemblyItems[i].x + '%';
        el.style.top  = _triosAssemblyItems[i].y + '%';
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        _saveAssembly();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    });
  });
}

function _bindTriosAssembly() {
  const canvas = document.getElementById('triosAssemblyCanvas');
  if (!canvas) return;
  canvas.addEventListener('dragover', e => {
    if (!_triosAsmDragSrc) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  canvas.addEventListener('drop', e => {
    if (!_triosAsmDragSrc) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top)  / rect.height) * 100;
    _addAssemblyItem(_triosAsmDragSrc, xPct, yPct);
    _triosAsmDragSrc = null;
  });
  // Bouton vider
  document.getElementById('triosAssemblyClear')?.addEventListener('click', () => {
    _triosAssemblyItems = [];
    _saveAssembly();
    _renderTriosAssemblyCanvas();
  });
}

function renderTrios() {
  // Injecte la description éditable
  const triosDescEl = document.getElementById('triosDesc');
  if (triosDescEl) triosDescEl.textContent = PAGE_DESCRIPTIONS.triptyque || '';
  // V14 — pré-affiche la description courte du mode actif dans l'éventail
  const fanDescEl = document.getElementById('triosFanDesc');
  if (fanDescEl) {
    const d = {
      hasard: 'Trois objets épinglés, en collage automatique.',
      manuel: 'Composez librement avec vos objets épinglés.',
      oracle: 'Une pensée, l\'oracle répond en objets.'
    };
    fanDescEl.textContent = d[_triosActiveTab] || '';
  }
  // V12 — Mode Assemblage : branche dédiée (visualise tous les épinglés, pas de limite 3)
  if (_triosActiveTab === 'manuel') {
    document.getElementById('triosEmpty').style.display = 'none';
    _renderTriosManualState();
    return;
  }
  // Applique la visibilité des onglets (Paramètres > Onglets Triptyque > Masquer)
  _syncTriosTabLabels();
  // Si l'onglet actif est masqué, bascule sur le premier visible
  const tabIdxMap = { hasard: 0, oracle: 1 };
  const activeIdx = tabIdxMap[_triosActiveTab];
  if (activeIdx != null && isTriosTabHidden(activeIdx)) {
    const firstVisible = ['hasard', 'oracle'].find((t, i) => !isTriosTabHidden(i));
    if (firstVisible) {
      _triosActiveTab = firstVisible;
      document.querySelectorAll('.trios-fan-tag').forEach(b => _setTabActive(b, b.dataset.tab === firstVisible));
      document.getElementById('triosPanelHashard').style.display = firstVisible === 'hasard' ? '' : 'none';
      document.getElementById('triosPanelOracle')?.style.setProperty('display', firstVisible === 'oracle' ? '' : 'none');
    }
  }
  const result  = document.getElementById('triosResult');
  const empty   = document.getElementById('triosEmpty');
  if (state.collections.length < 3) {
    result.style.display = 'none'; empty.style.display = ''; _renderTriosActions(); return;
  }
  empty.style.display = 'none';

  if (_triosActiveTab === 'hasard') {
    // Collisions fusionné : aléatoire par défaut, ou par règle si _currentTrio._rule existe.
    // Restaure la pill active + son label (valeur sélectionnée) si une règle est en mémoire.
    if (_currentTrio?._rule) {
      document.querySelectorAll('.trios-rule-pill').forEach(p =>
        p.classList.toggle('active', p.dataset.rule === _currentTrio._rule));
      _resetTriosRulePillLabels();
      _updateTriosRulePillLabel(_currentTrio._rule, _currentTrio._ruleValue || '');
    } else {
      // Pas de règle active → trio aléatoire (généré à l'arrivée si nécessaire)
      if (!_currentTrio) _currentTrio = _generateAleatoireTrio();
    }
    if (_currentTrio) { _setTriosLinkBar(_currentTrio); _renderTriosCards(_currentTrio.objects); result.style.display = ''; }
    else result.style.display = 'none';
  } else if (_triosActiveTab === 'oracle') {
    // Oracle : sous-mode du Triptyque. Le panel Oracle gère lui-même sa scène
    // (input + triptyque) et sa galerie via renderOracle(). On masque les
    // éléments communs Triptyque (trio result, link bar, saved).
    result.style.display = 'none';
    document.getElementById('triosLinkBar').innerHTML = '';
    renderOracle();
  }
  _renderSavedTrios();
  _renderTriosActions();
}

// Génère un trio aléatoire — pool large (tout l'inventaire hors notes/photos).
// Calcule les tags communs aux 3 objets pour alimenter le lien narratif "Triptyque lié par xxx".
function _generateAleatoireTrio(prevObjects, locked) {
  // V14 — Collisions pioche désormais UNIQUEMENT dans les objets épinglés (★).
  // Fallback sur toute la collection si moins de 3 épinglés.
  const base = state.collections.filter(c =>
    c.type !== 'note' && c.type !== 'journal-photo'
  );
  const pinned = base.filter(c => c.bookmarked);
  const pool = pinned.length >= 3 ? pinned : base;
  if (pool.length < 3) return null;
  const objects = _fillTrioWithLocks(pool, prevObjects, locked);
  if (!objects) return null;
  const fp = objects.map(_fingerprint);
  const common = [...fp[0]].filter(t => fp[1].has(t) && fp[2].has(t));
  return {
    objects,
    linkTags: common.slice(0, 3).map(_tagLabel).filter(Boolean),
    rule: 'aleatoire',
    label: pinned.length >= 3 ? 'Collage parmi les épinglés' : 'Composition aléatoire'
  };
}

// ══ ORACLE — Générateur de Triptyque par texte libre ═══════════════════════
// L'utilisateur écrit un mot, une phrase ou une pensée. Un algorithme de
// scoring lexical parcourt la description (poèmes), l'intention, les
// attributs (matière, couleur, identité, usage), les typologies et les tags
// pour faire émerger 3 objets en résonance.
let _oracleQuery   = '';     // dernière saisie validée
let _oracleResults = [];     // 3 objets sortis par l'oracle
let _oracleAnswered = false; // une fois validé, le champ se décale vers le haut
// Sub-navigation : deux modes de l'Oracle (sélecteur top-right sous l'onglet)
//   'nouveau'        → input + triptyque ("Nouveau tirage")
//   'reminiscences'  → registre des lectures archivées ("Réminiscences")
let _oracleMode = 'nouveau';
// Archivage des lectures : tri-état pour la lecture courante.
//   null  → question "Archiver ?" affichée
//   true  → l'utilisatrice a dit Oui → "✓ Archivée"
//   false → l'utilisatrice a dit Non → question masquée silencieusement
let _oracleCurrentArchived = null;
let _oracleArchive = [];     // [{ id, query, objectIds, savedAt }]
const ORACLE_ARCHIVE_KEY = 'charchives_oracle_archive';

// Charge l'archive depuis localStorage au démarrage (idempotent, safe).
function _loadOracleArchive() {
  try {
    const raw = localStorage.getItem(ORACLE_ARCHIVE_KEY);
    _oracleArchive = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(_oracleArchive)) _oracleArchive = [];
  } catch(e) {
    console.warn('[Oracle] archive corrompue — reset.', e);
    _oracleArchive = [];
  }
}
// Persiste l'archive dans localStorage.
function _persistOracleArchive() {
  try { localStorage.setItem(ORACLE_ARCHIVE_KEY, JSON.stringify(_oracleArchive)); }
  catch(e) { console.warn('[Oracle] archive save failed', e); }
}

// Archive la lecture courante (phrase + ids des 3 objets + date ISO).
// On stocke seulement les ids → l'archive reste valide même si les objets
// sont édités plus tard. Si un objet est supprimé, il sera juste manquant
// au moment de la restitution (filtré dans _renderOracleGallery).
function _archiveOracleReading() {
  if (_oracleCurrentArchived === true) return;
  if (!_oracleQuery || !_oracleResults.length) return;
  const entry = {
    id: 'orc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    query: _oracleQuery,
    objectIds: _oracleResults.map(c => c.id),
    savedAt: new Date().toISOString()
  };
  _oracleArchive.unshift(entry);  // newest first
  _persistOracleArchive();
  _oracleCurrentArchived = true;
  renderOracle();
}

// Décline l'archivage — la question disparaît sans rien sauvegarder.
function _declineOracleArchive() {
  _oracleCurrentArchived = false;
  renderOracle();
}

// Restitue une lecture archivée : bascule en mode "nouveau", remplit l'input,
// repose les 3 cartes du triptyque. Synchronise les onglets du sub-nav.
function _restoreOracleReading(entryId) {
  const entry = _oracleArchive.find(e => e.id === entryId);
  if (!entry) return;
  _oracleQuery = entry.query;
  _oracleResults = entry.objectIds
    .map(id => state.collections.find(c => c.id === id))
    .filter(Boolean);
  _oracleAnswered = true;
  _oracleCurrentArchived = true;  // déjà dans l'archive
  _oracleMode = 'nouveau';        // on bascule vers la sous-section du tirage
  renderOracle();
  // Remonte en haut pour voir le triptyque restitué
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Supprime une entrée de l'archive.
function _deleteOracleReading(entryId) {
  _oracleArchive = _oracleArchive.filter(e => e.id !== entryId);
  _persistOracleArchive();
  _renderOracleGallery();
}

// Rend le Registre des Réminiscences — liste textuelle minimaliste.
// Chaque ligne = date · Pensée · 3 miniatures grayscale (couleur au hover).
function _renderOracleGallery() {
  const registry = document.getElementById('reminiscenceRegistry');
  const empty    = document.getElementById('reminiscenceEmpty');
  if (!registry) return;
  // Empty state : message poétique si pas d'archive
  if (!_oracleArchive.length) {
    registry.innerHTML = '';
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;

  registry.innerHTML = _oracleArchive.map(entry => {
    const objects = entry.objectIds
      .map(id => state.collections.find(c => c.id === id))
      .filter(Boolean);
    const thumbs = objects.map(obj => {
      const photo = obj?.photos?.[0];
      return `<div class="reminiscence-thumb">
        ${photo ? `<img src="${photoUrl(photo)}" alt="" loading="lazy">` : '<div class="reminiscence-thumb-empty"></div>'}
      </div>`;
    }).join('');
    // Si certains objets ont disparu entre-temps : slot pointillé
    const missing = entry.objectIds.length - objects.length;
    const missingHTML = Array(missing).fill(0).map(() =>
      '<div class="reminiscence-thumb reminiscence-thumb-missing"></div>'
    ).join('');
    // Date en SMALL CAPS Compagnon Roman uppercase
    const date = new Date(entry.savedAt).toLocaleDateString('fr-FR', {
      day: '2-digit', month: 'short', year: 'numeric'
    }).toUpperCase().replace(/\./g, '');
    return `<article class="reminiscence-row" data-id="${esc(entry.id)}" role="button" tabindex="0">
      <span class="reminiscence-date">${date}</span>
      <p class="reminiscence-pensee">${esc(entry.query)}</p>
      <div class="reminiscence-thumbnails">${thumbs}${missingHTML}</div>
      <button class="reminiscence-delete" data-id="${esc(entry.id)}" aria-label="Supprimer cette réminiscence" title="Supprimer">×</button>
    </article>`;
  }).join('');

  // Clic sur la ligne → restitue le tirage ; Enter/Space sur focus → idem
  registry.querySelectorAll('.reminiscence-row').forEach(row => {
    const restore = e => {
      if (e.target.closest('.reminiscence-delete')) return;
      _restoreOracleReading(row.dataset.id);
    };
    row.addEventListener('click', restore);
    row.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); restore(e); }
    });
  });
  // Bouton supprimer
  registry.querySelectorAll('.reminiscence-delete').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      _deleteOracleReading(btn.dataset.id);
    });
  });
}

// Bascule entre les deux modes de l'Oracle ('nouveau' ↔ 'reminiscences').
// Met à jour l'état actif des onglets et affiche/masque les sous-sections.
function _setOracleMode(mode) {
  if (mode !== 'nouveau' && mode !== 'reminiscences') return;
  _oracleMode = mode;
  document.querySelectorAll('.oracle-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.target === mode);
  });
  renderOracle();
}

// Thésaurus sémantique — chargé asynchroniquement depuis /data/thesaurus.json.
// Format : { "mot-clé": ["synonyme1", "synonyme2", ...] }
// État : null avant chargement, {} si fichier absent / illisible (fallback safe).
let _oracleThesaurus    = null;
let _oracleFamilyIndex  = null;       // Map<word, Set<family>> — index inverse pour lookup O(1)
let _oracleThesaurusPromise = null;   // Promesse de chargement en cours (singleton)

// Construit l'index inverse : pour chaque mot (clé OU valeur), liste des autres
// mots de sa famille. Permet d'étendre une requête à toute sa famille en O(1).
function _buildOracleFamilyIndex(thesaurus) {
  const idx = new Map();
  if (!thesaurus || typeof thesaurus !== 'object') return idx;
  for (const [key, values] of Object.entries(thesaurus)) {
    // Robustesse : ignore les clés meta (_comment, etc.) ou valeurs malformées
    if (!Array.isArray(values)) continue;
    const family = new Set([
      _normalize(key),
      ...values.map(v => _normalize(String(v)))
    ].filter(Boolean));
    family.forEach(word => {
      if (!idx.has(word)) idx.set(word, new Set());
      const set = idx.get(word);
      family.forEach(w => set.add(w));
    });
  }
  return idx;
}

// Charge le thésaurus une seule fois (singleton). Idempotent : appelable plusieurs
// fois sans refetch. En cas d'échec (404, JSON invalide, hors-ligne), pose un
// objet vide → l'oracle continue de fonctionner sur les mots exacts uniquement.
async function loadThesaurus() {
  if (_oracleThesaurus !== null)   return _oracleThesaurus;
  if (_oracleThesaurusPromise)     return _oracleThesaurusPromise;
  _oracleThesaurusPromise = (async () => {
    try {
      const res = await fetch('/data/thesaurus.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      _oracleThesaurus = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
      _oracleFamilyIndex = _buildOracleFamilyIndex(_oracleThesaurus);
      const families = [...new Set([..._oracleFamilyIndex.values()].map(s => [...s].join(',')))].length;
      console.info(`[Oracle] Thésaurus chargé — ${families} famille(s), ${_oracleFamilyIndex.size} mot(s) indexé(s).`);
    } catch (e) {
      // Fallback silencieux : l'oracle marche, juste sans expansion sémantique.
      console.warn('[Oracle] thesaurus.json indisponible — recherche sur mots exacts uniquement.', e.message);
      _oracleThesaurus = {};
      _oracleFamilyIndex = new Map();
    }
    return _oracleThesaurus;
  })();
  return _oracleThesaurusPromise;
}

// Étend une liste de tokens avec leurs familles sémantiques.
// Ex: ["espace"] → ["espace", "cosmonaute", "etoile", "galaxie", ...]
// Si le thésaurus n'est pas chargé OU si aucun token n'a de famille, retourne
// les tokens tels quels (zéro overhead).
function _oracleExpandTokens(tokens) {
  if (!_oracleFamilyIndex || _oracleFamilyIndex.size === 0) return tokens;
  const expanded = new Set(tokens);
  for (const tok of tokens) {
    const family = _oracleFamilyIndex.get(tok);
    if (family) family.forEach(w => expanded.add(w));
  }
  return [...expanded];
}

// Mots de liaison à exclure (français) — l'oracle cherche des résonances
// concrètes, pas des mots-outils.
const ORACLE_STOPWORDS = new Set([
  'le','la','les','un','une','des','du','de','d','l',
  'et','ou','mais','donc','car','ni','or',
  'a','à','au','aux','en','dans','sur','sous','par','pour','avec','sans','vers','chez',
  'est','sont','etre','être','ete','été','suis','es','sommes','etes','êtes',
  'ai','as','avons','avez','ont','avoir',
  'ce','cet','cette','ces','ceux','celles','celui','celle',
  'qui','que','quoi','dont','où','quand','comment','pourquoi',
  'mon','ma','mes','ton','ta','tes','son','sa','ses','notre','votre','leur','leurs',
  'je','tu','il','elle','on','nous','vous','ils','elles','me','te','se','y',
  'ne','pas','plus','moins','très','tres','si','non','oui',
  'aussi','encore','déjà','deja','bien','tout','toute','tous','toutes',
  'comme','même','meme','autre','autres','tel','telle',
  'the','of','and','in','on','at','for','to','is','it','an','a'
]);

// Tokenise une chaîne — retire ponctuation/diacritiques, élimine les mots vides.
function _oracleTokenize(text) {
  return _normalize(text)
    .replace(/[.,;:!?'"`’()\[\]{}«»…–—-]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2 && !ORACLE_STOPWORDS.has(t));
}

// Tokenise EN PRÉSERVANT LES ACCENTS — pour l'AFFICHAGE de la boîte à mots.
// Les stopwords sont quand même filtrés en comparant la forme normalisée.
// Différent de _oracleTokenize qui aplatit les accents (utile pour le matching
// du scoring, pas pour montrer "étoile" en gardant son tréma).
function _oracleTokenizeDisplay(text) {
  return (text || '').toLowerCase()
    .replace(/[.,;:!?'"`’()\[\]{}«»…–—-]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 3 && !ORACLE_STOPWORDS.has(_normalize(t)));
}

// ══ BOÎTE À MOTS ═══════════════════════════════════════════════════════════
// Pool de mots cliquables pour aider à composer une pensée.
// Deux sources distinctes (séparées pour un échantillonnage à quota) :
//   - DESCRIPTIONS (poèmes surréalistes) → vocabulaire principal, tokenisé
//   - ATTRIBUTS de la fiche objet → "matières & apparence", teintes, ambiance
//     (gardés en valeurs entières, ex: "bleu pâle", "années 50")
// Stopwords + longueur 3–30 caractères appliqués sur les deux pools.
// Les ACCENTS sont préservés dans la clé (= forme affichée).
function _buildOracleWordPool() {
  const descCounts = new Map();
  const attrCounts = new Map();
  const bumpDesc = (word) => {
    // word déjà filtré par _oracleTokenizeDisplay (length + stopwords) — on dedupe
    descCounts.set(word, (descCounts.get(word) || 0) + 1);
  };
  const bumpAttr = (rawVal) => {
    if (!rawVal) return;
    // Préserve les accents pour l'affichage ; n'utilise _normalize que pour le
    // test de stopword (comparaison insensible aux accents).
    const display = String(rawVal).toLowerCase().trim();
    if (display.length < 3 || display.length > 30) return;
    if (ORACLE_STOPWORDS.has(_normalize(display))) return;
    attrCounts.set(display, (attrCounts.get(display) || 0) + 1);
  };
  const pool = state.collections.filter(c =>
    c.type !== 'note' && c.type !== 'journal-photo'
  );
  pool.forEach(c => {
    // STAR : la description (poème) — tokenisée mot à mot, accents préservés
    if (c.description) {
      _oracleTokenizeDisplay(c.description).forEach(bumpDesc);
    }
    // ASSAISONNEMENT : valeurs de la fiche objet
    (c.attributes?.matieres    || []).forEach(bumpAttr);  // matières
    (c.attributes?.etat_traces || []).forEach(bumpAttr);  // apparence (états & traces)
    (c.attributes?.couleurs    || []).forEach(bumpAttr);  // teintes
    (c.univers                 || []).forEach(bumpAttr);  // ambiance
  });
  return { descCounts, attrCounts };
}

// Échantillonne N mots à montrer dans la boîte.
// Quota : 5 mots-attributs max (matières/apparence/teintes/ambiance), le reste
// rempli avec les descriptions. Si l'un des pools est plus petit, on compense
// avec l'autre pour atteindre SAMPLE_SIZE.
const ORACLE_WORDBOX_POOL_TOP    = 80;   // pool descriptions
const ORACLE_WORDBOX_ATTR_TOP    = 40;   // pool attributs
const ORACLE_WORDBOX_SAMPLE_SIZE = 22;
const ORACLE_WORDBOX_ATTR_TARGET = 5;    // « quelques » mots-clefs

function _sampleOracleWords() {
  const { descCounts, attrCounts } = _buildOracleWordPool();
  const descTop = [...descCounts.entries()].sort((a, b) => b[1] - a[1])
                                            .slice(0, ORACLE_WORDBOX_POOL_TOP);
  const attrTop = [...attrCounts.entries()].sort((a, b) => b[1] - a[1])
                                            .slice(0, ORACLE_WORDBOX_ATTR_TOP);
  if (!descTop.length && !attrTop.length) return [];

  // Fisher-Yates shuffle générique
  const shuffle = arr => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  // Attributs : on prend jusqu'à ORACLE_WORDBOX_ATTR_TARGET mots
  const attrPick = shuffle(attrTop).slice(0, Math.min(ORACLE_WORDBOX_ATTR_TARGET, attrTop.length));
  // Descriptions : on remplit les slots restants
  const descSlots = ORACLE_WORDBOX_SAMPLE_SIZE - attrPick.length;
  const descPick = shuffle(descTop).slice(0, Math.min(descSlots, descTop.length));

  // Mélange final pour interleaver les deux origines (pas de bloc visible)
  return shuffle([...descPick, ...attrPick]).map(([w]) => w);
}

// Rend la boîte à mots dans #oracleWordBox.
// Comportement :
//   - Clic sur un mot → append à l'input (avec espace si nécessaire) + focus
//   - Bouton "Mélanger" → re-tire un nouvel échantillon de mots
// V14 — Icône "mélanger" universelle (même picto partout : wordbox, re-piocher…)
const SHUFFLE_ICON_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M16 3l5 5-5 5"/>
  <path d="M3 8h4.5c1.6 0 3 .8 3.8 2.2"/>
  <path d="M21 8h-5"/>
  <path d="M16 21l5-5-5-5"/>
  <path d="M21 16h-5c-1.6 0-3-.8-3.8-2.2"/>
  <path d="M3 16h4.5"/>
</svg>`;

function _renderOracleWordBox() {
  const box = document.getElementById('oracleWordBox');
  if (!box) return;
  const words = _sampleOracleWords();
  if (!words.length) {
    box.innerHTML = '';
    return;
  }
  const wordsHTML = words.map(w =>
    `<button class="oracle-wordbox-word" data-word="${esc(w)}" type="button">${esc(w)}</button>`
  ).join('');
  // V14 — plus de label "Inspirations" ; bouton "Mélanger" devient icône
  box.innerHTML = `
    <div class="oracle-wordbox-words">${wordsHTML}</div>
    <div class="oracle-wordbox-actions">
      <button class="oracle-wordbox-shuffle" id="oracleWordBoxShuffle" type="button" title="Mélanger les mots" aria-label="Mélanger les mots">${SHUFFLE_ICON_SVG}<span class="oracle-wordbox-shuffle-label">Mélanger</span></button>
    </div>
  `;
  // Clic mot → append à l'input
  box.querySelectorAll('.oracle-wordbox-word').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById('oracleInput');
      if (!input) return;
      const w = btn.dataset.word;
      const current = (input.value || '').trim();
      input.value = current ? `${current} ${w}` : w;
      input.focus();
    });
  });
  // Icône mélanger → nouveau tirage
  document.getElementById('oracleWordBoxShuffle')?.addEventListener('click', _renderOracleWordBox);
}

// Calcule un score de résonance entre un objet et les tokens de la requête.
// Logique :
//   - Description (poèmes) : 6 pts par occurrence (champ le plus précieux)
//   - Nom de l'objet : 5 pts par occurrence
//   - Catégorie / Intention : 4 pts par match
//   - Typologies (subcategory/subcategories) : 3 pts par match
//   - Attributs (matières, couleurs, identité, univers, usage) : 3 pts par match
//   - Tags libres (keywords) : 2 pts par match
// Bonus +1 pour chaque token unique trouvé dans plusieurs champs (densité).
function _oracleScoreItem(item, tokens) {
  if (!tokens.length) return 0;
  // Champs textuels concaténés par poids
  const fieldGroups = [
    { weight: 6, text: item.description || '' },
    { weight: 5, text: item.name || '' },
    { weight: 4, text: item.category || '' },
    { weight: 3, text: [
        item.subcategory,
        item.subcategoryCustom,
        ...(Array.isArray(item.subcategories) ? item.subcategories : [])
      ].filter(Boolean).join(' ') },
    { weight: 3, text: [
        ...(item.attributes?.matieres || []),
        ...(item.attributes?.couleurs || []),
        ...(item.attributes?.origine  || []),
        ...(item.attributes?.usage    || []),
        ...(item.attributes?.etat_traces || []),
        ...(item.univers || [])
      ].join(' ') },
    { weight: 2, text: (item.keywords || []).join(' ') }
  ];
  // Normalise une seule fois chaque champ
  const normFields = fieldGroups.map(g => ({
    weight: g.weight,
    norm: _normalize(g.text)
  }));

  let score = 0;
  const matchedTokens = new Set();
  for (const tok of tokens) {
    let tokenHit = false;
    for (const f of normFields) {
      if (!f.norm) continue;
      // Compte les occurrences (recherche par sous-chaîne, pas par mot entier
      // pour attraper les radicaux : "lumière" → "lumineux", "rouge" → "rougi").
      const occurrences = f.norm.split(tok).length - 1;
      if (occurrences > 0) {
        score += occurrences * f.weight;
        tokenHit = true;
      }
    }
    if (tokenHit) matchedTokens.add(tok);
  }
  // Bonus densité : plus l'objet matche de tokens distincts, plus il résonne.
  if (matchedTokens.size > 1) score += matchedTokens.size * 2;
  return score;
}

// Retourne les 3 objets les plus en résonance avec inputText.
// Si moins de 3 ont un score > 0, complète aléatoirement avec d'autres objets.
function getOracleMatches(inputText, items) {
  const pool = (items || state.collections).filter(c =>
    c.type !== 'note' && c.type !== 'journal-photo'
  );
  if (!pool.length) return [];

  const baseTokens = _oracleTokenize(inputText || '');
  // Pas de tokens significatifs → 3 objets aléatoires
  if (!baseTokens.length) {
    return [...pool].sort(() => Math.random() - 0.5).slice(0, 3);
  }
  // Expansion sémantique via thesaurus.json (silencieux si non chargé)
  const tokens = _oracleExpandTokens(baseTokens);

  // Score chaque objet
  const scored = pool.map(item => ({
    item,
    score: _oracleScoreItem(item, tokens)
  }));

  // Tri décroissant ; si égalité, on mélange (ordre stable dépendant du hasard)
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return Math.random() - 0.5;
  });

  // Top 3 avec score > 0
  const winners = scored.filter(s => s.score > 0).slice(0, 3).map(s => s.item);

  // Compléter aléatoirement si moins de 3
  if (winners.length < 3) {
    const remaining = pool.filter(p => !winners.includes(p));
    const shuffled = remaining.sort(() => Math.random() - 0.5);
    while (winners.length < 3 && shuffled.length) {
      winners.push(shuffled.shift());
    }
  }
  return winners;
}

function renderOracle() {
  // Oracle vit désormais dans #triosPanelOracle (onglet du Triptyque).
  const panel = document.getElementById('triosPanelOracle');
  if (!panel) return;

  // Synchronise les classes selon l'état (initial vs répondu)
  const stage = document.getElementById('oracleStage');
  const wrap  = document.getElementById('oracleInputWrap');
  const result = document.getElementById('oracleResult');
  const input  = document.getElementById('oracleInput');
  if (!stage || !wrap || !result || !input) return;

  // Sync sub-nav active state (au cas où renderOracle est appelé depuis renderTrios
  // sans passer par _setOracleMode — typiquement au clic sur l'onglet Triptyque>Oracle).
  document.querySelectorAll('.oracle-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.target === _oracleMode);
  });

  // Bascule visibilité des deux sous-sections internes selon le mode actif
  const sectNouveau       = document.getElementById('oracle-nouveau');
  const sectReminiscences = document.getElementById('oracle-reminiscences');
  if (sectNouveau)       sectNouveau.style.display       = (_oracleMode === 'nouveau')       ? '' : 'none';
  if (sectReminiscences) sectReminiscences.style.display = (_oracleMode === 'reminiscences') ? '' : 'none';

  if (_oracleMode === 'reminiscences') {
    _renderOracleGallery();
    return;
  }

  stage.classList.toggle('oracle-answered', _oracleAnswered);
  if (input.value !== _oracleQuery) input.value = _oracleQuery;

  // Boîte à mots — rendue paresseusement la première fois (et après collections
  // chargées). Le bouton "Mélanger" interne la rafraîchit ensuite.
  const wordbox = document.getElementById('oracleWordBox');
  if (wordbox && !wordbox.children.length && state.collections.length) {
    _renderOracleWordBox();
  }

  if (!_oracleAnswered || !_oracleResults.length) {
    result.innerHTML = '';
    _renderOracleGallery();   // garde le registre à jour pour quand on bascule
    return;
  }

  // ── Bloc question d'archivage : 3 états possibles ──
  //   null  → "Sauvegarder cette lecture ? · Oui · Non"   (V12 : vocabulaire unifié)
  //   true  → "✓ Lecture sauvegardée"
  //   false → vide (silencieux après refus)
  let archiveBlock = '';
  if (_oracleCurrentArchived === null) {
    archiveBlock = `
      <div class="oracle-archive-q">
        <span class="oracle-archive-q-label">Sauvegarder cette lecture&nbsp;?</span>
        <button class="oracle-action oracle-action-archive" id="oracleArchiveYes" type="button">Oui</button>
        <span class="oracle-action-sep">·</span>
        <button class="oracle-action oracle-action-archive" id="oracleArchiveNo" type="button">Non</button>
      </div>`;
  } else if (_oracleCurrentArchived === true) {
    archiveBlock = `<div class="oracle-archive-status">✓ Lecture sauvegardée</div>`;
  }

  // Ordre visuel : actions + archive AU-DESSUS du triptyque (decision-first)
  const cardsHTML = _oracleResults.map(c => cardHTML(c)).join('');
  result.innerHTML = `
    <div class="oracle-controls">
      <div class="oracle-actions">
        <button class="oracle-action" id="oracleRepick" type="button">Re-piocher</button>
        <span class="oracle-action-sep">·</span>
        <button class="oracle-action" id="oracleClear" type="button">Effacer</button>
      </div>
      ${archiveBlock}
    </div>
    <div class="oracle-triptyque">${cardsHTML}</div>
  `;

  // Bind clics sur les cartes (ouverture fiche détail, navigation)
  bindCardEvents(result);

  // Boutons Oui / Non de la question d'archivage
  document.getElementById('oracleArchiveYes')?.addEventListener('click', _archiveOracleReading);
  document.getElementById('oracleArchiveNo')?.addEventListener('click',  _declineOracleArchive);

  // Re-piocher : nouveau tirage avec la même query (utile pour re-randomiser
  // en cas d'égalités de score). Reset de l'état d'archivage car c'est une
  // nouvelle "lecture" qui mérite une nouvelle décision.
  document.getElementById('oracleRepick')?.addEventListener('click', () => {
    _oracleResults = getOracleMatches(_oracleQuery, state.collections);
    _oracleCurrentArchived = null;
    renderOracle();
  });
  // Effacer : retour à l'état initial
  document.getElementById('oracleClear')?.addEventListener('click', () => {
    _oracleQuery = '';
    _oracleResults = [];
    _oracleAnswered = false;
    _oracleCurrentArchived = null;
    renderOracle();
    document.getElementById('oracleInput')?.focus();
  });

  // Galerie toujours rendue en bas (visible si archives existent)
  _renderOracleGallery();
}

// Soumission de l'oracle — appelé sur Enter
function _oracleSubmit() {
  const input = document.getElementById('oracleInput');
  if (!input) return;
  const q = (input.value || '').trim();
  if (!q) return;
  _oracleQuery = q;
  _oracleResults = getOracleMatches(q, state.collections);
  _oracleAnswered = true;
  _oracleCurrentArchived = null;  // nouvelle lecture → question d'archivage à nouveau visible
  renderOracle();
}

// ── Icône "+" "Coup de cœur" — cross unifiée (identique à .sel-ast) ──────
// 2 branches (vertical + horizontal), taille 10×10, stroke 1.4 round
// Partagée entre la pill Sélection, les cartes, la Dérive et la Constellation
function _asteriskSVG() {
  return `<svg class="ast-icon sel-ast" viewBox="0 0 24 24" width="10" height="10" fill="none" aria-hidden="true">
    <line class="ast-s" x1="12" y1="4" x2="12" y2="20"/>
    <line class="ast-s" x1="4" y1="12" x2="20" y2="12"/>
  </svg>`;
}

// ══ MARQUE-PAGES — "Mettre de côté" ══════════════════════════════════════════
async function toggleBookmark(id) {
  const col = state.collections.find(c => c.id === id);
  if (!col) return;
  col.bookmarked = !col.bookmarked;
  try {
    await api.put(`/api/collections/${id}`, { ...col });
  } catch(e) {
    col.bookmarked = !col.bookmarked; // rollback
    console.error('toggleBookmark error', e);
  }
  render();
}

// Toggle "afficher dans le Journal" — équivalent du bookmark mais pour la page Journal
async function toggleJournal(id) {
  const col = state.collections.find(c => c.id === id);
  if (!col) return;
  col.inJournal = !col.inJournal;
  try {
    await api.put(`/api/collections/${id}`, { ...col });
  } catch(e) {
    col.inJournal = !col.inJournal;
    console.error('toggleJournal error', e);
  }
  render();
}
window.toggleJournal = toggleJournal;

// ══ TRIOS — Compositions sauvegardées (localStorage) ═══════════════════════
function _persistSavedTrios() {
  localStorage.setItem('charchives_saved_trios', JSON.stringify(_savedTrios));
}

function _renderSavedTrios() {
  const section = document.getElementById('triosSavedSection');
  const list    = document.getElementById('triosSavedList');
  const count   = document.getElementById('triosSavedCount');
  if (!section || !list) return;
  if (!_savedTrios.length) { section.style.display = 'none'; return; }
  section.style.display = '';
  if (count) count.textContent = `${_savedTrios.length} composition${_savedTrios.length > 1 ? 's' : ''}`;

  list.innerHTML = _savedTrios.map(trio => {
    const objects = trio.objectIds.map(id => state.collections.find(c => c.id === id)).filter(Boolean);
    const thumbs = objects.map(obj => {
      const photo = obj.photos?.[0];
      const bg = getVerbeBgColor(obj.category) || '#ccc';
      return `<div class="ts-thumb" style="--ts-col:${bg}">
        ${photo ? `<img src="${photoUrl(photo)}" alt="">` : `<div class="ts-thumb-placeholder"></div>`}
      </div>`;
    }).join('');
    const displayName = trio.name || new Date(trio.savedAt).toLocaleDateString('fr-FR', { day:'numeric', month:'short' });
    return `<div class="ts-item" data-trio-id="${esc(trio.id)}">
      <div class="ts-thumbs">${thumbs}</div>
      <div class="ts-meta">
        <span class="ts-name" data-trio-id="${esc(trio.id)}">${esc(displayName)}</span>
        <button class="ts-rename-btn" data-trio-id="${esc(trio.id)}" title="Renommer">✎</button>
        <div class="ts-actions">
          <button class="ts-show-btn" data-trio-id="${esc(trio.id)}" title="Afficher en grand">Afficher</button>
          <button class="ts-restore-btn" data-trio-id="${esc(trio.id)}" title="Charger dans l'éditeur">Éditer</button>
          <button class="ts-delete-btn" data-trio-id="${esc(trio.id)}" title="Supprimer">✕</button>
        </div>
      </div>
    </div>`;
  }).join('');

  // Afficher → ouvre une modale grand format avec les 3 images
  list.querySelectorAll('.ts-show-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const trio = _savedTrios.find(t => t.id === btn.dataset.trioId);
      if (!trio) return;
      const objects = trio.objectIds.map(id => state.collections.find(c => c.id === id)).filter(Boolean);
      const html = objects.map(obj => {
        const photo = obj.photos?.[0];
        return photo ? `<img src="${photoUrl(photo)}" alt="${esc(obj.name||'')}" style="max-height:80vh;max-width:30vw;object-fit:contain">` : '';
      }).join('');
      // Simple modale overlay
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.style.display = 'flex';
      overlay.innerHTML = `<div style="display:flex;gap:24px;align-items:center;justify-content:center;padding:32px;cursor:pointer">${html}</div>`;
      overlay.addEventListener('click', () => overlay.remove());
      document.body.appendChild(overlay);
    });
  });

  // Éditer → charge dans l'éditeur manuel
  list.querySelectorAll('.ts-restore-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const trio = _savedTrios.find(t => t.id === btn.dataset.trioId);
      if (!trio) return;
      const objects = trio.objectIds.map(id => state.collections.find(c => c.id === id)).filter(Boolean);
      _triosManualSlots = [objects[0]||null, objects[1]||null, objects[2]||null];
      _triosActiveTab = 'manuel';
      document.querySelectorAll('.trios-fan-tag').forEach(b => _setTabActive(b, b.dataset.tab === 'manuel'));
      document.querySelectorAll('.trios-tab-panel').forEach(p => p.style.display = p.id === 'triosPanelManuel' ? '' : 'none');
      _renderTriosManualState();
    });
  });

  // Renommer — transforme le label en input
  list.querySelectorAll('.ts-rename-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const trio = _savedTrios.find(t => t.id === btn.dataset.trioId);
      if (!trio) return;
      const nameEl = btn.parentElement.querySelector('.ts-name');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'ts-rename-input';
      input.value = trio.name || '';
      input.placeholder = 'Nom de la sélection…';
      nameEl.replaceWith(input);
      input.focus();
      input.select();
      const save = () => {
        trio.name = input.value.trim() || '';
        _persistSavedTrios();
        _renderSavedTrios();
      };
      input.addEventListener('blur', save);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    });
  });

  list.querySelectorAll('.ts-delete-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _savedTrios = _savedTrios.filter(t => t.id !== btn.dataset.trioId);
      _persistSavedTrios();
      _renderSavedTrios();
    });
  });
}

// ══ CONSTELLATION — Panier de sélection ══════════════════════════════════════
function _toggleConPanier(id) {
  const idx = _conPanier.indexOf(id);
  if (idx >= 0) _conPanier.splice(idx, 1);
  else _conPanier.push(id);
  _renderConPanier();
}

function _renderConPanier() {
  const panel = document.getElementById('conPanier');
  const items = document.getElementById('conPanierItems');
  if (!panel || !items) return;
  if (!_conPanier.length) { panel.style.display = 'none'; return; }
  panel.style.display = '';
  items.innerHTML = _conPanier.map(id => {
    const obj = state.collections.find(c => c.id === id);
    if (!obj) return '';
    const photo = obj.photos?.[0];
    const bg    = getVerbeBgColor(obj.category) || '#ccc';
    return `<div class="cp-item" data-id="${esc(id)}" title="${esc(obj.name)}">
      <div class="cp-thumb" style="border-color:${bg}">
        ${photo ? `<img src="${photoUrl(photo)}" alt="">` : `<div class="cp-placeholder" style="background:${bg}20"></div>`}
      </div>
      <button class="cp-remove" data-id="${esc(id)}">✕</button>
    </div>`;
  }).filter(Boolean).join('');
  items.querySelectorAll('.cp-remove').forEach(btn => {
    btn.addEventListener('click', e => { e.stopPropagation(); _toggleConPanier(btn.dataset.id); });
  });
  items.querySelectorAll('.cp-item').forEach(item => {
    item.addEventListener('click', () => openDetail(item.dataset.id));
  });
}

// ── Lightbox ───────────────────────────────────────────────────────────────────
let _lbPreZoomRect = null; // stored pre-zoom bounding rect of the image
function showLightbox() { updateLightboxUI(); document.getElementById('lightbox').style.display='flex'; }
function updateLightboxUI() {
  const {photos,idx}=LB;
  const img = document.getElementById('lightboxImg');
  img.src=photoUrl(photos[idx]);
  // Reset zoom on photo change
  img.classList.remove('lb-zoomed');
  img.style.cursor='';
  _lbPreZoomRect = null;
  document.getElementById('lbCounter').textContent=photos.length>1?`${idx+1} / ${photos.length}`:'';
  document.getElementById('lbPrev').style.display=photos.length>1?'flex':'none';
  document.getElementById('lbNext').style.display=photos.length>1?'flex':'none';
}
function lbNav(dir) { if(!LB.photos.length) return; LB.idx=(LB.idx+dir+LB.photos.length)%LB.photos.length; updateLightboxUI(); }

// ── Edit Modal ─────────────────────────────────────────────────────────────────
function populateCategoryDropdown() {
  const sel = document.getElementById('fCategory');
  sel.innerHTML = '<option value="">— Choisir —</option>';
  getCategories().forEach(cat => {
    const opt = document.createElement('option');
    opt.value = cat.name;
    opt.textContent = cat.name;
    sel.appendChild(opt);
  });
}

const TYPES_OBJETS = ['vase','vide-poche','coupe','bol','assiette','plat','plateau',
  'carreau','bougeoir','chandelier','cadre','boîte','coffret','figurine',
  'sculpture','panier','flacon','bouteille','lampe','lustre','statuette','pot','jardinière'];

function renderSubcategoryChips(catName) {
  const container = document.getElementById('subcatChipsContainer');
  if (!container) return;
  const verbe = getVerbes().find(v => v.name === catName);
  if (!verbe) { container.innerHTML = '<span class="subcat-placeholder">— Choisir une intention d\'abord —</span>'; return; }
  const typologies = getTypologies(verbe);
  container.innerHTML = typologies.map(t => {
    const active = state.editSubcategories.includes(t);
    return `<button type="button" class="subcat-chip${active ? ' selected' : ''}" data-typo="${esc(t)}">${esc(t)}</button>`;
  }).join('');
  container.querySelectorAll('.subcat-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.typo;
      if (state.editSubcategories.includes(t)) {
        state.editSubcategories = state.editSubcategories.filter(x => x !== t);
      } else {
        if (state.editSubcategories.length >= 2) state.editSubcategories.shift();
        state.editSubcategories.push(t);
      }
      renderSubcategoryChips(catName);
    });
  });
}

function populateLocationDropdown() {
  const sel = document.getElementById('fLocation');
  sel.innerHTML = '<option value="">— Choisir —</option>';
  (state.settings.locations||[]).forEach(loc => {
    const opt = document.createElement('option');
    opt.value = loc;
    opt.textContent = loc;
    sel.appendChild(opt);
  });
}

function renderUniversChips() {
  const container = document.getElementById('universChips');
  if (!container) return;
  // V19 — Tonalité : nouvelle liste officielle + custom paramétrés + valeurs
  //       historiques déjà portées par l'objet (jamais effacées, même si
  //       l'ancienne liste "atmosphère" ne les propose plus).
  const merged = [...new Set([
    ...EMOTION_OPTIONS,
    ...(state.settings.univers || []),
    ...(state.editUnivers || [])
  ])];
  container.innerHTML = merged.map(u => {
    const active = state.editUnivers.includes(u);
    return `<button type="button" class="attr-chip${active?' selected':''}" data-univers="${esc(u)}">${esc(u)}</button>`;
  }).join('');
  container.querySelectorAll('.attr-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const u = btn.dataset.univers;
      if (state.editUnivers.includes(u)) state.editUnivers = state.editUnivers.filter(x=>x!==u);
      else state.editUnivers.push(u);
      renderUniversChips();
    });
  });
}

function _renderFamilyChips(key, def, container) {
  const current = state.editAttributes[key] || [];
  const families = def.families || [];
  let html = '';
  families.forEach((fam, fi) => {
    if (fi > 0) html += '<div class="attr-family-sep"></div>';
    if (fam.label) html += `<div class="attr-family-label">${esc(fam.label)}</div>`;
    html += (fam.items || []).map(opt => {
      const active = current.includes(opt);
      return `<button type="button" class="attr-chip${active ? ' selected' : ''}" data-key="${esc(key)}" data-val="${esc(opt)}">${esc(opt)}</button>`;
    }).join('');
  });
  // Show any custom values not in any family
  const allFamilyItems = new Set(families.flatMap(f => f.items || []));
  const customVals = current.filter(v => !allFamilyItems.has(v));
  if (customVals.length) {
    html += '<div class="attr-family-sep"></div>';
    html += customVals.map(opt => `<button type="button" class="attr-chip selected" data-key="${esc(key)}" data-val="${esc(opt)}">${esc(opt)}</button>`).join('');
  }
  container.innerHTML = html;
  container.querySelectorAll('.attr-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.val;
      if (!state.editAttributes[key]) state.editAttributes[key] = [];
      const idx = state.editAttributes[key].indexOf(val);
      if (idx >= 0) state.editAttributes[key].splice(idx, 1);
      else state.editAttributes[key].push(val);
      _renderFamilyChips(key, def, container);
    });
  });
}

function _renderGroupedSelect(key, def, container) {
  const current = state.editAttributes[key] || [];
  const families = def.families || [];

  // Render the wrapper (only once — after first render, update in-place)
  if (!container.querySelector('.gs-trigger')) {
    container.innerHTML = `
      <div class="gs-wrapper" id="gsWrap_${key}">
        <div class="gs-trigger" id="gsTrigger_${key}">
          <span class="gs-placeholder">${key === 'matieres' ? 'Sélectionner des matières…' : 'Sélectionner des motifs…'}</span>
          <input type="text" class="gs-search-input" id="gsSearch_${key}" placeholder="Rechercher…" autocomplete="off">
        </div>
        <div class="gs-dropdown" id="gsDropdown_${key}"></div>
      </div>`;
    // Bind open/close
    const trigger = container.querySelector('.gs-trigger');
    const dropdown = container.querySelector('.gs-dropdown');
    const searchInp = container.querySelector('.gs-search-input');
    trigger.addEventListener('click', e => {
      if (e.target.classList.contains('gs-chip-remove')) return;
      dropdown.classList.toggle('open');
      if (dropdown.classList.contains('open')) { searchInp.focus(); _updateGsDropdown(key, def, container, ''); }
    });
    searchInp.addEventListener('input', () => _updateGsDropdown(key, def, container, searchInp.value));
    document.addEventListener('click', e => {
      if (!container.contains(e.target)) { dropdown.classList.remove('open'); }
    }, { capture: true });
  }

  // Update selected chips
  const trigger = container.querySelector('.gs-trigger');
  const placeholder = trigger.querySelector('.gs-placeholder');
  const searchInp = trigger.querySelector('.gs-search-input');
  // Remove old chips
  trigger.querySelectorAll('.gs-selected-chip').forEach(c => c.remove());
  // Re-add chips for selected
  current.forEach(val => {
    const chip = document.createElement('span');
    chip.className = 'gs-selected-chip';
    chip.innerHTML = `${esc(val)}<button type="button" class="gs-chip-remove" data-key="${key}" data-val="${esc(val)}" title="Retirer">×</button>`;
    chip.querySelector('.gs-chip-remove').addEventListener('click', e => {
      e.stopPropagation();
      const idx = (state.editAttributes[key]||[]).indexOf(val);
      if (idx >= 0) state.editAttributes[key].splice(idx, 1);
      _renderGroupedSelect(key, def, container);
    });
    trigger.insertBefore(chip, searchInp);
  });
  if (placeholder) placeholder.style.display = current.length ? 'none' : '';
  // Update dropdown if open
  const dropdown = container.querySelector('.gs-dropdown');
  if (dropdown?.classList.contains('open')) _updateGsDropdown(key, def, container, searchInp?.value || '');
}

function _updateGsDropdown(key, def, container, searchTerm) {
  const dropdown = container.querySelector('.gs-dropdown');
  if (!dropdown) return;
  const term = (searchTerm || '').toLowerCase().trim();
  const current = state.editAttributes[key] || [];
  const families = def.families || [];

  let html = '';
  families.forEach(fam => {
    const items = (fam.items || []).filter(opt => !term || opt.toLowerCase().includes(term));
    if (!items.length) return;
    html += `<div class="gs-family-label">${esc(fam.label || 'Autres')}</div>`;
    items.forEach(opt => {
      const sel = current.includes(opt);
      html += `<div class="gs-option${sel ? ' selected' : ''}" data-key="${key}" data-val="${esc(opt)}">${esc(opt)}${sel ? ' ✓' : ''}</div>`;
    });
  });
  if (!html) html = '<div class="gs-empty">Aucun résultat</div>';
  dropdown.innerHTML = html;

  dropdown.querySelectorAll('.gs-option').forEach(opt => {
    opt.addEventListener('click', e => {
      e.stopPropagation();
      const val = opt.dataset.val;
      if (!state.editAttributes[key]) state.editAttributes[key] = [];
      const idx = state.editAttributes[key].indexOf(val);
      if (idx >= 0) state.editAttributes[key].splice(idx, 1);
      else state.editAttributes[key].push(val);
      const searchInp = container.querySelector('.gs-search-input');
      _renderGroupedSelect(key, def, container);
      if (searchInp) { searchInp.focus(); _updateGsDropdown(key, def, container, searchInp.value); }
    });
  });
}

function renderAttributeSection(key) {
  const def = ATTRIBUTES_DEF[key];
  if (!def) return;
  if (key==='couleurs') def.options = state.settings.colors||[];
  const container = document.getElementById(`attrChips_${key}`);
  if (!container) return;
  const current = state.editAttributes[key] || (def.single ? '' : []);
  const options = def.options;

  // Matieres: inline grouped chips (more discoverable)
  if (key === 'matieres' && def.families?.length) {
    _renderFamilyChips(key, def, container);
    return;
  }
  // Motifs: grouped search dropdown
  if (key === 'motifs' && def.families?.length) {
    _renderGroupedSelect(key, def, container);
    return;
  }

  if (key === 'couleurs') {
    // Visual color swatches — round circles with ring on selected
    container.innerHTML = options.map(opt => {
      const active = Array.isArray(current) && current.includes(opt);
      const bgColor = COLOR_MAP[opt] || '#ccc';
      const needsBorder = (opt === 'blanc' || opt === 'transparent' || opt === 'écru' || opt === 'ivoire');
      const borderColor = needsBorder ? `rgba(${NOIR_RGB},.2)` : bgColor;
      return `<button type="button"
        class="attr-chip color-swatch${active ? ' selected' : ''}"
        data-key="${key}" data-val="${esc(opt)}"
        title="${esc(opt)}"
        style="--swatch-color:${bgColor};background:${bgColor};border-color:${borderColor}"></button>`;
    }).join('');
  } else {
    container.innerHTML = options.map(opt => {
      const active = def.single ? current===opt : (Array.isArray(current)&&current.includes(opt));
      return `<button type="button" class="attr-chip${active?' selected':''}" data-key="${key}" data-val="${esc(opt)}">${esc(opt)}</button>`;
    }).join('');
  }

  container.querySelectorAll('.attr-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.val;
      if (def.single) {
        state.editAttributes[key] = (state.editAttributes[key]===val) ? '' : val;
      } else {
        if (!state.editAttributes[key]) state.editAttributes[key] = [];
        const idx = state.editAttributes[key].indexOf(val);
        if (idx>=0) state.editAttributes[key].splice(idx,1);
        else state.editAttributes[key].push(val);
      }
      renderAttributeSection(key);
    });
  });
}

// Migration rétrocompatible des anciennes clés d'attributs
const ATTR_KEY_MIGRATION = {
  stylesPeriodes: 'origine',
  iconographie:   'motifs',
  etat:           'etat_traces',
  usages:         'usage'
};
function migrateAttrs(attrs) {
  if (!attrs) return attrs;
  Object.entries(ATTR_KEY_MIGRATION).forEach(([oldKey, newKey]) => {
    if (attrs[oldKey] !== undefined && attrs[newKey] === undefined) {
      attrs[newKey] = attrs[oldKey];
    }
    delete attrs[oldKey];
  });
  return attrs;
}

// Default open sections when modal first renders
const ATTR_DEFAULT_OPEN = new Set(['matieres','origine','etat_traces','couleurs','motifs','taille','usage']);

// Build the HTML for a single attr section block
function _buildAttrSectionHTML(key, half = false) {
  const def = ATTRIBUTES_DEF[key];
  if (!def) return '';
  const isOpen = ATTR_DEFAULT_OPEN.has(key);
  const chipsClass = key === 'matieres' ? 'attr-chips attr-chips-families'
                   : key === 'couleurs'  ? 'attr-chips attr-chips-color'
                   : 'attr-chips';
  let extra = '';
  if (key === 'matieres') {
    extra = `<div class="attr-add-custom">
      <input type="text" class="attr-custom-input" id="customMatiereInput" placeholder="Autre matière…">
      <button class="btn btn-ghost btn-xs" id="addCustomMatiereBtn">+ Ajouter</button>
    </div>`;
  } else if (key === 'origine') {
    extra = `<div class="attr-add-custom">
      <input type="text" class="attr-custom-input" id="customStyleInput" placeholder="Autre style…">
      <button class="btn btn-ghost btn-xs" id="addCustomStyleBtn">+ Ajouter</button>
    </div>`;
  } else if (key === 'motifs') {
    extra = `<div class="attr-add-custom">
      <input type="text" class="attr-custom-input" id="customMotifsInput" placeholder="Autre motif…">
      <button class="btn btn-ghost btn-xs" id="addCustomMotifsBtn">+ Ajouter</button>
    </div>`;
  } else if (key === 'couleurs') {
    extra = `<div class="attr-add-custom">
      <input type="text" class="attr-custom-input" id="customCouleursInput" placeholder="Autre teinte…">
      <button class="btn btn-ghost btn-xs" id="addCustomCouleursBtn">+ Ajouter</button>
    </div>`;
  } else if (key === 'usage') {
    extra = `<div class="attr-add-custom">
      <input type="text" class="attr-custom-input" id="customUsageInput" placeholder="Autre usage…">
      <button class="btn btn-ghost btn-xs" id="addCustomUsageBtn">+ Ajouter</button>
    </div>`;
  } else if (key === 'taille') {
    extra = `<div class="field" style="margin-top:8px">
      <label style="font-size:11px;color:var(--text-3)">Dimensions réelles (optionnel)</label>
      <input type="text" id="fTailleReelle" placeholder="ex. H: 24cm / L: 12cm">
    </div>`;
  }
  // V19 — Label effectif : les settings peuvent le surcharger, SAUF pour
  //       origine (qui a été renommé "Style" et dont les anciens settings
  //       portaient encore "Identité") — on force la nouvelle valeur.
  const effectiveLabel = (key === 'origine')
    ? 'Style'
    : (state.settings.attributeLabels?.[key] || def.label);
  return `<div class="attr-section${half ? ' attr-section-half' : ''}">
    <div class="attr-section-header" data-section="${key}">
      <span>${effectiveLabel}</span><span class="attr-toggle">${isOpen ? '▾' : '›'}</span>
    </div>
    <div class="attr-section-body" id="attrBody_${key}"${isOpen ? '' : ' style="display:none"'}>
      <div class="${chipsClass}" id="attrChips_${key}"></div>
      ${extra}
    </div>
  </div>`;
}

function renderAllAttributes() {
  const accordion = document.getElementById('attrsAccordion');
  if (!accordion) return;
  // Prevent Atmosphère section duplication on re-render
  const existingAtmos = document.getElementById('universSection');
  if (existingAtmos) existingAtmos.remove();

  // V19 — Nouveau modèle simplifié dans la fiche :
  //   Matière · Style · Taille (la Tonalité est rendue par #universSection
  //   ajoutée plus bas, pour conserver le stockage dans c.univers).
  const order = ['matieres', 'origine', 'taille'];

  accordion.innerHTML = order.map(entry => {
    // Group-marker: {"group": "NOM"}
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && entry.group) {
      return `<div class="attr-group-header"><span>${esc(entry.group)}</span></div>`;
    }
    if (Array.isArray(entry)) {
      // Pair: two sections side by side
      return `<div class="attr-pair">${entry.map(k => _buildAttrSectionHTML(k, true)).join('')}</div>`;
    }
    return _buildAttrSectionHTML(entry, false);
  }).join('');

  // Re-bind accordion toggle headers
  accordion.querySelectorAll('.attr-section-header').forEach(header => {
    header.addEventListener('click', () => {
      const body = header.nextElementSibling;
      const toggle = header.querySelector('.attr-toggle');
      const isVisible = body.style.display !== 'none';
      body.style.display = isVisible ? 'none' : '';
      toggle.textContent = isVisible ? '›' : '▾';
    });
  });

  // Re-bind custom matière add button
  const matBtn = document.getElementById('addCustomMatiereBtn');
  if (matBtn) matBtn.addEventListener('click', () => {
    const v = document.getElementById('customMatiereInput').value.trim();
    if (!v) return;
    if (!ATTRIBUTES_DEF.matieres.options.includes(v)) ATTRIBUTES_DEF.matieres.options.push(v);
    if (!state.editAttributes.matieres) state.editAttributes.matieres = [];
    if (!state.editAttributes.matieres.includes(v)) state.editAttributes.matieres.push(v);
    document.getElementById('customMatiereInput').value = '';
    renderAttributeSection('matieres');
  });

  // Re-bind custom style add button
  const styleBtn = document.getElementById('addCustomStyleBtn');
  if (styleBtn) styleBtn.addEventListener('click', () => {
    const v = document.getElementById('customStyleInput').value.trim();
    if (!v) return;
    if (!ATTRIBUTES_DEF.origine.options.includes(v)) ATTRIBUTES_DEF.origine.options.push(v);
    if (!state.editAttributes.origine) state.editAttributes.origine = [];
    if (!state.editAttributes.origine.includes(v)) state.editAttributes.origine.push(v);
    document.getElementById('customStyleInput').value = '';
    renderAttributeSection('origine');
  });

  // Re-bind custom motifs add button
  const motifsBtn = document.getElementById('addCustomMotifsBtn');
  if (motifsBtn) motifsBtn.addEventListener('click', () => {
    const v = document.getElementById('customMotifsInput').value.trim();
    if (!v) return;
    if (!ATTRIBUTES_DEF.motifs.options.includes(v)) ATTRIBUTES_DEF.motifs.options.push(v);
    if (!state.editAttributes.motifs) state.editAttributes.motifs = [];
    if (!state.editAttributes.motifs.includes(v)) state.editAttributes.motifs.push(v);
    document.getElementById('customMotifsInput').value = '';
    renderAttributeSection('motifs');
  });

  // Re-bind custom couleurs add button
  const couleursBtn = document.getElementById('addCustomCouleursBtn');
  if (couleursBtn) couleursBtn.addEventListener('click', () => {
    const v = document.getElementById('customCouleursInput').value.trim();
    if (!v) return;
    if (!state.settings.colors) state.settings.colors = [];
    if (!state.settings.colors.includes(v)) state.settings.colors.push(v);
    if (!ATTRIBUTES_DEF.couleurs.options.includes(v)) ATTRIBUTES_DEF.couleurs.options.push(v);
    if (!state.editAttributes.couleurs) state.editAttributes.couleurs = [];
    if (!state.editAttributes.couleurs.includes(v)) state.editAttributes.couleurs.push(v);
    document.getElementById('customCouleursInput').value = '';
    renderAttributeSection('couleurs');
  });

  // Re-bind custom usage add button
  const usageBtn = document.getElementById('addCustomUsageBtn');
  if (usageBtn) usageBtn.addEventListener('click', () => {
    const v = document.getElementById('customUsageInput').value.trim();
    if (!v) return;
    if (!ATTRIBUTES_DEF.usage.options.includes(v)) ATTRIBUTES_DEF.usage.options.push(v);
    if (!state.editAttributes.usage) state.editAttributes.usage = [];
    if (!state.editAttributes.usage.includes(v)) state.editAttributes.usage.push(v);
    document.getElementById('customUsageInput').value = '';
    renderAttributeSection('usage');
  });

  // Set fTailleReelle value
  const trInput = document.getElementById('fTailleReelle');
  if (trInput) {
    if (state.editId) {
      const col = state.collections.find(c => c.id === state.editId);
      trInput.value = col?.attributes?.tailleReelle || '';
    } else {
      trInput.value = '';
    }
  }

  // Render chips for each section (flatten pairs, ignore group-markers)
  order.forEach(entry => {
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && entry.group) return;
    if (Array.isArray(entry)) entry.forEach(k => renderAttributeSection(k));
    else renderAttributeSection(entry);
  });

  // V19 — « Tonalité » (ex-Atmosphère/Ambiance/Univers). On force la nouvelle
  //       valeur même si les anciens settings portent "AMBIANCE" ou "Atmosphère".
  const atmosLabel = 'Tonalité';
  const atmosSection = document.createElement('div');
  atmosSection.className = 'attr-section';
  atmosSection.id = 'universSection';
  atmosSection.innerHTML = `
    <div class="attr-section-header" id="universHeader">
      <span>${esc(atmosLabel)}</span><span class="attr-toggle">›</span>
    </div>
    <div class="attr-section-body" id="universBody">
      <div class="attr-chips" id="universChips"></div>
    </div>`;
  accordion.appendChild(atmosSection);

  // Atmosphère ouverte par défaut — toggle au clic
  document.querySelector('#universHeader .attr-toggle').textContent = '▾';
  document.getElementById('universHeader').addEventListener('click', () => {
    const body = document.getElementById('universBody');
    const toggle = document.querySelector('#universHeader .attr-toggle');
    const open = body.style.display !== 'none';
    body.style.display = open ? 'none' : '';
    toggle.textContent = open ? '›' : '▾';
  });

  renderUniversChips();
}

function openNew() {
  state.editId = null;
  state.editPhotos.length = 0;
  state.editCutout = '';
  state.editCutoutSource = '';
  state.editCutoutEngine = '';
  state._cutoutError = '';
  state._detouringCutout = false;
  state._editSession = (state._editSession || 0) + 1; // invalide un détourage d'une fiche précédente
  state.editPrivatePhotos = [];
  state.editKeywords.length = 0;
  state.editUnivers = [];
  state.editAttributes = {};
  state.editSubcategories = [];
  state.dpAchatSelectedDate = '';
  state.dpAchatYear = new Date().getFullYear();
  document.getElementById('modalTitle').textContent = 'Nouvel objet';
  document.getElementById('deleteBtn').style.display = 'none';
  document.getElementById('fName').value = '';
  document.getElementById('fDesc').value = '';
  document.getElementById('fPrice').value = '';
  document.getElementById('fItemStatus').value = 'Disponible';
  const fInJournal = document.getElementById('fInJournal');
  if (fInJournal) fInJournal.checked = false;
  document.getElementById('fPrixAchat').value = '';
  document.getElementById('fDateAchat').value = '';
  document.getElementById('fLieuAchat').value = '';
  document.getElementById('fNotes').value = '';
  document.getElementById('fSubcategoryCustom').value = '';
  document.getElementById('fSubcategoryCustomField').style.display = 'none';
  document.getElementById('fDepotVente').checked = false;
  document.getElementById('fArtiste').checked = false;
  document.getElementById('fDepotVenteName').value = '';
  document.getElementById('fArtisteName').value = '';
  populateCategoryDropdown();
  populateLocationDropdown();
  document.getElementById('fCategory').value = '';
  renderSubcategoryChips('');
  dateAchatDisplayUpdate();
  renderTagChips();
  renderPhotos();
  renderPrivatePhotos();
  renderAllAttributes(); // includes renderUniversChips() + universSection consolidation
  // Are.na
  state.editExpositions = [];
  renderExpoChipsPicker();
  switchModalTab('public');
  document.getElementById('editModal').style.display = 'flex';
  // Reset du scroll : on veut toujours voir la zone Photos en haut quand on ouvre la fiche
  const _mbNew = document.querySelector('#editModal .modal-body');
  if (_mbNew) _mbNew.scrollTop = 0;
  // Auto-focus sur le nom — desktop uniquement.
  // Sur mobile, le focus ouvre le clavier iOS qui fait scroller la modale et masque la zone Photos.
  const _isMobileNew = window.matchMedia && window.matchMedia('(max-width: 520px)').matches;
  if (!_isMobileNew) setTimeout(()=>document.getElementById('fName').focus(),50);
}

function openEdit(id) {
  const c = state.collections.find(x=>x.id===id); if(!c) return;
  state.editId = id;
  state.editPhotos.length = 0;
  state.editPhotos.push(...(c.photos||[]));
  state.editCutout = c.cutout || '';
  state.editCutoutSource = '';
  state.editCutoutEngine = '';
  state._cutoutError = '';
  state._detouringCutout = false;
  state._editSession = (state._editSession || 0) + 1; // invalide un détourage d'une fiche précédente
  state.editPrivatePhotos = [...(c.private?.photos||[])];
  state.editKeywords.length = 0;
  state.editKeywords.push(...(c.keywords||[]));
  state.editUnivers = [...(c.univers||[])];
  state.editAttributes = JSON.parse(JSON.stringify(c.attributes||{}));
  state.editAttributes = migrateAttrs(state.editAttributes);
  if (!state.editAttributes.couleurs) state.editAttributes.couleurs = c.attributes?.couleurs || [];
  state.dpAchatSelectedDate = c.private?.dateAchat||'';
  if (state.dpAchatSelectedDate) {
    const [y]=state.dpAchatSelectedDate.split('-');
    state.dpAchatYear = parseInt(y)||new Date().getFullYear();
  } else {
    state.dpAchatYear = new Date().getFullYear();
  }

  document.getElementById('modalTitle').textContent = 'Modifier l\'objet';
  document.getElementById('deleteBtn').style.display = '';
  document.getElementById('fName').value = c.name||'';
  document.getElementById('fDesc').value = c.description||'';
  document.getElementById('fPrice').value = c.price!=null?c.price:'';
  document.getElementById('fItemStatus').value = c.itemStatus||'Disponible';
  const _fInJournal = document.getElementById('fInJournal');
  if (_fInJournal) _fInJournal.checked = !!c.inJournal;
  document.getElementById('fDepotVente').checked = !!c.depotVente;
  document.getElementById('fArtiste').checked = !!c.artiste;
  document.getElementById('fDepotVenteName').value = c.depotVenteName||'';
  document.getElementById('fArtisteName').value = c.artisteName||'';

  const priv = c.private||{};
  document.getElementById('fPrixAchat').value = priv.prixAchat!=null?priv.prixAchat:'';
  document.getElementById('fDateAchat').value = priv.dateAchat||'';
  document.getElementById('fLieuAchat').value = priv.lieuAchat||'';
  document.getElementById('fNotes').value = priv.notes||'';

  // Subcategories: migrate string→array for backward compat
  state.editSubcategories = Array.isArray(c.subcategories) && c.subcategories.length
    ? [...c.subcategories]
    : (c.subcategory ? [c.subcategory] : []);
  document.getElementById('fSubcategoryCustom').value = c.subcategoryCustom||'';
  document.getElementById('fSubcategoryCustomField').style.display = 'none';

  populateCategoryDropdown();
  document.getElementById('fCategory').value = c.category||'';
  renderSubcategoryChips(c.category||'');

  populateLocationDropdown();
  document.getElementById('fLocation').value = priv.location||'';

  dateAchatDisplayUpdate();
  renderTagChips();
  renderPhotos();
  renderPrivatePhotos();
  renderAllAttributes(); // includes renderUniversChips() + universSection consolidation
  // Are.na
  state.editExpositions = [...(c.expositions||[])];
  renderExpoChipsPicker();
  switchModalTab('public');
  document.getElementById('editModal').style.display = 'flex';
  // Reset du scroll : on veut toujours voir la zone Photos en haut quand on ouvre la fiche
  const _mbEdit = document.querySelector('#editModal .modal-body');
  if (_mbEdit) _mbEdit.scrollTop = 0;
}

function closeEdit() { document.getElementById('editModal').style.display = 'none'; }

function switchModalTab(tab) {
  document.querySelectorAll('.modal-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.getElementById('tabPublic').style.display   = tab === 'public'   ? '' : 'none';
  document.getElementById('tabPrivate').style.display  = tab === 'private'  ? '' : 'none';
  document.getElementById('tabSettings').style.display = tab === 'settings' ? '' : 'none';
  // Toggle footer
  document.getElementById('footerFiche').style.display    = tab === 'settings' ? 'none' : '';
  document.getElementById('footerSettings').style.display = tab === 'settings' ? ''     : 'none';
}

async function saveCollection(asDraft = false) {
  const saveBtn  = document.getElementById('saveBtn');
  const draftBtn = document.getElementById('draftBtn');
  if (saveBtn)  saveBtn.disabled  = true;
  if (draftBtn) draftBtn.disabled = true;

  try {
    // Détourage encore en cours → on l'attend (max 2 min) pour ne pas perdre le PNG
    if (state._detouringCutout && state._cutoutPromise) {
      const label = saveBtn?.textContent;
      if (saveBtn) saveBtn.textContent = 'Coup de ciseaux…';
      await Promise.race([
        state._cutoutPromise.catch(() => {}),
        new Promise(r => setTimeout(r, 120000))
      ]);
      if (saveBtn && label) saveBtn.textContent = label;
    }

    const attrs = { ...state.editAttributes };
    const fTailleReelle = document.getElementById('fTailleReelle');
    if (fTailleReelle) {
      attrs.tailleReelle = fTailleReelle.value.trim() || undefined;
      if (!attrs.tailleReelle) delete attrs.tailleReelle;
    }

    const status = asDraft ? 'Brouillon' : document.getElementById('fItemStatus').value;
    const inJournal = !!(document.getElementById('fInJournal')?.checked);

    const body = {
      type:            'item',
      textContent:     '',
      backgroundColor: '',
      expositions:     [...(state.editExpositions||[])],
      inJournal,
      name:           document.getElementById('fName').value.trim()||'Sans titre',
      category:       document.getElementById('fCategory').value,
      subcategories:  [...state.editSubcategories],
      subcategory:    state.editSubcategories[0] || '',
      subcategoryCustom: (document.getElementById('fSubcategoryCustom')?.value||'').trim(),
      depotVente:  document.getElementById('fDepotVente').checked,
      depotVenteName: document.getElementById('fDepotVenteName').value.trim(),
      artiste:     document.getElementById('fArtiste').checked,
      artisteName: document.getElementById('fArtisteName').value.trim(),
      univers:     [...state.editUnivers],
      attributes:  attrs,
      price:       document.getElementById('fPrice').value!=='' ? parseFloat(document.getElementById('fPrice').value) : null,
      itemStatus:  status,
      keywords:    [...state.editKeywords],
      description: document.getElementById('fDesc').value.trim(),
      photos:      [...state.editPhotos],
      cutout:      state.editCutout || null,
      private: {
        photos:     [...state.editPrivatePhotos],
        prixAchat:  document.getElementById('fPrixAchat').value!=='' ? parseFloat(document.getElementById('fPrixAchat').value) : null,
        dateAchat:  state.dpAchatSelectedDate,
        lieuAchat:  document.getElementById('fLieuAchat').value.trim(),
        location:   document.getElementById('fLocation').value,
        notes:      document.getElementById('fNotes').value.trim()
      }
    };

    // Fiche ouverte sans sa partie privée (atelier pas encore déverrouillé au
    // chargement) : si rien n'a été saisi dans « Privé », on ne l'envoie pas,
    // pour ne pas effacer les données privées enregistrées.
    if (state.editId) {
      const orig = state.collections.find(c => c.id === state.editId);
      const p = body.private;
      const privEmpty = !p.photos.length && p.prixAchat == null && !p.dateAchat && !p.lieuAchat && !p.location && !p.notes;
      if (orig && !('private' in orig) && privEmpty) delete body.private;
    }

    if (state.editId) {
      const updated = await api.put(`/api/collections/${state.editId}`, body);
      const idx = state.collections.findIndex(c=>c.id===state.editId);
      if (idx >= 0) state.collections[idx] = updated;
    } else {
      const created = await api.post('/api/collections', body);
      state.collections.unshift(created);
    }
    state.keywords = await api.get('/api/keywords');
    closeEdit(); render();

  } catch (err) {
    console.error('Erreur sauvegarde:', err);
    _toast(`Ça a glissé. On réessaie ? — ${err.message}`, { kind: 'warn' });
  } finally {
    if (saveBtn)  saveBtn.disabled  = false;
    if (draftBtn) draftBtn.disabled = false;
  }
}

async function deleteCollection() {
  if (!state.editId) return;
  if (!await _ask('Le faire disparaître pour de bon\u00a0?', { ok: 'Oui, adieu', cancel: 'Non, je le garde' })) return;
  await api.del(`/api/collections/${state.editId}`);
  state.collections = state.collections.filter(c=>c.id!==state.editId);
  closeEdit(); render();
}

// ── Photo helpers ─────────────────────────────────────────────────────────────
// Returns the textColor hex of the currently selected Intention verbe, or null
function _getSelectedVerbeTextColor() {
  const sel = document.getElementById('fCategory');
  if (!sel) return null;
  const verbeName = sel.value;
  if (!verbeName) return null;
  const verbe = getVerbes().find(v => v.name === verbeName);
  return verbe ? (verbe.textColor || null) : null;
}

// ── IA : analyse photo → pré-remplissage automatique de la fiche ──────────────
async function _analyzeAndFillForm(filename) {
  // Affiche le bandeau de chargement
  const banner = document.getElementById('aiAnalyzeBanner');
  const bannerLabel = document.getElementById('aiAnalyzeLabel');
  if (banner) { banner.style.display = 'flex'; banner.dataset.state = 'loading'; }
  if (bannerLabel) bannerLabel.textContent = 'Analyse de l\'objet en cours…';

  try {
    const data = await api.post('/api/analyze-photo', { filename });
    if (data.error) throw new Error(data.error);

    // Nom
    const fName = document.getElementById('fName');
    if (fName && !fName.value.trim()) fName.value = data.name || '';

    // Description
    const fDesc = document.getElementById('fDesc');
    if (fDesc && !fDesc.value.trim()) fDesc.value = data.description || '';

    // Prix
    const fPrice = document.getElementById('fPrice');
    if (fPrice && !fPrice.value && data.price) fPrice.value = data.price;

    // Catégorie (Intention)
    const fCat = document.getElementById('fCategory');
    if (fCat && !fCat.value && data.category) {
      const opt = [...fCat.options].find(o => o.value === data.category);
      if (opt) {
        fCat.value = data.category;
        fCat.dispatchEvent(new Event('change'));
      }
    }

    // Sous-catégorie (chips)
    if (data.subcategory) {
      setTimeout(() => {
        const catName = document.getElementById('fCategory').value;
        const verbe = getVerbes().find(v => v.name === catName);
        if (verbe) {
          const typologies = getTypologies(verbe);
          const match = typologies.find(t => t.toLowerCase() === data.subcategory.toLowerCase());
          if (match && !state.editSubcategories.includes(match)) {
            state.editSubcategories.push(match);
            renderSubcategoryChips(catName);
          }
        }
      }, 150);
    }

    // Attributs
    if (data.attributes && typeof data.attributes === 'object') {
      const attrMap = {
        matieres: 'matieres',
        couleurs: 'couleurs',
        etat_traces: 'etat_traces',
        usage: 'usage',
        origine: 'origine',
        taille: 'taille',
        motifs: 'motifs'
      };
      Object.entries(attrMap).forEach(([aiKey, stateKey]) => {
        let vals = data.attributes[aiKey];
        // V24 — L'IA renvoie parfois une string ("céramique") au lieu d'un
        // array (["céramique"]). On normalise : string → [string], valeur
        // tombante → []. Évite TypeError « vals.map is not a function ».
        if (typeof vals === 'string') vals = vals.trim() ? [vals.trim()] : [];
        if (!Array.isArray(vals) || !vals.length) return;
        const def = ATTRIBUTES_DEF[stateKey];
        if (!def) return;
        const available = def.options || [];
        // Match fuzzy sur les options disponibles
        const matched = vals
          .filter(v => typeof v === 'string' && v.trim())
          .map(v => available.find(opt =>
            opt.toLowerCase() === v.toLowerCase() ||
            opt.toLowerCase().includes(v.toLowerCase()) ||
            v.toLowerCase().includes(opt.toLowerCase())
          ))
          .filter(Boolean);
        if (matched.length) {
          state.editAttributes[stateKey] = matched;
        }
      });
      renderAllAttributes();
    }

    // Mots-clés
    if (data.keywords?.length) {
      const existing = new Set(state.editKeywords || []);
      data.keywords.forEach(k => existing.add(k));
      state.editKeywords = [...existing];
      renderTagChips();
    }

    // Univers / Ambiance
    if (data.univers?.length) {
      const existing = new Set(state.editUnivers || []);
      data.univers.forEach(u => existing.add(u));
      state.editUnivers = [...existing];
      renderUniversChips?.();
    }

    // Bandeau succès
    if (banner) banner.dataset.state = 'done';
    if (bannerLabel) bannerLabel.textContent = 'Fiche pré-remplie — vérifie et ajuste !';
    setTimeout(() => {
      if (banner) banner.style.display = 'none';
    }, 4000);

  } catch (err) {
    console.error('Analyze error:', err);
    if (banner) banner.dataset.state = 'error';
    if (bannerLabel) bannerLabel.textContent = `Erreur : ${err.message}`;
    setTimeout(() => { if (banner) banner.style.display = 'none'; }, 8000);
  }
}

function _updateStylizeButtonsState() { /* no-op — ambiance toujours disponible */ }

// ── Ambiance : post-traitement Canvas (grain film + vignette blanche) ──────────
async function _applyAmbianceCanvas(imgUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const W = img.naturalWidth, H = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        const ctx = canvas.getContext('2d');

        // 1. Image de base
        ctx.drawImage(img, 0, 0);

        // 2. Grain film léger (bruit aléatoire sur chaque pixel)
        const imgData = ctx.getImageData(0, 0, W, H);
        const d = imgData.data;
        const grainStrength = 18;
        for (let i = 0; i < d.length; i += 4) {
          const g = (Math.random() - 0.5) * grainStrength;
          d[i]   = Math.min(255, Math.max(0, d[i]   + g));
          d[i+1] = Math.min(255, Math.max(0, d[i+1] + g));
          d[i+2] = Math.min(255, Math.max(0, d[i+2] + g));
        }
        ctx.putImageData(imgData, 0, 0);

        // 3. Vignette blanche radiale sur les contours
        const cx = W / 2, cy = H / 2;
        const innerR = Math.min(W, H) * 0.28;
        const outerR = Math.max(W, H) * 0.78;
        const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
        grad.addColorStop(0,    'rgba(255,255,255,0)');
        grad.addColorStop(0.55, 'rgba(255,255,255,0.04)');
        grad.addColorStop(0.82, 'rgba(255,255,255,0.28)');
        grad.addColorStop(1,    'rgba(255,255,255,0.60)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        // 4. Upload du résultat
        canvas.toBlob(blob => {
          if (!blob) { reject(new Error('Canvas toBlob failed')); return; }
          const file = new File([blob], `ambiance_${Date.now()}.jpg`, { type: 'image/jpeg' });
          api.uploadPhotos([file])
            .then(({ filenames }) => resolve(filenames[0]))
            .catch(reject);
        }, 'image/jpeg', 0.90);

      } catch(err) { reject(err); }
    };
    img.onerror = () => reject(new Error('Chargement image CORS échoué'));
    // Cache-bust pour éviter les problèmes CORS avec les URLs Cloudinary déjà en cache
    img.src = imgUrl.includes('?') ? imgUrl + '&_t=' + Date.now() : imgUrl + '?_t=' + Date.now();
  });
}

// ── Photos ─────────────────────────────────────────────────────────────────────
function _showPhotoToast(msg) {
  let toast = document.getElementById('photoToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'photoToast';
    toast.className = 'photo-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('visible');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('visible'), 3500);
}

// ══════════════════════════════════════════════════════════════
// IMAGE CROPPER — Recadrage avant upload
// ══════════════════════════════════════════════════════════════
const _crop = {
  overlay: null, canvas: null, ctx: null,
  img: null,           // Image source
  isPng: false,        // true si la source est un PNG (préserve la transparence)
  ratio: 'free',       // 'free' | nombre
  // Position de l'image dans le canvas (letterbox)
  imgX: 0, imgY: 0, imgW: 0, imgH: 0,
  // Zone de sélection (coordonnées canvas)
  selX: 0, selY: 0, selW: 0, selH: 0,
  dragging: false, resizing: false, creating: false,
  dragOx: 0, dragOy: 0,    // offset drag
  resizeHandle: null,
  _onCrop: null,           // callback(blob)
};
const HANDLE_R = 6; // rayon poignées

function _cropInit() {
  _crop.overlay = document.getElementById('cropperOverlay');
  _crop.canvas  = document.getElementById('cropperCanvas');
  _crop.ctx     = _crop.canvas.getContext('2d');

  // Ratio buttons
  document.querySelectorAll('[data-ratio]').forEach(btn => {
    btn.addEventListener('click', () => {
      _crop.ratio = btn.dataset.ratio === 'free' ? 'free' : +btn.dataset.ratio;
      document.querySelectorAll('[data-ratio]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      if (_crop.ratio !== 'free') _cropApplyRatio();
      _cropDraw();
    });
  });

  // Mouse
  _crop.canvas.addEventListener('mousedown',  _cropDown);
  _crop.canvas.addEventListener('mousemove',  _cropMove);
  _crop.canvas.addEventListener('mouseup',    _cropUp);
  _crop.canvas.addEventListener('mouseleave', _cropUp);
  // Touch
  _crop.canvas.addEventListener('touchstart',  e => { e.preventDefault(); _cropDown(_cropT(e)); },  { passive: false });
  _crop.canvas.addEventListener('touchmove',   e => { e.preventDefault(); _cropMove(_cropT(e)); },  { passive: false });
  _crop.canvas.addEventListener('touchend',    e => { e.preventDefault(); _cropUp(); },              { passive: false });

  document.getElementById('cropperClose').addEventListener('click',   _cropClose);
  document.getElementById('cropperCancel').addEventListener('click',  _cropClose);
  document.getElementById('cropperValidate').addEventListener('click', _cropValidate);
}

function _cropT(e) {
  const t = e.touches[0] || e.changedTouches[0];
  return { clientX: t.clientX, clientY: t.clientY };
}

function _cropXY(e) {
  const r = _crop.canvas.getBoundingClientRect();
  const sx = _crop.canvas.width  / r.width;
  const sy = _crop.canvas.height / r.height;
  return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
}

// Détecte la poignée la plus proche (ou null)
function _cropHandleAt(x, y) {
  const { selX: sx, selY: sy, selW: sw, selH: sh } = _crop;
  const handles = {
    tl: [sx,      sy     ], tr: [sx+sw,   sy     ],
    bl: [sx,      sy+sh  ], br: [sx+sw,   sy+sh  ],
    tm: [sx+sw/2, sy     ], bm: [sx+sw/2, sy+sh  ],
    lm: [sx,      sy+sh/2], rm: [sx+sw,   sy+sh/2],
  };
  for (const [k,[hx,hy]] of Object.entries(handles)) {
    if (Math.hypot(x-hx, y-hy) < HANDLE_R*2) return k;
  }
  return null;
}

function _cropInsideSel(x, y) {
  const { selX, selY, selW, selH } = _crop;
  return x >= selX && x <= selX+selW && y >= selY && y <= selY+selH;
}

function _cropApplyRatio() {
  if (_crop.ratio === 'free') return;
  const r = _crop.ratio;
  let { selX, selY, selW, selH } = _crop;
  // Ajuste la hauteur à partir de la largeur actuelle
  const newH = selW / r;
  // Si dépasse le canvas, réduit la largeur
  if (selY + newH > _crop.imgY + _crop.imgH) {
    selH = _crop.imgY + _crop.imgH - selY;
    selW = selH * r;
  } else {
    selH = newH;
  }
  _crop.selW = Math.max(20, selW);
  _crop.selH = Math.max(20, selH);
}

function _cropDown(e) {
  const { x, y } = _cropXY(e);
  const handle = _cropHandleAt(x, y);
  if (handle) {
    _crop.resizing = true;
    _crop.resizeHandle = handle;
    return;
  }
  if (_cropInsideSel(x, y)) {
    _crop.dragging = true;
    _crop.dragOx = x - _crop.selX;
    _crop.dragOy = y - _crop.selY;
    return;
  }
  // Nouvelle sélection
  _crop.creating = true;
  _crop.selX = x; _crop.selY = y;
  _crop.selW = 0; _crop.selH = 0;
}

function _cropMove(e) {
  const { x, y } = _cropXY(e);
  const { imgX, imgY, imgW, imgH } = _crop;
  const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

  if (_crop.creating) {
    _crop.selW = x - _crop.selX;
    _crop.selH = y - _crop.selY;
    if (_crop.ratio !== 'free') _crop.selH = _crop.selW / _crop.ratio;
    _cropDraw(); return;
  }

  if (_crop.dragging) {
    _crop.selX = clamp(x - _crop.dragOx, imgX, imgX + imgW - _crop.selW);
    _crop.selY = clamp(y - _crop.dragOy, imgY, imgY + imgH - _crop.selH);
    _cropDraw(); return;
  }

  if (_crop.resizing) {
    const h = _crop.resizeHandle;
    let { selX, selY, selW, selH } = _crop;
    if (h.includes('r')) selW = clamp(x - selX, 20, imgX + imgW - selX);
    if (h.includes('l')) { const r = selX + selW; selX = clamp(x, imgX, r-20); selW = r - selX; }
    if (h.includes('b')) selH = clamp(y - selY, 20, imgY + imgH - selY);
    if (h.includes('t')) { const b = selY + selH; selY = clamp(y, imgY, b-20); selH = b - selY; }
    if (_crop.ratio !== 'free' && (h.includes('r') || h.includes('l'))) selH = selW / _crop.ratio;
    _crop.selX=selX; _crop.selY=selY; _crop.selW=selW; _crop.selH=selH;
    _cropDraw(); return;
  }

  // Curseur adaptatif
  const handle = _cropHandleAt(x, y);
  const cursors = { tl:'nwse-resize', tr:'nesw-resize', bl:'nesw-resize', br:'nwse-resize',
                    tm:'ns-resize', bm:'ns-resize', lm:'ew-resize', rm:'ew-resize' };
  _crop.canvas.style.cursor = handle ? cursors[handle] : (_cropInsideSel(x,y) ? 'move' : 'crosshair');
}

function _cropUp() {
  if (_crop.creating && _crop.selW < 0) { _crop.selX += _crop.selW; _crop.selW = -_crop.selW; }
  if (_crop.creating && _crop.selH < 0) { _crop.selY += _crop.selH; _crop.selH = -_crop.selH; }
  _crop.creating = false; _crop.dragging = false; _crop.resizing = false;
  _cropDraw();
}

function _cropDraw() {
  const { canvas, ctx, img, imgX, imgY, imgW, imgH, selX, selY, selW, selH } = _crop;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Image
  ctx.drawImage(img, imgX, imgY, imgW, imgH);
  // Assombrissement hors sélection
  if (selW > 0 && selH > 0) {
    ctx.fillStyle = 'rgba(0,0,0,.52)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.clearRect(selX, selY, selW, selH);
    // Redessine l'image dans la sélection (retrouve la clarté)
    ctx.save();
    ctx.beginPath();
    ctx.rect(selX, selY, selW, selH);
    ctx.clip();
    ctx.drawImage(img, imgX, imgY, imgW, imgH);
    ctx.restore();
    // Cadre de sélection
    ctx.strokeStyle = '#fff';
    ctx.lineWidth   = 1.5;
    ctx.strokeRect(selX, selY, selW, selH);
    // Règle des tiers
    ctx.strokeStyle = 'rgba(255,255,255,.3)';
    ctx.lineWidth   = .8;
    for (let i=1;i<3;i++) {
      ctx.beginPath(); ctx.moveTo(selX + selW*i/3, selY); ctx.lineTo(selX + selW*i/3, selY+selH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(selX, selY + selH*i/3); ctx.lineTo(selX+selW, selY + selH*i/3); ctx.stroke();
    }
    // Poignées
    const handles = [
      [selX,      selY     ],[selX+selW,   selY     ],[selX,      selY+selH  ],[selX+selW,   selY+selH  ],
      [selX+selW/2, selY   ],[selX+selW/2, selY+selH],[selX,      selY+selH/2],[selX+selW,   selY+selH/2],
    ];
    handles.forEach(([hx,hy]) => {
      ctx.beginPath(); ctx.arc(hx, hy, HANDLE_R, 0, Math.PI*2);
      ctx.fillStyle='#fff'; ctx.fill();
      ctx.strokeStyle='rgba(0,0,0,.4)'; ctx.lineWidth=1; ctx.stroke();
    });
  }
}

function _cropClose() {
  _crop.overlay.style.display = 'none';
  // Restaure la modale parente cachée pendant le recadrage (cf. openCropper).
  // display: none préserve l'état du DOM → tous les champs saisis (titre, prix,
  // description, etc.) sont conservés tels quels.
  if (_crop._parentModal) {
    _crop._parentModal.style.display = _crop._parentModalPrevDisplay || 'flex';
    _crop._parentModal = null;
    _crop._parentModalPrevDisplay = null;
  }
}

async function _cropValidate() {
  const { img, imgX, imgY, imgW, imgH, selX, selY, selW, selH, isPng } = _crop;
  const mime    = isPng ? 'image/png' : 'image/jpeg';
  const quality = isPng ? undefined   : .92;
  if (selW < 4 || selH < 4) {
    // Pas de sélection → prend l'image entière
    const out = document.createElement('canvas');
    out.width = img.naturalWidth; out.height = img.naturalHeight;
    const ctx = out.getContext('2d');
    ctx.clearRect(0, 0, out.width, out.height); // préserve transparence PNG
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise(r => out.toBlob(r, mime, quality));
    _cropClose();
    _crop._onCrop(blob); return;
  }
  // Calcul coordonnées image réelles à partir des coordonnées canvas
  const scaleX = img.naturalWidth  / imgW;
  const scaleY = img.naturalHeight / imgH;
  const rx = (selX - imgX) * scaleX;
  const ry = (selY - imgY) * scaleY;
  const rw = selW * scaleX;
  const rh = selH * scaleY;
  const out = document.createElement('canvas');
  out.width = Math.round(rw); out.height = Math.round(rh);
  const ctx = out.getContext('2d');
  ctx.clearRect(0, 0, out.width, out.height); // préserve transparence PNG
  ctx.drawImage(img, rx, ry, rw, rh, 0, 0, out.width, out.height);
  const blob = await new Promise(r => out.toBlob(r, mime, quality));
  _cropClose();
  _crop._onCrop(blob);
}

// Ouvre le cropper sur un File ou une URL
// onCrop(blob) est appelé avec le JPEG recadré
function openCropper(source, onCrop) {
  if (!_crop.overlay) _cropInit();
  _crop._onCrop = onCrop;
  // V25 — Ratio 4:5 (Instagram) par défaut. Cf. §16 CLAUDE.md.
  _crop.ratio   = 0.8;
  _crop.selW = 0; _crop.selH = 0;
  // ── SWITCH DE MODALE ────────────────────────────────────────────────────
  // On masque la modale parente (#editModal — fiche objet) pendant que le
  // cropper plein-écran prend la main. Évite tout conflit z-index / contexte
  // d'empilement. display:none préserve l'état du DOM (champs saisis OK).
  // _cropClose() restaurera la modale au close OU à la validation.
  const parentModal = document.getElementById('editModal');
  if (parentModal && window.getComputedStyle(parentModal).display !== 'none') {
    _crop._parentModal = parentModal;
    _crop._parentModalPrevDisplay = parentModal.style.display || 'flex';
    parentModal.style.display = 'none';
  }
  // Détecte si la source est un PNG pour préserver la transparence
  _crop.isPng = typeof source === 'string'
    ? /\.png(\?|#|$)/i.test(source)
    : (source instanceof File && source.type === 'image/png');
  // V25 — bouton 4:5 par défaut actif (fallback : premier bouton si absent).
  const ratioBtns = Array.from(document.querySelectorAll('[data-ratio]'));
  ratioBtns.forEach(b => b.classList.remove('active'));
  (ratioBtns.find(b => b.dataset.ratio === '0.8') || ratioBtns[0])?.classList.add('active');

  const img  = new Image();
  img.onload = () => {
    _crop.img = img;
    // Taille canvas = taille stage CSS (max 800×600)
    const stage  = document.getElementById('cropperStage');
    const maxW   = stage.clientWidth  || 800;
    const maxH   = stage.clientHeight || 540;
    const scale  = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
    const cW     = Math.round(img.naturalWidth  * scale);
    const cH     = Math.round(img.naturalHeight * scale);
    _crop.canvas.width  = cW;
    _crop.canvas.height = cH;
    // Image centrée (letterbox)
    _crop.imgX = 0; _crop.imgY = 0; _crop.imgW = cW; _crop.imgH = cH;
    // V25 — Sélection initiale = plus grand rectangle 4:5 centré dans l'image.
    const r = typeof _crop.ratio === 'number' ? _crop.ratio : 0.8;
    let selW, selH;
    if (cW / cH > r) {
      selH = cH * 0.9;
      selW = selH * r;
    } else {
      selW = cW * 0.9;
      selH = selW / r;
    }
    _crop.selW = selW; _crop.selH = selH;
    _crop.selX = (cW - selW) / 2;
    _crop.selY = (cH - selH) / 2;
    _cropDraw();
    _crop.overlay.style.display = 'flex';
  };
  if (typeof source === 'string') { img.crossOrigin = 'anonymous'; img.src = source; }
  else { img.src = URL.createObjectURL(source); }
}

// ══════════════════════════════════════════════════════════════
// CANVAS BRUSH EDITOR — Retouche manuelle du détourage IA
// ══════════════════════════════════════════════════════════════
const _ce = {
  overlay:   null, canvas: null, ctx: null,
  origCanvas: null, // canvas caché avec l'image originale (pour mode Restaurer)
  mode:      'erase',   // 'erase' | 'restore'
  brushSize: 24,
  painting:  false,
  history:   [],        // snapshots ImageData pour undo
  _onValidate: null,    // callback(blob)
  cursor:    null,
};

function _ceInit() {
  _ce.overlay   = document.getElementById('canvasEditorOverlay');
  _ce.canvas    = document.getElementById('ceCanvas');
  _ce.ctx       = _ce.canvas.getContext('2d');
  _ce.cursor    = document.getElementById('ceCursor');

  // Toolbar
  document.getElementById('ceBrushErase').addEventListener('click', () => _ceSetMode('erase'));
  document.getElementById('ceBrushRestore').addEventListener('click', () => _ceSetMode('restore'));
  document.getElementById('ceBrushSize').addEventListener('input', e => {
    _ce.brushSize = +e.target.value;
    document.getElementById('ceSizeVal').textContent = e.target.value;
    _ceCursorSize();
  });
  document.getElementById('ceUndo').addEventListener('click', _ceUndo);

  // Canvas mouse
  _ce.canvas.addEventListener('mousedown',  _cePointerDown);
  _ce.canvas.addEventListener('mousemove',  _cePointerMove);
  _ce.canvas.addEventListener('mouseup',    _cePointerUp);
  _ce.canvas.addEventListener('mouseleave', _cePointerUp);

  // Canvas touch (mobile)
  _ce.canvas.addEventListener('touchstart',  e => { e.preventDefault(); _cePointerDown(_ceTouchToMouse(e)); }, { passive: false });
  _ce.canvas.addEventListener('touchmove',   e => { e.preventDefault(); _cePointerMove(_ceTouchToMouse(e)); }, { passive: false });
  _ce.canvas.addEventListener('touchend',    e => { e.preventDefault(); _cePointerUp(); }, { passive: false });

  // Cursor follow (desktop)
  const stage = document.getElementById('canvasEditorStage');
  stage.addEventListener('mousemove', e => {
    _ce.cursor.style.display = 'block';
    _ce.cursor.style.left = e.clientX + 'px';
    _ce.cursor.style.top  = e.clientY + 'px';
  });
  stage.addEventListener('mouseleave', () => { _ce.cursor.style.display = 'none'; });

  // Close / cancel
  document.getElementById('canvasEditorClose').addEventListener('click',  _ceClose);
  document.getElementById('canvasEditorCancel').addEventListener('click', _ceClose);
  document.getElementById('canvasEditorValidate').addEventListener('click', _ceValidate);
}

function _ceSetMode(mode) {
  _ce.mode = mode;
  document.getElementById('ceBrushErase').classList.toggle('active',   mode === 'erase');
  document.getElementById('ceBrushRestore').classList.toggle('active', mode === 'restore');
}

function _ceCursorSize() {
  const s = _ce.brushSize;
  _ce.cursor.style.width  = s + 'px';
  _ce.cursor.style.height = s + 'px';
}

function _ceTouchToMouse(e) {
  const t = e.touches[0] || e.changedTouches[0];
  return { clientX: t.clientX, clientY: t.clientY };
}

function _ceCanvasXY(e) {
  const rect = _ce.canvas.getBoundingClientRect();
  const scaleX = _ce.canvas.width  / rect.width;
  const scaleY = _ce.canvas.height / rect.height;
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top)  * scaleY,
  };
}

function _ceSnapshotForUndo() {
  if (_ce.history.length >= 20) _ce.history.shift(); // garde 20 étapes max
  _ce.history.push(_ce.ctx.getImageData(0, 0, _ce.canvas.width, _ce.canvas.height));
}

function _ceUndo() {
  if (!_ce.history.length) return;
  _ce.ctx.putImageData(_ce.history.pop(), 0, 0);
}

function _cePaint(x, y) {
  const ctx = _ce.ctx;
  const r   = _ce.brushSize / 2;
  ctx.save();
  if (_ce.mode === 'erase') {
    // Efface les pixels de l'image détourée
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.fill();
  } else {
    // Restaure les pixels de l'image originale
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(_ce.origCanvas, 0, 0);
  }
  ctx.restore();
}

function _cePointerDown(e) {
  _ceSnapshotForUndo();
  _ce.painting = true;
  const {x, y} = _ceCanvasXY(e);
  _cePaint(x, y);
}
function _cePointerMove(e) {
  if (!_ce.painting) return;
  const {x, y} = _ceCanvasXY(e);
  _cePaint(x, y);
}
function _cePointerUp() { _ce.painting = false; }

async function _ceValidate() {
  const btn = document.getElementById('canvasEditorValidate');
  const lbl = document.getElementById('ceValidateLabel');
  btn.disabled = true;
  lbl.textContent = 'Envoi…';
  try {
    const blob = await new Promise(r => _ce.canvas.toBlob(r, 'image/png'));
    await _ce._onValidate(blob);
    _ceClose();
  } catch(err) {
    lbl.textContent = 'Erreur — réessaie';
    btn.disabled = false;
    setTimeout(() => { lbl.textContent = 'Valider la retouche'; }, 2500);
  }
}

function _ceClose() {
  _ce.overlay.style.display = 'none';
  _ce.history = [];
  _ce.cursor.style.display = 'none';
}

// Ouvre l'éditeur avec originalUrl et enhancedUrl
// onValidate(blob) est appelé avec le PNG retouché
function openCanvasEditor(originalUrl, enhancedUrl, onValidate) {
  if (!_ce.overlay) _ceInit();
  _ce._onValidate = onValidate;
  _ce.history = [];
  _ceSetMode('erase');

  const btnSize   = document.getElementById('ceBrushSize');
  _ce.brushSize   = +btnSize.value;
  document.getElementById('ceSizeVal').textContent = btnSize.value;
  _ceCursorSize();
  document.getElementById('ceValidateLabel').textContent = 'Valider la retouche';
  document.getElementById('canvasEditorValidate').disabled = false;

  // Charger les deux images
  const imgOriginal  = new Image(); imgOriginal.crossOrigin  = 'anonymous';
  const imgEnhanced  = new Image(); imgEnhanced.crossOrigin  = 'anonymous';
  let loadedCount = 0;
  const onLoad = () => {
    loadedCount++;
    if (loadedCount < 2) return;
    const W = imgEnhanced.naturalWidth;
    const H = imgEnhanced.naturalHeight;

    // Canvas principal = image détourée par IA
    _ce.canvas.width  = W;
    _ce.canvas.height = H;
    _ce.ctx.clearRect(0, 0, W, H);
    _ce.ctx.drawImage(imgEnhanced, 0, 0);

    // Canvas caché = image originale (pour mode Restaurer)
    _ce.origCanvas        = document.createElement('canvas');
    _ce.origCanvas.width  = W;
    _ce.origCanvas.height = H;
    _ce.origCanvas.getContext('2d').drawImage(imgOriginal, 0, 0, W, H);

    _ce.overlay.style.display = 'flex';
  };
  imgOriginal.onload = imgEnhanced.onload = onLoad;
  imgOriginal.src    = originalUrl;
  imgEnhanced.src    = enhancedUrl;
}

function renderPhotos() {
  const el = document.getElementById('photosList'); if (!el) return;
  const hasIntention = !!_getSelectedVerbeTextColor();
  // Bloc état du détourage auto (header de la liste)
  _renderCutoutStatus();
  const _photoCards = state.editPhotos.map((filename,i) => `
    <div class="photo-card${i===0&&state.editPhotos.length>1?' is-main':''}" draggable="true" data-i="${i}">
      <div class="photo-thumb-wrap">
        ${i===0&&state.editPhotos.length>1?'<div class="photo-main-badge">⊙ Principale</div>':''}
        <img src="${photoUrl(filename)}" alt="" draggable="false">
        <button class="photo-remove" data-i="${i}" title="Supprimer">✕</button>
      </div>
      <div class="photo-ai-bar">
        <div class="photo-edit-row">
          ${i>0 ? `<button class="photo-btn photo-set-main" data-i="${i}" title="Afficher cette photo en premier sur la carte">
            <span class="photo-btn-label">☆ Principale</span>
          </button>` : '<div class="photo-btn-spacer"></div>'}
          <button class="photo-btn photo-crop" data-i="${i}" title="Recadrer l'image">
            <span class="photo-btn-label">Recadrer</span>
          </button>
          <button class="photo-btn photo-enhance" data-i="${i}" data-filename="${esc(filename)}" title="Supprimer le fond — PNG transparent">
            <span class="photo-btn-label">Détourage</span>
          </button>
        </div>
        <div class="photo-ai-row">
          ${i===0 ? `<button class="photo-btn photo-analyze" data-i="0" title="Analyser l'objet et pré-remplir la fiche">
            <span class="photo-btn-label">Analyser</span>
          </button>` : ''}
        </div>
      </div>
    </div>`);
  // Aperçu du PNG détouré, positionné juste à côté de la photo principale
  if (_photoCards.length) _photoCards.splice(1, 0, _cutoutCardHTML());
  el.innerHTML = _photoCards.join('');
  _bindCutoutCard(el);

  let dragSrcIdx = null;
  el.querySelectorAll('.photo-card').forEach(card=>{
    card.addEventListener('dragstart',e=>{ dragSrcIdx=parseInt(card.dataset.i); e.dataTransfer.effectAllowed='move'; requestAnimationFrame(()=>card.classList.add('dragging')); });
    card.addEventListener('dragend',()=>{ card.classList.remove('dragging'); el.querySelectorAll('.photo-card').forEach(w=>w.classList.remove('drop-target')); });
    card.addEventListener('dragover',e=>{ e.preventDefault(); el.querySelectorAll('.photo-card').forEach(w=>w.classList.remove('drop-target')); if(parseInt(card.dataset.i)!==dragSrcIdx) card.classList.add('drop-target'); });
    card.addEventListener('dragleave',()=>card.classList.remove('drop-target'));
    card.addEventListener('drop',e=>{ e.preventDefault(); const targetIdx=parseInt(card.dataset.i); if(dragSrcIdx===null||dragSrcIdx===targetIdx) return; const [moved]=state.editPhotos.splice(dragSrcIdx,1); state.editPhotos.splice(targetIdx,0,moved); renderPhotos(); });
  });

  el.querySelectorAll('.photo-remove').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      e.stopPropagation();
      const i = parseInt(btn.dataset.i);
      const filename = state.editPhotos[i];
      state.editPhotos.splice(i,1);
      await api.post('/api/remove-photo', { ref: filename });
      renderPhotos();
    });
  });

  // ── Mettre en 1ère position (photo principale de la carte) ────────────────────
  el.querySelectorAll('.photo-set-main').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const i = parseInt(btn.dataset.i);
      const [moved] = state.editPhotos.splice(i, 1);
      state.editPhotos.unshift(moved);
      renderPhotos();
    });
  });

  // Détourage IA de cette photo → le PNG s'affiche dans la carte « PNG détouré »
  // à côté de la photo principale (aperçu + Retoucher / Re-détourer / Retirer).
  el.querySelectorAll('.photo-enhance').forEach(btn=>{
    btn.addEventListener('click', e=>{
      e.stopPropagation();
      const filename = state.editPhotos[parseInt(btn.dataset.i)];
      if (filename) _runAutoDetourInBackground({ filename });
    });
  });

  // ── Mode « Ambiance » retiré : plus de bouton .photo-stylize. La fonction
  // _applyAmbianceCanvas et la route /api/stylize-photo restent dans le code
  // pour rétrocompat (si on souhaite la réactiver plus tard) mais ne sont
  // plus appelées depuis l'UI.

  // Bouton "Re-analyser" sur la première photo
  // ── Recadrer : ouvre le cropper canvas sur la photo existante ──
  el.querySelectorAll('.photo-crop').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const i = parseInt(btn.dataset.i);
      const filename = state.editPhotos[i];
      openCropper(photoUrl(filename), async (croppedBlob) => {
        const isPng      = croppedBlob.type === 'image/png';
        const ext        = isPng ? 'png' : 'jpg';
        const croppedFile = new File([croppedBlob], `crop_${Date.now()}.${ext}`, { type: croppedBlob.type });
        const { filenames } = await api.uploadPhotos([croppedFile]);
        if (filenames?.[0]) {
          const old = state.editPhotos[i];
          state.editPhotos.splice(i, 1, filenames[0]);
          await api.post('/api/remove-photo', { ref: old });
          renderPhotos();
        }
      });
    });
  });

  // ── Détourer : ouvre l'éditeur de gomme pour détourage manuel ──
  el.querySelectorAll('.photo-detour').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const i = parseInt(btn.dataset.i);
      const filename = state.editPhotos[i];
      const url = photoUrl(filename);
      // Titre spécifique pour le mode détourage
      const labelEl = document.getElementById('ceValidateLabel');
      if (labelEl) labelEl.textContent = 'Valider le détourage';
      openCanvasEditor(url, url, async (detourBlob) => {
        const detourFile = new File([detourBlob], `detour_${Date.now()}.png`, { type: 'image/png' });
        const { filenames } = await api.uploadPhotos([detourFile]);
        if (filenames?.[0]) {
          const old = state.editPhotos[i];
          state.editPhotos.splice(i, 1, filenames[0]);
          await api.post('/api/remove-photo', { ref: old });
          renderPhotos();
        }
      });
    });
  });

  el.querySelectorAll('.photo-analyze').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const i = parseInt(btn.dataset.i);
      const filename = state.editPhotos[i];
      _analyzeAndFillForm(filename);
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Détourage automatique à l'upload (@imgly/background-removal, côté client)
// Charge la lib à la demande via esm.sh (modèle ONNX ~40Mo, caché après 1er usage).
// Résultat : un Blob PNG transparent. Backward-safe : null si échec.
// ─────────────────────────────────────────────────────────────────────────────
let _imglyRemovePromise = null;
function _loadImgly() {
  if (!_imglyRemovePromise) {
    _imglyRemovePromise = import('https://esm.sh/@imgly/background-removal@1.5.5')
      .then(mod => mod.removeBackground || mod.default?.removeBackground || null)
      .catch(err => {
        console.warn('[cutout] @imgly load failed:', err);
        return null;
      });
  }
  return _imglyRemovePromise;
}

async function _autoDetour(fileOrUrl) {
  const removeBackground = await _loadImgly();
  if (!removeBackground) return null;
  try {
    const blob = await removeBackground(fileOrUrl, {
      output: { format: 'image/png' },
      model: 'isnet'
    });
    return blob;
  } catch (e) {
    console.warn('[cutout] detour failed:', e);
    return null;
  }
}

async function _autoDetourAndUpload(fileOrUrl, baseName = 'cutout') {
  const blob = await _autoDetour(fileOrUrl);
  if (!blob) return null;
  const file = new File([blob], `${baseName}_${Date.now()}.png`, { type: 'image/png' });
  try {
    const { filenames } = await api.uploadPhotos([file]);
    return filenames?.[0] || null;
  } catch (e) {
    console.warn('[cutout] upload failed:', e);
    return null;
  }
}

// Détoure une photo et stocke le PNG dans state.editCutout.
// Moteur 1 : Cloudinary background_removal (serveur) — meilleure qualité,
//            c'était le moteur d'origine du bouton « Détourage ».
// Moteur 2 : @imgly dans le navigateur — secours si Cloudinary échoue
//            (quota du module, réseau…). La raison de l'échec est loggée.
// La promesse en cours est gardée dans state._cutoutPromise : l'enregistrement
// de la fiche l'attend, sinon le PNG arrivé après « Enregistrer » était perdu.
function _runAutoDetourInBackground(src = {}) {
  if (state._detouringCutout) return state._cutoutPromise; // déjà en cours
  if (!src.filename && !src.blob) return Promise.resolve();
  state._cutoutPromise = _doAutoDetour(src);
  return state._cutoutPromise;
}

async function _doAutoDetour({ filename = null, blob = null } = {}) {
  const session = state._editSession;
  state._detouringCutout = true;
  state._cutoutError = '';
  renderPhotos();
  const previous = state.editCutout;
  let cutout = null, engine = '';
  try {
    if (filename) {
      try {
        const r = await api.post('/api/enhance-photo', { filename });
        if (r?.enhancedFilename) { cutout = r.enhancedFilename; engine = 'cloudinary'; }
      } catch (e) {
        console.warn('[cutout] Cloudinary a échoué, bascule navigateur :', e.message);
      }
    }
    if (!cutout) {
      cutout = await _autoDetourAndUpload(blob || photoUrl(filename), 'cutout');
      if (cutout) engine = 'navigateur';
    }
    if (session !== state._editSession) {
      // Fiche fermée / autre fiche ouverte entre-temps : on ne touche à rien
      if (cutout) api.post('/api/remove-photo', { ref: cutout }).catch(() => {});
      return;
    }
    if (cutout) {
      state.editCutout       = cutout;
      state.editCutoutSource = filename || state.editPhotos[0] || '';
      state.editCutoutEngine = engine;
      // Remplace l'ancien PNG : on nettoie l'asset devenu orphelin
      if (previous && previous !== cutout) api.post('/api/remove-photo', { ref: previous }).catch(() => {});
    } else {
      state._cutoutError = 'Le détourage a échoué. Réessaie, ou détoure à la main via Retoucher.';
    }
  } finally {
    if (session === state._editSession) {
      state._detouringCutout = false;
      renderPhotos();
    }
  }
}

// Carte « PNG détouré » : aperçu sur damier, à côté de la photo principale.
function _cutoutCardHTML() {
  const cutout = state.editCutout;
  const busy   = state._detouringCutout;
  const engineLabel = (!cutout || busy) ? ''
                    : state.editCutoutEngine === 'cloudinary' ? ' · IA Cloudinary'
                    : state.editCutoutEngine === 'navigateur' ? ' · navigateur'
                    : state.editCutoutEngine === 'lasso' ? ' · lasso' : '';
  let thumb, actions;
  if (busy) {
    thumb = `<div class="photo-skeleton"><div class="photo-skeleton-spinner"></div><div class="photo-skeleton-label">Détourage<br>en cours…</div></div>`;
    actions = `<button class="photo-btn" disabled><span class="photo-btn-label">Patiente…</span></button>`;
  } else if (cutout) {
    thumb = `<img src="${photoUrl(cutout)}" alt="PNG détouré" draggable="false">`;
    actions = `
      <button class="photo-btn cutout-crop" title="Recadrer le PNG détouré"><span class="photo-btn-label">Recadrer</span></button>
      <button class="photo-btn cutout-refine" title="Corriger le détourage à la gomme / restaurer"><span class="photo-btn-label">Retoucher</span></button>
      <button class="photo-btn cutout-redo" title="Relancer le détourage IA depuis la photo principale"><span class="photo-btn-label">Re-détourer</span></button>
      <button class="photo-btn cutout-lasso" title="Entourer l'objet au doigt ou à la souris"><span class="photo-btn-label">Lasso</span></button>
      <button class="photo-btn cutout-clear" title="Supprimer le PNG détouré"><span class="photo-btn-label">Retirer</span></button>`;
  } else {
    thumb = `<div class="cutout-card-empty">${esc(state._cutoutError || 'Pas encore détouré')}</div>`;
    actions = `<button class="photo-btn cutout-redo" title="Détourer la photo principale"><span class="photo-btn-label">Détourer</span></button>
      <button class="photo-btn cutout-lasso" title="Entourer l'objet au doigt ou à la souris"><span class="photo-btn-label">Lasso</span></button>`;
  }
  return `
    <div class="cutout-card">
      <div class="photo-thumb-wrap cutout-card-thumb">
        <div class="cutout-card-badge">png détouré${esc(engineLabel)}</div>
        ${thumb}
      </div>
      <div class="photo-ai-bar"><div class="photo-edit-row">${actions}</div></div>
    </div>`;
}

function _bindCutoutCard(root) {
  const card = root.querySelector('.cutout-card');
  if (!card) return;
  card.querySelector('.cutout-redo')?.addEventListener('click', e => {
    e.stopPropagation();
    const first = state.editPhotos[0];
    if (first) _runAutoDetourInBackground({ filename: first });
  });
  // V24 — Recadrer le PNG détouré (même cropper que la photo de base, isPng
  // conservé pour préserver la transparence).
  card.querySelector('.cutout-crop')?.addEventListener('click', e => {
    e.stopPropagation();
    const current = state.editCutout;
    if (!current) return;
    const session = state._editSession;
    openCropper(photoUrl(current), async (croppedBlob) => {
      const file = new File([croppedBlob], `cutout_crop_${Date.now()}.png`, { type: 'image/png' });
      try {
        const { filenames } = await api.uploadPhotos([file]);
        const ref = filenames?.[0];
        if (!ref) return;
        if (session !== state._editSession) {
          api.post('/api/remove-photo', { ref }).catch(() => {});
          return;
        }
        const old = state.editCutout;
        state.editCutout = ref;
        if (old && old !== ref) api.post('/api/remove-photo', { ref: old }).catch(() => {});
        renderPhotos();
      } catch (err) {
        console.warn('[cutout-crop] upload failed:', err?.message || err);
      }
    });
  });
  card.querySelector('.cutout-clear')?.addEventListener('click', e => {
    e.stopPropagation();
    const old = state.editCutout;
    state.editCutout = '';
    state.editCutoutEngine = '';
    renderPhotos();
    if (old) api.post('/api/remove-photo', { ref: old }).catch(() => {});
  });
  // Lasso (lasso.js) : sur la photo d'origine de préférence (la nappe blanche
  // retouchée peut avoir modifié le cadrage).
  card.querySelector('.cutout-lasso')?.addEventListener('click', e => {
    e.stopPropagation();
    if (typeof window.openLasso !== 'function') return;
    const isNappe = ref => /nappe/i.test(String(ref || ''));
    const photos = state.editPhotos.slice();
    if (!photos.length) { _toast('Ajoute d\'abord une photo.', { kind: 'warn' }); return; }
    // photo proposée d'abord : celle du dernier détourage, sinon la première
    // qui n'est ni une nappe blanche ni un PNG ; une bande permet d'en changer.
    let start = photos.indexOf(state.editCutoutSource);
    if (start < 0) start = photos.findIndex(p => !isNappe(p) && !/\.png(\?|$)/i.test(p));
    if (start < 0) start = 0;
    const session = state._editSession;
    const urls = photos.map(p => new URL(photoUrl(p), location.href).href);
    window.openLasso(urls, start, async (png, { nappe, sourceIndex }) => {
      const source = photos[sourceIndex];
      const file = new File([png], `cutout_lasso_${Date.now()}.png`, { type: 'image/png' });
      const { filenames } = await api.uploadPhotos([file]);
      const ref = filenames?.[0];
      if (!ref) throw new Error('Envoi du PNG impossible');
      if (session !== state._editSession) return;   // fiche fermée entre-temps
      const old = state.editCutout;
      state.editCutout = ref;
      state.editCutoutSource = source;
      state.editCutoutEngine = 'lasso';
      state._cutoutError = '';
      if (old && old !== ref) api.post('/api/remove-photo', { ref: old }).catch(() => {});
      if (nappe && typeof window._nappeSimple === 'function') {
        const n = await window._nappeSimple(ref);
        if (n) {
          if (isNappe(state.editPhotos[0])) state.editPhotos.splice(0, 1, n);
          else state.editPhotos.unshift(n);
        }
      }
      renderPhotos();
    });
  });
  card.querySelector('.cutout-refine')?.addEventListener('click', e => {
    e.stopPropagation();
    const old    = state.editCutout;
    const source = state.editCutoutSource && state.editPhotos.includes(state.editCutoutSource)
      ? state.editCutoutSource : state.editPhotos[0];
    openCanvasEditor(photoUrl(source), photoUrl(old), async (blob) => {
      const file = new File([blob], `cutout_retouche_${Date.now()}.png`, { type: 'image/png' });
      const { filenames } = await api.uploadPhotos([file]);
      if (filenames?.[0]) {
        state.editCutout = filenames[0];
        if (old) api.post('/api/remove-photo', { ref: old }).catch(() => {});
        renderPhotos();
      }
    });
  });
}

// « Éclat » appliqué à chaque nouvelle photo, en 2 temps :
//  1. Balance des blancs automatique : on estime la couleur de la lumière à
//     partir des pixels presque neutres (gris/blancs/beiges pâles) et on la
//     ramène vers le neutre. Corrige la dominante jaune/orange des éclairages
//     d'intérieur. Prudente : force 80 %, gains bornés (0,8–1,25 par canal),
//     et si la photo n'a aucune zone neutre, correction très atténuée
//     (pour ne pas « bleuir » un objet réellement jaune).
//  2. Éclat léger : luminosité +2 %, contraste +4 %, saturation +3 %
//     (l'ancienne version, +12 % de saturation, amplifiait le jaune).
// Transparence des PNG conservée. Pas de grain incrusté (posé en CSS).
function _autoWhiteBalanceGains(px) {
  // Référence du « blanc » = les pixels clairs les MOINS colorés de la photo
  // (relatif, donc ça marche même quand toute l'image baigne dans le jaune).
  const step = px.length > 4 * 400000 ? 16 : 4; // échantillonnage sur grandes images
  const samples = [];
  for (let j = 0; j < px.length; j += step) {
    if (px[j + 3] < 128) continue;                 // ignore le transparent
    const r = px[j], g = px[j + 1], b = px[j + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx < 50 || mx > 252) continue;             // ignore noirs bouchés et blancs brûlés
    samples.push([(mx - mn) / mx, r, g, b]);
  }
  if (samples.length < 100) return [1, 1, 1];
  // La couleur de la lumière se lit dans les zones CLAIRES (les ombres sont
  // trompeuses) : on ne garde que les 40 % de pixels les plus lumineux…
  const lum = v => 0.299 * v[1] + 0.587 * v[2] + 0.114 * v[3];
  samples.sort((a, b) => lum(b) - lum(a));
  const bright = samples.slice(0, Math.max(100, Math.floor(samples.length * 0.40)));
  // …puis, parmi eux, les 25 % les moins colorés = la référence du blanc.
  bright.sort((a, b) => a[0] - b[0]);
  const ref = bright.slice(0, Math.max(50, Math.floor(bright.length * 0.25)));
  let sr = 0, sg = 0, sb = 0;
  ref.forEach(([, r, g, b]) => { sr += r; sg += g; sb += b; });
  const avg = (sr + sg + sb) / 3;
  // Si même les pixels les plus neutres sont très colorés (objet coloré plein
  // cadre, pas de fond clair), on corrige à peine pour ne pas dénaturer l'objet.
  const refChroma = ref[ref.length - 1][0];
  const strength = refChroma < 0.30 ? 0.8 : 0.25;
  const clamp = v => Math.min(1.25, Math.max(0.8, v));
  return [sr, sg, sb].map(c => clamp(1 + ((avg / c) - 1) * strength));
}

async function _boostEclat(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const cv  = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    const px  = img.data;
    const [gR, gG, gB] = _autoWhiteBalanceGains(px);
    const BRIGHT = 1.02, CONTRAST = 1.04, SAT = 1.03;
    const tone = v => ((v * BRIGHT) - 128) * CONTRAST + 128;
    const lutR = new Float32Array(256), lutG = new Float32Array(256), lutB = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      lutR[i] = tone(Math.min(255, i * gR));
      lutG[i] = tone(Math.min(255, i * gG));
      lutB[i] = tone(Math.min(255, i * gB));
    }
    for (let j = 0; j < px.length; j += 4) {
      const r = lutR[px[j]], g = lutG[px[j + 1]], b = lutB[px[j + 2]];
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      px[j]     = gray + (r - gray) * SAT;   // Uint8ClampedArray → clamp 0-255
      px[j + 1] = gray + (g - gray) * SAT;
      px[j + 2] = gray + (b - gray) * SAT;
    }
    ctx.putImageData(img, 0, 0);
    const isPng = blob.type === 'image/png';
    const out = await new Promise(r => cv.toBlob(r, isPng ? 'image/png' : 'image/jpeg', 0.92));
    return out || blob;
  } catch (e) {
    console.warn('[eclat] amélioration ignorée :', e);
    return blob;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Batch : détoure tous les objets de la biblio qui n'ont pas encore de cutout
// ─────────────────────────────────────────────────────────────────────────────
let _batchDetourState = { running: false, stop: false, done: 0, fail: 0, total: 0 };

function openBatchDetourPanel() {
  if (!IS_ADMIN) return;
  // Compte les objets éligibles (items avec photo mais sans cutout)
  const todo = state.collections.filter(c =>
    c && c.type !== 'note' && c.type !== 'journal-photo' && !c.cutout && (c.photos || []).length > 0
  );
  // Overlay simple (créé à la volée)
  let overlay = document.getElementById('batchDetourOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'batchDetourOverlay';
    overlay.className = 'batch-detour-overlay';
    overlay.innerHTML = `
      <div class="batch-detour-panel">
        <div class="batch-detour-header">
          <span class="batch-detour-title">Détourage de la biblio</span>
          <button class="batch-detour-close" id="batchDetourClose" aria-label="Fermer">✕</button>
        </div>
        <div class="batch-detour-body">
          <p class="batch-detour-count" id="batchDetourCount"></p>
          <p class="batch-detour-note">Le détourage tourne dans ton navigateur. Garde cet onglet actif, ça peut prendre quelques minutes.</p>
          <div class="batch-detour-progress" id="batchDetourProgress" style="display:none">
            <div class="batch-detour-bar"><div class="batch-detour-bar-fill" id="batchDetourBarFill"></div></div>
            <div class="batch-detour-status" id="batchDetourStatus"></div>
          </div>
        </div>
        <div class="batch-detour-footer">
          <button class="btn btn-ghost" id="batchDetourCancel">Annuler</button>
          <button class="btn btn-primary" id="batchDetourStart">Lancer</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
  }
  const count = overlay.querySelector('#batchDetourCount');
  const startBtn = overlay.querySelector('#batchDetourStart');
  const cancelBtn = overlay.querySelector('#batchDetourCancel');
  const closeBtn = overlay.querySelector('#batchDetourClose');
  count.textContent = todo.length > 0
    ? `${todo.length} objet${todo.length>1?'s':''} sans PNG détouré.`
    : 'Tous les objets avec photo sont déjà détourés.';
  startBtn.disabled = todo.length === 0 || _batchDetourState.running;
  startBtn.textContent = _batchDetourState.running ? 'En cours…' : 'Lancer';
  overlay.style.display = 'flex';

  const close = () => { overlay.style.display = 'none'; };
  closeBtn.onclick = close;
  cancelBtn.onclick = () => {
    if (_batchDetourState.running) { _batchDetourState.stop = true; cancelBtn.textContent = 'Arrêt…'; }
    else close();
  };
  startBtn.onclick = async () => {
    startBtn.disabled = true;
    cancelBtn.textContent = 'Stop';
    overlay.querySelector('#batchDetourProgress').style.display = '';
    await _batchDetourAll(todo, overlay);
    startBtn.disabled = false;
    startBtn.textContent = 'Lancer';
    cancelBtn.textContent = 'Fermer';
    cancelBtn.onclick = close;
  };
}

async function _batchDetourAll(items, overlay) {
  _batchDetourState = { running: true, stop: false, done: 0, fail: 0, total: items.length };
  const fill   = overlay?.querySelector('#batchDetourBarFill');
  const status = overlay?.querySelector('#batchDetourStatus');
  const update = (label) => {
    const pct = _batchDetourState.total ? (_batchDetourState.done / _batchDetourState.total) * 100 : 0;
    if (fill)   fill.style.width = `${pct}%`;
    if (status) status.textContent = label;
  };
  update('Chargement du modèle…');
  // Précharge @imgly une fois
  await _loadImgly();
  for (const c of items) {
    if (_batchDetourState.stop) break;
    update(`${_batchDetourState.done + 1} / ${_batchDetourState.total} — ${c.name || 'Sans titre'}`);
    try {
      const sourceUrl = photoUrl(c.photos[0]);
      const cutoutUrl = await _autoDetourAndUpload(sourceUrl, `cutout_${(c.id || '').slice(0,8)}`);
      if (cutoutUrl) {
        // Persiste côté serveur
        const updated = await api.put(`/api/collections/${c.id}`, { ...c, cutout: cutoutUrl });
        const idx = state.collections.findIndex(x => x.id === c.id);
        if (idx >= 0) state.collections[idx] = updated;
        _batchDetourState.done++;
      } else {
        _batchDetourState.fail++;
      }
    } catch (e) {
      console.warn('[batch cutout] failed for', c.id, e);
      _batchDetourState.fail++;
    }
  }
  _batchDetourState.running = false;
  const okCount = _batchDetourState.done;
  const koCount = _batchDetourState.fail;
  update(`Terminé · ${okCount} détouré${okCount>1?'s':''}${koCount? ` · ${koCount} échec${koCount>1?'s':''}` : ''}`);
  if (fill) fill.style.width = '100%';
  render();
}
window._batchDetourAll = openBatchDetourPanel; // raccourci console

// Ancienne barre « PNG détouré prêt » au-dessus des photos : remplacée par la
// carte d'aperçu à côté de la photo principale (_cutoutCardHTML). On la retire.
function _renderCutoutStatus() {
  document.getElementById('cutoutStatusBar')?.remove();
}

async function handlePhotoFiles(files) {
  if (!files.length) return;
  // Recadrage séquentiel : une image à la fois
  let firstUploaded = null;
  for (const file of files) {
    await new Promise(resolve => {
      openCropper(file, async (croppedRaw) => {
        const croppedBlob = await _boostEclat(croppedRaw);
        const isPng      = croppedBlob.type === 'image/png';
        const ext        = isPng ? 'png' : 'jpg';
        const baseName   = file.name.replace(/\.\w+$/, '');
        const croppedFile = new File([croppedBlob], `${baseName}.${ext}`, { type: croppedBlob.type });
        const { filenames } = await api.uploadPhotos([croppedFile]);
        state.editPhotos.push(...filenames);
        renderPhotos();
        // Mémorise la 1re photo uploadée pour le détourage auto (après la boucle)
        if (!firstUploaded && filenames?.[0]) firstUploaded = { filename: filenames[0], blob: croppedBlob };
        resolve();
      });
    });
  }

  // Lance le détourage auto en background sur la 1re photo croppée (si pas encore de cutout)
  if (firstUploaded && !state.editCutout) {
    _runAutoDetourInBackground(firstUploaded);
  }

  // Auto-analyse IA si c'est la première photo et que le nom est vide
  if (state.editPhotos.length > 0 && !document.getElementById('fName')?.value.trim()) {
    _analyzeAndFillForm(state.editPhotos[0]);
  }
}

// ── Private Photos ─────────────────────────────────────────────────────────────
function renderPrivatePhotos() {
  const el = document.getElementById('privatePhotosList'); if (!el) return;
  el.innerHTML = state.editPrivatePhotos.map((filename,i) => `
    <div class="photo-thumb-wrap photo-thumb-sm" data-i="${i}">
      <img src="${photoUrl(filename)}" alt="">
      <button class="photo-remove photo-remove-priv" data-i="${i}" title="Supprimer">✕</button>
    </div>`).join('');
  el.querySelectorAll('.photo-remove-priv').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      e.stopPropagation();
      state.editPrivatePhotos.splice(parseInt(btn.dataset.i),1);
      renderPrivatePhotos();
    });
  });
}

async function handlePrivatePhotoFiles(files) {
  if (!files.length) return;
  const {filenames} = await api.uploadPhotos([...files]);
  state.editPrivatePhotos.push(...filenames);
  renderPrivatePhotos();
}

// ── Date Picker (achat) ────────────────────────────────────────────────────────
function dateAchatDisplayUpdate() {
  const el = document.getElementById('dateAchatDisplayText');
  if (el) el.textContent = state.dpAchatSelectedDate ? formatDate(state.dpAchatSelectedDate) : 'Choisir une date';
  renderDpAchatMonths();
}

function renderDpAchatMonths() {
  const yearEl = document.getElementById('dpAchatYear');
  if (yearEl) yearEl.textContent = state.dpAchatYear;
  const [selY,selM] = (state.dpAchatSelectedDate||'').split('-');
  const container = document.getElementById('dpAchatMonths');
  if (!container) return;
  container.innerHTML = MONTHS.map((m,i)=>{
    const mm=String(i+1).padStart(2,'0');
    const sel=String(state.dpAchatYear)===selY&&mm===selM?'selected':'';
    return `<div class="dp-month ${sel}" data-m="${mm}">${m}</div>`;
  }).join('');
  container.querySelectorAll('.dp-month').forEach(el=>{
    el.addEventListener('click',e=>{
      e.stopPropagation();
      state.dpAchatSelectedDate=`${state.dpAchatYear}-${el.dataset.m}`;
      document.getElementById('fDateAchat').value=state.dpAchatSelectedDate;
      dateAchatDisplayUpdate();
      document.getElementById('dateAchatPickerPanel').classList.remove('open');
    });
  });
}

// ── Keywords ───────────────────────────────────────────────────────────────────
function renderTagChips() {
  const wrap=document.getElementById('keywordsWrap');
  const input=document.getElementById('keywordsInput');
  wrap.querySelectorAll('.tag-chip').forEach(el=>el.remove());
  state.editKeywords.forEach((tag,i)=>{
    const chip=document.createElement('span');
    chip.className='tag-chip';
    chip.innerHTML=`${esc(tag)}<button data-i="${i}">✕</button>`;
    chip.querySelector('button').addEventListener('click',e=>{ e.stopPropagation(); state.editKeywords.splice(i,1); renderTagChips(); });
    wrap.insertBefore(chip,input);
  });
}
function addKeyword(val) {
  const v=val.trim();
  if (v&&!state.editKeywords.includes(v)) { state.editKeywords.push(v); renderTagChips(); }
  const input=document.getElementById('keywordsInput');
  input.value=''; input.dispatchEvent(new Event('input'));
}
function setupKeywordInput() {
  const input=document.getElementById('keywordsInput');
  const sugEl=document.getElementById('keywordsSuggestions');
  let activeIdx=-1;
  const showSuggestions=q=>{
    const pool=q?state.keywords.filter(k=>k.toLowerCase().includes(q)&&!state.editKeywords.includes(k)):state.keywords.filter(k=>!state.editKeywords.includes(k));
    if (!pool.length) { sugEl.classList.remove('open'); return; }
    activeIdx=-1;
    sugEl.innerHTML=pool.slice(0,12).map(k=>`<div class="suggestion-item" data-val="${esc(k)}">${esc(k)}</div>`).join('');
    sugEl.querySelectorAll('.suggestion-item').forEach(item=>item.addEventListener('mousedown',e=>{ e.preventDefault(); addKeyword(item.dataset.val); }));
    sugEl.classList.add('open');
  };
  input.addEventListener('keydown',e=>{
    const items=sugEl.querySelectorAll('.suggestion-item');
    if (e.key==='Enter'||e.key===',') { e.preventDefault(); addKeyword(items[activeIdx]?.dataset.val||input.value); activeIdx=-1; }
    else if (e.key==='Backspace'&&!input.value&&state.editKeywords.length) { state.editKeywords.pop(); renderTagChips(); input.dispatchEvent(new Event('input')); }
    else if (e.key==='ArrowDown') { e.preventDefault(); activeIdx=Math.min(activeIdx+1,items.length-1); items.forEach((it,i)=>it.classList.toggle('active',i===activeIdx)); }
    else if (e.key==='ArrowUp')   { e.preventDefault(); activeIdx=Math.max(activeIdx-1,0); items.forEach((it,i)=>it.classList.toggle('active',i===activeIdx)); }
    else if (e.key==='Escape') sugEl.classList.remove('open');
  });
  input.addEventListener('input',()=>showSuggestions(input.value.toLowerCase().trim()));
  input.addEventListener('focus',()=>showSuggestions(input.value.toLowerCase().trim()));
  input.addEventListener('blur',()=>setTimeout(()=>sugEl.classList.remove('open'),150));
}

// ── Dark Mode retiré en V29 (demande Charlotte) ────────────────────────────────
// La fonction reste pour la rétrocompat des callers mais ne bascule plus rien.
// Les règles CSS `body.dark-mode .xxx` demeurent inoffensives — jamais activées.
function toggleDarkMode() { /* V29 — retiré */ }

// ── Stats ──────────────────────────────────────────────────────────────────────
function showKwPreview(kw,mouseEvent) {
  const preview=document.getElementById('kwFloatPreview');
  const cols=state.collections.filter(c=>(c.keywords||[]).includes(kw));
  const thumbs=cols.filter(c=>c.photos?.length).slice(0,5).map(c=>`<img src="${photoUrl(c.photos[0])}" style="width:46px;height:46px;object-fit:cover;border-radius:3px;flex-shrink:0">`).join('');
  preview.innerHTML=`<div style="padding:10px 12px"><div style="font-size:12px;font-weight:600;color:var(--text);margin-bottom:${thumbs?8:0}px">${esc(kw)} <span style="font-weight:400;color:var(--text-3)">· ${cols.length}</span></div>${thumbs?`<div style="display:flex;gap:4px">${thumbs}</div>`:''}</div>`;
  preview.style.display='block';
  const W=264,gap=12;
  let left=mouseEvent.clientX+gap;
  if(left+W>window.innerWidth-8) left=mouseEvent.clientX-W-gap;
  const h=preview.offsetHeight||80;
  const top=Math.max(8,Math.min(mouseEvent.clientY-h/2,window.innerHeight-h-8));
  preview.style.left=left+'px'; preview.style.top=top+'px';
}
function hideKwPreview() { document.getElementById('kwFloatPreview').style.display='none'; }

// ── Stats helpers ──────────────────────────────────────────────────────────────
function _hexToRgbArr(hex) {
  const h = (hex||NOIR).replace('#','');
  const n = parseInt(h.length === 3 ? h.split('').map(x=>x+x).join('') : h, 16);
  return [(n>>16)&255, (n>>8)&255, n&255];
}

let _statsBubbleSim = null;

function _renderStatsBubbles(verbeDist) {
  if (_statsBubbleSim) { _statsBubbleSim.stop(); _statsBubbleSim = null; }
  const el = document.getElementById('statsBubbles');
  if (!el) return;
  el.innerHTML = '';

  if (!verbeDist.length) {
    el.innerHTML = '<span style="color:var(--text-3);font-size:13px;font-style:italic">Aucune intention assignée</span>';
    return;
  }

  // Fallback statique si D3 absent
  if (!window.d3) {
    const maxCount = Math.max(...verbeDist.map(v => v.count));
    el.innerHTML = verbeDist.map(v => {
      const size = Math.round(72 + (v.count / maxCount) * 128);
      const [r,g,b] = _hexToRgbArr(v.bg);
      const luma = 0.299*r + 0.587*g + 0.114*b;
      const tc = luma > 160 ? `rgba(${r},${g},${b},1)` : `rgba(255,255,255,.9)`;
      return `<div class="stats-bubble" style="width:${size}px;height:${size}px;background:radial-gradient(circle at 32% 32%,rgba(${r},${g},${b},.28),rgba(${r},${g},${b},.75));border:1px solid rgba(${r},${g},${b},.22)" title="${v.name}">
        <span class="stats-bubble-count" style="color:${tc}">${v.count}</span>
        <span class="stats-bubble-name" style="color:${tc}">${v.name}</span>
      </div>`;
    }).join('');
    return;
  }

  // ── D3 force — bulles orbitales ────────────────────────────────────────────
  const W = el.clientWidth || 720;
  const H = 340;
  const maxCount = Math.max(...verbeDist.map(v => v.count));
  const minR = 38, maxR = 88;

  const nodes = verbeDist.map(v => ({
    ...v,
    r: Math.round(minR + (v.count / maxCount) * (maxR - minR)),
    x: W / 2 + (Math.random() - 0.5) * 260,
    y: H / 2 + (Math.random() - 0.5) * 120,
  }));

  const svg = d3.select(el).append('svg')
    .attr('viewBox', `0 0 ${W} ${H}`)
    .attr('preserveAspectRatio', 'xMidYMid meet')
    .style('width', '100%').style('height', `${H}px`).style('overflow', 'visible');

  const nodeEls = svg.selectAll('g.sgn').data(nodes).join('g')
    .attr('class', 'sgn').style('cursor', 'pointer');

  nodeEls.each(function(d) {
    const g = d3.select(this);
    const [r, gv, b] = _hexToRgbArr(d.bg);
    const luma = 0.299 * r + 0.587 * gv + 0.114 * b;
    const textFill = luma > 160 ? d.bg : '#fff';

    // Aura de fond
    g.append('circle').attr('r', d.r)
      .attr('fill', d.bg).attr('fill-opacity', 0.13)
      .attr('stroke', d.bg).attr('stroke-width', 1.5).attr('stroke-opacity', 0.45);

    // Nombre — grand, centré
    g.append('text')
      .attr('class', 'sgn-count')
      .attr('y', d.r < 55 ? -2 : -6)
      .attr('text-anchor', 'middle').attr('dominant-baseline', 'middle')
      .attr('fill', d.bg)
      .text(d.count);

    // Nom — Spectral italic, dessous
    g.append('text')
      .attr('class', 'sgn-name')
      .attr('y', d.r < 55 ? 14 : 18)
      .attr('text-anchor', 'middle')
      .attr('fill', d.bg)
      .text(d.name);
  });

  // Drag + click → filtrer l'inventaire
  const drag = d3.drag()
    .on('start', (ev, d) => { if (!ev.active) _statsBubbleSim.alphaTarget(0.25).restart(); d.fx = d.x; d.fy = d.y; })
    .on('drag',  (ev, d) => { d.fx = ev.x; d.fy = ev.y; })
    .on('end',   (ev, d) => { if (!ev.active) _statsBubbleSim.alphaTarget(0); d.fx = null; d.fy = null; });

  nodeEls.call(drag).on('click', (ev, d) => {
    ev.stopPropagation();
    state.categoryFilter = d.name;
    state.gravityMode = false;
    state.attrFilters.subcat = [];
    setView('grid');
    buildCategoryFilterBar();
    render();
  });

  // Simulation — bulles qui se repoussent et restent dans le cadre
  _statsBubbleSim = d3.forceSimulation(nodes)
    .force('center',  d3.forceCenter(W / 2, H / 2).strength(0.06))
    .force('collide', d3.forceCollide(d => d.r + 12).strength(0.88))
    .force('charge',  d3.forceManyBody().strength(-30))
    .alphaDecay(0.018)
    .velocityDecay(0.42)
    .on('tick', () => {
      nodes.forEach(n => {
        n.x = Math.max(n.r + 6, Math.min(W - n.r - 6, n.x));
        n.y = Math.max(n.r + 6, Math.min(H - n.r - 6, n.y));
      });
      nodeEls.attr('transform', d => `translate(${d.x},${d.y})`);
    });
}

function _renderStatusBars(statusFreq, total) {
  const el = document.getElementById('statsStatusBars');
  if (!el) return;
  const statuses = [
    { key: 'Disponible',   color: '#22c55e' },
    { key: 'Vendu',        color: '#9ca3af' },
    { key: 'Pas à vendre', color: '#7c3aed' },
    { key: 'Brouillon',    color: '#d1d5db' }
  ];
  const withData = statuses.filter(s => (statusFreq[s.key]||0) > 0);
  if (!withData.length) { el.innerHTML = ''; return; }
  el.innerHTML = withData.map(s => {
    const count = statusFreq[s.key] || 0;
    const pct = total ? Math.round(count / total * 100) : 0;
    const [r,g,b] = _hexToRgbArr(s.color);
    return `<div class="stats-grad-bar-row">
      <div class="stats-grad-bar-meta">
        <span class="stats-grad-bar-name">${s.key}</span>
        <span class="stats-grad-bar-count">${count}<span class="stats-grad-bar-pct">${pct}%</span></span>
      </div>
      <div class="stats-grad-bar-track">
        <div class="stats-grad-bar-fill" style="width:${pct}%;background:linear-gradient(to right, rgba(${r},${g},${b},1) 0%, rgba(${r},${g},${b},.08) 100%);"></div>
      </div>
    </div>`;
  }).join('');
}

function renderStats() {
  if (_statsBubbleSim) { _statsBubbleSim.stop(); _statsBubbleSim = null; }
  Object.entries(_charts).forEach(([k,c])=>{ try{c.destroy();}catch(e){} delete _charts[k]; });
  const cols=state.collections;
  const total=cols.length;
  const freq=arr=>arr.reduce((m,k)=>{ m[k]=(m[k]||0)+1; return m; },{});
  const catFreq=freq(cols.map(c=>c.category||'Sans catégorie'));
  const topCatEntry=Object.entries(catFreq).sort((a,b)=>b[1]-a[1])[0];
  const statusFreq=freq(cols.map(c=>c.itemStatus||'—'));
  const disponibleCount=cols.filter(c=>c.itemStatus==='Disponible').length;
  const valeurDispo=cols.filter(c=>c.itemStatus==='Disponible'&&c.price!=null).reduce((s,c)=>s+(c.price||0),0);
  const kwFreq=freq(cols.flatMap(c=>c.keywords||[]));
  const allKws=Object.entries(kwFreq).sort((a,b)=>b[1]-a[1]);
  const topKws=_kwShowAll?allKws:allKws.slice(0,30);

  // KPIs
  document.getElementById('kpiTotal').textContent=total||'—';
  document.getElementById('kpiDisponible').textContent=disponibleCount||'—';
  document.getElementById('kpiCat').textContent=topCatEntry?topCatEntry[0]:'—';
  document.getElementById('kpiValeur').textContent=valeurDispo?valeurDispo.toFixed(0)+' €':'—';

  // Intentions — bulles
  const verbeDist = getVerbes().map(v => ({
    name: v.name,
    count: cols.filter(c => c.category === v.name).length,
    bg: v.bgColor || v.color || NOIR
  })).filter(v => v.count > 0).sort((a,b) => b.count - a.count);
  _renderStatsBubbles(verbeDist);

  // Statuts — barres dégradé
  _renderStatusBars(statusFreq, total);

  if (!total || !topKws.length) return;

  // Mots-clés — Chart.js horizontal bar (épuré)
  Chart.defaults.font.family="'Compagnon',-apple-system,BlinkMacSystemFont,sans-serif";
  Chart.defaults.font.size=11; Chart.defaults.color='#a8a49e';
  const gridColor='#edeae5';

  document.querySelector('.stats-chart-wrap-kw').style.height=Math.max(280,topKws.length*26+40)+'px';
  const kwCanvas=document.getElementById('chartKw');
  kwCanvas.onmouseleave=hideKwPreview;
  _charts.kw=new Chart(kwCanvas,{
    type:'bar',
    data:{
      labels:topKws.map(([k])=>k),
      datasets:[{
        data:topKws.map(([,v])=>v),
        backgroundColor:topKws.map((_,i)=>{
          const t=topKws.length>1?i/(topKws.length-1):0;
          return `rgba(${NOIR_RGB},${Math.round((1-t*.62)*100)/100})`;
        }),
        borderRadius:0, borderSkipped:false
      }]
    },
    options:{
      indexAxis:'y', responsive:true, maintainAspectRatio:false,
      onClick:(event,elements)=>{if(!elements.length)return;const kw=topKws[elements[0].index][0];hideKwPreview();state.activeKeywordFilters.add(kw);renderSearchActiveTags();setView('grid');},
      onHover:(event,elements)=>{const canvas=event.native?.target;if(!canvas)return;if(elements.length){canvas.style.cursor='pointer';showKwPreview(topKws[elements[0].index][0],event.native);}else{canvas.style.cursor='default';hideKwPreview();}},
      plugins:{legend:{display:false},tooltip:{enabled:false}},
      scales:{
        x:{grid:{color:gridColor},border:{display:false},ticks:{stepSize:1,precision:0,color:'#C4C4C4'}},
        y:{grid:{display:false},border:{display:false},ticks:{color:'#6b6762'}}
      }
    }
  });
  const kwBtn=document.getElementById('kwShowAllBtn');
  if(allKws.length>30){kwBtn.style.display='';kwBtn.textContent=_kwShowAll?'− Réduire':`+ ${allKws.length-30} de plus`;kwBtn.onclick=()=>{_kwShowAll=!_kwShowAll;renderStats();};}
  else kwBtn.style.display='none';
}

// ── Standalone Settings Modal (gear icon) ─────────────────────────────────────
const _smExpandedVerbes = new Set();
const _smExpandedSections = new Set(['verbes']); // sections accordion ouvertes

// Mapping: clé accordéon SM → clé dans attributeLabels
const SM_LABEL_KEY = { colors: 'couleurs' }; // tous les autres: même clé

// Titres par défaut de chaque section
const SM_SECTION_DEFAULTS = {
  verbes:      'Verbes & Intentions',
  matieres:    'Matières',
  colors:      'Teintes',
  motifs:      'Motifs',
  origine:     'Identité',
  etat_traces: 'États',
  usage:       'Fonctions & Usages',
  univers:     'Atmosphères',
  locations:   'Emplacements',
  trios:       'Compositions'
};

// Labels par défaut des onglets Trios
const TRIOS_TAB_DEFAULTS = ['Collisions', 'Oracle'];
const TRIOS_TAB_KEYS     = ['triosTab0', 'triosTab1'];

function getTriosTabLabel(idx) {
  const key = TRIOS_TAB_KEYS[idx];
  return (state.settings.triosTabLabels?.[key]) || TRIOS_TAB_DEFAULTS[idx];
}

function isTriosTabHidden(idx) {
  const key = TRIOS_TAB_KEYS[idx];
  return !!(state.settings.triosTabHidden?.[key]);
}

// Labels fixes par data-tab — source de vérité unique (évite que d'anciennes valeurs
// dans settings.triosTabLabels n'écrasent les nouveaux noms d'onglets).
const TRIOS_TAB_LABELS_BY_KEY = {
  hasard: 'Collisions',
  manuel: 'Assemblage',
  oracle: 'Oracle'
};
function _syncTriosTabLabels() {
  document.querySelectorAll('.trios-fan-tag').forEach((btn, i) => {
    const fixed = TRIOS_TAB_LABELS_BY_KEY[btn.dataset.tab];
    if (fixed) {
      btn.textContent = fixed;
    } else {
      const label = getTriosTabLabel(i);
      if (label) btn.textContent = label;
    }
    btn.style.display = isTriosTabHidden(i) ? 'none' : '';
  });
}

function smGetCurrentLabel(draft, smKey) {
  const labelKey = SM_LABEL_KEY[smKey] || smKey;
  return (draft.attributeLabels && draft.attributeLabels[labelKey]) || SM_SECTION_DEFAULTS[smKey] || smKey;
}

function openSettingsModal() {
  state.settingsDraft = JSON.parse(JSON.stringify(state.settings));
  if (!state.settingsDraft.attributeOptions) {
    state.settingsDraft.attributeOptions = {
      matieres:    [...ATTRIBUTES_DEF.matieres.options],
      origine:     [...ATTRIBUTES_DEF.origine.options],
      etat_traces: [...ATTRIBUTES_DEF.etat_traces.options],
      usage:       [...ATTRIBUTES_DEF.usage.options],
      role:        [...ATTRIBUTES_DEF.role.options]
    };
  }
  // S'assurer que origine est toujours initialisé même sur ancien draft
  if (!state.settingsDraft.attributeOptions.origine) {
    state.settingsDraft.attributeOptions.origine = [...ATTRIBUTES_DEF.origine.options];
  }
  // Initialiser le format groupé si absent ou flat
  const ao = state.settingsDraft.attributeOptions;
  if (!isGrouped(ao.matieres)) {
    ao.matieres = JSON.parse(JSON.stringify(MATIERES_GROUPS_DEFAULT));
  }
  if (!isGrouped(ao.motifs)) {
    // Migrer draft.motifs (flat) vers groupé si présent
    const legacyMotifs = state.settingsDraft.motifs;
    if (legacyMotifs?.length) {
      ao.motifs = [{ famille: 'Motifs', tags: [...legacyMotifs] }];
    } else {
      ao.motifs = JSON.parse(JSON.stringify(MOTIFS_GROUPS_DEFAULT));
    }
  }
  if (!state.settingsDraft.attributeLabels) state.settingsDraft.attributeLabels = {};
  _smExpandedVerbes.clear();
  _smExpandedSections.clear();
  _smExpandedSections.add('verbes');
  renderSettingsModal();
  document.getElementById('settingsModal').style.display = 'flex';
}

function closeSettingsModal() {
  document.getElementById('settingsModal').style.display = 'none';
}

async function saveSettingsModal() {
  const d = state.settingsDraft;
  if (!d.verbes) d.verbes = [];
  const titleInput = document.querySelector('#settingsModalBody .sm-sitetitle-input');
  if (titleInput) d.siteTitle = titleInput.value.trim() || 'chacharlatan';
  // Lecture directe des labels Trios depuis le DOM (plus fiable que l'événement input)
  document.querySelectorAll('#settingsModalBody .sm-trios-input').forEach(inp => {
    if (!d.triosTabLabels) d.triosTabLabels = {};
    const val = inp.value.trim();
    d.triosTabLabels[inp.dataset.triosKey] = val || '';
  });
  const saveBtn = document.getElementById('settingsModalSave');
  const origText = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = 'Enregistrement…';
  try {
    state.settings = await api.put('/api/settings', d);
    try { localStorage.setItem('charlottearchive_settings', JSON.stringify(state.settings)); } catch(_) {}
    ATTRIBUTES_DEF.couleurs.options = state.settings.colors || [];
    ATTRIBUTES_DEF.motifs.options   = state.settings.motifs || [];
    applyAttributeOptions();
    syncAttrLabels();
    const custom = state.settings.customColorHexes || {};
    Object.entries(custom).forEach(([name, hex]) => { COLOR_MAP[name] = hex; });
    document.getElementById('siteTitle').textContent = state.settings.siteTitle || 'chacharlatan';
    buildCategoryFilterBar();
    populateCategoryDropdown();
    populateLocationDropdown();
    renderAllAttributes();
    renderUniversChips();
    render();
    _syncTriosTabLabels();
    closeSettingsModal();
  } catch(err) {
    try { localStorage.setItem('charlottearchive_settings_draft', JSON.stringify(d)); } catch(_) {}
    saveBtn.textContent = 'Erreur — réessayer';
    saveBtn.disabled = false;
    return;
  }
  saveBtn.disabled = false;
  saveBtn.textContent = origText;
}

function smGetArray(draft, key) {
  switch(key) {
    case 'colors':    return draft.colors    || (draft.colors = []);
    case 'motifs': {
      // motifs maintenant en format groupé dans attributeOptions
      if (!draft.attributeOptions) draft.attributeOptions = {};
      if (!draft.attributeOptions.motifs) draft.attributeOptions.motifs = JSON.parse(JSON.stringify(MOTIFS_GROUPS_DEFAULT));
      return null; // groupé, pas un flat array
    }
    case 'univers':   return draft.univers   || (draft.univers = []);
    case 'locations': return draft.locations || (draft.locations = []);
    default:
      if (['matieres','origine','etat_traces','usage','role'].includes(key)) {
        if (!draft.attributeOptions) draft.attributeOptions = {};
        if (!draft.attributeOptions[key]) draft.attributeOptions[key] = [...(ATTRIBUTES_DEF[key]?.options || [])];
        return draft.attributeOptions[key];
      }
      return null;
  }
}

function smAccordion(key, title, content, defaultOpen, editable = false) {
  const isOpen = _smExpandedSections.has(key);
  const titleHTML = editable
    ? `<input type="text" class="sm-section-label-input" value="${esc(title)}" data-sm-label-key="${key}" placeholder="Nom de la section…">`
    : `<span>${title}</span>`;
  return `<div class="sm-accordion" data-sm-key="${key}">
    <div class="sm-accordion-header">
      ${titleHTML}
      <span class="sm-toggle">${isOpen ? '▾' : '›'}</span>
    </div>
    <div class="sm-accordion-body"${isOpen ? '' : ' style="display:none"'}>${content}</div>
  </div>`;
}

function smTriosTabsHTML(draft) {
  const labels = draft.triosTabLabels || {};
  const hidden = draft.triosTabHidden || {};
  return `<div class="sm-trios-tabs">
    <p class="sm-trios-hint">Renomme, masque ou supprime les 4 onglets de la vue Composition.</p>
    ${TRIOS_TAB_KEYS.map((key, i) => `
      <div class="sm-field-row sm-trios-row">
        <label class="sm-trios-tab-label">Onglet ${i+1}</label>
        <input type="text" class="sm-input sm-trios-input"
          data-trios-key="${key}"
          value="${esc(labels[key] || TRIOS_TAB_DEFAULTS[i])}"
          placeholder="${esc(TRIOS_TAB_DEFAULTS[i])}">
        <label class="sm-trios-toggle">
          <input type="checkbox" class="sm-trios-hide" data-trios-hide="${key}" ${hidden[key] ? 'checked' : ''}>
          <span>Masquer</span>
        </label>
      </div>`).join('')}
  </div>`;
}

function smThesaurusHTML() {
  // Collecte toutes les typologies disponibles pour le <select>
  const allTypos = [];
  getVerbes().forEach(v => getTypologies(v).forEach(t => {
    if (!allTypos.includes(t)) allTypos.push(t);
  }));
  allTypos.sort((a, b) => a.localeCompare(b, 'fr'));

  const entries = Object.entries(_customThesaurus).sort(([a], [b]) => a.localeCompare(b, 'fr'));

  const entriesHTML = entries.length
    ? entries.map(([alias, typo]) => `
      <div class="sm-thes-row" data-alias="${esc(alias)}">
        <span class="sm-thes-alias">${esc(alias)}</span>
        <span class="sm-thes-arrow">→</span>
        <span class="sm-thes-typo">${esc(typo)}</span>
        <button class="sm-thes-del" data-alias="${esc(alias)}" title="Supprimer">✕</button>
      </div>`).join('')
    : '<p class="sm-thes-empty">Aucun synonyme personnalisé encore.</p>';

  const optionsHTML = allTypos.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');

  return `<div class="sm-thesaurus">
    <p class="sm-thes-hint">Associe un mot-clé à une typologie pour l'entraîner dans la barre de recherche.</p>
    <div class="sm-thes-entries" id="smThesEntries">${entriesHTML}</div>
    <div class="sm-thes-add">
      <input type="text" class="sm-thes-input" id="smThesAliasInput" placeholder="Mot-clé (ex: tasse, lampe…)">
      <span class="sm-thes-sep">→</span>
      <select class="sm-thes-select" id="smThesTypoSelect">
        <option value="">— Choisir une typologie —</option>
        ${optionsHTML}
      </select>
      <button class="btn btn-ghost btn-sm sm-thes-add-btn" id="smThesAddBtn">+ Ajouter</button>
    </div>
  </div>`;
}

function smGroupedListHTML(groups, key) {
  const safeGroups = isGrouped(groups) ? groups : [];
  return `<div class="sm-groups" data-key="${key}">
    ${safeGroups.map((g, gi) => `
      <div class="sm-group" data-key="${key}" data-gi="${gi}">
        <div class="sm-group-header">
          <input type="text" class="sm-group-name-input" data-key="${key}" data-gi="${gi}"
            value="${esc(g.famille)}" placeholder="Nom de la famille…">
          <button class="sm-group-del-btn" data-key="${key}" data-gi="${gi}" title="Supprimer cette famille">×</button>
        </div>
        <div class="sm-group-tags" data-key="${key}" data-gi="${gi}">
          ${(g.tags||[]).map((tag, ti) => `
            <span class="sm-group-tag">
              ${esc(tag)}<button type="button" class="sm-tag-del-btn" data-key="${key}" data-gi="${gi}" data-ti="${ti}" title="Supprimer">×</button>
            </span>`).join('')}
          <input type="text" class="sm-group-tag-input" data-key="${key}" data-gi="${gi}" placeholder="+ tag…">
        </div>
      </div>`).join('')}
    <div class="sm-add-group-row">
      <input type="text" class="sm-new-group-input" data-key="${key}" placeholder="Nouvelle famille…">
      <button class="btn btn-ghost btn-sm sm-add-group-btn" data-key="${key}">+ Famille</button>
    </div>
  </div>`;
}

function smListHTML(arr, key) {
  const rows = arr.map((item, i) => `
    <div class="sm-row" data-key="${key}" data-i="${i}" draggable="true">
      <span class="sm-drag-handle" title="Déplacer">⠿</span>
      <input type="text" class="sm-item-input" value="${esc(item)}" data-key="${key}" data-i="${i}">
      <button class="sm-btn-delete" data-key="${key}" data-i="${i}" title="Supprimer">🗑</button>
    </div>`).join('');
  return `<div class="sm-list">${rows}</div>
    <div class="sm-add-row">
      <input type="text" class="sm-new-input" data-key="${key}" placeholder="Nouvel élément…">
      <button class="btn btn-ghost btn-sm sm-add-btn" data-key="${key}">+ Ajouter</button>
    </div>`;
}

function smColorListHTML(arr, draft) {
  const rows = arr.map((item, i) => {
    const hex = getColorHex(item) || '#888888';
    return `<div class="sm-row" data-key="colors" data-i="${i}" draggable="true">
      <span class="sm-drag-handle" title="Déplacer">⠿</span>
      <input type="color" class="sm-color-picker sm-color-swatch" value="${esc(hex)}" data-color-name="${esc(item)}" data-i="${i}">
      <input type="text" class="sm-item-input" value="${esc(item)}" data-key="colors" data-i="${i}">
      <button class="sm-btn-delete" data-key="colors" data-i="${i}" title="Supprimer">🗑</button>
    </div>`;
  }).join('');
  return `<div class="sm-list">${rows}</div>
    <div class="sm-add-row">
      <input type="color" id="sm-new-color-hex" value="#888888" class="sm-color-picker">
      <input type="text" class="sm-new-input" data-key="colors" placeholder="Nom (blanc, bleu foncé…)">
      <button class="btn btn-ghost btn-sm sm-add-btn" data-key="colors">+ Ajouter</button>
    </div>`;
}

// ══════════════════════════════════════════════════════════════════════════
// PALETTE "MATIÈRES BRUTES" — 7 duotones éditoriaux
// Nuance CLAIRE (bgColor) : couleur de fond / bordures de pages Intentions
// Nuance SOMBRE (textColor) : couleur du texte, garantit la lisibilité
// ══════════════════════════════════════════════════════════════════════════
const PALETTE_MATIERES_BRUTES = [
  { name: 'Ocre',      light: '#F5E6D3', dark: '#B05B3F', note: 'Terre cuite / Argile' },
  { name: 'Sauge',     light: '#E3E8E3', dark: '#556B58', note: 'Verre dépoli / Botanique' },
  { name: 'Indigo',    light: '#E1E6EB', dark: '#2A3F54', note: 'Encre / Cyanotype' },
  { name: 'Plâtre',    light: '#F3E8E4', dark: '#9A6A61', note: 'Céramique / Peau' },
  { name: 'Safran',    light: '#F7EFE1', dark: '#C49A52', note: 'Papier vieilli / Or' },
  { name: 'Ardoise',   light: '#E5E5E7', dark: '#4A4D59', note: 'Métal / Pierre' },
  { name: 'Améthyste', light: '#E8E2E6', dark: '#6B4C5A', note: 'Cuir / Velours' }
];

// Applique la palette Matières Brutes sur les 7 premiers verbes du draft
function _applyMatieresBrutesPalette() {
  if (!state.settingsDraft) return;
  const verbes = state.settingsDraft.verbes || [];
  if (verbes.length === 0) {
    _toast('Pas encore de verbe. Invente le premier.', { kind: 'warn' });
    return;
  }
  const n = Math.min(verbes.length, PALETTE_MATIERES_BRUTES.length);
  for (let i = 0; i < n; i++) {
    verbes[i].bgColor   = PALETTE_MATIERES_BRUTES[i].light;
    verbes[i].textColor = PALETTE_MATIERES_BRUTES[i].dark;
    verbes[i].color     = PALETTE_MATIERES_BRUTES[i].light; // rétrocompat
  }
  // Re-render le panneau Intentions
  const accBody = document.querySelector('[data-section="verbes"] .sm-acc-body, .sm-verbe-block')?.parentElement?.parentElement;
  const listEl = document.getElementById('sm-verbes-list');
  if (listEl && listEl.parentElement) {
    listEl.parentElement.innerHTML = smVerbesHTML(state.settingsDraft);
    // Ré-attacher les listeners du panneau
    if (typeof bindSmVerbes === 'function') bindSmVerbes();
  }
  _toast(`Matières Brutes posées sur ${n} verbe${n > 1 ? 's' : ''}. Garde-les en enregistrant.`);
}

function smVerbesHTML(draft) {
  const verbes = draft.verbes || [];
  const blocks = verbes.map((v, i) => {
    const expanded = _smExpandedVerbes.has(i);
    const typos = getTypologies(v);
    const bg = v.bgColor || v.color || NOIR;
    const fg = v.textColor || '#F5F5F0';
    const typoPanel = expanded ? `
      <div class="sm-typos-panel">
        ${typos.map((t, si) => `
          <div class="sm-row sm-typo-row" data-ci="${i}" data-si="${si}" draggable="true">
            <span class="sm-drag-handle sm-typo-drag-handle" title="Déplacer" data-ci="${i}" data-si="${si}">⠿</span>
            <input type="text" class="sm-item-input sm-typo-input" value="${esc(t)}" data-ci="${i}" data-si="${si}">
            <button class="sm-btn-delete sm-typo-del" data-ci="${i}" data-si="${si}" title="Supprimer">🗑</button>
          </div>`).join('')}
        <div class="sm-add-row">
          <input type="text" class="sm-new-input sm-new-typo" data-ci="${i}" placeholder="Nouvelle typologie…">
          <button class="btn btn-ghost btn-sm sm-typo-add-btn" data-ci="${i}">+ Ajouter</button>
        </div>
      </div>` : '';
    return `<div class="sm-verbe-block" data-i="${i}">
      <div class="sm-row sm-verbe-row" style="background:${bg};color:${fg}">
        <div class="sm-row-btns">
          <button class="sm-btn-order sm-verbe-up" data-i="${i}"${i === 0 ? ' disabled' : ''} style="border-color:rgba(255,255,255,.3);color:${fg}">↑</button>
          <button class="sm-btn-order sm-verbe-down" data-i="${i}"${i === verbes.length-1 ? ' disabled' : ''} style="border-color:rgba(255,255,255,.3);color:${fg}">↓</button>
        </div>
        <input type="text" class="sm-item-input sm-verbe-name" value="${esc(v.name)}" data-i="${i}" style="color:${fg};font-family:'Spectral',serif;background:transparent;font-size:14px;border-color:rgba(255,255,255,.2)">
        <span class="sm-color-label" style="color:${fg};opacity:.65">Fond</span>
        <input type="color" class="sm-color-picker sm-verbe-bg" value="${bg}" data-i="${i}">
        <span class="sm-color-label" style="color:${fg};opacity:.65">Texte</span>
        <input type="color" class="sm-color-picker sm-verbe-fg" value="${fg}" data-i="${i}">
        <button class="sm-typo-toggle btn btn-ghost btn-xs" data-i="${i}" style="color:${fg};border-color:rgba(255,255,255,.3);background:rgba(255,255,255,.12);flex-shrink:0">
          ${typos.length} typo${typos.length !== 1 ? 's' : ''} ${expanded ? '▾' : '›'}
        </button>
        <button class="sm-btn-delete sm-verbe-del" data-i="${i}" title="Supprimer" style="color:${fg};opacity:.8">🗑</button>
      </div>
      ${typoPanel}
    </div>`;
  }).join('');
  return `<div id="sm-verbes-list">${blocks}</div>
    <div class="sm-add-row">
      <input type="text" id="sm-new-verbe-name" placeholder="Nom du verbe…" style="flex:1;height:28px;padding:3px 8px;font-size:13px;border:1px solid var(--border-light);border-radius:0">
      <span class="sm-color-label">Fond</span>
      <input type="color" id="sm-new-verbe-bg" value="${NOIR}" class="sm-color-picker">
      <span class="sm-color-label">Texte</span>
      <input type="color" id="sm-new-verbe-fg" value="#ffffff" class="sm-color-picker">
      <button class="btn btn-ghost btn-sm" id="sm-add-verbe-btn">+ Ajouter</button>
    </div>
    <!-- Bouton palette Matières Brutes : applique 7 duotones éditoriaux -->
    <div class="sm-palette-row" style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border-light);display:flex;align-items:center;gap:12px;flex-wrap:wrap">
      <span style="font-family:'Cutive Mono',monospace;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--text-3)">Palette prédéfinie</span>
      <button class="btn btn-ghost btn-sm" id="sm-apply-matieres-brutes" title="Applique 7 duotones éditoriaux : Ocre, Sauge, Indigo, Plâtre, Safran, Ardoise, Améthyste">Appliquer « Matières Brutes »</button>
      <div style="display:flex;gap:4px;margin-left:8px">
        ${PALETTE_MATIERES_BRUTES.map(p => `<span title="${p.name} — ${p.note}" style="display:inline-block;width:18px;height:18px;background:${p.light};border:1px solid ${p.dark};position:relative"><span style="position:absolute;right:0;bottom:0;width:8px;height:8px;background:${p.dark}"></span></span>`).join('')}
      </div>
    </div>`;
}

function renderSettingsModal() {
  const draft = state.settingsDraft;
  if (!draft.verbes) draft.verbes = draft.categories || [];
  const body = document.getElementById('settingsModalBody');
  if (!body) return;
  const opts = draft.attributeOptions || {};
  body.innerHTML = `<div class="sm-body">
    <div class="sm-site-title-field">
      <label>Titre du site</label>
      <input type="text" class="sm-sitetitle-input" value="${esc(draft.siteTitle || '')}" placeholder="chacharlatan">
    </div>
    ${smAccordion('verbes', smGetCurrentLabel(draft, 'verbes'), smVerbesHTML(draft), true, false)}
    ${smAccordion('matieres', smGetCurrentLabel(draft, 'matieres'), smGroupedListHTML(opts.matieres || MATIERES_GROUPS_DEFAULT, 'matieres'), false, true)}
    ${smAccordion('origine', smGetCurrentLabel(draft, 'origine'), smListHTML(opts.origine || [...ATTRIBUTES_DEF.origine.options], 'origine'), false, true)}
    ${smAccordion('colors', smGetCurrentLabel(draft, 'colors'), smColorListHTML(draft.colors || [], draft), false, true)}
    ${smAccordion('motifs', smGetCurrentLabel(draft, 'motifs'), smGroupedListHTML(opts.motifs || MOTIFS_GROUPS_DEFAULT, 'motifs'), false, true)}
    ${smAccordion('etat_traces', smGetCurrentLabel(draft, 'etat_traces'), smListHTML(opts.etat_traces || [...ATTRIBUTES_DEF.etat_traces.options], 'etat_traces'), false, true)}
    ${smAccordion('usage', smGetCurrentLabel(draft, 'usage'), smListHTML(opts.usage || [...ATTRIBUTES_DEF.usage.options], 'usage'), false, true)}
    ${smAccordion('univers', smGetCurrentLabel(draft, 'univers'), smListHTML(draft.univers || [], 'univers'), false, true)}
    ${smAccordion('locations', smGetCurrentLabel(draft, 'locations'), smListHTML(draft.locations || [], 'locations'), false, true)}
    ${smAccordion('trios', 'Onglets Composition', smTriosTabsHTML(draft), false, false)}
    ${smAccordion('pagedescs', 'Textes de l\'interface', smPageDescsHTML(), false, false)}
    ${smAccordion('thesaurus', 'Dictionnaire de recherche', smThesaurusHTML(), false, false)}
  </div>`;
  bindSmModal();
  bindSmPageDescs();
}

// ── Textes des bandeaux — éditeur dans les paramètres ─────────────────────
function smPageDescsHTML() {
  const overrides = _loadPageDescOverrides();
  const fields = [
    { key: 'inventaire',    label: 'Catalogue' },
    { key: 'nuee',          label: 'Dérive — Nuée' },
    { key: 'constellation', label: 'Dérive — Constellation' },
    { key: 'triptyque',     label: 'Composition' },
    { key: 'diorama',       label: 'Diorama' },
  ];
  return `<div class="sm-pagedescs">
    <p class="sm-pagedescs-hint">Personnalisez les descriptions qui apparaissent sous chaque titre de page. Laissez vide pour masquer complètement la description. Utilisez <em>Réinitialiser</em> pour restaurer le texte par défaut.</p>
    ${fields.map(({ key, label }) => {
      const hasOverride = Object.prototype.hasOwnProperty.call(overrides, key);
      const value = hasOverride ? overrides[key] : '';
      return `<div class="sm-pagedesc-row">
        <div class="sm-pagedesc-head">
          <label class="sm-pagedesc-label">${esc(label)}</label>
          <button type="button" class="sm-pagedesc-reset" data-pd-reset="${key}" ${hasOverride ? '' : 'disabled'} title="Restaurer le texte par défaut">↺ Réinitialiser</button>
        </div>
        <textarea class="sm-pagedesc-input" data-pd-key="${key}" rows="2" placeholder="${esc(PAGE_DESCRIPTIONS_DEFAULTS[key] || '')}">${esc(value)}</textarea>
      </div>`;
    }).join('')}
  </div>`;
}

function bindSmPageDescs() {
  document.querySelectorAll('.sm-pagedesc-input').forEach(input => {
    input.addEventListener('input', e => {
      updatePageDescription(e.target.dataset.pdKey, e.target.value);
      // Active le bouton reset dès qu'on tape
      const resetBtn = e.target.closest('.sm-pagedesc-row')?.querySelector('.sm-pagedesc-reset');
      if (resetBtn) resetBtn.disabled = false;
    });
  });
  document.querySelectorAll('.sm-pagedesc-reset').forEach(btn => {
    btn.addEventListener('click', e => {
      const key = e.target.dataset.pdReset;
      resetPageDescription(key);
      const row = e.target.closest('.sm-pagedesc-row');
      const input = row?.querySelector('.sm-pagedesc-input');
      if (input) input.value = '';
      btn.disabled = true;
    });
  });
}

function _bindThesDelBtns(container) {
  container.querySelectorAll('.sm-thes-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const alias = btn.dataset.alias;
      delete _customThesaurus[alias];
      _saveCustomThesaurus();
      btn.closest('.sm-thes-row')?.remove();
      const entries = document.getElementById('smThesEntries');
      if (entries && !entries.querySelector('.sm-thes-row')) {
        entries.innerHTML = '<p class="sm-thes-empty">Aucun synonyme personnalisé encore.</p>';
      }
    });
  });
}

function bindSmModal() {
  const body = document.getElementById('settingsModalBody');
  if (!body) return;
  const draft = state.settingsDraft;

  // Site title
  body.querySelector('.sm-sitetitle-input')?.addEventListener('input', e => { draft.siteTitle = e.target.value; });

  // ── Dictionnaire de recherche ──────────────────────────────────────────────
  // Ajouter une entrée
  body.querySelector('#smThesAddBtn')?.addEventListener('click', () => {
    const aliasInput = body.querySelector('#smThesAliasInput');
    const typoSelect = body.querySelector('#smThesTypoSelect');
    const alias = (aliasInput?.value || '').trim().toLowerCase();
    const typo  = typoSelect?.value || '';
    if (!alias || !typo) return;
    _customThesaurus[alias] = typo;
    _saveCustomThesaurus();
    aliasInput.value = '';
    typoSelect.value = '';
    // Re-render uniquement la zone dictionnaire
    const entries = body.querySelector('#smThesEntries');
    if (entries) {
      const rows = Object.entries(_customThesaurus).sort(([a],[b]) => a.localeCompare(b,'fr'));
      entries.innerHTML = rows.length
        ? rows.map(([al, tp]) => `
          <div class="sm-thes-row" data-alias="${esc(al)}">
            <span class="sm-thes-alias">${esc(al)}</span>
            <span class="sm-thes-arrow">→</span>
            <span class="sm-thes-typo">${esc(tp)}</span>
            <button class="sm-thes-del" data-alias="${esc(al)}" title="Supprimer">✕</button>
          </div>`).join('')
        : '<p class="sm-thes-empty">Aucun synonyme personnalisé encore.</p>';
      _bindThesDelBtns(entries);
    }
  });
  // Enter dans le champ alias → même effet
  body.querySelector('#smThesAliasInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') body.querySelector('#smThesAddBtn')?.click();
  });
  _bindThesDelBtns(body);

  // Accordion toggles (persist state via _smExpandedSections)
  body.querySelectorAll('.sm-accordion-header').forEach(h => {
    h.addEventListener('click', e => {
      if (e.target.classList.contains('sm-section-label-input')) return;
      const key = h.closest('.sm-accordion').dataset.smKey;
      const b = h.nextElementSibling;
      const t = h.querySelector('.sm-toggle');
      const open = b.style.display !== 'none';
      b.style.display = open ? 'none' : '';
      t.textContent = open ? '›' : '▾';
      if (open) _smExpandedSections.delete(key); else _smExpandedSections.add(key);
    });
  });

  // Section label rename bindings
  body.querySelectorAll('.sm-section-label-input').forEach(inp => {
    inp.addEventListener('input', () => {
      const smKey = inp.dataset.smLabelKey;
      const labelKey = SM_LABEL_KEY[smKey] || smKey;
      if (!draft.attributeLabels) draft.attributeLabels = {};
      draft.attributeLabels[labelKey] = inp.value;
    });
  });

  // Trios tab label bindings
  body.querySelectorAll('.sm-trios-input').forEach(inp => {
    inp.addEventListener('input', () => {
      if (!draft.triosTabLabels) draft.triosTabLabels = {};
      draft.triosTabLabels[inp.dataset.triosKey] = inp.value;
    });
  });
  // Masquer un onglet Triptyque
  body.querySelectorAll('.sm-trios-hide').forEach(cb => {
    cb.addEventListener('change', () => {
      if (!draft.triosTabHidden) draft.triosTabHidden = {};
      draft.triosTabHidden[cb.dataset.triosHide] = cb.checked;
    });
  });

  // ── Drag & Drop pour listes simples (sm-list rows) ──
  let _smDragSrc = null, _smDragKey = null, _smDragI = null;
  body.querySelectorAll('.sm-list .sm-row[draggable]').forEach(row => {
    row.addEventListener('dragstart', e => {
      _smDragKey = row.dataset.key; _smDragI = +row.dataset.i; _smDragSrc = row;
      e.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(() => row.classList.add('sm-dragging'));
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('sm-dragging');
      body.querySelectorAll('.sm-row').forEach(r => r.classList.remove('sm-drop-target'));
    });
    row.addEventListener('dragover', e => {
      e.preventDefault();
      body.querySelectorAll('.sm-list .sm-row').forEach(r => r.classList.remove('sm-drop-target'));
      if (row !== _smDragSrc && row.dataset.key === _smDragKey) row.classList.add('sm-drop-target');
    });
    row.addEventListener('drop', e => {
      e.preventDefault();
      row.classList.remove('sm-drop-target');
      const targetI = +row.dataset.i;
      if (_smDragI === null || _smDragI === targetI || row.dataset.key !== _smDragKey) return;
      const arr = smGetArray(draft, _smDragKey);
      if (!arr) return;
      const [moved] = arr.splice(_smDragI, 1);
      arr.splice(targetI, 0, moved);
      renderSettingsModal();
    });
  });

  // ── Drag & Drop pour typos de verbes ──
  let _smTDragCI = null, _smTDragSI = null, _smTDragSrc = null;
  body.querySelectorAll('.sm-typo-row[draggable]').forEach(row => {
    row.addEventListener('dragstart', e => {
      _smTDragCI = +row.dataset.ci; _smTDragSI = +row.dataset.si; _smTDragSrc = row;
      e.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(() => row.classList.add('sm-dragging'));
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('sm-dragging');
      body.querySelectorAll('.sm-typo-row').forEach(r => r.classList.remove('sm-drop-target'));
    });
    row.addEventListener('dragover', e => {
      e.preventDefault();
      if (row !== _smTDragSrc && +row.dataset.ci === _smTDragCI) {
        body.querySelectorAll('.sm-typo-row').forEach(r => r.classList.remove('sm-drop-target'));
        row.classList.add('sm-drop-target');
      }
    });
    row.addEventListener('drop', e => {
      e.preventDefault();
      row.classList.remove('sm-drop-target');
      const tSI = +row.dataset.si;
      if (_smTDragSI === null || _smTDragSI === tSI || +row.dataset.ci !== _smTDragCI) return;
      const typos = getTypologies(draft.verbes[_smTDragCI]);
      const [moved] = typos.splice(_smTDragSI, 1);
      typos.splice(tSI, 0, moved);
      draft.verbes[_smTDragCI].typologies = typos;
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-item-input:not(.sm-verbe-name):not(.sm-typo-input)').forEach(inp => {
    inp.addEventListener('input', () => {
      const arr = smGetArray(draft, inp.dataset.key);
      if (arr) arr[+inp.dataset.i] = inp.value;
    });
  });
  body.querySelectorAll('.sm-btn-delete:not(.sm-verbe-del):not(.sm-typo-del)').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key, i = +btn.dataset.i;
      const arr = smGetArray(draft, key);
      if (!arr) return;
      if (key === 'colors') {
        const removed = arr[i]; arr.splice(i, 1);
        if (draft.customColorHexes) delete draft.customColorHexes[removed];
      } else { arr.splice(i, 1); }
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-add-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      const inp = body.querySelector(`.sm-new-input[data-key="${key}"]`);
      if (!inp || !inp.value.trim()) return;
      const val = inp.value.trim();
      const arr = smGetArray(draft, key);
      if (!arr) return;
      if (key === 'colors') {
        if (!arr.includes(val)) {
          arr.push(val);
          const hexInp = body.querySelector('#sm-new-color-hex');
          if (hexInp) { if (!draft.customColorHexes) draft.customColorHexes = {}; draft.customColorHexes[val] = hexInp.value; }
        }
      } else if (!arr.includes(val)) { arr.push(val); }
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-new-input').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); body.querySelector(`.sm-add-btn[data-key="${inp.dataset.key}"]`)?.click(); }
    });
  });
  body.querySelectorAll('.sm-color-swatch').forEach(picker => {
    picker.addEventListener('input', () => {
      const name = picker.dataset.colorName;
      if (!draft.customColorHexes) draft.customColorHexes = {};
      draft.customColorHexes[name] = picker.value;
      COLOR_MAP[name] = picker.value;
    });
  });

  // ── Verbes ──
  body.querySelectorAll('.sm-verbe-up').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = +btn.dataset.i; if (i === 0) return;
      [draft.verbes[i-1], draft.verbes[i]] = [draft.verbes[i], draft.verbes[i-1]];
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-verbe-down').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = +btn.dataset.i; if (i >= draft.verbes.length-1) return;
      [draft.verbes[i], draft.verbes[i+1]] = [draft.verbes[i+1], draft.verbes[i]];
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-verbe-name').forEach(inp => {
    inp.addEventListener('input', () => { draft.verbes[+inp.dataset.i].name = inp.value; });
  });
  body.querySelectorAll('.sm-verbe-bg').forEach(picker => {
    picker.addEventListener('input', () => {
      const v = draft.verbes[+picker.dataset.i];
      v.bgColor = picker.value; v.color = picker.value;
    });
  });
  body.querySelectorAll('.sm-verbe-fg').forEach(picker => {
    picker.addEventListener('input', () => { draft.verbes[+picker.dataset.i].textColor = picker.value; });
  });
  body.querySelectorAll('.sm-verbe-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = +btn.dataset.i;
      draft.verbes.splice(i, 1);
      const newSet = new Set([..._smExpandedVerbes].filter(x => x !== i).map(x => x > i ? x-1 : x));
      _smExpandedVerbes.clear(); newSet.forEach(x => _smExpandedVerbes.add(x));
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-typo-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = +btn.dataset.i;
      if (_smExpandedVerbes.has(i)) _smExpandedVerbes.delete(i); else _smExpandedVerbes.add(i);
      renderSettingsModal();
    });
  });
  body.querySelector('#sm-add-verbe-btn')?.addEventListener('click', () => {
    const nameInp = body.querySelector('#sm-new-verbe-name');
    if (!nameInp?.value.trim()) return;
    draft.verbes.push({
      name: nameInp.value.trim(),
      bgColor: body.querySelector('#sm-new-verbe-bg')?.value || NOIR,
      color:   body.querySelector('#sm-new-verbe-bg')?.value || NOIR,
      textColor: body.querySelector('#sm-new-verbe-fg')?.value || '#F5F5F0',
      typologies: []
    });
    renderSettingsModal();
  });
  // ── Bouton "Appliquer palette Matières Brutes" ──
  body.querySelector('#sm-apply-matieres-brutes')?.addEventListener('click', async () => {
    if (!await _ask('Poser « Matières Brutes » sur les 7 premiers verbes\u00a0? Les couleurs actuelles seront écrasées (encore modifiables avant d\'enregistrer).', { ok: 'Oui, poser', cancel: 'Non' })) return;
    const verbes = draft.verbes || [];
    const n = Math.min(verbes.length, PALETTE_MATIERES_BRUTES.length);
    for (let i = 0; i < n; i++) {
      verbes[i].bgColor   = PALETTE_MATIERES_BRUTES[i].light;
      verbes[i].textColor = PALETTE_MATIERES_BRUTES[i].dark;
      verbes[i].color     = PALETTE_MATIERES_BRUTES[i].light;
    }
    renderSettingsModal();
  });

  // ── Typologies ──
  body.querySelectorAll('.sm-typo-input').forEach(inp => {
    inp.addEventListener('input', () => {
      const ci = +inp.dataset.ci, si = +inp.dataset.si;
      const typos = draft.verbes[ci].typologies || draft.verbes[ci].subcategories;
      typos[si] = inp.value;
    });
  });
  body.querySelectorAll('.sm-typo-del').forEach(btn => {
    btn.addEventListener('click', () => {
      const ci = +btn.dataset.ci, si = +btn.dataset.si;
      const typos = draft.verbes[ci].typologies || draft.verbes[ci].subcategories;
      typos.splice(si, 1);
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-typo-add-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const ci = +btn.dataset.ci;
      const inp = body.querySelector(`.sm-new-typo[data-ci="${ci}"]`);
      if (!inp?.value.trim()) return;
      if (!draft.verbes[ci].typologies) draft.verbes[ci].typologies = draft.verbes[ci].subcategories || [];
      draft.verbes[ci].typologies.push(inp.value.trim());
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-new-typo').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); body.querySelector(`.sm-typo-add-btn[data-ci="${inp.dataset.ci}"]`)?.click(); }
    });
  });

  // ── Grouped list bindings (matieres + motifs) ──
  function getGroupedArr(key) {
    if (!draft.attributeOptions) draft.attributeOptions = {};
    if (!draft.attributeOptions[key]) draft.attributeOptions[key] = JSON.parse(JSON.stringify(key === 'motifs' ? MOTIFS_GROUPS_DEFAULT : MATIERES_GROUPS_DEFAULT));
    return draft.attributeOptions[key];
  }

  // Rename famille
  body.querySelectorAll('.sm-group-name-input').forEach(inp => {
    inp.addEventListener('input', () => {
      const arr = getGroupedArr(inp.dataset.key);
      const gi = +inp.dataset.gi;
      if (arr[gi]) arr[gi].famille = inp.value;
    });
  });

  // Delete tag
  body.querySelectorAll('.sm-tag-del-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const arr = getGroupedArr(btn.dataset.key);
      const gi = +btn.dataset.gi, ti = +btn.dataset.ti;
      if (arr[gi]) { arr[gi].tags.splice(ti, 1); renderSettingsModal(); }
    });
  });

  // Add tag (Enter or blur)
  body.querySelectorAll('.sm-group-tag-input').forEach(inp => {
    const doAdd = () => {
      const val = inp.value.trim(); if (!val) return;
      const arr = getGroupedArr(inp.dataset.key);
      const gi = +inp.dataset.gi;
      if (arr[gi] && !arr[gi].tags.includes(val)) { arr[gi].tags.push(val); renderSettingsModal(); }
      else inp.value = '';
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
    inp.addEventListener('blur', doAdd);
  });

  // Delete famille
  body.querySelectorAll('.sm-group-del-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const arr = getGroupedArr(btn.dataset.key);
      arr.splice(+btn.dataset.gi, 1);
      renderSettingsModal();
    });
  });

  // Add famille
  body.querySelectorAll('.sm-add-group-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      const inp = body.querySelector(`.sm-new-group-input[data-key="${key}"]`);
      const val = inp?.value.trim(); if (!val) return;
      const arr = getGroupedArr(key);
      arr.push({ famille: val, tags: [] });
      renderSettingsModal();
    });
  });
  body.querySelectorAll('.sm-new-group-input').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); body.querySelector(`.sm-add-group-btn[data-key="${inp.dataset.key}"]`)?.click(); }
    });
  });
}

// ── Settings (onglet dans le modal d'édition) ──────────────────────────────────
function openSettings() {
  // Ouvrir le modal d'édition si pas déjà ouvert
  const modal = document.getElementById('editModal');
  if (modal.style.display === 'none' || !modal.style.display) {
    // Pas de fiche en cours — ouvrir modal vide sans créer d'objet
    document.getElementById('modalTitle').textContent = 'Paramètres';
    document.getElementById('deleteBtn').style.display = 'none';
    modal.style.display = 'flex';
  }
  state.settingsDraft = JSON.parse(JSON.stringify(state.settings));
  renderSettingsPanel();
  const titleEl = document.getElementById('settingsSiteTitle');
  if (titleEl) titleEl.value = state.settings.siteTitle || 'chacharlatan';
  switchModalTab('settings');
}
function closeSettings() {
  // Retour à l'onglet public
  switchModalTab('public');
}

// Track which categories have their subcategory panel open
const _settingsExpandedCats = new Set();

function renderSettingsPanel() {
  const draft = state.settingsDraft;
  // Normaliser : utilise 'verbes', fallback sur 'categories' pour rétrocompat
  if (!draft.verbes) draft.verbes = draft.categories || [];
  const verbes = draft.verbes;

  // ── Verbes & Typologies ──
  const catsEl = document.getElementById('settingsCats');
  catsEl.innerHTML = verbes.map((v, i) => {
    const expanded = _settingsExpandedCats.has(i);
    const typos = getTypologies(v);
    const subPanel = expanded ? `
      <div class="settings-subcat-panel">
        ${typos.map((t, si) => `
          <div class="settings-subcat-row">
            <div class="settings-order-btns">
              <button class="settings-order-btn settings-sub-up" data-ci="${i}" data-si="${si}" ${si===0?'disabled':''}>↑</button>
              <button class="settings-order-btn settings-sub-down" data-ci="${i}" data-si="${si}" ${si===typos.length-1?'disabled':''}>↓</button>
            </div>
            <input type="text" class="settings-subcat-name" value="${esc(t)}" data-ci="${i}" data-si="${si}">
            <button class="settings-remove-btn settings-subcat-remove" data-ci="${i}" data-si="${si}">✕</button>
          </div>`).join('')}
        <div class="settings-add-row settings-subcat-add">
          <input type="text" class="settings-subcat-new" placeholder="Nouvelle typologie…" data-ci="${i}">
          <button class="btn btn-ghost btn-xs settings-subcat-add-btn" data-ci="${i}">+ Ajouter</button>
        </div>
      </div>` : '';
    return `
    <div class="settings-cat-block" data-i="${i}">
      <div class="settings-cat-row">
        <div class="settings-order-btns">
          <button class="settings-order-btn settings-cat-up" data-i="${i}" ${i===0?'disabled':''}>↑</button>
          <button class="settings-order-btn settings-cat-down" data-i="${i}" ${i===verbes.length-1?'disabled':''}>↓</button>
        </div>
        <input type="text" class="settings-cat-name" value="${esc(v.name)}" data-i="${i}">
        <input type="color" class="settings-cat-color" value="${v.color||'#888888'}" data-i="${i}">
        <button class="settings-subcat-toggle btn btn-ghost btn-xs" data-i="${i}">
          ${typos.length} typo.${expanded ? ' ▾' : ' ›'}
        </button>
        <button class="settings-remove-btn" data-i="${i}" data-type="cat">✕</button>
      </div>
      ${subPanel}
    </div>`;
  }).join('');

  // ↑↓ verbes
  catsEl.querySelectorAll('.settings-cat-up').forEach(btn => btn.addEventListener('click', () => {
    const i = +btn.dataset.i; if (i === 0) return;
    [verbes[i-1], verbes[i]] = [verbes[i], verbes[i-1]];
    renderSettingsPanel();
  }));
  catsEl.querySelectorAll('.settings-cat-down').forEach(btn => btn.addEventListener('click', () => {
    const i = +btn.dataset.i; if (i >= verbes.length-1) return;
    [verbes[i], verbes[i+1]] = [verbes[i+1], verbes[i]];
    renderSettingsPanel();
  }));

  // Nom / couleur / suppression verbe
  catsEl.querySelectorAll('.settings-cat-name').forEach(el => el.addEventListener('input', () => { verbes[el.dataset.i].name = el.value; }));
  catsEl.querySelectorAll('.settings-cat-color').forEach(el => el.addEventListener('input', () => { verbes[el.dataset.i].color = el.value; }));
  catsEl.querySelectorAll('.settings-remove-btn[data-type="cat"]').forEach(btn => btn.addEventListener('click', () => {
    verbes.splice(+btn.dataset.i, 1);
    _settingsExpandedCats.delete(+btn.dataset.i);
    renderSettingsPanel();
  }));

  // Toggle typologies
  catsEl.querySelectorAll('.settings-subcat-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = +btn.dataset.i;
      if (_settingsExpandedCats.has(i)) _settingsExpandedCats.delete(i);
      else _settingsExpandedCats.add(i);
      renderSettingsPanel();
    });
  });

  // ↑↓ typologies
  catsEl.querySelectorAll('.settings-sub-up').forEach(btn => btn.addEventListener('click', () => {
    const ci = +btn.dataset.ci, si = +btn.dataset.si; if (si === 0) return;
    const typos = verbes[ci].typologies || verbes[ci].subcategories;
    [typos[si-1], typos[si]] = [typos[si], typos[si-1]];
    renderSettingsPanel();
  }));
  catsEl.querySelectorAll('.settings-sub-down').forEach(btn => btn.addEventListener('click', () => {
    const ci = +btn.dataset.ci, si = +btn.dataset.si;
    const typos = verbes[ci].typologies || verbes[ci].subcategories; if (si >= typos.length-1) return;
    [typos[si], typos[si+1]] = [typos[si+1], typos[si]];
    renderSettingsPanel();
  }));

  // Modifier nom typologie
  catsEl.querySelectorAll('.settings-subcat-name').forEach(el => {
    el.addEventListener('input', () => {
      const typos = verbes[el.dataset.ci].typologies || verbes[el.dataset.ci].subcategories;
      typos[el.dataset.si] = el.value;
    });
  });

  // Supprimer typologie
  catsEl.querySelectorAll('.settings-subcat-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const typos = verbes[btn.dataset.ci].typologies || verbes[btn.dataset.ci].subcategories;
      typos.splice(+btn.dataset.si, 1);
      renderSettingsPanel();
    });
  });

  // Ajouter typologie
  const addTypoHandler = (inp) => {
    const ci = +inp.dataset.ci;
    const val = inp.value.trim(); if (!val) return;
    if (!verbes[ci].typologies) verbes[ci].typologies = verbes[ci].subcategories || [];
    verbes[ci].typologies.push(val);
    inp.value = '';
    renderSettingsPanel();
  };
  catsEl.querySelectorAll('.settings-subcat-add-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const inp = catsEl.querySelector(`.settings-subcat-new[data-ci="${btn.dataset.ci}"]`);
      if (inp) addTypoHandler(inp);
    });
  });
  catsEl.querySelectorAll('.settings-subcat-new').forEach(inp => {
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTypoHandler(inp); } });
  });

  // Locations
  renderSettingsList('settingsLocations', draft.locations||[], 'location');
  // Colors
  renderSettingsChips('settingsColors', draft.colors||[], 'color');
  // Motifs
  renderSettingsChips('settingsMotifs', draft.motifs||[], 'motif');
  // Univers
  renderSettingsChips('settingsUnivers', draft.univers||[], 'univers');
  // Attribute sections order
  renderAttrOrderSection();

  // Drag & drop pour les blocs de sections
  initSettingsSectionsDnD();
}

function renderAttrOrderSection() {
  const el = document.getElementById('settingsAttrOrder');
  if (!el) return;
  const draft = state.settingsDraft;
  if (!draft.attributeSectionsOrder || !draft.attributeSectionsOrder.length) {
    draft.attributeSectionsOrder = ['origine', ['etat_traces','taille'], 'usage', {'group':'Matière & Apparence'}, 'matieres', ['couleurs','motifs']];
  }
  if (!draft.attributeLabels) draft.attributeLabels = {};
  const order = draft.attributeSectionsOrder;

  // Helper: label courant d'une clé (override draft > défaut ATTRIBUTES_DEF)
  function getLabel(key) {
    return (draft.attributeLabels[key] !== undefined && draft.attributeLabels[key] !== '')
      ? draft.attributeLabels[key]
      : (ATTRIBUTES_DEF[key]?.label || key);
  }

  el.innerHTML = order.map((entry, i) => {
    // En-tête de groupe — éditables
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && entry.group) {
      return `<div class="settings-attr-group" data-i="${i}" data-group="true">
        <span class="settings-attr-group-icon">▬</span>
        <input type="text" class="settings-attr-group-input" value="${esc(entry.group)}" data-i="${i}" placeholder="Titre du groupe…">
      </div>`;
    }
    // Paire côte à côte
    if (Array.isArray(entry)) {
      return `<div class="settings-attr-row settings-attr-row-pair" data-i="${i}" draggable="true">
        <span class="settings-drag-handle" title="Déplacer">⠿</span>
        <div class="settings-attr-pair-labels">
          <input type="text" class="settings-attr-label-input" value="${esc(getLabel(entry[0]))}" data-key="${entry[0]}" placeholder="${entry[0]}">
          <span class="settings-attr-pair-sep">+</span>
          <input type="text" class="settings-attr-label-input" value="${esc(getLabel(entry[1]))}" data-key="${entry[1]}" placeholder="${entry[1]}">
        </div>
        <span class="settings-attr-badge">côte à côte</span>
      </div>`;
    }
    // Section simple
    return `<div class="settings-attr-row" data-i="${i}" draggable="true">
      <span class="settings-drag-handle" title="Déplacer">⠿</span>
      <input type="text" class="settings-attr-label-input" value="${esc(getLabel(entry))}" data-key="${entry}" placeholder="${entry}">
    </div>`;
  }).join('');

  // Bind: modification du titre d'un groupe
  el.querySelectorAll('.settings-attr-group-input').forEach(inp => {
    inp.addEventListener('input', () => {
      const i = +inp.dataset.i;
      if (order[i] && typeof order[i] === 'object' && !Array.isArray(order[i])) {
        order[i].group = inp.value;
      }
    });
  });

  // Bind: modification du label d'une section attribut
  el.querySelectorAll('.settings-attr-label-input').forEach(inp => {
    inp.addEventListener('input', () => {
      draft.attributeLabels[inp.dataset.key] = inp.value;
    });
  });

  // Drag & drop pour réordonner (exclut les groupe-markers)
  // — le drag ne démarre que depuis le handle, jamais depuis un input
  let attrDragSrc = null;
  let attrDragFromHandle = false;
  el.querySelectorAll('.settings-attr-row').forEach(row => {
    const handle = row.querySelector('.settings-drag-handle');
    if (handle) handle.addEventListener('mousedown', () => { attrDragFromHandle = true; });
    row.addEventListener('dragstart', e => {
      if (!attrDragFromHandle) { e.preventDefault(); return; }
      attrDragSrc = +row.dataset.i;
      e.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(() => row.classList.add('dragging'));
    });
    row.addEventListener('dragend', () => {
      attrDragFromHandle = false;
      row.classList.remove('dragging');
      el.querySelectorAll('.settings-attr-row').forEach(r => r.classList.remove('drop-target'));
    });
    row.addEventListener('dragover', e => {
      e.preventDefault();
      el.querySelectorAll('.settings-attr-row').forEach(r => r.classList.remove('drop-target'));
      if (+row.dataset.i !== attrDragSrc) row.classList.add('drop-target');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-target'));
    row.addEventListener('drop', e => {
      e.preventDefault();
      row.classList.remove('drop-target');
      const targetI = +row.dataset.i;
      if (attrDragSrc === null || attrDragSrc === targetI) return;
      const [moved] = draft.attributeSectionsOrder.splice(attrDragSrc, 1);
      draft.attributeSectionsOrder.splice(targetI, 0, moved);
      attrDragSrc = null;
      renderAttrOrderSection();
    });
  });
}

function initSettingsSectionsDnD() {
  const container = document.getElementById('settingsSections'); if (!container) return;
  const sections = ()=>[...container.querySelectorAll('.settings-section-draggable')];
  let secDragSrc = null;
  let dragFromHandle = false;

  sections().forEach(sec=>{
    const handle = sec.querySelector('.settings-sec-handle');
    const header = sec.querySelector('.settings-sec-header');
    const body   = sec.querySelector('.settings-sec-body');
    const toggle = sec.querySelector('.attr-toggle');

    // Toggle accordion on header click (but not on handle)
    if (header) {
      header.addEventListener('click', e => {
        if (e.target.closest('.settings-sec-handle')) return;
        if (!body || !toggle) return;
        const open = body.style.display !== 'none';
        body.style.display = open ? 'none' : '';
        toggle.textContent = open ? '›' : '▾';
      });
    }

    // Drag only from handle
    if (handle) handle.addEventListener('mousedown', ()=>{ dragFromHandle = true; });
    sec.setAttribute('draggable','true');

    sec.addEventListener('dragstart', e=>{
      if (!dragFromHandle) { e.preventDefault(); return; }
      secDragSrc = sec;
      e.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(()=>sec.classList.add('sec-dragging'));
    });
    sec.addEventListener('dragend', ()=>{
      dragFromHandle = false;
      sec.classList.remove('sec-dragging');
      sections().forEach(s=>s.classList.remove('sec-drop-target'));
      secDragSrc = null;
    });
    sec.addEventListener('dragover', e=>{
      e.preventDefault();
      if (sec === secDragSrc) return;
      sections().forEach(s=>s.classList.remove('sec-drop-target'));
      sec.classList.add('sec-drop-target');
    });
    sec.addEventListener('dragleave', e=>{
      if (!sec.contains(e.relatedTarget)) sec.classList.remove('sec-drop-target');
    });
    sec.addEventListener('drop', e=>{
      e.preventDefault();
      sec.classList.remove('sec-drop-target');
      if (!secDragSrc || secDragSrc === sec) return;
      const srcRect = secDragSrc.getBoundingClientRect();
      const tgtRect = sec.getBoundingClientRect();
      if (tgtRect.top > srcRect.top) container.insertBefore(secDragSrc, sec.nextSibling);
      else container.insertBefore(secDragSrc, sec);
    });
  });
}

function renderSettingsList(elId, arr, type) {
  const el=document.getElementById(elId);
  el.innerHTML=arr.map((item,i)=>`
    <div class="settings-list-row">
      <input type="text" value="${esc(item)}" data-i="${i}" data-type="${type}">
      <button class="settings-remove-btn" data-i="${i}" data-type="${type}">✕</button>
    </div>`).join('');
  el.querySelectorAll('input').forEach(inp=>inp.addEventListener('input',()=>{
    const d=state.settingsDraft;
    if(type==='location') d.locations[inp.dataset.i]=inp.value;
  }));
  el.querySelectorAll('.settings-remove-btn').forEach(btn=>btn.addEventListener('click',()=>{
    const d=state.settingsDraft;
    if(type==='location') d.locations.splice(+btn.dataset.i,1);
    renderSettingsPanel();
  }));
}

function getColorHex(name) {
  // First check static COLOR_MAP, then custom map in settings
  if (COLOR_MAP[name]) return COLOR_MAP[name];
  const custom = state.settingsDraft?.customColorHexes || state.settings?.customColorHexes || {};
  return custom[name] || null;
}

function renderSettingsChips(elId, arr, type) {
  const el = document.getElementById(elId);
  el.innerHTML = arr.map((item, i) => {
    if (type === 'color') {
      const hex = getColorHex(item);
      const isDark = hex ? DARK_COLORS.has(item) || _isHexDark(hex) : false;
      const textColor = isDark ? '#fff' : NOIR;
      const bgStyle = hex ? `background:${hex};color:${textColor};border-color:${hex === 'rgba(200,200,200,0.15)' ? 'var(--border)' : hex}` : '';
      return `<span class="settings-chip settings-chip-color" style="${bgStyle}" data-i="${i}">
        ${esc(item)}<button data-i="${i}" data-type="${type}" style="color:${isDark?'rgba(255,255,255,.6)':'var(--text-3)'}">✕</button>
      </span>`;
    }
    return `<span class="settings-chip">${esc(item)}<button data-i="${i}" data-type="${type}">✕</button></span>`;
  }).join('');
  el.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
    const d = state.settingsDraft;
    const idx = +btn.dataset.i;
    if (type === 'color') {
      const removed = d.colors[idx];
      d.colors.splice(idx, 1);
      if (d.customColorHexes) delete d.customColorHexes[removed];
    }
    if (type === 'motif')   d.motifs.splice(idx, 1);
    if (type === 'univers') d.univers.splice(idx, 1);
    renderSettingsPanel();
  }));
}

function _isHexDark(hex) {
  // Returns true if hex color is perceived as dark
  if (!hex || hex.startsWith('rgba')) return false;
  const h = hex.replace('#','');
  if (h.length < 6) return false;
  const r = parseInt(h.slice(0,2),16);
  const g = parseInt(h.slice(2,4),16);
  const b = parseInt(h.slice(4,6),16);
  return (r*299 + g*587 + b*114) / 1000 < 128;
}

async function saveSettings() {
  const d = state.settingsDraft;
  const titleEl = document.getElementById('settingsSiteTitle');
  d.siteTitle = titleEl ? (titleEl.value.trim() || 'chacharlatan') : 'chacharlatan';
  state.settings = await api.put('/api/settings', d);
  ATTRIBUTES_DEF.couleurs.options = state.settings.colors || [];
  ATTRIBUTES_DEF.motifs.options = state.settings.motifs || [];
  // Ré-appliquer les labels personnalisés
  syncAttrLabels();
  // Merge custom color hexes into COLOR_MAP
  const custom = state.settings.customColorHexes || {};
  Object.entries(custom).forEach(([name, hex]) => { COLOR_MAP[name] = hex; });
  document.getElementById('siteTitle').textContent = state.settings.siteTitle || 'chacharlatan';
  buildCategoryFilterBar();
  // Refresh form fields now that settings changed
  populateCategoryDropdown();
  populateLocationDropdown();
  renderAllAttributes();
  renderUniversChips();
  // Retour à la fiche
  switchModalTab('public');
  render();
}

// ── Search ─────────────────────────────────────────────────────────────────────
function kwFrequency() {
  const freq={};
  state.collections.forEach(c=>{ (c.keywords||[]).forEach(k=>{ freq[k]=(freq[k]||0)+1; }); });
  return freq;
}
function renderSearchDropdown() {
  const input = document.getElementById('searchInput');
  const list  = document.getElementById('searchKwList');
  const q = input.value.toLowerCase().trim();

  // Build suggestion groups — ordre : Typologies > Intentions > Matières > Mots-clés
  const groups = [];

  // ── 1. Typologies (priorité absolue) — alphabétique ──
  const allTypos = getAllTypologies()
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const typoHits = q
    ? allTypos.filter(t => t.name.toLowerCase().includes(q))
    : allTypos;
  if (typoHits.length) groups.push({
    label: 'Typologies',
    // Limite étendue pour afficher un éventail large dès l'ouverture
    items: typoHits.slice(0, 14).map(t => {
      const verbe = getVerbes().find(v => v.name === t.verbeName);
      const dotColor = _verbeActiveColor(verbe);
      return {
        text: t.name, badge: t.verbeName,
        color: t.color, darkColor: dotColor,
        action: () => {
          state.typoFilter = t.name;
          state.categoryFilter = '';
          state.attrFilters.subcat = [];
          input.value = '';
          buildTypologyFilterBar();
          buildCategoryFilterBar();
          buildIndexTrigger();
          document.getElementById('searchDropdown').classList.remove('open');
          render();
        }
      };
    })
  });

  // ── 2. Intentions / Verbes — seulement si requête active ──
  if (q) {
    const cats = getCategories().map(c => c.name).filter(n => n.toLowerCase().includes(q));
    if (cats.length) groups.push({
      label: 'Intentions',
      items: cats.slice(0, 4).map(n => ({
        text: n, badge: null, color: getCategoryColor(n),
        action: () => { state.categoryFilter=n; state.attrFilters.subcat=[]; input.value=''; buildCategoryFilterBar(); buildSubcategoryBar(); buildAttrFilterBar(); pushBreadcrumb(n, ()=>{ state.categoryFilter=n; buildCategoryFilterBar(); render(); }); document.getElementById('searchDropdown').classList.remove('open'); render(); }
      }))
    });
  }

  // ── 3. Attributs (Matières, Origine, État…) — seulement si requête active ──
  if (q) {
    const attrGroups = [
      { key:'matieres',    label:'Matière', options: ATTRIBUTES_DEF.matieres.options },
      { key:'origine',     label:'Identité', options: ATTRIBUTES_DEF.origine.options },
      { key:'etat_traces', label:'État',    options: ATTRIBUTES_DEF.etat_traces.options },
      { key:'couleurs',    label:'Couleur', options: state.settings.colors||[] },
    ];
    attrGroups.forEach(({key,label,options})=>{
      const hits = options.filter(o => o.toLowerCase().includes(q));
      if (!hits.length) return;
      groups.push({
        label,
        items: hits.slice(0,4).map(val=>({
          text: val, badge: null, color: null,
          action: ()=>{ if(!state.attrFilters[key].includes(val)) state.attrFilters[key].push(val); input.value=''; buildAttrFilterBar(); document.getElementById('searchDropdown').classList.remove('open'); render(); }
        }))
      });
    });
  }

  // ── 4. Mots-clés — seulement si requête active ──
  if (q) {
    const freq = kwFrequency();
    let keywords = Object.entries(freq).sort((a,b)=>b[1]-a[1]).map(([k])=>k)
      .filter(k => k.toLowerCase().includes(q));
    if (keywords.length) groups.push({
      label: 'Mots-clés',
      items: keywords.slice(0,6).map(k=>({
        text: k, badge: String(freq[k]), color: null,
        action: ()=>{ if(state.activeKeywordFilters.has(k)) state.activeKeywordFilters.delete(k); else state.activeKeywordFilters.add(k); renderSearchActiveTags(); renderSearchDropdown(); render(); },
        isKw: true, active: state.activeKeywordFilters.has(k)
      }))
    });
  }

  if (!groups.length) {
    list.innerHTML = q ? '<div class="search-kw-empty">Aucun résultat</div>' : '<div class="search-kw-empty">Tapez pour chercher…</div>';
    return;
  }

  // Aplatir les groupes — même rendu que le dropdown inline (idx-dd-item)
  const flatItems = groups.flatMap(g => g.items.map(item => ({ ...item, groupLabel: g.label })));

  list.innerHTML = flatItems.map((item, i) => {
    // Point de typologie : couleur sombre du duotone (hover sombre et saturé)
    const dot = item.darkColor
      ? `<span class="idx-dd-dot" style="background:${item.darkColor}"></span>`
      : '';
    const darkAttr = item.darkColor ? ` style="--dd-dark:${item.darkColor}"` : '';
    return `<button class="idx-dd-item${item.active ? ' active' : ''}" data-idx="${i}"${darkAttr}>
      <span class="idx-dd-name">${dot}${esc(item.text)}</span>
      <em class="idx-dd-verbe">${esc(item.badge || item.groupLabel)}</em>
    </button>`;
  }).join('');

  list.querySelectorAll('.idx-dd-item').forEach((el, i) => {
    el.addEventListener('mousedown', e => {
      e.preventDefault();
      flatItems[i].action();
      document.getElementById('searchDropdown').classList.remove('open');
    });
  });
}
// ── Cmd+K / Ctrl+K — ouvre la barre de recherche principale ────────────────
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault();
    const input = document.getElementById('searchInput');
    if (!input) return;
    // Si on est dans une autre vue, revenir à l'inventaire
    if (state.view !== 'grid') setView('grid');
    // Focus + sélectionner le texte existant
    setTimeout(() => { input.focus(); input.select(); }, 50);
  }
});

function renderSearchActiveTags() {
  const container=document.getElementById('searchActiveTags');
  if (!container) return; // V10 — barre supprimée du header
  container.innerHTML=[...state.activeKeywordFilters].map(kw=>`<span class="search-filter-tag">${esc(kw)}<button data-kw="${esc(kw)}">✕</button></span>`).join('');
  container.querySelectorAll('button').forEach(btn=>btn.addEventListener('click',e=>{ e.stopPropagation(); state.activeKeywordFilters.delete(btn.dataset.kw); renderSearchActiveTags(); renderSearchDropdown(); render(); }));
  const si=document.getElementById('searchInput');
  if (si) si.placeholder=state.activeKeywordFilters.size?'':'Rechercher';
}
function setupSearch() {
  const wrap=document.getElementById('searchWrap');
  const bar=document.getElementById('searchBar');
  const input=document.getElementById('searchInput');
  const dropdown=document.getElementById('searchDropdown');
  const toggleBtn=document.getElementById('searchToggleBtn');
  const closeBtn=document.getElementById('searchCloseBtn');
  // V10 — la barre de recherche du header a été supprimée ; la pluie a la sienne.
  if (!wrap || !bar || !dropdown) return;
  const open=()=>{ renderSearchDropdown(); dropdown.classList.add('open'); };
  const close=()=>dropdown.classList.remove('open');
  // ── Toggle barre entière : révélée/masquée au clic sur "Rechercher" ──
  const revealSearch = () => {
    wrap.setAttribute('data-collapsed', '0');
    setTimeout(() => input.focus(), 100);
  };
  const hideSearch = () => {
    wrap.setAttribute('data-collapsed', '1');
    close();
    input.value = '';
  };
  toggleBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isCollapsed = wrap.getAttribute('data-collapsed') === '1';
    if (isCollapsed) revealSearch(); else hideSearch();
  });
  closeBtn?.addEventListener('click', (e) => { e.stopPropagation(); hideSearch(); });
  // Échap ferme la barre
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && wrap.getAttribute('data-collapsed') === '0') hideSearch();
  });
  bar.addEventListener('click',()=>input.focus());
  input.addEventListener('focus',open);
  input.addEventListener('input',()=>{ renderSearchDropdown(); render(); });
  dropdown.addEventListener('mousedown',e=>e.preventDefault());
  document.addEventListener('click',e=>{ if(!wrap.contains(e.target)) close(); });
  // Lien "Parcourir l'index complet" → ouvre l'Index Overlay
  document.getElementById('searchIndexLink')?.addEventListener('click', () => {
    close();
    openIndexOverlay();
  });
}

// ── Body class « modal-open » : ajoutée dès qu'un .modal-overlay devient
// visible. Permet de neutraliser proprement l'inventaire derrière (poem-overlays
// qui transparaissent à travers le backdrop-filter du modal, hover-scaling des
// cartes, etc.).
function _setupModalOpenObserver() {
  const overlays = document.querySelectorAll('.modal-overlay');
  if (!overlays.length) return;
  const update = () => {
    const anyOpen = [...document.querySelectorAll('.modal-overlay')].some(o => {
      const cs = window.getComputedStyle(o);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    });
    document.body.classList.toggle('modal-open', anyOpen);
  };
  const mo = new MutationObserver(update);
  overlays.forEach(o => mo.observe(o, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] }));
  update(); // état initial
}

// ── Inventaire : 2 piliers Feroniapi (Intentions / Objets) ────────────────────
// Pillar Intentions ouvre #invDropdownIntention (verbes en Feroniapi).
// Pillar Objets ouvre #invDropdownObjet (Index typologies — search + groupes).
function _setupInvPillars() {
  const pillarIntention = document.getElementById('invPillarIntention');
  const pillarObjet     = document.getElementById('invPillarObjet');
  const ddIntention     = document.getElementById('invDropdownIntention');
  const ddObjet         = document.getElementById('invDropdownObjet');
  const idxSearch       = document.getElementById('idxSearchInput');

  if (!pillarIntention || !pillarObjet) return;

  function closeAll() {
    if (ddIntention) ddIntention.hidden = true;
    if (ddObjet)     ddObjet.hidden     = true;
    pillarIntention.setAttribute('aria-expanded', 'false');
    pillarObjet.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('inv-dropdown-open');
  }
  function open(pillar, dd) {
    closeAll();
    if (!dd) return;
    dd.hidden = false;
    pillar.setAttribute('aria-expanded', 'true');
    document.body.classList.add('inv-dropdown-open');
  }
  function toggle(pillar, dd) {
    const isOpen = dd && !dd.hidden;
    if (isOpen) closeAll();
    else open(pillar, dd);
  }

  pillarIntention.addEventListener('click', e => {
    e.stopPropagation();
    toggle(pillarIntention, ddIntention);
  });
  pillarObjet.addEventListener('click', e => {
    e.stopPropagation();
    toggle(pillarObjet, ddObjet);
    // À l'ouverture du déroulé Objets : (re)construire l'Index typologies +
    // donner le focus à l'input recherche.
    if (!ddObjet?.hidden) {
      if (idxSearch) {
        if (!idxSearch._idxBound) {
          idxSearch.addEventListener('input', _buildIndexGroups);
          idxSearch._idxBound = true;
        }
        setTimeout(() => idxSearch.focus(), 60);
      }
      if (typeof _buildIndexGroups === 'function') _buildIndexGroups();
    }
  });

  // Click hors dropdown / pilier → ferme
  document.addEventListener('click', e => {
    if (e.target.closest('.inv-dropdown') || e.target.closest('.inv-pillar')) return;
    closeAll();
  });

  // Escape → ferme
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeAll();
  });

  // Clic sur une pill d'intention → laisse le handler natif filtrer + ferme la dropdown
  ddIntention?.addEventListener('click', e => {
    if (e.target.closest('.sfb-pill[data-cat]')) {
      setTimeout(closeAll, 180);
    }
  });

  // Clic sur un item de l'Index → ferme aussi
  ddObjet?.addEventListener('click', e => {
    if (e.target.closest('.idx-dd-item, .idx-group-pill, .idx-typo-link')) {
      setTimeout(closeAll, 180);
    }
  });

  // ── Fermeture auto quand la souris quitte la zone ──────────────────────────
  // Souris précise uniquement (sur tactile, mouseleave ne doit pas fermer la
  // feuille). On tolère une traversée courte entre pilier et dropdown (300 ms)
  // pour que l'utilisateur puisse descendre dans le panneau sans le perdre.
  const hasFineHover = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
  if (hasFineHover) {
    let closeTimer = null;
    const scheduleClose = () => {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        // Ne ferme que si un dropdown est effectivement ouvert
        if (!ddIntention?.hidden || !ddObjet?.hidden) closeAll();
      }, 300);
    };
    const cancelClose = () => { clearTimeout(closeTimer); closeTimer = null; };
    // Enter annule tout timer en cours (sur pilier ou dropdown)
    [pillarIntention, pillarObjet, ddIntention, ddObjet].forEach(el => {
      el?.addEventListener('mouseenter', cancelClose);
      el?.addEventListener('mouseleave', scheduleClose);
    });
  }
}

// ── Events ─────────────────────────────────────────────────────────────────────
function bindEvents() {
  // Header
  // Boutons d'édition réservés au Back-Office (absents de la porte publique).
  if (IS_ADMIN) {
    on('newBtn', 'click', openNew);
    on('fabBtn', 'click', openNew);
    on('settingsBtn', 'click', openSettingsModal);
    // Cadenas : déverrouille (saisie du mot de passe) ou verrouille la session.
    on('adminLockBtn', 'click', () => {
      if (getAdminToken()) setAdminToken('');   // verrouille
      else promptAdminUnlock();                 // déverrouille
    });
    _syncAdminLockUI();
  }
  on('darkModeBtn', 'click', toggleDarkMode);
  // Logo "Charchives . obj" :
  //  - desktop  → bascule vers Journal (vue Dérive)
  //  - mobile   → ouvre l'overlay plein écran de navigation (5 onglets en gros au centre)
  const _siteTitleEl = document.getElementById('siteTitle');
  if (_siteTitleEl) {
    _siteTitleEl.style.cursor = 'pointer';

    // (a) Inject le bouton de fermeture X dans l'overlay (.header-ligne-2 sert d'overlay)
    const _ligne2 = document.querySelector('.global-header > .header-ligne-2');
    if (_ligne2 && !_ligne2.querySelector('.mobile-nav-close')) {
      const _xBtn = document.createElement('button');
      _xBtn.className = 'mobile-nav-close';
      _xBtn.type = 'button';
      _xBtn.setAttribute('aria-label', 'Fermer le menu');
      _xBtn.innerHTML = '×';
      _xBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.body.classList.remove('mobile-nav-open');
      });
      _ligne2.appendChild(_xBtn);
    }

    // (b) Inject l'indicateur de page courante dans le coin droit du header
    //     (avant les boutons d'actions ⚙ ◑ 🐛 …). Mis à jour par updatePageIndicator().
    if (!document.getElementById('currentPageIndicator')) {
      const _ind = document.createElement('span');
      _ind.id = 'currentPageIndicator';
      _ind.className = 'header-page-indicator';
      _ind.textContent = '';
      // Place-le juste avant .header-actions dans .header-outils
      const _outils = document.querySelector('.global-header .header-outils');
      // V10 — cibler le header-actions DANS header-outils (pas le header-actions-left
      // qui est maintenant sibling direct de .header-ligne-1).
      const _actions = _outils && _outils.querySelector('.header-actions');
      if (_outils && _actions) {
        _outils.insertBefore(_ind, _actions);
      } else if (_outils) {
        _outils.appendChild(_ind);
      }
    }

    // (c) Toggle de l'overlay au tap sur le titre (mobile uniquement)
    _siteTitleEl.addEventListener('click', (e) => {
      const isMobile = window.matchMedia && window.matchMedia('(max-width: 520px)').matches;
      if (isMobile) {
        e.stopPropagation();
        document.body.classList.toggle('mobile-nav-open');
      } else {
        setView('derive');
      }
    });

    // (d) Tap sur un lien de l'overlay → ferme l'overlay (les handlers setView
    //     existants sur chaque #viewXxx feront la navigation)
    document.querySelectorAll('.global-header .nav-link').forEach(link => {
      link.addEventListener('click', () => {
        document.body.classList.remove('mobile-nav-open');
      });
    });

    // (e) Init du label de la page courante au boot
    if (typeof updatePageIndicator === 'function') updatePageIndicator();
  }

  // ── Bandeau Inventaire : 2 piliers Feroniapi (Intention / Objet) ─────────
  _setupInvPillars();
  // ── Observer modales : toggle body.modal-open ─────────────────────────────
  _setupModalOpenObserver();

  // ── Mobile Footer : bouton Retour ──────────────────────────────────────
  // Priorité d'action :
  //   1. Si une modale/fiche objet est ouverte → la fermer (retour à la grille)
  //   2. Sinon, remonter d'un cran dans le breadcrumb et exécuter backAction
  //   3. Sinon, retour à l'Inventaire (état initial)
  document.getElementById('mfnBackBtn')?.addEventListener('click', () => {
    // (1) Modale détail objet ouverte ?
    const detail = document.getElementById('detailModal');
    if (detail && detail.style.display && detail.style.display !== 'none') {
      if (typeof closeDetail === 'function') { closeDetail(); return; }
    }
    // (2) Modale d'édition ouverte ?
    const edit = document.getElementById('editModal');
    if (edit && edit.style.display && edit.style.display !== 'none') {
      if (typeof closeEdit === 'function') { closeEdit(); return; }
    }
    // (3) Overlay Typologies ouvert ?
    const idx = document.getElementById('indexOverlay');
    if (idx && idx.style.display && idx.style.display !== 'none') {
      if (typeof closeIndexOverlay === 'function') { closeIndexOverlay(); return; }
      idx.style.display = 'none'; return;
    }
    // (4) Breadcrumb : pop d'un cran
    const crumbs = state.breadcrumb || [];
    if (crumbs.length >= 2) {
      crumbs.pop();
      const prev = crumbs[crumbs.length - 1];
      if (prev && typeof prev.backAction === 'function') prev.backAction();
      renderBreadcrumbBar();
      renderMobileFooterNav();
      return;
    }
    // (5) Fallback : retour Inventaire neutre
    state.categoryFilter = '';
    state.attrFilters.subcat = [];
    if (typeof setView === 'function') setView('grid', true);
    else window.location.hash = '';
  });
  // Dark mode toggle dans le footer mobile
  document.getElementById('mfnDarkBtn')?.addEventListener('click', toggleDarkMode);

  // ── Mobile Action Bar : bouton "+ Filtres" → bottom sheet ──────────────
  const mabFilterBtn = document.getElementById('mabFilterBtn');
  const filtersSheet = document.getElementById('filtersSheet');
  const fsClose = document.getElementById('fsClose');
  const fsOverlay = document.getElementById('fsOverlay');
  const fsBody = document.getElementById('fsBody');
  const openFiltersSheet = () => {
    if (!filtersSheet) return;
    _renderFiltersSheet();
    filtersSheet.hidden = false;
  };
  const closeFiltersSheet = () => { if (filtersSheet) filtersSheet.hidden = true; };
  mabFilterBtn?.addEventListener('click', openFiltersSheet);
  fsClose?.addEventListener('click', closeFiltersSheet);
  fsOverlay?.addEventListener('click', closeFiltersSheet);

  // ── Mobile Action Bar : toggle 1 / 2 colonnes ──────────────────────────
  const mabColsToggle = document.getElementById('mabColsToggle');
  if (mabColsToggle) {
    // Persistance : restaure le choix utilisateur
    if (localStorage.getItem('charchives_mobile2cols') === '1') {
      document.querySelectorAll('#gridView .grid').forEach(g => g.classList.add('mobile-2-cols'));
      mabColsToggle.classList.add('on');
    }
    mabColsToggle.addEventListener('click', () => {
      const grids = document.querySelectorAll('#gridView .grid');
      let isOn = false;
      grids.forEach(g => { g.classList.toggle('mobile-2-cols'); isOn = g.classList.contains('mobile-2-cols'); });
      mabColsToggle.classList.toggle('on', isOn);
      try { localStorage.setItem('charchives_mobile2cols', isOn ? '1' : '0'); } catch(e) {}
    });
  }

  // ── Hamburger Drawer (mobile) ──────────────────────────────────────────
  // V27 — accessible au clavier : focus sur la 1re entrée à l'ouverture, Tab
  // piégé dans le panneau, Échap ferme, le focus revient au bouton ☰.
  const drawer = document.getElementById('hamburgerDrawer');
  const burger = document.getElementById('hamburgerBtn');
  const openDrawer = () => {
    if (!drawer) return;
    drawer.hidden = false;
    burger?.setAttribute('aria-expanded', 'true');
    drawer.querySelector('.hd-item')?.focus();
  };
  const closeDrawer = () => {
    if (!drawer || drawer.hidden) return;
    drawer.hidden = true;
    burger?.setAttribute('aria-expanded', 'false');
    if (burger && burger.offsetParent !== null) burger.focus();
  };
  burger?.addEventListener('click', openDrawer);
  document.getElementById('hdClose')?.addEventListener('click', closeDrawer);
  document.getElementById('hdOverlay')?.addEventListener('click', closeDrawer);
  drawer?.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); }
    else if (e.key === 'Tab') _trapTab(e, drawer.querySelector('.hd-panel'));
  });
  document.getElementById('hdLockBtn')?.addEventListener('click', () => {
    closeDrawer();
    if (getAdminToken()) setAdminToken(''); else promptAdminUnlock();
  });
  // Délégation : chaque action du drawer redirige vers sa fonction + ferme le drawer
  document.getElementById('hdAddBtn')?.addEventListener('click', () => { closeDrawer(); openNew(); });
  document.getElementById('hdSettingsBtn')?.addEventListener('click', () => { closeDrawer(); openSettingsModal(); });
  document.getElementById('hdBatchDetourBtn')?.addEventListener('click', () => { closeDrawer(); openBatchDetourPanel(); });
  document.getElementById('hdDarkBtn')?.addEventListener('click', () => { closeDrawer(); toggleDarkMode(); });
  document.getElementById('hdAboutBtn')?.addEventListener('click', () => { closeDrawer(); _toast('chacharlatan · brocante d\'auteur'); });
  // V30 — Lien « À propos » du footer vitrine : même message, ouvert en toast.
  document.getElementById('publicAboutBtn')?.addEventListener('click', () => {
    _toast('chacharlatan · brocante d\'auteur · objets trouvés, choisis, racontés.');
  });

  // ── Note Modal — Intercalaires narratifs (création réservée au Journal) ──
  document.getElementById('noteModalClose').addEventListener('click', closeNoteModal);
  document.getElementById('noteModalCancel').addEventListener('click', closeNoteModal);
  document.getElementById('noteModal').addEventListener('click', e => { if (e.target === e.currentTarget) closeNoteModal(); });

  // ── Journal Photo Modal — agrandissement au clic sur photo du Journal ──
  document.getElementById('journalPhotoModalClose')?.addEventListener('click', closeJournalPhotoModal);
  document.getElementById('journalPhotoModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeJournalPhotoModal();
  });
  // Escape ferme la modale photo si elle est ouverte
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const m = document.getElementById('journalPhotoModal');
      if (m && m.style.display === 'flex') closeJournalPhotoModal();
    }
  });
  document.getElementById('noteModalSave').addEventListener('click', saveNote);
  document.getElementById('noteDeleteBtn').addEventListener('click', () => { if (_noteEditId) deleteNote(_noteEditId); });
  // Font selector
  document.querySelectorAll('#noteFontGroup [data-font]').forEach(btn => {
    btn.addEventListener('click', () => {
      _noteSelectedFont = btn.dataset.font;
      _syncNoteOptBtns();
      _updateNotePreview();
    });
  });
  // Width selector
  document.querySelectorAll('#noteWidthGroup [data-width]').forEach(btn => {
    btn.addEventListener('click', () => {
      _noteSelectedWidth = btn.dataset.width;
      _syncNoteOptBtns();
    });
  });
  // Size selector
  document.querySelectorAll('#noteSizeGroup [data-size]').forEach(btn => {
    btn.addEventListener('click', () => {
      _noteSelectedSize = btn.dataset.size;
      _syncNoteOptBtns();
      _updateNotePreview();
    });
  });
  // Aperçu live sur frappe
  document.getElementById('nContent').addEventListener('input', _updateNotePreview);
  document.getElementById('settingsModalClose').addEventListener('click', closeSettingsModal);
  document.getElementById('settingsModalCancel').addEventListener('click', closeSettingsModal);
  document.getElementById('settingsModalSave').addEventListener('click', saveSettingsModal);
  document.getElementById('settingsModal').addEventListener('click', e => { if (e.target === e.currentTarget) closeSettingsModal(); });

  // Export buttons — bottom-nav uniquement (footer dupliqué supprimé)
  // Export JSON : téléchargé avec le mot de passe de l'atelier, pour inclure
  // la partie privée des fiches.
  document.getElementById('exportJsonBtn').addEventListener('click', async ()=>{
    try {
      const tok = getAdminToken();
      const r = await fetch('/api/export', { headers: tok ? { 'X-Admin-Password': tok } : {} });
      const blob = await r.blob();
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `chacharlatan-${Date.now()}.json` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { window.location.href = '/api/export'; }
  });
  document.getElementById('exportShopifyBtn').addEventListener('click', ()=>{ window.location.href='/api/export/shopify'; });

  // Sort & size
  document.getElementById('sortSelect').addEventListener('change',e=>{ state.sortBy=e.target.value; render(); });
  // ── Dropdown Statut (remplace la barre de pills) ───────────────────────
  const statusSel = document.getElementById('statusSelect');
  if (statusSel) {
    statusSel.addEventListener('change', e => {
      const v = e.target.value;
      if (v === '__selection__') {
        state.bookmarkFilter = true;
        state.statusFilter = '';
      } else {
        state.bookmarkFilter = false;
        state.statusFilter = v;
      }
      render();
    });
  }
  (() => {
    const slider = document.getElementById('cardSizeSlider');
    if (!slider) return;

    // Convertit la valeur slider (140→480) en nombre de colonnes (6→2)
    // Plus le slider est vers la droite (grande valeur = grand zoom) → moins de colonnes
    const sliderToColumns = v => {
      const min = parseFloat(slider.min) || 140;
      const max = parseFloat(slider.max) || 480;
      const ratio = (parseFloat(v) - min) / (max - min); // 0 (petit) → 1 (grand)
      // 6 colonnes (zoom out max) → 2 colonnes (zoom in max)
      return Math.max(1, Math.round(6 - ratio * 4));
    };

    const apply = v => {
      const cols = sliderToColumns(v);
      document.documentElement.style.setProperty('--grid-cols', cols);
      document.documentElement.style.setProperty('--card-min', v + 'px');
      // --card-zoom : lie la taille du bouton * au zoom de la grille
      // cols 6 (petites cartes) → scale 0.62 | cols 2 (grandes cartes) → scale 1.20
      const min = parseFloat(slider.min) || 140;
      const max = parseFloat(slider.max) || 480;
      const ratio = (parseFloat(v) - min) / (max - min); // 0→1
      const zoomScale = (0.62 + ratio * 0.58).toFixed(3); // 0.62→1.20
      document.documentElement.style.setProperty('--card-zoom', zoomScale);
    };

    // Appliquer la valeur initiale
    apply(slider.value);

    slider.addEventListener('input', e => { apply(e.target.value); _applyGridCols(); });

    // Mobile touch fix: stop parent from intercepting horizontal swipe
    slider.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    slider.addEventListener('touchmove',  e => {
      e.stopPropagation();
      const rect  = slider.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.touches[0].clientX - rect.left) / rect.width));
      const min   = parseFloat(slider.min) || 140;
      const max   = parseFloat(slider.max) || 480;
      const val   = Math.round(min + ratio * (max - min));
      slider.value = val;
      apply(val);
    }, { passive: true });
  })();

  // ── Nuée : slider = zoom visuel global (échelle des cartes) ───────────────
  (() => {
    const slider = document.getElementById('nueeZoomSlider');
    if (!slider) return;
    const sliderToZoom = v => {
      const min = parseFloat(slider.min) || 80;
      const max = parseFloat(slider.max) || 480;
      const ratio = (parseFloat(v) - min) / (max - min);
      return 0.35 + ratio * 1.9; // 0.35× (dézoom large) → 2.25× (zoom serré)
    };
    const apply = v => { _nueeZoom = sliderToZoom(v); };
    apply(slider.value);
    slider.addEventListener('input', e => apply(e.target.value));
    slider.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    slider.addEventListener('touchmove', e => {
      e.stopPropagation();
      const rect  = slider.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.touches[0].clientX - rect.left) / rect.width));
      const min   = parseFloat(slider.min) || 80;
      const max   = parseFloat(slider.max) || 480;
      const val   = Math.round(min + ratio * (max - min));
      slider.value = val;
      apply(val);
    }, { passive: true });
  })();

  // ── Constellation zoom slider ──────────────────────────────────────────────
  (() => {
    const slider = document.getElementById('conZoomSlider');
    if (!slider) return;
    const applyScale = v => {
      if (!_conZoom || !_conSvgSel) return;
      const scale = Math.max(0.08, Math.min(4, parseFloat(v) / 100));
      _conSvgSel.transition().duration(180).call(_conZoom.scaleTo, scale);
    };
    slider.addEventListener('input', e => applyScale(e.target.value));
    slider.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    slider.addEventListener('touchmove', e => {
      e.stopPropagation();
      const rect  = slider.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.touches[0].clientX - rect.left) / rect.width));
      const min   = parseFloat(slider.min) || 10;
      const max   = parseFloat(slider.max) || 200;
      const val   = Math.round(min + ratio * (max - min));
      slider.value = val;
      applyScale(val);
    }, { passive: true });
  })();

  // Status filter
  document.querySelectorAll('#statusFilterBar .sfb-pill').forEach(pill=>{
    pill.addEventListener('click',()=>{
      if (pill.dataset.bookmark) {
        state.bookmarkFilter = !state.bookmarkFilter;
        if (state.bookmarkFilter) state.statusFilter = ''; // exclusif
      } else {
        state.statusFilter = pill.dataset.status;
        state.bookmarkFilter = false; // désactive "mis de côté"
      }
      render();
    });
  });

  // Attribute filters are now handled by buildMultiFilter() (multi-select dropdowns)
  const clearAttrBtn = document.getElementById('clearAttrFilters');
  if (clearAttrBtn) clearAttrBtn.addEventListener('click',()=>{
    state.attrFilters = {subcat:[],matieres:[],origine:[],etat_traces:[],couleurs:[]};
    buildAttrFilterBar(); render();
  });

  // View tabs
  on('viewInventaire', 'click', () => {
    // Retour à l'état initial : Toutes (intentions) / Tous (objets)
    state.categoryFilter        = '';
    state.typoFilter            = '';
    state.statusFilter          = '';
    state.bookmarkFilter        = false;
    state.attrFilters           = { subcat: [], matieres: [], origine: [], etat_traces: [], couleurs: [], motifs: [], usage: [], role: [] };
    state.searchQuery           = '';
    state.activeKeywordFilters  = new Set();
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.value = '';
    document.body.classList.remove('verbe-active');
    document.body.style.removeProperty('--page-verbe-bg');
    document.body.style.removeProperty('--page-verbe-text');
    buildCategoryFilterBar();
    buildTypologyFilterBar();
    buildIndexTrigger();
    buildAttrFilterBar();
    renderSearchActiveTags();
    setView('grid');
  });
  on('viewDerive', 'click', () => setView('derive'));
  // V20 — onglet Archives : vue grille, filtrée côté getFiltered() sur Vendu.
  on('viewArchives', 'click', () => {
    state.categoryFilter        = '';
    state.typoFilter            = '';
    state.statusFilter          = '';
    state.bookmarkFilter        = false;
    state.attrFilters           = { subcat: [], matieres: [], origine: [], etat_traces: [], couleurs: [], motifs: [], usage: [], role: [] };
    state.searchQuery           = '';
    state.activeKeywordFilters  = new Set();
    const si = document.getElementById('searchInput');
    if (si) si.value = '';
    setView('archives');
  });
  on('viewAtelier', 'click', () => {
    _currentTrio = null;
    setView('trios');
    // Précharge le thésaurus dès qu'on entre dans Triptyque (Oracle vit ici désormais).
    // Idempotent — n'effectue aucun refetch si déjà chargé.
    loadThesaurus();
  });
  _setupFanFlyouts();
  on('viewDiorama', 'click', () => setView('diorama'));
  // Oracle — soumission par Entrée (l'input vit dans #triosPanelOracle)
  document.getElementById('oracleInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); _oracleSubmit(); }
  });
  // Oracle — sub-nav interne (Nouveau tirage / Réminiscences) en top-right
  document.querySelectorAll('.oracle-tab').forEach(tab => {
    tab.addEventListener('click', () => _setOracleMode(tab.dataset.target));
  });
  on('viewCalendar', 'click', () => setView('calendar'));
  on('viewCatalogue', 'click', () => setView('catalogue'));
  on('viewStats', 'click', () => setView('stats'));
  // Mobile footer — mêmes vues, IDs distincts pour éviter les doublons HTML
  document.getElementById('mfnViewCalendar')?.addEventListener('click', () => setView('calendar'));
  document.getElementById('mfnViewCatalogue')?.addEventListener('click', () => setView('catalogue'));
  document.getElementById('mfnViewStats')?.addEventListener('click', () => setView('stats'));

  // Derive segmented control
  document.querySelectorAll('.derive-seg-btn').forEach(btn => {
    btn.addEventListener('click', () => _applyDeriveMode(btn.dataset.mode));
  });
  // Bouton mélanger
  document.getElementById('deriveShuffleBtn')?.addEventListener('click', () => {
    state.galleryShuffled = !state.galleryShuffled;
    if (state.galleryShuffled) {
      // Générer un nouvel ordre aléatoire à chaque activation
      state._shuffleOrder = null;
    }
    render();
  });
  // Init thumb position once fonts are loaded (needs layout)
  requestAnimationFrame(() => requestAnimationFrame(_updateDeriveThumb));

  // V12 — Composition : les 3 modes en étiquettes éventail + description au clic.
  // Descriptions courtes montrées sous les étiquettes à chaque sélection.
  // V14 — descriptions courtes, une ligne chacune
  const TRIOS_DESCRIPTIONS = {
    hasard: 'Trois objets épinglés, en collage automatique.',
    manuel: 'Composez librement avec vos objets épinglés.',
    oracle: 'Une pensée, l\'oracle répond en objets.'
  };
  document.querySelectorAll('.trios-fan-tag').forEach(btn => {
    btn.addEventListener('click', () => {
      _triosActiveTab = btn.dataset.tab;
      _currentTrio = null;
      _resetTriosLocks();
      document.querySelectorAll('.trios-fan-tag').forEach(b => _setTabActive(b, b === btn));
      // V16 — indication visuelle sur les pins quand Collisions actif
      document.body.classList.toggle('trios-collisions-active', _triosActiveTab === 'hasard');
      // V12 — description sous les étiquettes au clic
      const descEl = document.getElementById('triosFanDesc');
      if (descEl) descEl.textContent = TRIOS_DESCRIPTIONS[_triosActiveTab] || '';
      document.getElementById('triosPanelHashard').style.display = _triosActiveTab === 'hasard' ? '' : 'none';
      const manuelPanel = document.getElementById('triosPanelManuel');
      if (manuelPanel) manuelPanel.style.display = _triosActiveTab === 'manuel' ? '' : 'none';
      const oraclePanel = document.getElementById('triosPanelOracle');
      if (oraclePanel) oraclePanel.style.display = _triosActiveTab === 'oracle' ? '' : 'none';
      document.querySelectorAll('.trios-rule-pill').forEach(p => p.classList.remove('active'));
      _closeTriosRuleDropdowns();
      _resetTriosRulePillLabels();
      const ruleDesc = document.getElementById('triosRuleDesc');
      if (ruleDesc) ruleDesc.textContent = '';
      document.getElementById('triosResult').style.display = 'none';
      document.getElementById('triosLinkBar').innerHTML = '';
      // V12 — Oracle : régénère la boîte à mots à chaque clic sur l'étiquette "Oracle"
      if (_triosActiveTab === 'oracle') {
        _oracleMode = 'nouveau';
        loadThesaurus();
        // Régénère la wordbox (fonction existante)
        if (typeof _renderOracleWordBox === 'function') _renderOracleWordBox();
        setTimeout(() => document.getElementById('oracleInput')?.focus(), 80);
      }
      renderTrios();
    });
  });

  // Toggle Vue Inventaire (Grille / Constellation)
  document.querySelectorAll('#inventoryViewToggle .ivt-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      if (state.inventoryMode === mode) return;
      state.inventoryMode = mode;
      document.querySelectorAll('#inventoryViewToggle .ivt-btn').forEach(b =>
        b.classList.toggle('active', b.dataset.mode === mode));
      // Réinitialise gridView pour repartir propre entre les deux vues
      const el = document.getElementById('gridView');
      if (el) el.classList.remove('inv-constellation-mode', 'grid', 'grid-css');
      render();
    });
  });

  // Bouton "+ Ajouter une note" sur le Journal (anciennement Dérive)
  document.getElementById('journalAddNoteBtn')?.addEventListener('click', () => openNoteModal(null));

  // Bouton "+ Ajouter une photo" — upload + création d'une entrée 'journal-photo'
  document.getElementById('journalAddPhotoBtn')?.addEventListener('click', () => {
    document.getElementById('journalPhotoInput')?.click();
  });
  document.getElementById('journalPhotoInput')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const btn = document.getElementById('journalAddPhotoBtn');
    const prevLabel = btn?.textContent;
    if (btn) {
      btn.disabled = true;
      btn.textContent = files.length > 1
        ? `${files.length} photos montent au grenier…`
        : 'Une photo monte au grenier…';
    }
    try {
      // Upload via l'API existante (le serveur renvoie { filenames })
      const { filenames } = await api.uploadPhotos(files);
      // Crée une entrée par photo uploadée (type spécifique 'journal-photo')
      for (const ref of (filenames || [])) {
        const newItem = {
          id: crypto.randomUUID ? crypto.randomUUID() : ('jp-' + Date.now() + Math.random()),
          name: '',
          type: 'journal-photo',           // type dédié — n'apparaît pas dans Inventaire
          photos: [ref],
          attributes: {},
          keywords: [],
          createdAt: new Date().toISOString()
        };
        await api.post('/api/collections', newItem);
        state.collections.unshift(newItem);
      }
      e.target.value = '';                  // reset l'input
      render();                             // re-render Journal
    } catch (err) {
      console.error('Upload journal photo failed:', err);
      _toast('Les photos ont glissé. On réessaie ?', { kind: 'warn' });
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevLabel || '+ Ajouter une photo';
      }
    }
  });

  // Note : Collisions n'a plus de bouton "Tirer une composition" — Re-piocher
  // (sous le trio) joue ce rôle. Le trio initial est généré dans renderTrios().

  // Affinités — clic sur une pill : peuple + ouvre/ferme le dropdown attaché.
  document.querySelectorAll('.trios-rule-pill').forEach(pill => {
    pill.addEventListener('click', e => {
      e.stopPropagation();
      const rule = pill.dataset.rule;
      const dd = document.querySelector(`.trios-rule-dropdown[data-rule="${rule}"]`);
      const wasOpen = pill.getAttribute('aria-expanded') === 'true';
      _closeTriosRuleDropdowns();
      if (wasOpen) return;                       // toggle off
      _populateTriosRuleDropdown(rule);
      pill.setAttribute('aria-expanded', 'true');
      if (dd) dd.hidden = false;
      // Message si aucune valeur ≥3 objets (le dropdown ne contient que l'option « au hasard »)
      const desc = document.getElementById('triosRuleDesc');
      const optionCount = dd ? dd.querySelectorAll('.trios-rule-option').length : 0;
      if (desc) desc.textContent = optionCount <= 1
        ? 'Aucune valeur ne réunit assez d\'objets pour cette règle.'
        : '';
    });
  });

  // Affinités — clic sur une option : génère le trio + ferme le dropdown + marque la pill active.
  document.addEventListener('click', e => {
    const opt = e.target.closest('.trios-rule-option');
    if (opt) {
      e.stopPropagation();
      const rule  = opt.dataset.rule;
      const value = opt.dataset.value || '';
      _resetTriosLocks();
      const trio = _generateTrioByRule(rule, value);
      _closeTriosRuleDropdowns();
      if (!trio) {
        _showTriosToast('Pas assez d\'objets pour cette règle.');
        document.getElementById('triosResult').style.display = 'none';
        _renderTriosActions();
        return;
      }
      const desc = document.getElementById('triosRuleDesc');
      if (desc) desc.textContent = '';
      _currentTrio = trio;
      // Marque la pill active et remplace son texte par la valeur sélectionnée (ou label par défaut).
      _resetTriosRulePillLabels();
      _updateTriosRulePillLabel(rule, value);
      document.querySelectorAll('.trios-rule-pill').forEach(p =>
        p.classList.toggle('active', p.dataset.rule === rule));
      _setTriosLinkBar(trio);
      _renderTriosCards(trio.objects);
      document.getElementById('triosResult').style.display = '';
      _renderTriosActions();
      return;
    }
    // Clic en dehors d'une pill ou de son dropdown → ferme tout
    if (!e.target.closest('.trios-rule-wrap')) _closeTriosRuleDropdowns();
  });

  // Re-piocher — préserve les slots verrouillés sur les 3 onglets génératifs
  document.getElementById('triosRepickBtn')?.addEventListener('click', () => {
    _regenerateTrio();
  });

  // Sauvegarder composition — universel : mode manuel (slots) OU mode auto (_currentTrio).
  document.getElementById('triosSaveBtn')?.addEventListener('click', () => {
    let objects;
    if (_triosActiveTab === 'manuel') {
      objects = _triosManualSlots.filter(Boolean);
    } else if (_currentTrio?.objects) {
      objects = _currentTrio.objects.filter(Boolean);
    } else {
      objects = [];
    }
    if (objects.length < 3) {
      _showTriosToast('Compose un trio de 3 objets avant de sauvegarder.');
      return;
    }
    _savedTrios.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2),
      savedAt: new Date().toISOString(),
      objectIds: objects.map(o => o.id)
    });
    _persistSavedTrios();
    const btn = document.getElementById('triosSaveBtn');
    const prev = btn.textContent;
    btn.textContent = 'Sauvegardé';
    setTimeout(() => { btn.textContent = prev || 'Sauvegarder'; }, 1800);
    _renderSavedTrios();
  });

  // Panier constellation — vider
  document.getElementById('conPanierClear')?.addEventListener('click', () => {
    _conPanier = [];
    _renderConPanier();
  });

  // Timeline — mode buttons
  document.querySelectorAll('.tl-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tlMode = btn.dataset.mode;
      render();
    });
  });

  // Edit modal — no close on outside click
  document.getElementById('editModalClose').addEventListener('click', closeEdit);
  document.getElementById('cancelBtn').addEventListener('click', closeEdit);
  document.getElementById('saveBtn').addEventListener('click', ()=>saveCollection(false));
  document.getElementById('draftBtn').addEventListener('click', ()=>saveCollection(true));
  document.getElementById('deleteBtn').addEventListener('click', deleteCollection);

  // Modal tabs
  document.querySelectorAll('.modal-tab').forEach(tab=>{
    tab.addEventListener('click', ()=>switchModalTab(tab.dataset.tab));
  });

  // Category change → update subcategory chips + stylize buttons state
  document.getElementById('fCategory').addEventListener('change',e=>{
    state.editSubcategories = [];
    renderSubcategoryChips(e.target.value);
    document.getElementById('fSubcategoryCustomField').style.display='none';
    _updateStylizeButtonsState();
  });
  // (fSubcategoryCustomField is now shown only via renderSubcategoryChips if needed)

  // Univers/Atmosphère header binding is handled inside renderAllAttributes()

  // Detail modal — V29 : « Fermer » retiré, croix + Esc suffisent.
  document.getElementById('detailModalClose')?.addEventListener('click', closeDetail);
  document.getElementById('detailCloseBtn')?.addEventListener('click', closeDetail);
  document.getElementById('detailPrev')?.addEventListener('click', ()=>detailNav(-1));
  document.getElementById('detailNext')?.addEventListener('click', ()=>detailNav(1));
  document.getElementById('detailModal')?.addEventListener('click', e=>{ if(e.target===e.currentTarget) closeDetail(); });

  // Settings (onglet dans le modal d'édition)
  document.getElementById('settingsCancelBtn').addEventListener('click', closeSettings);
  document.getElementById('settingsSaveBtn').addEventListener('click', saveSettings);
  // Onglet Paramètres — déclenché via le tab
  document.querySelector('.modal-tab-settings').addEventListener('click', () => {
    state.settingsDraft = JSON.parse(JSON.stringify(state.settings));
    renderSettingsPanel();
    const titleEl = document.getElementById('settingsSiteTitle');
    if (titleEl) titleEl.value = state.settings.siteTitle || 'chacharlatan';
  });

  // Settings add buttons
  document.getElementById('addCatBtn').addEventListener('click',()=>{
    const name=document.getElementById('newCatName').value.trim(); if(!name) return;
    if (!state.settingsDraft.verbes) state.settingsDraft.verbes = [];
    state.settingsDraft.verbes.push({name, color:'#888888', typologies:[]});
    document.getElementById('newCatName').value=''; renderSettingsPanel();
  });
  document.getElementById('addLocationBtn').addEventListener('click',()=>{
    const v=document.getElementById('newLocationName').value.trim(); if(!v) return;
    state.settingsDraft.locations.push(v); document.getElementById('newLocationName').value=''; renderSettingsPanel();
  });
  document.getElementById('addColorBtn').addEventListener('click',()=>{
    const v = document.getElementById('newColorName').value.trim(); if (!v) return;
    const hex = document.getElementById('newColorHex').value;
    const d = state.settingsDraft;
    if (!d.colors.includes(v)) {
      d.colors.push(v);
      if (!d.customColorHexes) d.customColorHexes = {};
      d.customColorHexes[v] = hex;
    }
    document.getElementById('newColorName').value = '';
    document.getElementById('newColorHex').value = '#888888';
    renderSettingsPanel();
  });
  document.getElementById('addMotifBtn').addEventListener('click',()=>{
    const v=document.getElementById('newMotifName').value.trim(); if(!v) return;
    state.settingsDraft.motifs.push(v); document.getElementById('newMotifName').value=''; renderSettingsPanel();
  });
  document.getElementById('addUniversBtn').addEventListener('click',()=>{
    const v=document.getElementById('newUniversName').value.trim(); if(!v) return;
    state.settingsDraft.univers.push(v); document.getElementById('newUniversName').value=''; renderSettingsPanel();
  });

  // Lightbox
  document.getElementById('lbClose').addEventListener('click',()=>{ document.getElementById('lightbox').style.display='none'; });
  document.getElementById('lbPrev').addEventListener('click',e=>{ e.stopPropagation(); lbNav(-1); });
  document.getElementById('lbNext').addEventListener('click',e=>{ e.stopPropagation(); lbNav(1); });
  // Click overlay → close; click image → toggle zoom
  document.getElementById('lightbox').addEventListener('click',e=>{
    if(e.target===e.currentTarget) document.getElementById('lightbox').style.display='none';
  });
  document.getElementById('lightboxImg').addEventListener('click',e=>{
    e.stopPropagation();
    const img = e.currentTarget;
    if(img.classList.contains('lb-zoomed')){
      img.classList.remove('lb-zoomed');
      img.style.cursor='';
      _lbPreZoomRect=null;
    } else {
      _lbPreZoomRect = img.getBoundingClientRect();
      const ox = ((e.clientX - _lbPreZoomRect.left) / _lbPreZoomRect.width * 100).toFixed(1)+'%';
      const oy = ((e.clientY - _lbPreZoomRect.top) / _lbPreZoomRect.height * 100).toFixed(1)+'%';
      img.style.setProperty('--lb-ox', ox);
      img.style.setProperty('--lb-oy', oy);
      img.classList.add('lb-zoomed');
      img.style.cursor='crosshair';
    }
  });
  // Mousemove → pan when zoomed
  document.getElementById('lightbox').addEventListener('mousemove',e=>{
    const img = document.getElementById('lightboxImg');
    if(!img.classList.contains('lb-zoomed') || !_lbPreZoomRect) return;
    const ox = ((e.clientX - _lbPreZoomRect.left) / _lbPreZoomRect.width * 100).toFixed(1)+'%';
    const oy = ((e.clientY - _lbPreZoomRect.top) / _lbPreZoomRect.height * 100).toFixed(1)+'%';
    img.style.setProperty('--lb-ox', ox);
    img.style.setProperty('--lb-oy', oy);
  });

  // Catalogue
  document.getElementById('catalogueSelectAll').addEventListener('click',()=>{
    const anyUnchecked=[...document.querySelectorAll('.cat-row-check')].some(c=>!c.checked);
    catalogueSelectAll(anyUnchecked);
    document.getElementById('catalogueSelectAll').textContent=anyUnchecked?'Tout désélectionner':'Tout sélectionner';
  });
  document.getElementById('cataloguePrintBtn').addEventListener('click', cataloguePrint);

  // Keyboard
  document.addEventListener('keydown',e=>{
    const lb=document.getElementById('lightbox');
    const dm=document.getElementById('detailModal');
    if(lb.style.display!=='none'){ if(e.key==='ArrowLeft')lbNav(-1); if(e.key==='ArrowRight')lbNav(1); if(e.key==='Escape')lb.style.display='none'; }
    else if(dm.style.display!=='none'){ if(e.key==='ArrowLeft')detailNav(-1); if(e.key==='ArrowRight')detailNav(1); if(e.key==='Escape')closeDetail(); if(e.key==='Tab')_trapTab(e, dm.querySelector('.modal')); }
  });

  // Date picker (achat)
  document.getElementById('dateAchatDisplay').addEventListener('click',e=>{
    e.stopPropagation();
    document.getElementById('dateAchatPickerPanel').classList.toggle('open');
    renderDpAchatMonths();
  });
  document.getElementById('dpAchatPrev').addEventListener('click',e=>{ e.stopPropagation(); state.dpAchatYear--; renderDpAchatMonths(); });
  document.getElementById('dpAchatNext').addEventListener('click',e=>{ e.stopPropagation(); state.dpAchatYear++; renderDpAchatMonths(); });
  document.getElementById('dpAchatClear').addEventListener('click',e=>{
    e.stopPropagation();
    state.dpAchatSelectedDate='';
    document.getElementById('fDateAchat').value='';
    dateAchatDisplayUpdate();
    document.getElementById('dateAchatPickerPanel').classList.remove('open');
  });
  document.addEventListener('click',e=>{
    const picker = document.getElementById('dateAchatPicker');
    if (picker && !picker.contains(e.target)) document.getElementById('dateAchatPickerPanel').classList.remove('open');
    if(!document.getElementById('keywordsWrap').contains(e.target)) document.getElementById('keywordsSuggestions').classList.remove('open');
  });

  // Keywords & photos
  setupKeywordInput();
  const dropZone=document.getElementById('photosDropZone');
  dropZone.addEventListener('click',()=>document.getElementById('photosInput').click());
  dropZone.addEventListener('dragover',e=>{ e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave',()=>dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop',async e=>{ e.preventDefault(); dropZone.classList.remove('drag-over'); await handlePhotoFiles([...e.dataTransfer.files].filter(f=>f.type.startsWith('image/'))); });
  document.getElementById('photosInput').addEventListener('change',async e=>{ await handlePhotoFiles([...e.target.files]); e.target.value=''; });

  // Private photos
  document.getElementById('privatePhotosDropZone').addEventListener('click',()=>document.getElementById('privatePhotosInput').click());
  document.getElementById('privatePhotosInput').addEventListener('change',async e=>{ await handlePrivatePhotoFiles([...e.target.files]); e.target.value=''; });
  document.getElementById('privatePhotosDropZone').addEventListener('dragover',e=>{e.preventDefault();e.currentTarget.classList.add('drag-over');});
  document.getElementById('privatePhotosDropZone').addEventListener('dragleave',e=>e.currentTarget.classList.remove('drag-over'));
  document.getElementById('privatePhotosDropZone').addEventListener('drop',async e=>{e.preventDefault();e.currentTarget.classList.remove('drag-over');await handlePrivatePhotoFiles([...e.dataTransfer.files].filter(f=>f.type.startsWith('image/')));});

  // Custom matière/style buttons are bound dynamically in renderAllAttributes()

  // Timeline & calendar
  initTimelineZoom();
  bindCalendarEvents();

  // Search
  setupSearch();

}

// ── ARE.NA : Fragment form toggle ────────────────────────────────────────────
function _setFormType(type) {
  state._formType = type;
  document.querySelectorAll('.type-toggle-btn').forEach(b => b.classList.toggle('active', b.dataset.type === type));
  const isFragment = type === 'fragment';
  const photosZone = document.getElementById('photosZone');
  const fragZone   = document.getElementById('fragmentZone');
  const nameField  = document.getElementById('fName')?.closest('.field');
  if (photosZone) photosZone.style.display = isFragment ? 'none' : '';
  if (fragZone)   fragZone.style.display   = isFragment ? ''     : 'none';
  if (nameField) nameField.style.opacity = isFragment ? '0.5' : '';
  if (isFragment) {
    renderFragmentBgPicker();
    _updateFragmentPreview();
  }
}

// ── ARE.NA : Fragment background palette ────────────────────────────────────
function renderFragmentBgPicker() {
  const container = document.getElementById('fragmentBgPicker');
  if (!container) return;
  container.innerHTML = '';

  const selected = state.editFragmentBg || NOIR;

  // 1. Couleurs des verbes
  getVerbes().forEach(v => {
    const hex = v.bgColor || v.color || NOIR;
    _addFragBgSwatch(container, hex, hex === selected, v.name);
  });

  // 2. Couleurs custom (settings.customColorHexes)
  const customHexes = state.settings.customColorHexes || {};
  Object.entries(customHexes).forEach(([name, hex]) => {
    _addFragBgSwatch(container, hex, hex === selected, name);
  });

  // 3. Couleurs neutres toujours présentes (blanc, noir, écru)
  const basics = [
    { hex: '#F5F5F0', label: 'Écru' },
    { hex: '#FFFFFF', label: 'Blanc' },
    { hex: NOIR, label: 'Noir' },
  ];
  basics.forEach(({ hex, label }) => {
    if (!getVerbes().some(v => (v.bgColor||v.color) === hex))
      _addFragBgSwatch(container, hex, hex.toUpperCase() === selected.toUpperCase(), label);
  });

  // 4. Bouton "+" pour couleur custom
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'frag-bg-swatch-add';
  addBtn.title = 'Couleur personnalisée';
  addBtn.textContent = '+';
  addBtn.addEventListener('click', () => {
    const native = document.getElementById('fFragmentBgNative');
    if (!native) return;
    native.value = state.editFragmentBg || NOIR;
    native.click();
  });
  container.appendChild(addBtn);

  // Listener on native picker
  const native = document.getElementById('fFragmentBgNative');
  if (native) {
    native.oninput = e => {
      state.editFragmentBg = e.target.value;
      renderFragmentBgPicker();
      _updateFragmentPreview();
    };
  }
}

function _addFragBgSwatch(container, hex, isSelected, label) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'frag-bg-swatch' + (isSelected ? ' selected' : '');
  btn.style.background = hex;
  btn.title = label || hex;
  // White swatches: add a subtle border
  if (hex === '#FFFFFF' || hex === '#F5F5F0' || hex === '#ffffff') {
    btn.style.outline = '1px solid var(--border-light)';
  }
  btn.addEventListener('click', () => {
    state.editFragmentBg = hex;
    renderFragmentBgPicker();
    _updateFragmentPreview();
  });
  container.appendChild(btn);
}

function _updateFragmentPreview() {
  const preview = document.getElementById('fragmentPreview');
  const previewText = document.getElementById('fragmentPreviewText');
  const textarea = document.getElementById('fFragmentText');
  if (!preview) return;
  const bg = state.editFragmentBg || NOIR;
  const lum = _luminance(bg);
  const fg = lum > 0.35 ? NOIR : '#f5f5f0';
  preview.style.background = bg;
  if (previewText) {
    previewText.style.color = fg;
    previewText.textContent = textarea?.value || '…';
  }
}

// ── ARE.NA : Exposition chips in form ────────────────────────────────────────
function renderExpoChipsPicker() {
  const container = document.getElementById('expoChipsPicker');
  if (!container) return;
  container.innerHTML = '';
  state.expositions.forEach(e => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'expo-chip' + (state.editExpositions.includes(e.id) ? ' selected' : '');
    btn.textContent = e.title;
    btn.dataset.id = e.id;
    btn.addEventListener('click', () => {
      const i = state.editExpositions.indexOf(e.id);
      if (i >= 0) state.editExpositions.splice(i, 1);
      else state.editExpositions.push(e.id);
      renderExpoChipsPicker();
    });
    container.appendChild(btn);
  });
  // "+" button to create a new exposition inline
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'expo-chip expo-chip-add';
  addBtn.textContent = '+ Nouvelle…';
  addBtn.addEventListener('click', async () => {
    const title = prompt('Nom de l\'exposition / collection :');
    if (!title?.trim()) return;
    const expo = await api.post('/api/expositions', { title: title.trim() });
    state.expositions.push(expo);
    state.editExpositions.push(expo.id);
    renderExpoChipsPicker();
  });
  container.appendChild(addBtn);
}

// ── Historique de navigation — Fil d'Ariane persistant ───────────────────────
const BC_MAX_HISTORY = 12;  // entrées conservées en mémoire
const BC_MAX_VISIBLE = 6;   // étapes visibles — si dépassement, préfixe "…"

function pushBreadcrumb(label, backAction) {
  const tail = state.breadcrumb[state.breadcrumb.length - 1];
  if (tail && tail.label === label) return; // pas de doublon en queue
  state.breadcrumb.push({ label, backAction });
  if (state.breadcrumb.length > BC_MAX_HISTORY) state.breadcrumb.shift();
  renderBreadcrumbBar();
  renderMobileFooterNav();
}

// ── Rendu du Bottom Sheet des filtres (mobile) ────────────────────────────
function _renderFiltersSheet() {
  const fsBody = document.getElementById('fsBody');
  if (!fsBody) return;
  const verbes = getVerbes();
  const currentCat = state.categoryFilter || '';
  const currentStatus = state.statusFilter || '';
  const currentSort = state.sortBy || 'chrono-desc';

  fsBody.innerHTML = `
    <div class="fs-section">
      <span class="fs-section-title">Trier par</span>
      <select class="fs-select" id="fsSortSelect">
        <option value="chrono-desc" ${currentSort==='chrono-desc'?'selected':''}>Plus récent</option>
        <option value="chrono" ${currentSort==='chrono'?'selected':''}>Plus ancien</option>
        <option value="alpha" ${currentSort==='alpha'?'selected':''}>Alphabétique</option>
        <option value="category" ${currentSort==='category'?'selected':''}>Par intention</option>
        <option value="price-asc" ${currentSort==='price-asc'?'selected':''}>Prix croissant</option>
        <option value="price-desc" ${currentSort==='price-desc'?'selected':''}>Prix décroissant</option>
      </select>
    </div>
    <div class="fs-section">
      <span class="fs-section-title">Intention</span>
      <div class="fs-pills" id="fsIntentionPills">
        <button class="fs-pill ${!currentCat ? 'active' : ''}" data-cat="">Toutes</button>
        ${verbes.map(v => `<button class="fs-pill ${currentCat===v.name?'active':''}" data-cat="${esc(v.name)}">${esc(v.name)}</button>`).join('')}
      </div>
    </div>
    <div class="fs-section">
      <span class="fs-section-title">Statut</span>
      <div class="fs-pills" id="fsStatusPills">
        <button class="fs-pill ${!currentStatus?'active':''}" data-status="">Tous</button>
        <button class="fs-pill ${currentStatus==='Disponible'?'active':''}" data-status="Disponible">Disponible</button>
        <button class="fs-pill ${currentStatus==='Vendu'?'active':''}" data-status="Vendu">Vendu</button>
        <button class="fs-pill ${currentStatus==='Pas à vendre'?'active':''}" data-status="Pas à vendre">Pas à vendre</button>
        <button class="fs-pill ${currentStatus==='Brouillon'?'active':''}" data-status="Brouillon">Brouillon</button>
      </div>
    </div>
  `;

  // Handlers — Intention pills
  fsBody.querySelectorAll('#fsIntentionPills .fs-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      state.categoryFilter = btn.dataset.cat;
      buildCategoryFilterBar();
      buildIndexTrigger();
      buildAttrFilterBar();
      render();
      _renderFiltersSheet();
    });
  });
  // Status pills
  fsBody.querySelectorAll('#fsStatusPills .fs-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      state.statusFilter = btn.dataset.status;
      state.bookmarkFilter = false;
      render();
      _renderFiltersSheet();
    });
  });
  // Sort select
  document.getElementById('fsSortSelect')?.addEventListener('change', e => {
    state.sortBy = e.target.value;
    render();
  });
}

// ── Update du compteur mobile (appelé à chaque render) ────────────────────
function _updateMobileActionBar() {
  const countEl = document.getElementById('mabCount');
  const gridCount = document.getElementById('countLabel');
  if (countEl && gridCount) {
    countEl.textContent = gridCount.textContent || '0 objets';
  }
}

// ── Footer mobile : fil d'Ariane compact + bouton Retour ─────────────────
function renderMobileFooterNav() {
  const bc = document.getElementById('mfnBreadcrumb');
  if (!bc) return;
  const crumbs = state.breadcrumb || [];
  if (crumbs.length === 0) {
    bc.innerHTML = '<span class="mfn-item mfn-current">Catalogue</span>';
    return;
  }
  // Affiche TOUS les items — le scroll horizontal natif permet de remonter le fil.
  // Le dernier reçoit .mfn-current (non cliquable). Les autres sont cliquables et
  // taper dessus pop le breadcrumb à ce niveau (même comportement que desktop).
  const lastIdx = crumbs.length - 1;
  bc.innerHTML = crumbs.map((c, i) => {
    const isCurrent = i === lastIdx;
    const sep = i > 0 ? '<span class="mfn-sep">›</span>' : '';
    const cls = 'mfn-item' + (isCurrent ? ' mfn-current' : '');
    return `${sep}<span class="${cls}" data-bc-idx="${i}">${esc(c.label)}</span>`;
  }).join('');
  // Wire les clics : tap sur un item passé → tronque l'historique + rejoue backAction
  bc.querySelectorAll('.mfn-item:not(.mfn-current)').forEach(el => {
    el.addEventListener('click', () => {
      const idx  = parseInt(el.dataset.bcIdx);
      const item = state.breadcrumb[idx];
      if (!item) return;
      state.breadcrumb = state.breadcrumb.slice(0, idx + 1);
      renderBreadcrumbBar();
      renderMobileFooterNav();
      if (typeof item.backAction === 'function') item.backAction();
    });
  });
  // Auto-scroll à droite : montre le crumb courant au chargement
  // (sinon sur un long fil, l'utilisateur voit le début, pas où il est).
  requestAnimationFrame(() => { bc.scrollLeft = bc.scrollWidth; });
}

function renderBreadcrumbBar() {
  const bar = document.getElementById('breadcrumbBar');
  if (!bar) return;
  if (state.breadcrumb.length <= 1) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';

  const crumbs = state.breadcrumb;
  const total  = crumbs.length;
  // Afficher au plus BC_MAX_VISIBLE items en partant de la fin
  const hasEllipsis = total > BC_MAX_VISIBLE;
  const offset      = hasEllipsis ? total - BC_MAX_VISIBLE : 0;
  const visible     = crumbs.slice(offset);

  let html = hasEllipsis
    ? `<span class="bc-ellipsis" title="Historique tronqué">…</span><span class="bc-sep">›</span>`
    : '';

  visible.forEach((item, i) => {
    const realIdx  = offset + i;
    const isCurrent = realIdx === total - 1;
    const cls = 'bc-item' + (isCurrent ? ' bc-current' : '');
    if (i > 0) html += `<span class="bc-sep">›</span>`;
    html += `<span class="${cls}" data-bc-idx="${realIdx}">${esc(item.label)}</span>`;
  });

  bar.innerHTML = html;
  bar.querySelectorAll('.bc-item:not(.bc-current)').forEach(el => {
    el.addEventListener('click', () => {
      const idx  = parseInt(el.dataset.bcIdx);
      const item = state.breadcrumb[idx];
      state.breadcrumb = state.breadcrumb.slice(0, idx + 1);
      renderBreadcrumbBar();
      if (item.backAction) item.backAction();
    });
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// HEADER HEIGHT — mesure dynamique de la hauteur réelle du header
// Injecte dans :root la variable CSS --header-h, utilisée par toutes les vues
// plein-écran (calc(100dvh - var(--header-h))). Indispensable sur mobile :
// le header passe de 2 à 3 strates quand la barre de recherche s'ouvre, et
// la hauteur change selon l'orientation et la safe-area iOS.
// ══════════════════════════════════════════════════════════════════════════════
function updateHeaderHeightVar() {
  const header = document.querySelector('header');
  if (!header) return;
  const h = Math.ceil(header.getBoundingClientRect().height);
  if (h > 0) document.documentElement.style.setProperty('--header-h', `${h}px`);
}
// Première mesure dès que le DOM est parsé (header présent côté HTML statique)
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', updateHeaderHeightVar);
} else {
  updateHeaderHeightVar();
}
// Re-mesure après load complet (au cas où des polices ou images modifient la hauteur)
window.addEventListener('load', updateHeaderHeightVar);
// Re-mesure à chaque resize (orientation change, redimensionnement, viewport iOS)
let _headerResizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(_headerResizeTimer);
  _headerResizeTimer = setTimeout(updateHeaderHeightVar, 80);
});
// ResizeObserver : couvre les cas où le header change sans resize fenêtre
// (ex : recherche mobile qui s'ouvre/ferme et fait passer à 3 strates).
if (typeof ResizeObserver !== 'undefined') {
  const _headerEl = document.querySelector('header');
  if (_headerEl) new ResizeObserver(updateHeaderHeightVar).observe(_headerEl);
}

// ══════════════════════════════════════════════════════════════════════════
// BUG REPORT — Signalement + historique exportable au format Claude
// ══════════════════════════════════════════════════════════════════════════
const BUG_STORAGE_KEY = 'charchives_bug_reports';

// Charge / sauvegarde la liste depuis localStorage
function _bugLoad() {
  try { return JSON.parse(localStorage.getItem(BUG_STORAGE_KEY)) || []; }
  catch (e) { return []; }
}
function _bugSave(list) {
  try { localStorage.setItem(BUG_STORAGE_KEY, JSON.stringify(list)); }
  catch (e) { console.warn('bug save failed', e); }
}

// Détecte automatiquement le contexte courant (page, vue, filtre, viewport)
function _bugDetectContext() {
  const v = state.view || 'grid';
  const labels = {
    grid: 'Catalogue', archives: 'Archives', derive: 'Journal', trios: 'Composition',
    diorama: 'Diorama', calendar: 'Calendrier', catalogue: 'Catalogue', stats: 'Stats'
  };
  let pageLabel = labels[v] || v;
  // Sous-mode Inventaire (Grille / Constellation)
  if (v === 'grid' && state.inventoryMode === 'constellation') pageLabel += ' · Constellation';
  else if (v === 'grid') pageLabel += ' · Grille';
  // Filtre intention actif
  if (v === 'grid' && state.categoryFilter) pageLabel += ` · ${state.categoryFilter}`;

  return {
    page: pageLabel,
    view: v,
    inventoryMode: state.inventoryMode || null,
    categoryFilter: state.categoryFilter || null,
    statusFilter: state.statusFilter || null,
    typoFilter: state.typoFilter || null,
    bookmarkFilter: !!state.bookmarkFilter,
    darkMode: !!state.darkMode,
    url: window.location.href,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    userAgent: navigator.userAgent,
    timestamp: new Date().toISOString()
  };
}

// Rend le bloc contexte dans la modale signalement
function _bugRenderContext() {
  const el = document.getElementById('bugContext');
  if (!el) return;
  const ctx = _bugDetectContext();
  el.innerHTML = `
    <div class="bug-ctx-line"><span class="bug-ctx-key">Page</span><span class="bug-ctx-val">${esc(ctx.page)}</span></div>
    <div class="bug-ctx-line"><span class="bug-ctx-key">Viewport</span><span class="bug-ctx-val">${ctx.viewport}</span></div>
    <div class="bug-ctx-line"><span class="bug-ctx-key">Thème</span><span class="bug-ctx-val">${ctx.darkMode ? 'Dark mode' : 'Light mode'}</span></div>
    ${ctx.statusFilter ? `<div class="bug-ctx-line"><span class="bug-ctx-key">Statut</span><span class="bug-ctx-val">${esc(ctx.statusFilter)}</span></div>` : ''}
    ${ctx.typoFilter   ? `<div class="bug-ctx-line"><span class="bug-ctx-key">Typologie</span><span class="bug-ctx-val">${esc(ctx.typoFilter)}</span></div>` : ''}
  `;
}

// Ouvre la modale de signalement
function openBugReport() {
  const m = document.getElementById('bugReportModal');
  const desc = document.getElementById('bugReportDesc');
  if (!m) return;
  if (desc) desc.value = '';
  _bugRenderContext();
  m.hidden = false;
  setTimeout(() => desc?.focus(), 80);
}
function closeBugReport() {
  const m = document.getElementById('bugReportModal');
  if (m) m.hidden = true;
}

// Enregistre un bug
function submitBugReport() {
  const desc = (document.getElementById('bugReportDesc')?.value || '').trim();
  if (!desc) {
    document.getElementById('bugReportDesc')?.focus();
    return;
  }
  const ctx = _bugDetectContext();
  const bug = {
    id: 'bug-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    description: desc,
    ...ctx,
    status: 'open',
    selected: false
  };
  const list = _bugLoad();
  list.unshift(bug);   // plus récent en haut
  _bugSave(list);
  closeBugReport();
  // Toast de confirmation
  _bugToast(`Bug enregistré (${list.length} au total)`);
}

// Petit toast non-bloquant
function _bugToast(msg) {
  let t = document.getElementById('bugToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'bugToast';
    t.className = 'bug-toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._tid);
  t._tid = setTimeout(() => t.classList.remove('show'), 2400);
}

// ── HISTORIQUE ─────────────────────────────────────────────────────────────
function openBugHistory() {
  const m = document.getElementById('bugHistoryModal');
  if (!m) return;
  _renderBugHistory();
  m.hidden = false;
}
function closeBugHistory() {
  const m = document.getElementById('bugHistoryModal');
  if (m) m.hidden = true;
}

function _renderBugHistory() {
  const list = _bugLoad();
  const ul = document.getElementById('bugHistoryList');
  const empty = document.getElementById('bugHistoryEmpty');
  const countEl = document.getElementById('bugHistoryCount');
  if (countEl) countEl.textContent = list.length ? `(${list.length})` : '';
  if (!ul) return;
  if (!list.length) {
    ul.innerHTML = '';
    if (empty) empty.style.display = '';
    return;
  }
  if (empty) empty.style.display = 'none';
  ul.innerHTML = list.map(b => {
    const dt = new Date(b.timestamp);
    const dateStr = dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }) + ' · ' +
                    dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const statusBadge = b.status === 'resolved'
      ? '<span class="bug-badge bug-badge-resolved">Résolu</span>'
      : '<span class="bug-badge bug-badge-open">Ouvert</span>';
    return `
      <li class="bug-item${b.selected ? ' selected' : ''}${b.status === 'resolved' ? ' resolved' : ''}" data-id="${esc(b.id)}">
        <label class="bug-item-check">
          <input type="checkbox" data-bug-check="${esc(b.id)}" ${b.selected ? 'checked' : ''}>
        </label>
        <div class="bug-item-body">
          <div class="bug-item-meta">
            <span class="bug-item-page">${esc(b.page || '—')}</span>
            <span class="bug-item-date">${dateStr}</span>
            ${statusBadge}
          </div>
          <p class="bug-item-desc">${esc(b.description)}</p>
        </div>
        <div class="bug-item-actions">
          <button class="bug-item-btn" data-bug-toggle-status="${esc(b.id)}" title="${b.status === 'resolved' ? 'Marquer ouvert' : 'Marquer résolu'}">${b.status === 'resolved' ? '↺' : '✓'}</button>
          <button class="bug-item-btn bug-item-del" data-bug-del="${esc(b.id)}" title="Supprimer">×</button>
        </div>
      </li>`;
  }).join('');

  // Bind checkboxes
  ul.querySelectorAll('[data-bug-check]').forEach(cb => {
    cb.addEventListener('change', e => {
      const id = cb.dataset.bugCheck;
      const all = _bugLoad();
      const bug = all.find(x => x.id === id);
      if (bug) {
        bug.selected = cb.checked;
        _bugSave(all);
        cb.closest('.bug-item')?.classList.toggle('selected', cb.checked);
      }
    });
  });
  // Bind toggle status
  ul.querySelectorAll('[data-bug-toggle-status]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.bugToggleStatus;
      const all = _bugLoad();
      const bug = all.find(x => x.id === id);
      if (bug) {
        bug.status = bug.status === 'resolved' ? 'open' : 'resolved';
        _bugSave(all);
        _renderBugHistory();
      }
    });
  });
  // Bind delete
  ul.querySelectorAll('[data-bug-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.bugDel;
      const all = _bugLoad().filter(x => x.id !== id);
      _bugSave(all);
      _renderBugHistory();
    });
  });
}

// Sélection / désélection en masse
function _bugSelectAll(state_) {
  const all = _bugLoad();
  all.forEach(b => { b.selected = state_; });
  _bugSave(all);
  _renderBugHistory();
}

// Export sélection au format Claude (copie dans le presse-papiers)
async function exportBugsToClaude() {
  const all = _bugLoad();
  const selected = all.filter(b => b.selected);
  if (!selected.length) {
    _bugToast('Sélectionne au moins un bug à envoyer.');
    return;
  }
  const lines = [
    '# Bugs à corriger — Charchives',
    '',
    `${selected.length} bug${selected.length > 1 ? 's' : ''} signalé${selected.length > 1 ? 's' : ''} par Charlotte.`,
    'Chacun inclut le contexte automatiquement détecté au moment du signalement.',
    '',
    '---',
    ''
  ];
  selected.forEach((b, i) => {
    const dt = new Date(b.timestamp);
    lines.push(`## Bug ${i + 1} — ${b.page || '—'}`);
    lines.push('');
    lines.push(`**Description** : ${b.description}`);
    lines.push('');
    lines.push('**Contexte** :');
    lines.push(`- Page : ${b.page || '—'}`);
    lines.push(`- Vue : ${b.view || '—'}${b.inventoryMode ? ` (${b.inventoryMode})` : ''}`);
    if (b.categoryFilter) lines.push(`- Intention : ${b.categoryFilter}`);
    if (b.statusFilter)   lines.push(`- Statut filtre : ${b.statusFilter}`);
    if (b.typoFilter)     lines.push(`- Typologie : ${b.typoFilter}`);
    lines.push(`- Thème : ${b.darkMode ? 'Dark mode' : 'Light mode'}`);
    lines.push(`- Viewport : ${b.viewport}`);
    lines.push(`- Date : ${dt.toLocaleString('fr-FR')}`);
    lines.push('');
    lines.push('---');
    lines.push('');
  });
  const text = lines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    _bugToast(`${selected.length} bug${selected.length > 1 ? 's' : ''} copié${selected.length > 1 ? 's' : ''} dans le presse-papiers — colle-les dans Claude après "bug*".`);
  } catch (e) {
    // Fallback : ouvre une textarea pour copie manuelle
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '50%'; ta.style.left = '50%';
    ta.style.transform = 'translate(-50%,-50%)';
    ta.style.width = '80vw'; ta.style.height = '60vh';
    ta.style.zIndex = '99999';
    document.body.appendChild(ta);
    ta.select();
    _bugToast('Sélectionne le texte et copie-le manuellement.');
    setTimeout(() => ta.remove(), 30000);
  }
}

// Bind événements bug report (idempotent — peut être appelé plusieurs fois)
function _bindBugReport() {
  const fab = document.getElementById('bugReportBtn');
  // Si le DOM n'est pas encore prêt, on retente au prochain tick
  if (!fab) {
    setTimeout(_bindBugReport, 200);
    return;
  }
  // Anti double-bind
  if (fab._bugBound) return;
  fab._bugBound = true;

  // Bouton flottant : clic court = signaler, clic long / Shift+clic = historique
  let pressTimer = null;
  let longPressed = false;
  fab.addEventListener('click', e => {
    if (longPressed) { longPressed = false; return; }
    if (e.shiftKey) openBugHistory();
    else openBugReport();
  });
  fab.addEventListener('mousedown', () => {
    pressTimer = setTimeout(() => { longPressed = true; openBugHistory(); }, 600);
  });
  fab.addEventListener('mouseup', () => { clearTimeout(pressTimer); });
  fab.addEventListener('mouseleave', () => { clearTimeout(pressTimer); });
  // Right-click = historique direct
  fab.addEventListener('contextmenu', e => { e.preventDefault(); openBugHistory(); });
  // Bouton historique dédié (à côté de l'insecte)
  document.getElementById('bugHistoryBtn')?.addEventListener('click', openBugHistory);
  // Modale signalement
  document.getElementById('bugReportClose')?.addEventListener('click', closeBugReport);
  document.getElementById('bugReportCancel')?.addEventListener('click', closeBugReport);
  document.getElementById('bugReportSubmit')?.addEventListener('click', submitBugReport);
  document.getElementById('bugReportModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeBugReport();
  });
  // Modale historique
  document.getElementById('bugHistoryClose')?.addEventListener('click', closeBugHistory);
  document.getElementById('bugHistoryModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeBugHistory();
  });
  document.getElementById('bugHistorySelectAll')?.addEventListener('click', () => {
    const all = _bugLoad();
    const allSelected = all.length > 0 && all.every(b => b.selected);
    _bugSelectAll(!allSelected);
  });
  document.getElementById('bugHistoryClear')?.addEventListener('click', async () => {
    if (!await _ask('Chasser toutes les bestioles\u00a0? Cette action est sans retour.', { ok: 'Oui, chasser', cancel: 'Non' })) return;
    _bugSave([]);
    _renderBugHistory();
  });
  document.getElementById('bugHistoryNew')?.addEventListener('click', () => {
    closeBugHistory();
    openBugReport();
  });
  document.getElementById('bugHistoryDelete')?.addEventListener('click', () => {
    const all = _bugLoad();
    const remaining = all.filter(b => !b.selected);
    if (remaining.length === all.length) {
      _bugToast('Sélectionne au moins un bug à supprimer.');
      return;
    }
    _bugSave(remaining);
    _renderBugHistory();
  });
  document.getElementById('bugHistoryExport')?.addEventListener('click', exportBugsToClaude);
  // Échap ferme les modales bug
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('bugReportModal')?.hidden) closeBugReport();
    else if (!document.getElementById('bugHistoryModal')?.hidden) closeBugHistory();
  });
}
// ── Header : Sélection (objets épinglés *) + leurs PNG en vignettes ─────────
// Les vignettes « s'ajoutent » à côté du bouton à chaque objet épinglé ;
// clic sur une vignette = fiche objet, clic sur Sélection = filtre Inventaire.
let _headerPinsKey = '';
let _headerPinsPrevIds = new Set(); // V29 — pour détecter les ajouts → animation
function _renderHeaderSelection() {
  const pinned = state.collections.filter(c => c && c.bookmarked && c.type !== 'note' && c.type !== 'journal-photo');
  const btn = document.getElementById('headerSelBtn');
  const cnt = document.getElementById('headerSelCount');
  const box = document.getElementById('headerPins');
  if (btn) btn.classList.toggle('active', !!state.bookmarkFilter);
  if (cnt) cnt.textContent = String(pinned.length);
  if (!box) return;
  // Uniquement des PNG sans fond (cutout ou PNG dont la transparence est
  // vérifiée) — jamais la photo d'origine avec son fond. Les PNG pas encore
  // vérifiés le sont ici ; la vignette apparaît dès que c'est confirmé.
  pinned.forEach(c => (c.photos || []).forEach(p => {
    if (p && p.toLowerCase().endsWith('.png') && !_dioAlphaCache.has(p)) {
      _dioCheckTransparent(p).then(() => _renderHeaderSelection());
    }
  }));
  // V29 — colonne latérale droite : jusqu'à 30 vignettes empilées verticalement.
  const _mobile = window.innerWidth <= 520;
  const shown = pinned.map(c => ({ c, ref: _dioPhotoFor(c) })).filter(x => x.ref).slice(0, _mobile ? 30 : 30);
  const key = shown.map(x => x.c.id + ':' + x.ref).join('|');
  if (key === _headerPinsKey) return;          // pas de re-rendu inutile à chaque render()
  const prevIds = _headerPinsPrevIds;
  const newIds  = new Set(shown.map(x => x.c.id));
  _headerPinsKey = key;
  _headerPinsPrevIds = newIds;
  box.innerHTML = shown.map(({ c, ref }) => {
    const justAdded = !prevIds.has(c.id) && prevIds.size > 0; // pas au boot
    return `<button type="button" class="header-pin-thumb${justAdded ? ' pin-just-added' : ''}" data-id="${esc(c.id)}" title="${esc(c.name || 'Sans titre')}">
      <img src="${esc(photoUrl(ref))}" alt="${esc(c.name || '')}" loading="lazy" draggable="false">
    </button>`;
  }).join('');
}
function _bindHeaderPin() {
  const btn = document.getElementById('headerSelBtn');
  if (!btn || btn._bound) return;
  btn._bound = true;
  btn.addEventListener('click', e => {
    e.preventDefault();
    state.bookmarkFilter = !state.bookmarkFilter;
    if (state.bookmarkFilter) state.statusFilter = ''; // exclusif avec status
    if (state.bookmarkFilter && state.view !== 'grid') setView('grid');
    render();
  });
  document.getElementById('headerPins')?.addEventListener('click', e => {
    const t = e.target.closest('.header-pin-thumb');
    if (t && typeof openDetail === 'function') openDetail(t.dataset.id);
  });
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _bindHeaderPin);
} else {
  _bindHeaderPin();
}

// Bind après que le DOM soit complètement parsé : les éléments bug-report
// sont en fin de body, APRÈS la balise <script src="app.js"> du milieu de body.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _bindBugReport);
} else {
  // Si déjà chargé (rare ici), on bind directement.
  // window.load garantit que TOUT (scripts différés, etc.) est prêt.
  window.addEventListener('load', _bindBugReport);
  // Retry après un tick si l'élément n'existe pas encore
  setTimeout(() => {
    if (!document.getElementById('bugReportBtn')?._bugBound) _bindBugReport();
  }, 100);
}

init();
