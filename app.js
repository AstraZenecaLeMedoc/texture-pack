import { CODES, formatted, strip } from './format.js';
import { PACKS_URL } from './config.js';

const $ = id => document.getElementById(id);
const BASE = PACKS_URL ? PACKS_URL.replace(/\/+$/, '') + '/f' : 'store';
const hashUrl = hash => `${BASE}/${hash.slice(0, 2)}/${hash}`;   // chaque contenu n'est stocké qu'une fois
const hashes = new Map();   // pack + chemin -> empreinte, pour les objets affichés
const url = (pack, path) => hashUrl(hashes.get(pack + '\n' + path) || '00missing');
const chosen = new Map();   // clé de l'objet -> choix (un seul pack par objet)
let items = [], page = 0, cat = 'Armures', viewer = null, viewed = null;
let index = null, drawing = 0;
const loaded = new Map();   // catégorie -> objets
// Les textures par défaut (dossier de référence), montrées à la place de ce qui manque au pack
const REF = '*référence';   // un nom impossible pour un dossier de pack
let reference = null;
function loadReference() {
  if (!index.ref) return [];
  reference ||= fetch('data/ref.json', { cache: 'no-cache' }).then(r => r.json())
    .then(list => list.map(item => view(prepare(item), REF)))
    .catch(e => { console.warn(e); reference = null; return []; });
  return reference;
}

// Un même objet, vu comme appartenant à l'un de ses packs
function view(item, pack) {
  if (!item.views.has(pack)) {
    for (const [path, hash] of Object.entries(item.h)) hashes.set(pack + '\n' + path, hash);
    item.views.set(pack, { ...item, pack, base: item });
  }
  return item.views.get(pack);
}

function prepare(item) {
  item.group = MERGE[item.cat] || item.cat;
  item.ref = !item.p;
  item.owners = item.ref ? [REF] : item.p.map(n => index.packs[n]);
  item.fid = Object.values(item.h).join();
  item.views = new Map();
  return item;
}

// Ne charge que les catégories demandées
async function ensure(cats) {
  await Promise.all(cats.filter(c => index.cats[c]).map(c => {
    if (!loaded.has(c)) loaded.set(c, fetch('data/' + index.cats[c].file, { cache: 'no-cache' }).then(r => r.json()).then(list => {
      const ready = list.map(prepare);
      items = items.concat(ready).sort((a, b) => a.id - b.id);
      return ready;
    }).catch(e => { loaded.delete(c); throw e; }));
    return loaded.get(c);
  }));
}
const catsOf = group => Object.keys(index.cats).filter(c => !group || (MERGE[c] || c) === group);
let size = { cols: 4, rows: 2, height: 260 };
const TILE = 130, HEADER = 40;

// Catégories affichées dans les onglets ; celles-ci sont rangées par pack
const MERGE = { 'Marteau Ancient': 'PvP', Pelles: 'Outils', Pioches: 'Outils', Haches: 'Outils', Hammers: 'Outils', Fastswords: 'Outils',
                Broadswords: 'Outils', 'Builder wands': 'Outils', 'Épées': 'PvP', 'Potion launcher': 'PvP', Arc: 'PvP',
                Deltaplane: 'PvP', Backpacks: 'PvP', 'Infernal Knocker': 'PvP', Potions: 'PvP', Aimant: 'PvP',
                'Boule de neige': 'PvP', 'Ender pearl': 'PvP' };
// Ordre des objets à l'intérieur d'un pack
const ORDER = ['Pioches', 'Haches', 'Pelles', 'Hammers', 'Fastswords', 'Broadswords', 'Builder wands',
               'Épées', 'Marteau Ancient', 'Potion launcher', 'Arc', 'Deltaplane', 'Backpacks', 'Infernal Knocker', 'Potions', 'Aimant',
               'Boule de neige', 'Ender pearl'];
const rank = i => (ORDER.indexOf(i.cat) + 1) || ORDER.length + 1;
const GLINT = 'Enchanted item glint';
// Recherche par couleur : même ordre que tools/couleurs.py (le numéro est le bit de item.color)
const COLORS = [['Rouge', '#d32f2f'], ['Orange', '#ef8a17'], ['Jaune', '#f2d33c'], ['Vert', '#43a047'],
                ['Cyan', '#26c6da'], ['Bleu', '#2f5fd0'], ['Violet', '#8e44ad'], ['Rose', '#f06ec0'],
                ['Marron', '#7a4a21'], ['Blanc', '#f4f4f4'], ['Gris', '#8a8a8a'], ['Noir', '#161616']];
let color = -1;   // -1 : toutes les couleurs
let only = null;   // les clés montrées seules, quand on vient de l'aperçu du pack
let returnTo = null;   // les clés manquantes demandées par l'aperçu : une fois l'une choisie, on y retourne
const hasColor = item => color < 0 || !!(item.color & (1 << color));
const PROPS = ['Minerais', 'Liquides', 'Machines', 'Coffres', 'Obsidienne', 'Enclume', 'Spike', 'Slime Pad'];   // objets 3D posés seuls
const MAIN = ['Armures', 'Outils', 'PvP', 'Pillage', 'Sticks', ...PROPS, GLINT, 'Interface'];
const SLOTS = ['helmet', 'chestplate', 'leggings', 'boots'];
const SETS = ['ancient', 'endium', 'paladium', 'paladium_green', 'titane', 'amethyst', 'mixed_endium', 'travel',
              'travel_hood', 'travel_scuba'];   // les autres ensuite, par nom
const levels = new Map();   // case à états (armure, marteau) -> niveau ou pierre affiché
const STONES = [['normal', 'Normal'], ['power', 'Power'], ['teleportation', 'Teleportation'], ['chaos', 'Chaos'],
                ['fortune', 'Fortune'], ['invisibility', 'Invisibility'], ['jobs', 'Jobs']];   // icons/stone_*.png
const FIRST_MACHINES = ['Grinder', 'Guardian Box'];
const machineRank = i => (FIRST_MACHINES.indexOf(i.name) + 1) || FIRST_MACHINES.length + 1;
// les variantes « paladium_custom » se rangent juste après l'armure en paladium, dont elles partagent les objets
const isCustom = set => set.startsWith('paladium_custom');
const setRank = set => isCustom(set) ? SETS.indexOf('paladium') + 0.5
  : SETS.includes(set) ? SETS.indexOf(set) : SETS.length;
// Onglets qui ont leur image dans icons/
const TAB_ICONS = { '': 'Tout', Armures: 'armures', 'Slime Pad': 'Slime_Pad',
                    ...Object.fromEntries(['Outils', 'PvP', 'Pillage', 'Sticks', 'Minerais', 'Liquides', 'Machines',
                      'Coffres', 'Obsidienne', 'Enclume', 'Spike', 'Interface'].map(n => [n, n])) };
const removed = item => item.vanilla && $('novanilla').checked;

// Barre du joueur : [texture, x, y, largeur, hauteur] sur une zone de 182 x 76
const row = (name, y, columns, x0 = 0) => columns.map(c => [name, x0 + c * 8, y, 9, 9]);
const HUD = [
  ...row('armor_full', 1, [0,1,2,3,4,5,6,7,8,9]), ...row('armor_full', 10, [0,1,2,3,4,5,6,7,8,9]),
  ...row('armor_full', 19, [0,1,2]), ...row('armor_empty', 19, [3,4,5,6,7,8,9]),
  ...row('heart_absorption', 29, [0]), ...row('heart_poison', 29, [1]), ...row('heart_wither', 29, [2]),
  ...row('heart_mount', 29, [9]), ...row('heart_full', 38, [0,1,2,3,4,5,6]), ...row('hurt_damaged_overlay', 38, [7]),
  ...row('heart_empty', 38, [8,9]),
  ...row('food_empty', 38, [0], 101), ...row('food_hunger', 38, [1], 101), ...row('food_full', 38, [2,3,4,5,6,7,8,9], 101),
  ['slot_selected', 1, 52, 20, 23],
  ['viseur', 120, 6, 18, 18], ['particules', 146, 8, 30, 15],
  ...[1,2,3,4,5,6,7,8].map(n => ['slot', 1 + n * 20, 53.5, 20, 21.5]),
];
let hudScale = 3;
const narrow = matchMedia('(max-width: 800px)');

// Mesure la place disponible : rien à faire défiler
function fit() {
  const { clientWidth: w, clientHeight: h } = $('grid');
  if (!w || !h) return false;
  const next = { cols: Math.max(1, Math.floor(w / (cat === 'Armures' ? 136 : 104))), rows: Math.max(1, Math.floor(h / TILE)), height: h };
  if (next.cols === size.cols && next.rows === size.rows && next.height === size.height) return false;
  size = next;
  return true;
}

function setSide(open) {
  document.body.classList.toggle('closed', !open);
  labelToggle();
}
function labelToggle() {
  const open = !document.body.classList.contains('closed');
  $('toggle').textContent = `${open ? 'Masquer' : 'Afficher'} le pack (${chosen.size})`;
}

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').textContent = dark ? 'Thème clair' : 'Thème sombre';
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch {}
}

const isArmor = i => !!i.m;   // un modèle d'armure (3D ou portée), pas un objet
const hasModel = i => !!i.model || i.files.some(f => f.toLowerCase().endsWith('/model.json'));
const is3D = i => isArmor(i) || PROPS.includes(i.cat) || !!i.faces || hasModel(i);
const isWeapon = i => i.cat === 'Épées' && !i.files.some(f => f.includes('/patern/'));
const hasPreview = i => is3D(i) || isWeapon(i) || i.cat === GLINT;
const isBig = i => !!(i.multi || i.big || (i.files && hasModel(i)));   // modèles 3D et multiblocs
const wide = i => isBig(i) && size.cols > 1;   // occupe 2 x 2 cases

// L'enchantement se montre sur les pièces en paladium choisies
function paladium() {
  const list = [...chosen.values()];
  const isPlate = c => c.set === 'paladium' && c.slot === 'chestplate';
  const owned = (pack, test) => {
    const found = pack && items.find(c => c.owners.includes(pack) && test(c));
    return found ? view(found, pack) : undefined;
  };
  const piece = list.find(c => c.set === 'paladium');
  const armor = list.find(c => c.m && /^paladium(?!_green)/i.test(c.name))
    || owned(piece?.pack, c => c.m && c.set === 'paladium');
  const sword = list.find(c => /^paladium_?sword$/i.test(c.name));
  const pack = (armor || sword)?.pack;
  const plate = list.find(isPlate) || owned(pack, isPlate);
  return { armor, sword, plate, unlocked: !!(armor || sword) };
}

const loadImage = async src => { const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src; await img.decode(); return img; };

// Épée et plastron avec le reflet de l'enchantement (teinte et défilement comme en jeu)
async function drawGlint(canvas, item) {
  const { sword, plate } = paladium();
  const glint = await loadImage(url(item.pack, item.preview));
  const icons = await Promise.all([sword, plate].filter(Boolean).map(i => loadImage(url(i.pack, i.preview))));
  const S = 128;
  canvas.width = S * icons.length; canvas.height = S;
  const ctx = canvas.getContext('2d');
  const layer = document.createElement('canvas');
  layer.width = layer.height = S;
  const fx = layer.getContext('2d');
  const tile = document.createElement('canvas');   // reflet teinté en violet
  tile.width = glint.width; tile.height = glint.width;
  const tc = tile.getContext('2d');
  tc.drawImage(glint, 0, 0, glint.width, glint.width, 0, 0, glint.width, glint.width);
  tc.globalCompositeOperation = 'multiply';
  tc.fillStyle = '#8040cc';
  tc.fillRect(0, 0, tile.width, tile.height);

  (function frame() {
    const t = $('animate').checked ? performance.now() : 0;
    ctx.clearRect(0, 0, canvas.width, S);
    ctx.imageSmoothingEnabled = false;
    icons.forEach((icon, n) => {
      const side = icon.width;
      fx.globalCompositeOperation = 'source-over';
      fx.clearRect(0, 0, S, S);
      for (const [period, angle, direction] of [[3000, -50, 1], [4873, 10, -1]]) {
        const pattern = fx.createPattern(tile, 'repeat');
        const scale = S * 8 / tile.width;
        pattern.setTransform(new DOMMatrix().rotate(angle).translate(direction * (t % period) / period * S * 8, 0).scale(scale));
        fx.fillStyle = pattern;
        fx.fillRect(0, 0, S, S);
        fx.globalCompositeOperation = 'lighter';
      }
      fx.globalCompositeOperation = 'destination-in';
      fx.imageSmoothingEnabled = false;
      fx.drawImage(icon, 0, 0, side, side, 0, 0, S, S);
      ctx.drawImage(icon, 0, 0, side, side, n * S, 0, S, S);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(layer, n * S, 0);
      ctx.globalCompositeOperation = 'source-over';
    });
    setTimeout(() => canvas.isConnected && frame(), 50);
  })();
}


async function get(src, type = 'blob') {
  let r;
  for (let wait = 500; ; wait *= 2) {   // R2 répond 429 quand on demande trop vite
    r = await fetch(src);
    if (r.status !== 429 || wait > 8000) break;
    await new Promise(done => setTimeout(done, wait));
  }
  if (!r.ok) throw new Error(`Fichier introuvable : ${src}`);
  return r[type]();
}

// Arc : les quatre images à la suite
async function drawCycle(canvas, item) {
  const frames = await Promise.all(item.cycle.map(path => loadImage(url(item.pack, path))));
  canvas.width = canvas.height = Math.max(...frames.map(f => f.width));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  let n = 0;
  (function frame() {
    const img = frames[$('animate').checked ? n++ % frames.length : 0];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, img.width, img.width, 0, 0, canvas.width, canvas.height);
    setTimeout(() => canvas.isConnected && frame(), 500);
  })();
}

// Potion jetable : le liquide teinté, puis la fiole par-dessus
async function drawPotion(canvas, item) {
  const [bottle, liquid] = await Promise.all([item.preview, item.overlay].map(p => loadImage(url(item.pack, p))));
  const S = canvas.width = canvas.height = Math.max(bottle.width, liquid.width);
  const layer = el('canvas', { width: S, height: S });
  const fx = layer.getContext('2d'), ctx = canvas.getContext('2d');
  fx.imageSmoothingEnabled = ctx.imageSmoothingEnabled = false;
  const paint = img => fx.drawImage(img, 0, 0, img.width, img.width, 0, 0, S, S);
  paint(liquid);
  fx.globalCompositeOperation = 'multiply';
  fx.fillStyle = item.tint;
  fx.fillRect(0, 0, S, S);
  fx.globalCompositeOperation = 'destination-in';
  paint(liquid);
  ctx.drawImage(layer, 0, 0);
  ctx.drawImage(bottle, 0, 0, bottle.width, bottle.width, 0, 0, S, S);
}

// Une partie d'une feuille de textures (viseur, particules) ; crop est en fractions de l'image
async function drawCrop(canvas, item) {
  const img = await loadImage(url(item.pack, item.preview));
  const [x, y, w, h] = item.crop.map((v, i) => v * (i % 2 ? img.height : img.width));
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#555';   // le viseur est blanc : il lui faut un fond
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
}

// Aperçu, avec animation si la texture a un .mcmeta
async function draw(canvas, item) {
  if (item.crop) return drawCrop(canvas, item);
  if (item.cycle) return drawCycle(canvas, item);
  if (item.tint) return drawPotion(canvas, item);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url(item.pack, item.preview);
  await img.decode();
  let w = img.width, h = img.height, frames = [0], time = 1;
  if (item.anim) {
    const a = (await get(url(item.pack, item.anim), 'json').catch(() => ({}))).animation;
    if (a) {
      w = a.width || img.width; h = a.height || w;
      const n = Math.max(1, Math.floor(img.height / h));
      frames = a.frames || [...Array(n).keys()];
      time = a.frametime || 1;
    }
  }
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  let i = 0;
  (function frame() {
    ctx.clearRect(0, 0, w, h);
    if (!$('animate').checked) i = 0;
    ctx.drawImage(img, 0, (frames[i].index ?? frames[i]) * h, w, h, 0, 0, w, h);
    i = (i + 1) % frames.length;
    if (frames.length > 1) setTimeout(() => canvas.isConnected && frame(), time * 50);
  })();
}

const watcher = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) {
    watcher.unobserve(e.target);
    const { item } = e.target;
    const job = item.cat === GLINT ? drawGlint(e.target, item)
      : viewer && is3D(item) ? viewer.thumbnail(e.target, item) : draw(e.target, item);
    job.catch(err => { console.warn(err); draw(e.target, item); });
  }
});

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Cases occupées par les premiers objets (les multiblocs prennent 2 x 2), comme le fait la grille CSS
function fill(list, rows) {
  const taken = new Set();
  let count = 0, used = 0;
  for (const item of list) {
    const side = wide(item) ? 2 : 1;
    const cells = (r, c) => Array.from({ length: side * side }, (_, n) => (r + Math.floor(n / side)) * size.cols + c + n % side);
    let spot;
    for (let r = 0; !spot && r + side <= rows; r++) {
      for (let c = 0; !spot && c + side <= size.cols; c++) if (cells(r, c).every(i => !taken.has(i))) spot = [r, c];
    }
    if (!spot) break;
    cells(...spot).forEach(i => taken.add(i));
    used = Math.max(used, spot[0] + side);
    count++;
  }
  return { count, used };
}

// Range les groupes (un par pack) dans des pages qui tiennent à l'écran
function paginate(groups) {
  const pages = [[]];
  let free = size.height;
  for (const { pack, list, all } of groups) {
    let start = 0;
    while (start < list.length) {
      const need = wide(list[start]) ? 2 : 1;
      let rows = Math.floor((free - HEADER) / TILE);
      if (rows < need && pages.at(-1).length) { pages.push([]); free = size.height; continue; }
      rows = Math.max(need, rows);
      const { count, used } = fill(list.slice(start), rows);
      pages.at(-1).push({ pack, all, part: list.slice(start, start + count) });
      free -= HEADER + used * TILE;
      start += count;
    }
  }
  return pages;
}

// Packs où l'on a déjà choisi quelque chose : proposés en premier (ceux d'une armure avant les autres)
function suggested() {
  const packs = new Map();
  for (const c of chosen.values()) packs.set(c.pack, Math.max(packs.get(c.pack) || 0, c.cat === 'Armures' ? 2 : 1));
  return packs;
}
// l'ordre ne change pas pendant qu'on feuillette les pages
let first = new Map(), firstFor = null;
const starText = weight => weight && ` Suggéré : même pack que ${weight === 2 ? 'ton armure' : 'ta sélection'}`;
// sur téléphone, seule l'étoile reste
const starBadge = text => el('span', { className: 'star', title: '★' + text }, '★', el('span', {}, text));

// Une section par pack, dessinée comme la barre du joueur en jeu
function hud({ pack, all, part }, star) {
  const pick = el('button', { className: 'pick', all, onclick: () => toggleGroup(all, pack) });
  const head = el('div', { className: 'head' }, el('span', { className: 'name', title: strip(pack) }, formatted(pack)), pick);
  if (star) head.append(starBadge(star));
  const board = el('div', { className: 'hud' });
  board.style.width = `${182 * hudScale}px`;
  board.style.height = `${76 * hudScale}px`;
  const byName = new Map(part.map(i => [i.name.toLowerCase(), i]));
  for (const [name, x, y, w, h] of HUD) {
    const item = byName.get(name);
    if (!item) continue;
    let picture;
    if (item.crop) {
      picture = el('canvas', {});
      drawCrop(picture, item).catch(console.warn);
    } else picture = el('img', { crossOrigin: 'anonymous', src: url(item.pack, item.preview), alt: '' });
    const node = el('button', { className: 'card piece' }, picture, el('span', { className: 'tip' }, name));
    node.setAttribute('aria-label', `${name}, ${strip(pack)}`);
    node.item = item;
    node.onclick = () => toggle(item);
    Object.assign(node.style, { left: `${x * hudScale}px`, top: `${y * hudScale}px`,
                                width: `${w * hudScale}px`, height: `${h * hudScale}px` });
    board.append(node);
  }
  return el('section', {}, head, board);
}

// Deux packs par page quand la hauteur le permet
function paginateHud(groups) {
  const { clientWidth: width } = $('grid');
  hudScale = Math.max(1, Math.min(5, width / 184, Math.max(2.5, (size.height / 2 - HEADER - 8) / 76),
                                  (size.height - HEADER - 8) / 76));
  const per = Math.max(1, Math.floor(size.height / (HEADER + 76 * hudScale + 8)));
  const pages = [[]];
  for (const { pack, list, all } of groups) {
    if (pages.at(-1).length === per) pages.push([]);
    pages.at(-1).push({ pack, all, part: list.map(i => view(i, pack)) });
  }
  return pages;
}

function tip(item) {
  const others = item.owners.filter(p => p !== item.pack);
  return el('span', { className: 'tip' }, item.name, el('small', {}, formatted(item.pack)),
    ...(others.length ? [el('small', {}, `aussi dans : ${others.slice(0, 5).map(strip).join(', ')}` +
      (others.length > 5 ? ` et ${others.length - 5} autres` : ''))] : []));
}

// On regarde seulement : l'ajout se fait avec le bouton
function look(item) {
  viewed = item;
  if (narrow.matches) setSide(true);
  updateSelection();
  if (item.cat !== GLINT) return viewer.show(item).catch(console.warn);
  const { armor } = paladium();
  if (armor) viewer.show(armor, item).catch(console.warn);
  else $('viewing').textContent = 'Choisis une armure portée en paladium pour voir l\'effet en 3D.';
}

// Bouton d'un choix, avec son image ; `open` dit ce que fait le clic
function choice(item, className, open) {
  const canvas = el('canvas', { item, className: item.cat === GLINT ? 'wide' : viewer && is3D(item) ? 'big' : '' });
  const node = el('button', { className }, canvas, tip(item));
  node.setAttribute('aria-label', `${item.name}, ${strip(item.pack)}`);
  node.item = item;
  node.onclick = () => open(item);
  watcher.observe(canvas);
  return node;
}
const card = item => choice(item, wide(item) ? 'card multi' : 'card',
  i => viewer && hasPreview(i) ? look(i) : toggle(i));

// Une case par ensemble d'armure : le modèle, ses quatre pièces et, s'il y en a, ses niveaux
function armorTile(tile) {
  const key = tile.pack + '\n' + tile.set;
  const level = tile.levels.includes(levels.get(key)) ? levels.get(key) : tile.levels[0];
  const model = tile.models[level] && view(tile.models[level], tile.pack);
  const main = model ? choice(model, 'card', i => viewer ? look(i) : toggle(i))
    : el('button', { className: 'card nomodel', disabled: true }, el('span', {}, tile.set.replaceAll('_', ' ')));
  const parts = SLOTS.map(slot => {
    const piece = tile.parts[level]?.[slot];
    return piece ? choice(view(piece, tile.pack), 'card part', toggle) : el('span', { className: 'part empty' });
  });
  const side = el('div', { className: 'side' });
  const node = el('div', { className: wide(tile) ? 'tile multi' : 'tile' }, main, side);
  if (tile.levels.length > 1) {
    side.append(el('div', { className: 'levels' }, ...tile.levels.map(n => {
      const button = el('button', { className: 'level', title: `Niveau ${n}` },
        tile.set === 'endium' ? el('img', { src: `icons/endium_${n}.png`, alt: '' }) : String(n));
      button.setAttribute('aria-label', `Niveau ${n}`);
      button.setAttribute('aria-current', n === level);
      button.onclick = () => {
        const watching = Object.values(tile.models).some(m => viewed?.base === m && viewed.pack === tile.pack);
        levels.set(key, n);
        node.replaceWith(armorTile(tile));
        if (watching && tile.models[n]) look(view(tile.models[n], tile.pack));
        else updateSelection();
      };
      return button;
    })));
  }
  side.append(el('div', { className: 'parts' }, ...parts));
  return node;
}

// Une case pour le marteau Ancient : le modèle de la pierre choisie et un bouton par pierre
function hammerTile(tile) {
  const key = tile.pack + '\nhammer';
  const stones = STONES.filter(([stone]) => tile.stones[stone]);
  const stone = tile.stones[levels.get(key)] ? levels.get(key) : stones[0][0];
  const main = choice(view(tile.stones[stone], tile.pack), 'card', i => viewer ? look(i) : toggle(i));
  const side = el('div', { className: 'side' });
  const node = el('div', { className: wide(tile) ? 'tile multi' : 'tile' }, main, side);
  side.append(el('div', { className: 'levels stones' }, ...stones.map(([n, label]) => {
    const button = el('button', { className: 'level', title: label }, el('img', { src: `icons/stone_${n}.png`, alt: '' }));
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-current', n === stone);
    button.onclick = () => {
      const watching = Object.values(tile.stones).some(s => viewed?.base === s && viewed.pack === tile.pack);
      levels.set(key, n);
      node.replaceWith(hammerTile(tile));
      if (watching) look(view(tile.stones[n], tile.pack));
      else updateSelection();
    };
    return button;
  })));
  return node;
}

// Réunit les états du marteau d'un pack, à la place du premier
function withHammer(pack, list) {
  const tile = { pack, stones: {}, big: true };
  return list.flatMap(i => {
    if (!i.stone) return [i];
    const first = !Object.keys(tile.stones).length;
    tile.stones[i.stone] = i;
    return first ? [tile] : [];
  });
}

// Regroupe les armures d'un pack par ensemble : les modèles 3D d'abord
function armorTiles(pack, list, shared) {
  const sets = new Map();
  for (const i of list) {
    if (!sets.has(i.set)) sets.set(i.set, { pack, set: i.set, models: {}, parts: {}, levels: new Set() });
    const tile = sets.get(i.set), level = i.level || 0;
    tile.levels.add(level);
    if (i.slot) (tile.parts[level] ||= {})[i.slot] = i;
    else tile.models[level] = i;
  }
  const tiles = [...sets.values()];
  for (const tile of tiles) {
    if (isCustom(tile.set) && shared) tile.parts = { 0: shared };
    tile.levels = [...tile.levels].sort();
    const models = Object.values(tile.models);
    tile.big = tile.levels.length > 1 || models.some(m => m.m === '3d');
    tile.order = [models.some(m => m.m === '3d') ? 0 : tile.big ? 1 : models.length ? 2 : 3,
                  setRank(tile.set)];
  }
  return tiles.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]
    || a.set.localeCompare(b.set, 'fr', { numeric: true }));
}

function section({ pack, all, part }, star) {
  const pick = el('button', { className: 'pick', all, onclick: () => toggleGroup(all, pack) });
  const head = el('div', { className: 'head' }, el('span', { className: 'name', title: strip(pack) }, formatted(pack)), pick);
  if (star) head.append(starBadge(star));
  const slots = el('div', { className: 'slots' },
    ...part.map(entry => entry.stones ? hammerTile(entry)
      : entry.set && entry.parts ? armorTile(entry) : card(view(entry, pack))));
  slots.style.gridTemplateColumns = `repeat(${size.cols}, minmax(0, 1fr))`;
  return el('section', {}, head, slots);
}

async function render() {
  const turn = ++drawing;
  const wanted = catsOf(cat).concat(cat === GLINT ? ['Armures'] : []);
  if (wanted.some(c => !loaded.has(c))) $('status').textContent = 'Chargement…';
  try { await ensure(wanted); } catch { return void ($('status').textContent = 'Chargement impossible, réessaie.'); }
  if (turn !== drawing) return;   // on a changé d'onglet entre-temps

  fit();   // les cases d'armure sont plus larges
  const q = $('q').value.trim().toLowerCase();
  const filter = $('pack').value;
  const { unlocked } = paladium();
  const shownKey = [cat, q, filter, $('novanilla').checked, color, only && [...only]].join('\n');
  if (shownKey !== firstFor) { firstFor = shownKey; first = suggested(); }
  // Une armure est de la couleur cherchée si son modèle l'est (ses pièces, sinon) : on la montre alors en entier
  const colorSets = new Set();
  if (color >= 0) {
    const armors = items.filter(i => i.cat === 'Armures' && !removed(i));
    const modelled = new Set(armors.filter(isArmor).flatMap(i => i.owners.map(p => p + '\n' + i.set)));
    for (const i of armors) {
      if (!hasColor(i)) continue;
      for (const pack of i.owners) {
        const key = pack + '\n' + i.set;
        if (isArmor(i) || !modelled.has(key)) colorSets.add(key);
      }
    }
  }
  const byPack = new Map();   // chaque pack montre tout ce qu'il contient, même ce qu'un autre a aussi
  let total = 0;
  for (const i of items) {
    if (removed(i) || (i.cat === GLINT && !unlocked)) continue;
    if (cat && i.group !== cat) continue;
    if (only ? !only.has(i.key) : q && !`${i.name} ${i.set || ''} ${i.cat} ${i.group}`.toLowerCase().includes(q)) continue;
    for (const pack of i.owners) {
      if (filter && pack !== filter) continue;
      if (color >= 0 && i.cat !== GLINT && (i.cat === 'Armures' ? !colorSets.has(pack + '\n' + i.set) : !hasColor(i))) continue;
      if (!byPack.has(pack)) byPack.set(pack, []);
      byPack.get(pack).push(i);
      total++;
    }
  }
  $('status').textContent = total ? `${total} résultat(s)` : 'Aucun résultat.';
  const plates = new Map();   // pack -> ses objets en paladium, même si la recherche les écarte
  if (cat === 'Armures') {
    for (const i of items) {
      if (i.set !== 'paladium' || !i.slot || removed(i)) continue;
      for (const pack of i.owners) {
        if (!plates.has(pack)) plates.set(pack, {});
        plates.get(pack)[i.slot] = i;
      }
    }
  }

  const groups = [...byPack].map(([pack, all]) => {
    if (cat === 'Outils' || cat === 'PvP') all.sort((a, b) => rank(a) - rank(b));
    if (cat === 'Machines') all.sort((a, b) => machineRank(a) - machineRank(b) || a.name.localeCompare(b.name));
    const list = cat === 'Armures' ? armorTiles(pack, all, plates.get(pack))
      : cat === 'Interface' ? all : withHammer(pack, all);
    if (cat !== 'Interface') list.sort((a, b) => isBig(b) - isBig(a));   // les cases 2 x 2 en tête de chaque pack
    return { pack, all, list };
  }).sort((a, b) => index.packs.indexOf(a.pack) - index.packs.indexOf(b.pack));
  // les packs les plus fournis d'abord : pour une couleur, et pour l'interface (presque tous n'ont que le viseur)
  if (color >= 0 || cat === 'Interface') groups.sort((a, b) => b.all.length - a.all.length);
  groups.sort((a, b) => (first.get(b.pack) || 0) - (first.get(a.pack) || 0));
  const isHud = cat === 'Interface';
  const pages = isHud ? paginateHud(groups) : paginate(groups);
  page = Math.max(0, Math.min(page, pages.length - 1));
  $('page').textContent = `Page ${page + 1} / ${pages.length}`;
  $('prev').disabled = page === 0;
  $('next').disabled = page >= pages.length - 1;
  $('grid').replaceChildren(...pages[page].map(entry => (isHud ? hud : section)(entry, starText(first.get(entry.pack)))));
  updateSelection();
}

// Onglet de l'enchantement : bloqué tant qu'aucune pièce en paladium n'est choisie
let glintRefs = '';
function updateLock() {
  const { armor, sword, plate, unlocked } = paladium();
  if ([...chosen.values()].some(c => c.cat === 'Armures' || c.cat === 'Épées') && !loaded.has('Armures')) ensure(['Armures']).then(updateLock);
  const tab = [...$('tabs').children].find(t => t.title.startsWith(GLINT));
  if (tab) {
    tab.classList.toggle('locked', !unlocked);
    tab.title = unlocked ? GLINT : `${GLINT} : choisis d'abord une armure ou une épée en paladium`;
  }
  const refs = [armor, sword, plate].map(i => i && i.pack + i.key).join();
  if (refs === glintRefs) return;
  glintRefs = refs;
  if (cat !== GLINT) return;
  if (!unlocked) $('tabs').firstElementChild.click();
  else render();
}

const picked = item => {
  const c = item && chosen.get(item.key);
  return !!c && (c.id === item.id || (!!item.tint && c.fid === item.fid));
};

function updateSelection() {
  for (const node of $('grid').querySelectorAll('.card')) {
    node.setAttribute('aria-pressed', picked(node.item));
    node.classList.toggle('viewed', !!viewed && node.item === viewed);
  }
  const covered = chosenFiles();
  for (const pick of $('grid').querySelectorAll('.pick')) {
    const full = isFull(pick.all, covered);
    pick.textContent = full ? 'Retirer le groupe' : `Choisir le groupe (${pick.all.length})`;
    pick.setAttribute('aria-pressed', full);
  }
  $('add').hidden = !viewed;
  if (viewed) $('add').textContent = picked(viewed) ? 'Retirer du pack' : 'Ajouter au pack';
}

// même chemin (à la casse près) et même contenu
const stamp = (item, path) => path.toLowerCase() + '|' + item.h[path];
const chosenFiles = () => new Set([...chosen.values()].flatMap(c => c.files.map(f => stamp(c, f))));
const isFull = (list, covered) => list.every(i => i.files.some(f => covered.has(stamp(i, f))));

// Ajoute des objets en retirant ceux qui écriraient les mêmes fichiers
function choose(list) {
  const taken = new Set(), added = [];
  const paths = item => item.files.map(f => f.toLowerCase());
  for (const item of list) {
    if (paths(item).some(f => taken.has(f))) continue;
    paths(item).forEach(f => taken.add(f));
    added.push(item);
  }
  for (const [k, c] of chosen) if (paths(c).some(f => taken.has(f))) chosen.delete(k);
  for (const item of added) chosen.set(item.key, item);
}

// ---------- la sélection gardée d'une visite à l'autre et partagée par lien ----------
// Un code compact : le pack de base, puis, par catégorie et par pack, une empreinte de chaque objet choisi.
// Des empreintes de noms plutôt que des numéros : ils changent quand on ajoute des packs.
const SAVED = 'texturepack-selection';
let restoring = false, touched = false;
function short(text) {   // FNV-1a, 32 bits
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
const itemId = i => short(i.key + '\n' + i.name);

function encodeSelection() {
  const groups = new Map();
  for (const c of chosen.values()) {
    const id = c.cat + '\n' + c.pack;
    if (!groups.has(id)) groups.set(id, { cat: c.cat, pack: c.pack, ids: [] });
    groups.get(id).ids.push(itemId(c));
  }
  const base = $('base').value;
  if (!groups.size && !base) return '';
  const words = [base ? short(base) : 0];
  for (const g of groups.values()) words.push(short(g.cat), short(g.pack), g.ids.length, ...g.ids);
  const bytes = new Uint8Array(1 + words.length * 4);
  bytes[0] = 1;   // version du format
  const data = new DataView(bytes.buffer);
  words.forEach((word, n) => data.setUint32(1 + n * 4, word));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Lève une erreur si le code est abîmé ou coupé
function decodeSelection(code) {
  const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  if (bytes[0] !== 1 || bytes.length < 5 || (bytes.length - 1) % 4) throw new Error('code');
  const data = new DataView(bytes.buffer);
  const words = Array.from({ length: (bytes.length - 1) / 4 }, (_, n) => data.getUint32(1 + n * 4));
  const groups = [];
  for (let n = 1; n < words.length;) {
    const [cat, pack, count] = words.slice(n, n + 3);
    const ids = words.slice(n + 3, n + 3 + count);
    if (ids.length !== count) throw new Error('code');
    groups.push({ cat, pack, ids });
    n += 3 + count;
  }
  return { base: words[0], groups };
}

// On n'enregistre que les changements faits à la main : un objet momentanément absent du site n'est pas oublié
function save() {
  if (restoring) { touched = true; return; }
  try {
    const code = encodeSelection();
    if (code) localStorage.setItem(SAVED, code);
    else localStorage.removeItem(SAVED);
  } catch {}
}
const savedCode = () => { try { return localStorage.getItem(SAVED); } catch { return null; } };

function note(text) {
  $('note').textContent = text;
  $('note').hidden = !text;
}

// Remplace la sélection par celle du code ; renvoie le nombre d'objets qui n'existent plus
async function restore({ base, groups }) {
  restoring = true; touched = false;
  chosen.clear();
  $('base').value = index.packs.find(p => short(p) === base) || '';
  updateSelection(); renderChosen();
  const cats = new Map(Object.keys(index.cats).map(name => [short(name), name]));
  await ensure(groups.map(g => cats.get(g.cat)).filter(Boolean));
  let missing = base && !$('base').value ? 1 : 0;
  for (const g of groups) {
    const owned = new Map();   // empreinte de l'objet -> [objet, pack]
    for (const item of await loaded.get(cats.get(g.cat)) || []) {
      const pack = item.owners.find(o => short(o) === g.pack);
      if (pack) owned.set(itemId(item), [item, pack]);
    }
    for (const id of g.ids) {
      const found = owned.get(id);
      if (!found) missing++;
      else if (!chosen.has(found[0].key)) chosen.set(found[0].key, view(...found));
    }
  }
  restoring = false;
  if (touched) save();
  updateSelection(); renderChosen();
  return missing;
}

// À l'ouverture de la page, ou quand on colle un lien dans l'onglet déjà ouvert
async function openSelection(firstVisit) {
  const shared = new URLSearchParams(location.hash.slice(1)).get('p');
  if (shared !== null) history.replaceState(null, '', location.pathname + location.search);
  else if (!firstVisit) return;
  const saved = savedCode();
  let wanted = null, fromLink = false, message = '';
  if (shared !== null && shared !== saved) {
    try {
      const decoded = decodeSelection(shared);
      if (!saved || confirm('Ce lien contient une sélection. Remplacer la tienne par celle-ci ?')) {
        wanted = decoded; fromLink = true;
      }
    } catch {
      message = 'Ce lien est incomplet ou abîmé.';
    }
  }
  if (!wanted && firstVisit && saved) {
    try { wanted = decodeSelection(saved); } catch {}
  }
  note(message);
  if (message || fromLink) setSide(true);
  if (!wanted) return;
  try {
    const missing = await restore(wanted);
    firstFor = null; render();   // les packs de la sélection reprise passent en premier
    if (fromLink) {
      setSide(true);
      if (!touched) try { localStorage.setItem(SAVED, shared); } catch {}
    }
    if (missing) note(`${missing} élément(s) de la sélection n'existent plus sur le site.`);
  } catch {
    note('Impossible de reprendre la sélection. Recharge la page pour réessayer.');
  }
}

async function share() {
  const link = `${location.origin}${location.pathname}#p=${encodeSelection()}`;
  try {
    await navigator.clipboard.writeText(link);
    $('share').textContent = 'Lien copié !';
    setTimeout(() => $('share').textContent = 'Copier le lien', 2000);
  } catch {
    prompt('Copie ce lien :', link);
  }
}

function clearSelection() {
  if (!confirm('Vider complètement le pack ?')) return;
  chosen.clear();
  $('base').value = '';
  note('');
  save(); updateSelection(); renderChosen();
}

function toggleGroup(list, pack) {
  if (isFull(list, chosenFiles())) {
    const files = new Set(list.flatMap(i => i.files.map(f => stamp(i, f))));
    for (const [k, c] of chosen) if (c.files.some(f => files.has(stamp(c, f)))) chosen.delete(k);
  } else choose(list.map(i => view(i, pack)));
  save(); updateSelection(); renderChosen();
  backToPreview(list);
}

function toggle(item) {
  if (picked(item)) chosen.delete(item.key);
  else choose([item]);
  save(); updateSelection(); renderChosen();
  backToPreview([item]);
}

function backToPreview(list) {
  if (!returnTo || !list.some(i => returnTo.has(i.key) && chosen.has(i.key))) return;
  returnTo = only = null;
  $('q').value = '';
  $('tabs').querySelector('[title="Aperçu du pack"]').click();
}

function renderChosen() {
  $('count').textContent = chosen.size;
  labelToggle();
  const empty = !chosen.size && !$('base').value;
  for (const id of ['dl', 'share', 'clear']) $(id).disabled = empty;
  refreshPreview();
  updateLock();
  const list = [...chosen.values()];
  $('chosen').replaceChildren(...list.slice(0, 100).map(item => {
    const x = el('button', { textContent: '×', title: 'Retirer', onclick: () => toggle(item) });
    return el('li', {}, el('span', {}, `${item.name} · `, formatted(item.pack)), x);
  }), ...(list.length > 100 ? [el('li', {}, `… et ${list.length - 100} autres`)] : []));
}

async function download() {
  const button = $('dl');
  button.disabled = true; button.textContent = 'Préparation…';
  try {
    const files = new Map();   // chemin en minuscules -> [chemin dans le pack, empreinte du contenu]
    const put = (path, hash) => files.set(path.toLowerCase(), [path, hash]);
    const base = index.packs.indexOf($('base').value);
    if (base >= 0) {
      const manifest = await get(`data/p/${base}.json`, 'json');
      const all = $('novanilla').checked ? manifest.files : { ...manifest.files, ...manifest.vanilla };
      for (const [path, hash] of Object.entries(all)) put(path, hash);
    }
    for (const c of chosen.values()) {
      // une texture choisie ne doit pas garder l'animation du pack de base
      c.files.forEach(f => files.delete(f.toLowerCase() + '.mcmeta'));
      [...c.files, ...(c.also || [])].forEach(f => put(f, c.h[f]));
    }
    const zip = new JSZip();
    // accents et § écrits en \uXXXX : lus pareil quel que soit l'encodage supposé par le jeu
    const mcmeta = JSON.stringify({ pack: { pack_format: 1, description: description() } }, null, 2)
      .replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
    zip.file('pack.mcmeta', mcmeta);
    if (icon) files.delete('pack.png');   // sinon, on garde celle du pack de base
    const list = [...files.values()];
    for (let n = 0; n < list.length; n += 20) {
      await Promise.all(list.slice(n, n + 20).map(async ([path, hash]) => zip.file(path, await get(hashUrl(hash)))));
      button.textContent = `Préparation… ${Math.min(n + 20, list.length)}/${list.length}`;
    }
    if (icon) zip.file('pack.png', icon.split(',')[1], { base64: true });
    const a = el('a', { href: URL.createObjectURL(await zip.generateAsync({ type: 'blob' })), download: fileName() + '.zip' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) {
    alert(e.message);
  }
  button.textContent = 'Télécharger le pack';
  renderChosen();
}

function options(select, label, values) {
  select.replaceChildren(new Option(label, ''), ...values.map(v => new Option(strip(v), v)));
}

// Bouton « Couleur » : une case par couleur
function renderColors() {
  const swatch = (label, hex, n) => {
    const button = el('button', { className: 'swatch', title: label, onclick: () => {
      color = n; page = 0;
      renderColors(); render();
      $('colors').hidden = true;
      $('color').setAttribute('aria-expanded', false);
    } });
    if (hex) button.style.background = hex;
    else button.textContent = 'Toutes';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', n === color);
    return button;
  };
  $('colors').replaceChildren(swatch('Toutes les couleurs', null, -1), ...COLORS.map(([label, hex], n) => swatch(label, hex, n)));
  const dot = el('span', { className: 'dot' });
  if (color >= 0) dot.style.background = COLORS[color][1];
  $('color').replaceChildren(color < 0 ? 'Couleur' : COLORS[color][0], dot);
}

// ---------- nom, description et image du pack téléchargé ----------
const INFOS = 'texturepack-infos';
const DEFAULT_NAME = 'Pack', DEFAULT_DESC = 'Pack personnalisé';
let icon = null, field = null;   // image choisie (data:), dernier champ de texte utilisé

function saveInfos() {
  try { localStorage.setItem(INFOS, JSON.stringify({ name: $('packName').value, desc: $('packDesc').value, icon })); } catch {}
}
// Un nom de fichier accepté par Windows ; les codes § restent
function fileName() {
  const name = $('packName').value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().replace(/[. ]+$/, '');
  return strip(name).trim() ? name : DEFAULT_NAME;
}
const description = () => $('packDesc').value.trim() ? $('packDesc').value : DEFAULT_DESC;

// Comme dans la liste des packs de ressources du jeu
function preview() {
  $('previewName').replaceChildren(formatted(fileName() + '.zip'));
  $('previewDesc').replaceChildren(formatted(description()));
  $('previewIcon').hidden = !icon;
  if (icon) $('previewIcon').src = icon;
  $('iconRemove').hidden = !icon;
}

function insertCode(code) {
  const input = field || $('packDesc');
  input.setRangeText('§' + code, input.selectionStart, input.selectionEnd, 'end');
  input.focus();
  saveInfos(); preview();
}

// Image recadrée en carré, en 128 x 128
async function readIcon(file) {
  const src = URL.createObjectURL(file);
  try {
    const img = await loadImage(src);
    const side = Math.min(img.width, img.height);
    const canvas = el('canvas', { width: 128, height: 128 });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = side >= 128;   // le pixel art agrandi reste net
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128);
    icon = canvas.toDataURL('image/png');
    note('');
  } catch {
    note("Cette image n'a pas pu être lue.");
  } finally {
    URL.revokeObjectURL(src);
  }
  saveInfos(); preview();
}

function setupInfos() {
  try {
    const saved = JSON.parse(localStorage.getItem(INFOS)) || {};
    $('packName').value = saved.name || '';
    $('packDesc').value = saved.desc || '';
    icon = saved.icon?.startsWith('data:image/png') ? saved.icon : null;
  } catch {}
  for (const id of ['packName', 'packDesc']) {
    $(id).oninput = () => { saveInfos(); preview(); };
    $(id).onfocus = () => { field = $(id); };
  }
  const button = (label, code, title, hex) => {
    const node = el('button', { type: 'button', title, onclick: () => insertCode(code) }, label);
    if (hex) node.style.background = '#' + hex;
    node.setAttribute('aria-label', title);
    node.onmousedown = e => e.preventDefault();   // le champ garde son curseur
    return node;
  };
  const names = ['Noir', 'Bleu foncé', 'Vert foncé', 'Cyan foncé', 'Rouge foncé', 'Violet', 'Or', 'Gris',
                 'Gris foncé', 'Bleu', 'Vert', 'Cyan', 'Rouge', 'Rose', 'Jaune', 'Blanc'];
  $('codes').replaceChildren(
    ...CODES.map((hex, n) => button('', n.toString(16), names[n], hex)),
    ...[['G', 'l', 'Gras'], ['I', 'o', 'Italique'], ['S', 'n', 'Souligné'], ['B', 'm', 'Barré'],
        ['?', 'k', 'Caractères qui changent'], ['✕', 'r', 'Retour au texte normal']].map(args => button(...args)));
  $('iconFile').onchange = () => {
    const file = $('iconFile').files[0];
    $('iconFile').value = '';   // pour pouvoir reprendre la même image après l'avoir retirée
    if (file) readIcon(file);
  };
  $('iconRemove').onclick = () => { icon = null; saveInfos(); preview(); };
  preview();
}

// ---------- onglet Aperçu ----------
let apercu = null, apercuLoad = null, previewing = null, effective = [], refreshing = 0;
const manifests = new Map();   // numéro de pack -> ses fichiers
function manifest(n) {
  if (!manifests.has(n)) manifests.set(n, get(`data/p/${n}.json`, 'json').catch(e => { manifests.delete(n); throw e; }));
  return manifests.get(n);
}
// Les fichiers du pack de base, comme au téléchargement
async function baseFiles() {
  const n = index.packs.indexOf($('base').value);
  if (n < 0) return new Map();
  const { files, vanilla } = await manifest(n);
  const all = $('novanilla').checked ? files : { ...files, ...vanilla };
  return new Map(Object.entries(all).map(([path, hash]) => [path.toLowerCase(), hash]));
}

const previewApi = {
  url,
  // Ce que contiendra le pack : les choix, puis ce que le pack de base apporte en plus
  async effective() {
    await ensure(Object.keys(index.cats));
    const base = $('base').value, files = await baseFiles();
    const inherited = base ? items.filter(i => i.owners.includes(base)
      && i.files.every(f => files.get(f.toLowerCase()) === i.h[f])).map(i => view(i, base)) : [];
    const own = [...chosen.values()];
    const taken = new Set(own.flatMap(c => c.files.map(f => f.toLowerCase())));
    effective = [...own, ...inherited.filter(i => !chosen.has(i.key) && !i.files.some(f => taken.has(f.toLowerCase())))];
    return { list: effective, everything: items.filter(i => !removed(i)), reference: await loadReference() };
  },
  // L'image d'un objet dans une case : à plat s'il a une icône, sinon son modèle en 3D
  watch(canvas, item) {
    const flat = !item.faces && !item.multi && item.cat !== 'Coffres' && !item.stone
      && !/\/models\/|\/texture\.png$/i.test(item.preview);
    canvas.item = item;
    if (flat || item.gem || !viewer) draw(canvas, item).catch(console.warn);
    else watcher.observe(canvas);
  },
  async iconCanvas(item) {
    const canvas = el('canvas', {});
    await draw(canvas, item);
    return canvas;
  },
  // Adresse de icons.png (viseur) ou particles.png dans le pack, sinon null
  async sheet(name) {
    const item = effective.find(i => i.cat === 'Interface' && i.name === name);
    if (item) return url(item.pack, item.preview);
    const path = name === 'viseur' ? 'assets/minecraft/textures/gui/icons.png' : 'assets/minecraft/textures/particle/particles.png';
    const hash = (await baseFiles().catch(() => new Map())).get(path);
    if (hash) return hashUrl(hash);
    const usual = (await loadReference()).find(i => i.cat === 'Interface' && i.name === name);
    return usual ? url(REF, usual.preview) : null;
  },
  sheetChoices(name) {
    const owners = new Set(items.filter(i => i.cat === 'Interface' && i.name === name).flatMap(i => i.owners));
    return { packs: index.packs.filter(p => owners.has(p)), current: chosen.get('Interface:' + name)?.pack || '' };
  },
  setSheet(name, pack) {
    const key = 'Interface:' + name;
    const item = pack && items.find(i => i.key === key && i.owners.includes(pack));
    if (item) choose([view(item, pack)]);
    else chosen.delete(key);
    save(); updateSelection(); renderChosen();
  },
  catRank(name) {
    const group = MERGE[name] || name;
    return (['PvP', 'Outils', ...MAIN].indexOf(group) + 1 || 99) * 100 + (ORDER.indexOf(name) + 1 || 99);
  },
  // la place de la catégorie dans les onglets
  tabRank(name) {
    return (MAIN.indexOf(MERGE[name] || name) + 1 || 99) * 100 + (ORDER.indexOf(name) + 1 || 99);
  },
  animated: () => $('animate').checked,
  isChosen: item => picked(item),
  sample: item => view(item, item.owners[0]),
  // Le catalogue, sur l'item ou le bloc demandé dans l'aperçu
  find({ cat: wanted, name, keys, missing }) {
    const tab = [...$('tabs').children].find(t => t.dataset.cat === (MERGE[wanted] || wanted));
    if (!tab) return;
    $('pack').value = '';
    color = -1;
    renderColors();
    $('q').value = name;
    only = new Set(keys);
    openTab(tab);
    returnTo = missing ? new Set(keys) : null;
  },
};

function openTab(tab) {
  cat = tab.dataset.cat; page = 0; firstFor = null;
  $('title').textContent = cat || 'Tout';
  for (const t of $('tabs').children) t.setAttribute('aria-pressed', t === tab);
  showPreview(false);
  render();
}

// Le pack a changé : l'aperçu le relit (une seule fois si plusieurs changements se suivent)
function refreshPreview() {
  if (!previewing || !apercu) return;
  clearTimeout(refreshing);
  refreshing = setTimeout(() => apercu.refresh(), 100);
}

// mode : 'game' (1ère personne), 'show' (aperçu du pack) ou rien (catalogue)
async function showPreview(mode) {
  previewing = mode;
  document.body.classList.toggle('previewing', !!mode);
  $('apercu').hidden = !mode;
  if (!mode) return apercu?.close();
  try {
    apercuLoad ||= import('./preview.js').then(m => m.createPreview(previewApi));
    apercu = await apercuLoad;
    if (previewing) apercu.open(previewing);
  } catch (e) {
    console.warn(e);
    $('loading').textContent = 'Aperçu indisponible : recharge la page (Ctrl+F5).';
    apercuLoad = null;
  }
}

// Onglets de catégories, avec une texture des packs comme icône
function renderTabs() {
  const present = new Set(Object.entries(index.cats).filter(([, c]) => !removed(c)).map(([name]) => MERGE[name] || name));
  const names = [...MAIN, ...[...present].filter(n => !MAIN.includes(n)).sort((a, b) => a.localeCompare(b, 'fr'))]
    .filter(n => present.has(n));
  // icône de chaque onglet : l'image de icons/, sinon une texture 2D tirée des packs
  const own = name => {
    const img = el('img', { src: `icons/${TAB_ICONS[name]}.png`, alt: '', className: 'own' });
    img.onload = () => img.classList.toggle('smooth', img.naturalWidth > 32);   // les petites restent nettes
    img.onerror = () => img.replaceWith(MAIN.includes(name) ? '' : 'Tout');
    return img;
  };
  const flat = index.icons.map(i => view(i, i.owners[0]));
  $('tabs').replaceChildren(...['', ...names].map(name => {
    const icon = name in TAB_ICONS ? null : flat.find(i => i.group === name);
    const tab = el('button', { title: name || 'Tout' },
      ...(name in TAB_ICONS ? [own(name)]
        : icon ? [el('img', { crossOrigin: 'anonymous', src: url(icon.pack, icon.preview), alt: '' })] : []),
      ...(MAIN.includes(name) ? [el('span', {}, name)] : name in TAB_ICONS || icon ? [] : [name.slice(0, 2)]));
    tab.setAttribute('aria-label', name || 'Tout');
    tab.setAttribute('aria-pressed', name === cat);
    tab.dataset.cat = name;
    tab.onclick = () => {
      if (tab.classList.contains('locked')) return void ($('status').textContent = 'Choisis d\'abord une armure ou une épée en paladium.');
      if (only) { only = null; $('q').value = ''; }
      returnTo = null;
      openTab(tab);
    };
    return tab;
  }));
  for (const [mode, label] of [['game', '1ère personne'], ['show', 'Aperçu du pack']]) {
    const look = el('button', { className: 'preview-tab', title: label }, el('span', {}, label));
    look.setAttribute('aria-pressed', previewing === mode);
    look.onclick = () => {
      for (const t of $('tabs').children) t.setAttribute('aria-pressed', t === look);
      showPreview(mode);
    };
    $('tabs').append(look);
  }
}

Promise.all([
  fetch('data/index.json', { cache: 'no-cache' }).then(r => r.json()),
  import('./viewer.js').then(m => m.createViewer(url, isArmor))
    .catch(e => { console.warn(e); $('viewing').textContent = 'Aperçu 3D indisponible.'; return null; })
]).then(([data, v]) => {
  viewer = v;
  index = data;
  index.icons.forEach(prepare);
  if (!index.cats[cat]) cat = '';
  $('title').textContent = cat || 'Tout';
  renderTabs();
  updateLock();
  options($('pack'), 'Tous les packs', index.packs);
  options($('base'), 'Aucun', index.packs);
  for (const id of ['q', 'pack']) $(id).oninput = () => { if (id === 'q') only = null; page = 0; render(); };
  $('base').onchange = () => { save(); renderChosen(); };
  $('novanilla').onchange = () => { page = 0; render(); refreshPreview(); };
  $('add').onclick = () => toggle(viewed);
  $('animate').onchange = () => viewer?.setAnimated($('animate').checked);
  for (const [id, step] of [['prev', -1], ['next', 1]]) {
    $(id).onclick = () => { page += step; render(); $('tabs').scrollIntoView(); };
  }
  $('dl').onclick = download;
  setupInfos();
  $('color').hidden = !data.colors;   // calculées au build : absentes d'un ancien catalogue
  $('color').onclick = () => {
    $('colors').hidden = !$('colors').hidden;
    $('color').setAttribute('aria-expanded', !$('colors').hidden);
  };
  renderColors();
  document.addEventListener('click', e => {
    if (!e.target.closest('.picker')) { $('colors').hidden = true; $('color').setAttribute('aria-expanded', false); }
  });
  $('share').onclick = share;
  $('clear').onclick = clearSelection;
  window.onhashchange = () => openSelection(false);
  $('toggle').onclick = () => setSide(document.body.classList.contains('closed'));
  $('close').onclick = () => setSide(false);
  $('theme').onclick = () => setTheme(document.documentElement.dataset.theme !== 'dark');
  narrow.onchange = () => setSide(!narrow.matches);
  let saved;
  try { saved = localStorage.getItem('theme'); } catch {}
  setTheme(saved === 'dark');
  setSide(!narrow.matches);
  fit();
  render();
  new ResizeObserver(() => { if (fit()) render(); }).observe($('grid'));
  openSelection(true);
}).catch(() => $('status').textContent = 'Impossible de charger le catalogue.');
