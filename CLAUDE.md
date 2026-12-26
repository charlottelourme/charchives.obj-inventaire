# Charchives · OBJ — Brief technique pour Claude

> **À lire en premier dans toute nouvelle conversation.**
> Ce fichier est la mémoire long-terme du projet. Mets-le à jour quand des
> décisions structurantes changent (sections "État actuel" et "TODO").

---

## 1. Identité du projet

**Charchives · OBJ** est une web app personnelle d'archive d'objets de brocante
appartenant à Charlotte. Esthétique éditoriale brutaliste, type "carnet de bord
muséal". L'utilisatrice est seule à utiliser l'app (pas de multi-comptes).

**URL prod :** https://charchives-obj-inventaire.onrender.com/

---

## 2. Stack & déploiement

- **Frontend** : Vanilla JS (PAS de React, PAS de framework), HTML, CSS
  - Un seul fichier `public/app.js` ~11700 lignes — **partagé par les deux portes**
  - Un seul fichier `public/style.css` ~13900 lignes — **partagé par les deux portes**
- **Architecture « Deux Portes »** (Single Source of Truth) : deux points d'entrée HTML,
  même `app.js` + même `style.css` + même API.
  - `public/index.html` → Front-Office public (`<body data-app-role="public">`) : vitrine,
    consultation seule + Panier. Pas de ⚙, pas de + objet, pas d'historique bugs, pas de
    Diorama ; footer-tools (Calendrier/Catalogue/Stats/exports) masqués.
  - `public/admin.html` → Back-Office privé (`<body data-app-role="admin">`) : laboratoire
    complet (ajout, édition, exports, Diorama, Calendrier, Stats, Catalogue).
  - **Adaptation JS** : en tête de `app.js`, `APP_ROLE` / `IS_ADMIN` (lus sur `data-app-role`)
    + helper `on(id, evt, fn)` = `addEventListener` tolérant à l'absence de l'élément.
    Les bindings/init réservés au Back sont sous `if (IS_ADMIN) { … }`.
  - **Adaptation CSS** : `body[data-app-role="public"] .admin-only { display:none }` et
    `body[data-app-role="admin"] .public-only { display:none }` (en tête de `style.css`).
  - **Sécurité API** : middleware `requireAuth` monté sur `/api` (`server.js`) — les
    `GET` restent publics (le Front lit), toute écriture (`POST/PUT/PATCH/DELETE`) exige
    le secret `ADMIN_PASSWORD` (variable d'env Render) via l'en-tête `X-Admin-Password`.
    Côté Back, le cadenas (`#adminLockBtn`) saisit le mot de passe → stocké en
    `sessionStorage` (`charchives_admin_token`), injecté par `_apiFetch` ; un 401
    redéclenche la saisie et retente. Si `ADMIN_PASSWORD` n'est pas défini, les écritures
    restent ouvertes (confort dev) avec un avertissement au démarrage du serveur.
    ⚠️ **À faire sur Render** : définir `ADMIN_PASSWORD` pour activer la protection.
    Note : les exports GET (`/api/export*`) restent publics (durcissement optionnel à venir).
- **Backend** : Node Express (`server.js`) + Cloudinary pour photos
- **Storage** : JSON `data/collections.json` côté serveur, IndexedDB côté client (Diorama)
- **Bibliothèques** : D3.js (CDN) pour la Constellation, rien d'autre
- **PWA** : Service Worker `public/sw.js` — bumper `CACHE_NAME` à chaque modif
- **Auto-deploy** : hooks git auto-commit/push → Render redeploy ~30s

---

## 3. Architecture des vues principales

| Vue | URL implicite | Description |
|---|---|---|
| **Inventaire** | `state.view = 'grid'` | Galerie principale des objets. Toggle Grille / Constellation |
| **Journal** (ex-Dérive) | `state.view = 'derive'` | Moodboard statique : notes + photos contexte + objets opt-in |
| **Triptyque** | `state.view = 'trios'` | 4 onglets : Collisions / Affinités / Assemblage / Aléatoire |
| **Diorama** | `state.view = 'diorama'` | Canvas collage avec IndexedDB (20 slots décor + temp) |
| **Oracle** | `state.view = 'oracle'` | Lentille expérimentale (en construction) |
| Calendrier / Catalogue / Stats | secondaires | Accès via footer ou navigation |

### Inventaire — modes
- `state.inventoryMode = 'grid'` : cartes complètes avec halos colorés
- `state.inventoryMode = 'constellation'` : clusters D3 par affinité (Intention / Matière / Identité)

### Journal — sources de contenu
- Notes (`type: 'note'`) — créées exclusivement depuis le Journal
- Photos contexte (`type: 'journal-photo'`) — uploadées depuis le Journal, n'apparaissent JAMAIS dans Inventaire
- **Journal et Inventaire sont totalement étanches** : aucun objet de l'Inventaire n'apparaît dans Journal (le flag `c.inJournal` et son toggle sur les cartes ont été retirés)

### Triptyque — sources des onglets
- **Collisions** : tout l'Inventaire (logique "Hasard Contrôlé")
- **Affinités** : tout l'Inventaire (Monochrome / Même Époque / Même Matière — "Clash Visuel" supprimé)
- **Assemblage** : `c.bookmarked === true` (sélection manuelle via `*` sur les cartes)
- **Aléatoire** : `c.itemStatus === 'Disponible'` (Inventaire dispo, pioche random)

---

## 4. Règles typographiques (sacrées)

**Police unique : Compagnon (Velvetyne)** — auto-hébergée via `@font-face` dans `style.css` (ligne ~1), fichiers dans `public/fonts/`. Plus de Google Fonts. Fallback `monospace`.

| Variante | Fichier | Poids | Style | Usage |
|---|---|---|---|---|
| Light | `Compagnon-Light.woff2` | 300 | normal | Textes longs, descriptions |
| Roman | `Compagnon-Roman.woff2` | 400 | normal | Pills, boutons, labels, données, **typo de base** |
| Italic | `Compagnon-Italic.woff2` | 400 | italic | Concepts, citations, liens narratifs |
| Medium | `Compagnon-Medium.woff2` | 500 | normal/italic | Onglets gros titres (24px desktop / 20px mobile) |
| Bold | `Compagnon-Bold.woff2` | 700 | normal | Réservé aux titres exceptionnels |

**Charte états** (sacrée) :
- Seule la couleur change. **Jamais** font-weight, size, fond, contour qui change entre idle/hover/active.
- Trois niveaux : `--text-3` (idle) → `--text-2` (hover) → `--text` (actif/focus)
- **Aucune majuscule** dans l'UI. Pas de `text-transform: uppercase`. Casse normale partout.

**Précache PWA** dans `sw.js` : les 5 fichiers Compagnon-*.woff2 (rendu instantané au 2e load).

---

## 5. Esthétique globale

### Brutalisme
- `border-radius: 0` partout (règle universelle au début de style.css)
- **Exceptions** : dots ronds (statut, bookmark), thumb des switches (rond)
- `box-shadow: none` sur les modales (flat design)
- Bordures fines (`1px solid var(--border-light)`)

### Halos cartes (Soft Block)
- `.card::before` : rectangle flou coloré qui **déborde** de la carte
  - `top: -8px; bottom: -16px; left: -4%; right: -4%`
  - `filter: blur(20px); opacity: 0.85`
- Couleur = `var(--verbe-accent)` (couleur de l'intention de l'objet)
- **Inventaire desktop sans verbe actif** : halo gris (`#F4F4F5` clair / `#27272A` dark)
- **Inventaire desktop hover** : halo coloré
- **Pages Intentions desktop** : halo coloré permanent
- **Mobile partout** : halo coloré permanent (pas de hover tactile)

### Fond de page (calques `#bgLayers` fixed `z-index: -1`)
1. `.bg-base` : blanc `#ffffff` clair / `rgb(9,9,11)` dark
2. `.bg-radial` : double dégradé latéral injecté par JS sur les pages Intention
   ```js
   `linear-gradient(to right, ${edgeColor} 0%, ${edgeColor} 8%, transparent 25%, transparent 75%, ${edgeColor} 92%, ${edgeColor} 100%)`
   ```
3. `.bg-grain` : SVG `fractalNoise` opacity 8% — texture papier subtile

### Grain sur les cartes
- `.card-grain` div injecté dans chaque carte
- SVG fractalNoise locally, opacity 12% en clair / 18% en dark
- `mix-blend-mode: multiply` (clair) / `overlay` (dark)

---

## 6. Palettes de couleurs

### Light mode
```css
--bg: #FAFAF8;          /* fond page */
--surface: #ffffff;
--border: #C4C0B8;
--border-light: #E8E4DE;
--text: #1A1A1A;
--text-2: #3F3F46;
--text-3: #52525B;
```

### Dark mode (zinc-based)
```css
--bg: #0a0a0a;          /* zinc-950 */
--surface: #18181B;     /* zinc-900 */
--border: #27272A;      /* zinc-800 */
--text: #F4F4F5;        /* zinc-100 */
--text-2: #D4D4D8;      /* zinc-300 */
--text-3: #A1A1AA;      /* zinc-400 */
```

### Palette "Matières Brutes" (7 duotones d'intentions)
Bouton "Appliquer" dans Paramètres → Intentions. Mappe sur les 7 premiers verbes.

| Nom | bgColor (clair) | textColor (foncé) | Vibe |
|---|---|---|---|
| Ocre | `#F5E6D3` | `#B05B3F` | Terre cuite |
| Sauge | `#E3E8E3` | `#556B58` | Verre dépoli |
| Indigo | `#E1E6EB` | `#2A3F54` | Encre / Cyanotype |
| Plâtre | `#F3E8E4` | `#9A6A61` | Céramique / Peau |
| Safran | `#F7EFE1` | `#C49A52` | Papier vieilli |
| Ardoise | `#E5E5E7` | `#4A4D59` | Métal / Pierre |
| Améthyste | `#E8E2E6` | `#6B4C5A` | Cuir / Velours |

---

## 7. Conventions de code

### État global : objet `state`
```js
state = {
  view: 'grid',                  // 'grid' | 'derive' | 'trios' | 'diorama' | ...
  inventoryMode: 'grid',         // 'grid' | 'constellation'
  collections: [],               // tous les objets, notes, journal-photos
  categoryFilter: '',            // intention sélectionnée (ex: 'Porter')
  statusFilter: '',              // 'Disponible' | 'Vendu' | etc.
  bookmarkFilter: false,         // pill "Sélection" actif ?
  searchQuery: '',
  attrFilters: { matieres, origine, couleurs, ... },
  settings: {...},               // verbes, palettes, labels
  darkMode: false,
  diorama: {...},                // état du collage Diorama
  breadcrumb: [...]              // fil d'Ariane historique
};
```

### Types d'items dans `state.collections`
- `type === 'item'` (par défaut) : objet d'inventaire
- `type === 'note'` : note intercalaire (Journal uniquement)
- `type === 'journal-photo'` : photo de contexte (Journal uniquement)

### Flags importants sur les objets
- `c.bookmarked` (boolean) : sélectionné via `*` → utilisé par Triptyque Assemblage
- `c.inJournal` (boolean) : **DÉPRÉCIÉ** — n'a plus d'effet (Journal étanche depuis v450+)
- `c.itemStatus` : 'Disponible' | 'Vendu' | 'Pas à vendre' | 'Brouillon'
- `c.category` : nom de l'intention (ex: 'Porter', 'S'entourer')

### CSS variables dynamiques (injectées par JS)
- `--verbe-accent` : couleur principale de l'intention (bgColor du verbe)
- `--verbe-text` : couleur "TEXTE" du duotone (telle que définie en Paramètres)
- `--verbe-dark` : la moins lumineuse des deux (calculée via `_luminance`)
- `--verbe-light` : la plus lumineuse des deux
- `--card-halo` : variante alpha du halo
- `--page-verbe-strong` / `--page-verbe-mid` / `--page-verbe-soft` : dégradé latéral page Intention
- `--grid-cols` : nb colonnes (slider zoom + media queries) — **PARTAGÉE Inventaire ↔ Journal**

### ⚠️ Règle d'unité Inventaire ↔ Journal
**La grille Journal calque EXACTEMENT la grille Inventaire** (mêmes column-count, mêmes
gaps, mêmes paddings, mêmes margin-bottom items). Toute modification visuelle de la
grille Inventaire (`.grid` / `.grid .card` dans style.css §"Grid — Masonry assumé") doit
être répercutée à l'identique sur `#deriveView #galleryGrid.journal-mode` et `.journal-item`.
- Source de vérité : `.grid` et `.grid .card` (style.css ligne ~938)
- Miroir : `#deriveView #galleryGrid.journal-mode` et `.journal-item` (style.css ligne ~3630)
- Le slider zoom (`_applyGridCols`) modifie `--grid-cols` au niveau `:root` → propagé
  automatiquement aux deux grilles via `var(--grid-cols, 4)`

### Functions clés
- `render()` : renderer principal (branche selon state.view)
- `renderGrid(items)` : grille Inventaire
- `renderInventoryConstellation(items)` : injecte canvas + appelle `renderConstellation()`
- `renderConstellation(items)` : D3 force-directed (clusters par affinité)
- `renderJournal(items)` : moodboard masonry statique
- `renderTrios()` + `_renderTriosManualState()` + `_renderTriosAleatoireState()`
- `renderDiorama()` : canvas avec IndexedDB
- `setView(v)` : bascule de vue + reset filtres si nécessaire
- `applyVerbePageTheme()` : injecte le dégradé latéral sur les pages Intention
- `toggleBookmark(id)` / `toggleJournal(id)` / `toggleDarkMode()`

---

## 8. Architecture mobile

### Header 3 strates (max-width: 520px)
1. **Ligne 1** (40-44px) : Logo gauche + Actions droite (⚙ ◑ + Ajouter)
2. **Ligne 2** (40px) : Navigation sérif italique justify-between (Inventaire / Journal / Triptyque / Diorama)
3. **Ligne 3** (44px) : Recherche pleine largeur

### Mobile Action Bar (sous header sur Inventaire)
- Compteur "X objets" gauche (Compagnon Roman)
- **Toggle 1 / 2 colonnes** (`#mabColsToggle`) au centre — persiste via `localStorage.charchives_mobile2cols`
- Bouton "+ Filtres" droite (ouvre bottom sheet)

### Swipe cartes mobile
- `.card-swipe-container` avec `scroll-snap-type: x mandatory` (sur `<768px`)
- Slide 1 : image principale (`.img-standard` + `.img-cutout`)
- Slide 2 : poème (description) sur fond `--verbe-light`
- Slides 3+ : autres photos de l'objet, PNG inclus

### Bottom sheet Filtres
- `#filtersSheet` slide-up depuis le bas
- 3 sections : Intention (pills) / Statut (pills) / Trier (select)
- Overlay noir 45% pour fermer

### Mobile footer nav (`#mobileFooterNav`)
- Fixed bottom-0
- Flèche retour (gauche) + breadcrumb sérif italique (centre) + dark mode toggle (droite)

### Hamburger drawer
- `#hamburgerDrawer` slide-in droite
- Items : + Ajouter, Note, Paramètres, Mode sombre, À propos
- Couvre le rôle des `header-actions` cachées sur mobile

### Anti-zoom iOS Safari
- Tous inputs `font-size: 16px` minimum sur mobile
- Viewport : `<meta name="viewport" content="..., maximum-scale=1, user-scalable=no, viewport-fit=cover">`

---

## 9. Workflow conversations dédiées

Pour ne pas surcharger le contexte, on travaille dans **plusieurs conversations
parallèles**, chacune dédiée à un sujet :

| # | Conversation | Sujet |
|---|---|---|
| 1 | **Esthétique** | Typo, halos, grain, dark mode calibration |
| 2 | **Mobile** | 3 strates, bottom sheet, bandeaux, footer |
| 3 | **Inventaire & Constellation** | Grille + clusters D3 |
| 4 | **Journal** | Moodboard, photos contexte, notes |
| 5 | Triptyque | 4 onglets, logique compositions (futur) |
| 6 | Diorama | Canvas collage + IndexedDB (futur) |
| 7 | Fiche objet | Modale détail, édition (futur) |
| 8 | Paramètres | Panneau settings, palettes (futur) |

**Règle d'ouverture** : chaque nouvelle conversation commence par
`"Lis /CLAUDE.md à la racine du projet pour le contexte."`

---

## 10. État actuel (v410+)

### ✅ Acquis stables
- **Typo unifiée Compagnon** (Velvetyne) auto-hébergée — fin de Cormorant/Cutive Mono/Feroniapi
- **Header 2 lignes** : Ligne 1 = logo gauche + recherche + actions ; Ligne 2 = nav principale (Inventaire/Journal) + nav expérimentale (Triptyque · Diorama · Oracle)
- **Bandeau Inventaire 3 strates** :
  - Strate 1 (sous le header, gauche) : `N objets   Plus récent ▾   Tous ▾` + slider zoom à droite
  - Strate 2 (centrée, italic 24px) : `Objets ▾    Intentions ▾`
  - Strate 3 (centrée, Roman 13px) : `Grille    Constellation` (sans séparateur)
- **Dropdown Intentions** : verbes en grille 3 colonnes, typo Compagnon italic 24px
- **Dropdown Objets** : filtres Identité/Matière/Couleur/Ambiance/Usages en haut + Index typologies (A→Z) en dessous
- **Grille = CSS Grid** (`grid-template-columns: repeat(var(--grid-cols), 1fr)`), plus de CSS Columns. Pré-tick D3 sur Constellation pour éviter l'animation au chargement.
- **PNG détouré auto-image-principale en Dark Mode** (`.img-cutout` swap via CSS, scopé à `#gridView .grid`). Photo standard intacte en Light Mode.
- **Card-poem-overlay** : duotone INVERSÉ (fond `--verbe-light` clair, texte `--verbe-dark` foncé), posé à côté de la carte (`left: calc(100% + 16px)`), pas de chevauchement. Flip à gauche pour les cartes du bord droit du viewport.
- **Modale Cropper** : switch — la fiche objet est cachée (display:none) pendant le recadrage, restaurée à la fermeture. État du DOM préservé (champs intacts).
- **Footer** : socle opaque `var(--bg)` avec breadcrumb + tools inversés (Calendrier/Catalogue/Stats à gauche, Exports à droite). Pas de transparence ni de blur.
- **Charte UI Triptyque appliquée à Inventaire** : selects `select-minimal` avec ▾ SVG inline 6×4px, états couleur seule (text-3/text-2/text), pas d'uppercase, pas de bordures.
- **Mobile** : toggle 1/2 colonnes dans `.mobile-action-bar`, swipe horizontal sur cartes (`scroll-snap-type: x mandatory`), poème slide accessible dans le swipe.
- **Cloudinary configuré** (`CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET` sur Render) + safeguard prod (`requireCloudinaryInProd` middleware) → photos pérennes.
- **Analyse IA — modèles auto-découverts** (`getVisionModels` dans `server.js`) : catalogues Groq/Gemini/OpenRouter interrogés (cache 6 h), modèles retirés écartés, successeurs ajoutés, 404 → écarté 24 h. Forçage : env `AI_VISION_MODELS`. Diagnostic : `GET /api/ai-health`. Ne JAMAIS remettre une liste de modèles figée.
- **Détourage** : Cloudinary `background_removal` d'abord (`/api/enhance-photo`, PNG ré-uploadé en asset propre), @imgly navigateur en secours. Aperçu dans `.cutout-card` à côté de la photo principale (Retoucher / Re-détourer / Retirer). Éclat (`_boostEclat`) sur chaque nouvelle photo : balance des blancs auto (pixels clairs les moins colorés = référence du blanc) + éclat doux (+2 % lum, +4 % contraste, +3 % sat). Ne pas remonter la saturation : ça jaunit.
- **Grain sur les PNG de la pluie** : `.rain-grain` masqué à la silhouette (`mask-image` = le cutout).
- **Mode Note retiré du header** (note uniquement dans Journal). Mode Ambiance retiré de la fiche objet.
- **Clavier (V27)** : étiquettes de navigation et de Composition = vrais `<button>` + `aria-current` ;
  objets de la pluie focalisables (Entrée/Espace ouvre la fiche) ; fiche objet `role="dialog"`,
  focus piégé, retour du focus sur l'objet, `alt` = titre. Helpers `_trapTab`, `_focusables`,
  `_setTabActive`. Atelier mobile : bouton ☰ `#hamburgerBtn` → tiroir (Paramètres, cadenas, + lot).

### 🔧 À raffiner (sujets des futures conversations)
- **Constellation** : optimiser la distribution full-width des clusters (padX réduit, faire respirer)
- **Oracle** : view en construction (concept à définir)
- **Triptyque** : sauvegarde compositions, partage
- **Diorama** : exports
- **Fiche objet** : refonte modale, édition inline
- **Paramètres** : UX, drag-and-drop pour réordonner les intentions
- **Photos cassées** : route `/api/photos/orphans` à créer pour lister/nettoyer les refs mortes (anciennes uploads pré-Cloudinary)

---

## 11. Procédure pour modifier le code

1. **Lire** `CLAUDE.md` (toi, Claude)
2. **Identifier** la zone concernée dans `app.js` ou `style.css`
3. **Modifier** via Edit (préférer) ou Write (uniquement nouveau fichier)
4. **Bumper** `public/sw.js` `CACHE_NAME = 'charchives-vXXX'` à chaque modif
5. **Vérifier** : pas d'erreur de syntaxe (`node -c public/app.js`)
6. **Indiquer** la version de cache + un récap de ce qui a changé

L'auto-deploy git pousse en ~30s. Hard-refresh (Cmd+Shift+R) ou Unregister du SW pour voir.

---

## 12. Anti-patterns à éviter

- ❌ Ne **JAMAIS** ajouter `?.` partout pour cacher des bugs — comprendre la cause
- ❌ Ne **JAMAIS** dupliquer une règle CSS sans s'assurer que l'ancienne est neutralisée
- ❌ Ne **JAMAIS** utiliser de syntaxe Tailwind dans des `style=""` inline (rgba/hex strict)
- ❌ Ne **JAMAIS** appeler `getElementById('x').addEventListener` sans `?.` — l'élément peut être absent
- ❌ Ne **JAMAIS** ajouter d'emojis dans le code sauf demande explicite
- ❌ Ne **JAMAIS** créer de nouveaux fichiers `.md` sans demande explicite (sauf CLAUDE.md)
- ❌ Ne **JAMAIS** changer la palette de couleurs ou la typo sans accord explicite

---

## 13. Ajouts du 24/12/2026 (non publiés tant que Charlotte n'a pas dit oui)

- **Publication automatique EN PAUSE** : le réglage (hook) de `.claude/settings.local.json`
  est rangé sous la clé `_publication_auto_en_pause` ; l'original est sauvegardé dans
  `.claude/publication-auto-sauvegarde.json`. Publier = commit + push manuels, après accord.
- **Nom unique : chacharlatan** (titre d'onglet, icône téléphone, manifest, valeurs par défaut).
- **Brouillons invisibles sur la vitrine** (`init()` filtre `itemStatus === 'Brouillon'` hors admin).
- **Partie privée réservée à l'atelier** : `GET /api/collections` et `/api/export` retirent
  `private` sans mot de passe ; `_apiFetch` envoie le mot de passe aussi sur les lectures ;
  `_refreshPrivateData()` après déverrouillage ; `saveCollection` n'envoie pas un `private`
  vide pour une fiche chargée sans sa partie privée.
- **Nouveaux fichiers (admin.html uniquement)** :
  - `public/ajout-lot.js` — bouton « + lot » : une photo = un brouillon ; IA, nappe blanche, détourage ;
    prix du lot partagé (lecture « 2.400 », « 1.200,50 »). Vues : `cutout` = détouré,
    `photos[0]` = nappe blanche, `photos[1]` = photo d'origine.
  - `public/etiquettes.js` — « Étiquettes » (pied de page / menu) : A4 en 8, 12 ou 24 cartes, aperçu = impression.
  - `public/lasso.js` — bouton « Lasso » dans la carte PNG détouré de la fiche objet.
- **Retouche IA « nappe blanche »** : route `POST /api/retouch-photo` (Gemini image,
  modèles via env `RETOUCH_MODELS`). La clé Gemini actuelle est gratuite → quota 0 pour les
  images : la version simple (PNG détouré sur fond blanc + ombre) prend le relais.

### Décisions de Charlotte et suites (24/12/2026, à reprendre dans la conversation dédiée)
- **Vue « mise en scène » = sa propre photo** (photo d'origine en situation), pas une image IA.
  L'ajout en lot la range déjà en `photos[1]`.
- **Retouche IA nappe blanche** : elle veut un coût **limité**. Pistes : plafond intégré au site
  (ex. nombre de retouches par mois, compteur côté serveur) avant d'activer le paiement Gemini ;
  ou retouche Cloudinary (gen_background_replace) sur ses crédits gratuits, qui ne peuvent pas
  dépasser. Claude ne retouche pas d'images. À tester sur Render (clés Cloudinary uniquement là-bas).
- **Journal** : supprimer les 2 pense-bêtes visibles du public (« Ajd : journal back-office… » et
  « all imports : vignette blanche + grain… ») — elle a dit oui ; à faire depuis l'atelier
  déverrouillé (pas de mot de passe côté Claude).
- **Journal ↔ objets** : elle veut une **case à cocher sur ses objets (admin)** pour choisir ceux
  qui apparaissent dans le Journal. Attention : `c.inJournal` a été retiré volontairement
  (Journal « étanche », §3) — c'est un changement de règle à valider avec elle.
- Rappel : « publie » = mettre en ligne (commit + push → Render). Toujours demander avant.

---

## 14. Caractères du projet (boussole permanente)

Trois caractères fondateurs, à tenir dans TOUT ce qui touche le projet — code,
textes UI, descriptions auto, messages d'erreur, noms de boutons, placeholders :

- **Poésie** · nommer bref, évocateur, sensoriel. Fragments nominaux autorisés.
  Jamais « semble », « paraît », « supposé ». Affirmer ou se taire.
- **Subtilité** · préférer le ton discret à l'effet. Un hover = changement de
  couleur seul (pas de poids, pas de bordure qui apparaît). Le halo colore sans
  crier.
- **Rigueur** · cohérence totale, une règle partout. Une typo, un style
  d'étiquette, un comportement d'état actif. Pas de doublon, pas d'exception
  sans raison.

Trois caractères complémentaires, ajoutés le 26/12/2026 :

- **Humour** · un mot qui fait sourire est meilleur qu'un mot correct. Les
  titres d'objets sont déjà joueurs (« Pain punk », « Lézard rond »). Les
  textes auto, les messages système, les vides doivent respirer cet esprit —
  jamais corporate, jamais plat.
- **Ironie** · nommer sans grandiloquence, désamorcer le solennel. Un « Sans
  titre » vaut mieux qu'une « Œuvre anonyme ». Les boutons parlent clair et
  un peu de travers (« Patiente… » plutôt que « Chargement en cours »).
- **Décalage** · surprendre dans le détail. Une étiquette brutaliste avec une
  accroche poétique. Une pluie d'objets qui flotte. Un bouton « + lot » qui
  ne dit pas « Batch upload ». Jamais la convention attendue. Si c'est trop
  sage, c'est raté.

**Règle de rédaction automatique** (messages système, descriptions IA, erreurs,
placeholders) : jamais « Chargement en cours », « Veuillez patienter »,
« Une erreur est survenue », « Erreur inconnue ». Préférer « Patiente… »,
« Ça rame un peu », « Ça a glissé », « Rien à voir ici » — accordé au ton
poème-brocante du projet.

---

## 15. Skills piliers (à consulter à chaque étape structurante)

Trois skills Claude installées comme **boussole design permanente**. Claude
doit les mobiliser automatiquement aux moments suivants :

- **Design** (`accessibility-review`, `design-critique`, `ux-copy`) ·
  - avant chaque release majeure → lancer `accessibility-review`
  - après toute refonte visuelle significative → lancer `design-critique`
  - sur tout nouveau texte UI → consulter `ux-copy`
- **Design Council** (Jony Ive · Dieter Rams · Zaha Hadid · Bjarke Ingels ·
  Don Norman) ·
  - dès qu'un parti pris esthétique hésite entre deux directions → consulter
    le panel avant de trancher.
- **inhabited design** (Verbalized Sampling) ·
  - avant de construire une nouvelle page ou un composant structurant →
    expliciter la voix du designer, les contraintes, les sites à NE PAS
    ressembler. Protection contre la dérive vers le Tailwind standard.

Claude peut les lancer de lui-même ; Charlotte peut les invoquer par
`/design-critique`, `/accessibility-review`, `/design-council`, etc.

---

## 16bis. Synchro locale ↔ prod (règle sacrée)

- **Avant tout travail** : snapshot prod frais via
  `curl -s https://charchives-obj-inventaire.onrender.com/api/collections > data/collections.json`.
- **Après publication** : refaire le snapshot pour voir l'état publié.
- **Ne JAMAIS** `cp data/collections.local-backup.json data/collections.json`.
  Le fichier `local-backup.json` est un filet de sécurité, pas une source
  de vérité. La vérité est toujours sur Render.
- Si le local a moins d'objets que la prod → c'est que le local est périmé.
  Resync immédiate.

---

## 16. Format d'image : 4:5 partout (type Instagram)

Toutes les images du projet (photos d'objets, PNG détourés, photos Journal)
sont en **ratio 4:5** (portrait, 1080×1350 par défaut, compatible Instagram).

- Le cropper (`openCropper`) s'ouvre en ratio 4:5 par défaut sur toute
  nouvelle photo.
- Les photos uploadées sans passer par le cropper sont normalisées en 4:5
  centré avant stockage.
- Un outil admin (page Paramètres → « Uniformiser 4:5 ») permet de passer
  en revue les photos existantes qui ne sont pas au bon ratio et de valider
  le recadrage auto proposé, photo par photo ou en masse.
- Exceptions tolérées : photos Journal « panorama » et photos d'ambiance
  marquées explicitement (`c._keepRatio: true`).
