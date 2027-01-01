import { formatted, strip } from './format.js';
import { PACKS_URL } from './config.js';

const $ = id => document.getElementById(id);
const BASE = PACKS_URL ? PACKS_URL.replace(/\/+$/, '') + '/f' : 'store';
const hashUrl = hash => `${BASE}/${hash.slice(0, 2)}/${hash}`;   // chaque contenu n'est stocké qu'une fois
const hashes = new Map();   // pack + chemin -> empreinte, pour les objets affichés
const url = (pack, path) => hashUrl(hashes.get(pack + '\n' + path) || '00missing');
const chosen = new Map();   // clé de l'objet -> choix (un seul pack par objet)
let items = [], page = 0, cat = 'Armures portées', viewer = null, viewed = null;
let index = null, drawing = 0;
const loaded = new Map();   // catégorie -> objets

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
  item.owners = item.p.map(n => index.packs[n]);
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
const MERGE = { Bottes: 'Items armure', Casques: 'Items armure', Plastrons: 'Items armure', 'Jambières': 'Items armure',
                Pelles: 'Outils', Pioches: 'Outils', Haches: 'Outils', Hammers: 'Outils',
                Fastswords: 'Outils', 'Builder wands': 'Outils', 'Épées': 'PvP', 'Potion launcher': 'PvP', Arc: 'PvP',
                Deltaplane: 'PvP', Backpacks: 'PvP', 'Infernal Knocker': 'PvP', Potions: 'PvP', Aimant: 'PvP',
                'Boule de neige': 'PvP', Dynamites: 'PvP' };
// Ordre des objets à l'intérieur d'un pack
const ORDER = ['Pioches', 'Haches', 'Pelles', 'Hammers', 'Fastswords', 'Builder wands',
               'Épées', 'Potion launcher', 'Arc', 'Deltaplane', 'Backpacks', 'Infernal Knocker', 'Potions', 'Aimant',
               'Boule de neige', 'Dynamites'];
const rank = i => (ORDER.indexOf(i.cat) + 1) || ORDER.length + 1;
const GLINT = 'Enchanted item glint';
const PROPS = ['Minerais', 'Liquides', 'Machines', 'Coffres', 'Obsidienne', 'Enclume', 'Spike'];   // objets 3D posés seuls
const MAIN = ['Armures portées', 'Armures 3D', 'Items armure', 'Outils', 'PvP', 'Sticks', ...PROPS, GLINT, 'Interface'];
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
  ...[1,2,3,4,5,6,7,8].map(n => ['slot', 1 + n * 20, 53.5, 20, 21.5]),
];
let hudScale = 3;
const narrow = matchMedia('(max-width: 800px)');

// Mesure la place disponible : rien à faire défiler
function fit() {
  const { clientWidth: w, clientHeight: h } = $('grid');
  if (!w || !h) return false;
  const next = { cols: Math.max(1, Math.floor(w / 104)), rows: Math.max(1, Math.floor(h / TILE)), height: h };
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
  $('toggle').textContent = `${open ? 'Masquer' : 'Afficher'} mon pack (${chosen.size})`;
}

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').textContent = dark ? 'Thème clair' : 'Thème sombre';
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch {}
}

const isArmor = i => i.cat.startsWith('Armures');
const is3D = i => isArmor(i) || PROPS.includes(i.cat) || i.files.some(f => f.endsWith('/model.json'));
const isWeapon = i => i.cat === 'Épées' && !i.files.some(f => f.includes('/patern/'));
const hasPreview = i => isArmor(i) || isWeapon(i) || PROPS.includes(i.cat) || i.cat === GLINT;

// L'enchantement se montre sur les pièces en paladium choisies
function paladium() {
  const list = [...chosen.values()];
  const armor = list.find(c => c.cat === 'Armures portées' && /^paladium(?!_green)/i.test(c.name));
  const sword = list.find(c => /^paladium_?sword$/i.test(c.name));
  const isPlate = c => /^paladium_?chestplate$/i.test(c.name);
  const pack = (armor || sword)?.pack;
  let plate = pack && list.find(isPlate);
  const owned = pack && !plate && items.find(c => c.owners.includes(pack) && isPlate(c));
  if (owned) plate = view(owned, pack);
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

// Aperçu, avec animation si la texture a un .mcmeta
async function draw(canvas, item) {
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
    const side = item.multi && size.cols > 1 ? 2 : 1;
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
  for (const { pack, list } of groups) {
    let start = 0;
    while (start < list.length) {
      const need = list[start].multi && size.cols > 1 ? 2 : 1;
      let rows = Math.floor((free - HEADER) / TILE);
      if (rows < need && pages.at(-1).length) { pages.push([]); free = size.height; continue; }
      rows = Math.max(need, rows);
      const { count, used } = fill(list.slice(start), rows);
      pages.at(-1).push({ pack, all: list, part: list.slice(start, start + count) });
      free -= HEADER + used * TILE;
      start += count;
    }
  }
  return pages;
}

// Packs dont une armure portée a été choisie : proposés en premier
const suggested = () => new Set([...chosen.values()].filter(c => c.cat === 'Armures portées').map(c => c.pack));

// Une section par pack, dessinée comme la barre du joueur en jeu
function hud({ pack, all, part }) {
  const pick = el('button', { className: 'pick', all, onclick: () => toggleGroup(all) });
  const head = el('div', { className: 'head' }, el('span', { className: 'name', title: strip(pack) }, formatted(pack)), pick);
  const board = el('div', { className: 'hud' });
  board.style.width = `${182 * hudScale}px`;
  board.style.height = `${76 * hudScale}px`;
  const byName = new Map(part.map(i => [i.name, i]));
  for (const [name, x, y, w, h] of HUD) {
    const item = byName.get(name);
    if (!item) continue;
    const node = el('button', { className: 'card piece' }, el('img', { crossOrigin: 'anonymous', src: url(item.pack, item.preview), alt: '' }),
      el('span', { className: 'tip' }, name));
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
  for (const { pack, list } of groups) {
    if (pages.at(-1).length === per) pages.push([]);
    pages.at(-1).push({ pack, all: list, part: list });
  }
  return pages;
}

function card(item) {
  const canvas = el('canvas', { item, className: item.cat === GLINT ? 'wide' : viewer && is3D(item) ? 'big' : '' });
  const others = item.owners.filter(p => p !== item.pack);
  const tip = el('span', { className: 'tip' }, item.name, el('small', {}, formatted(item.pack)),
    ...(others.length ? [el('small', {}, `aussi dans : ${others.slice(0, 5).map(strip).join(', ')}` +
      (others.length > 5 ? ` et ${others.length - 5} autres` : ''))] : []));
  const node = el('button', { className: item.multi && size.cols > 1 ? 'card multi' : 'card' }, canvas, tip);
  node.setAttribute('aria-label', `${item.name}, ${strip(item.pack)}`);
  node.item = item;
  node.onclick = () => {
    if (!viewer || !hasPreview(item)) return toggle(item);
    // on regarde seulement : l'ajout se fait avec le bouton
    viewed = item;
    if (narrow.matches) setSide(true);
    updateSelection();
    if (item.cat !== GLINT) return viewer.show(item).catch(console.warn);
    const { armor } = paladium();
    if (armor) viewer.show(armor, item).catch(console.warn);
    else $('viewing').textContent = 'Choisis une armure portée en paladium pour voir l\'effet en 3D.';
  };
  watcher.observe(canvas);
  return node;
}

function section({ pack, all, part }, star) {
  const pick = el('button', { className: 'pick', all, onclick: () => toggleGroup(all) });
  const head = el('div', { className: 'head' }, el('span', { className: 'name', title: strip(pack) }, formatted(pack)), pick);
  if (star) head.append(el('span', { className: 'star' }, '★ Suggéré : même pack que ton armure'));
  const slots = el('div', { className: 'slots' }, ...part.map(card));
  slots.style.gridTemplateColumns = `repeat(${size.cols}, minmax(0, 1fr))`;
  return el('section', {}, head, slots);
}

async function render() {
  const turn = ++drawing;
  const wanted = catsOf(cat).concat(cat === GLINT ? ['Plastrons'] : []);
  if (wanted.some(c => !loaded.has(c))) $('status').textContent = 'Chargement…';
  try { await ensure(wanted); } catch { return void ($('status').textContent = 'Chargement impossible, réessaie.'); }
  if (turn !== drawing) return;   // on a changé d'onglet entre-temps

  const q = $('q').value.trim().toLowerCase();
  const filter = $('pack').value;
  const { unlocked } = paladium();
  const first = ['Items armure', 'Outils', 'PvP'].includes(cat) ? suggested() : new Set();
  const found = [];
  for (const i of items) {
    if (removed(i) || (i.cat === GLINT && !unlocked)) continue;
    if ((cat && i.group !== cat) || (filter && !i.owners.includes(filter))) continue;
    if (q && !(i.name + ' ' + i.cat + ' ' + i.group).toLowerCase().includes(q)) continue;
    // une texture partagée n'apparaît qu'une fois, sous le pack filtré ou suggéré
    found.push(view(i, filter || i.owners.find(p => first.has(p)) || i.owners[0]));
  }
  $('status').textContent = found.length ? `${found.length} résultat(s)` : 'Aucun résultat.';

  if (cat === 'Outils' || cat === 'PvP') found.sort((a, b) => rank(a) - rank(b));
  const byPack = new Map();
  for (const i of found) {
    if (!byPack.has(i.pack)) byPack.set(i.pack, []);
    byPack.get(i.pack).push(i);
  }
  const groups = [...byPack].map(([pack, list]) => ({ pack, list }))
    .sort((a, b) => index.packs.indexOf(a.pack) - index.packs.indexOf(b.pack));
  groups.sort((a, b) => first.has(b.pack) - first.has(a.pack));
  const isHud = cat === 'Interface';
  const pages = isHud ? paginateHud(groups) : paginate(groups);
  page = Math.max(0, Math.min(page, pages.length - 1));
  $('page').textContent = `Page ${page + 1} / ${pages.length}`;
  $('prev').disabled = page === 0;
  $('next').disabled = page >= pages.length - 1;
  $('grid').replaceChildren(...pages[page].map(entry => isHud ? hud(entry) : section(entry, first.has(entry.pack))));
  updateSelection();
}

// Onglet de l'enchantement : bloqué tant qu'aucune pièce en paladium n'est choisie
let glintRefs = '';
function updateLock() {
  const { armor, sword, plate, unlocked } = paladium();
  if (unlocked && !loaded.has('Plastrons')) ensure(['Plastrons']).then(updateLock);
  const tab = [...$('tabs').children].find(t => t.title.startsWith(GLINT));
  if (tab) {
    tab.classList.toggle('locked', !unlocked);
    tab.title = unlocked ? GLINT : `${GLINT} : choisis d'abord une armure portée ou une épée en paladium`;
  }
  const refs = [armor, sword, plate].map(i => i && i.pack + i.key).join();
  if (refs === glintRefs) return;
  glintRefs = refs;
  if (cat !== GLINT) return;
  if (!unlocked) $('tabs').firstElementChild.click();
  else render();
}

const picked = item => {
  const c = chosen.get(item.key);
  return !!c && (c.id === item.id || (!!item.tint && c.fid === item.fid));
};

function updateSelection() {
  for (const node of $('grid').querySelectorAll('.card')) {
    node.setAttribute('aria-pressed', picked(node.item));
    node.classList.toggle('viewed', node.item === viewed);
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

const stamp = (item, path) => path + '|' + item.h[path];   // même chemin et même contenu
const chosenFiles = () => new Set([...chosen.values()].flatMap(c => c.files.map(f => stamp(c, f))));
const isFull = (list, covered) => list.every(i => i.files.some(f => covered.has(stamp(i, f))));

// Ajoute des objets en retirant ceux qui écriraient les mêmes fichiers
function choose(list) {
  const taken = new Set(), added = [];
  for (const item of list) {
    if (item.files.some(f => taken.has(f))) continue;
    item.files.forEach(f => taken.add(f));
    added.push(item);
  }
  for (const [k, c] of chosen) if (c.files.some(f => taken.has(f))) chosen.delete(k);
  for (const item of added) chosen.set(item.key, item);
}

function toggleGroup(list) {
  if (isFull(list, chosenFiles())) {
    const files = new Set(list.flatMap(i => i.files.map(f => stamp(i, f))));
    for (const [k, c] of chosen) if (c.files.some(f => files.has(stamp(c, f)))) chosen.delete(k);
  } else choose(list);
  updateSelection(); renderChosen();
}

function toggle(item) {
  if (picked(item)) chosen.delete(item.key);
  else choose([item]);
  updateSelection(); renderChosen();
}

function renderChosen() {
  $('count').textContent = chosen.size;
  labelToggle();
  $('dl').disabled = !chosen.size && !$('base').value;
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
    const files = new Map();   // chemin dans le pack -> empreinte du contenu
    const base = index.packs.indexOf($('base').value);
    if (base >= 0) {
      const manifest = await get(`data/p/${base}.json`, 'json');
      const all = $('novanilla').checked ? manifest.files : { ...manifest.files, ...manifest.vanilla };
      for (const [path, hash] of Object.entries(all)) files.set(path, hash);
    }
    for (const c of chosen.values()) {
      // une texture choisie ne doit pas garder l'animation du pack de base
      c.files.forEach(f => files.delete(f + '.mcmeta'));
      c.files.forEach(f => files.set(f, c.h[f]));
    }
    const zip = new JSZip();
    zip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: 1, description: 'Mon pack personnalisé' } }, null, 2));
    const list = [...files];
    for (let n = 0; n < list.length; n += 20) {
      await Promise.all(list.slice(n, n + 20).map(async ([path, hash]) => zip.file(path, await get(hashUrl(hash)))));
      button.textContent = `Préparation… ${Math.min(n + 20, list.length)}/${list.length}`;
    }
    const a = el('a', { href: URL.createObjectURL(await zip.generateAsync({ type: 'blob' })), download: 'MonPack.zip' });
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

// Onglets de catégories, avec une texture des packs comme icône
function renderTabs() {
  const present = new Set(Object.entries(index.cats).filter(([, c]) => !removed(c)).map(([name]) => MERGE[name] || name));
  const names = [...MAIN, ...[...present].filter(n => !MAIN.includes(n)).sort((a, b) => a.localeCompare(b, 'fr'))]
    .filter(n => present.has(n));
  // icône de chaque onglet : une texture 2D tirée des packs
  const prefer = { '': /paladiumCore|_backpack/, 'Armures 3D': /ancient_chestplate|endium_chestplate/,
                   'Armures portées': /titane_chestplate|_chestplate/,
                   'Items armure': /paladium_chestplate|_helmet/, 'Outils': /paladium_pickaxe|_pickaxe/, 'PvP': /paladium_sword|_sword/,
                   'Sticks': /StickOfGod|Stick$/ };
  const flat = index.icons.map(i => view(i, i.owners[0]));
  $('tabs').replaceChildren(...['', ...names].map(name => {
    const icon = (prefer[name] && flat.find(i => prefer[name].test(i.name))) || flat.find(i => i.group === name);
    const tab = el('button', { title: name || 'Tout' },
      ...(icon ? [el('img', { crossOrigin: 'anonymous', src: url(icon.pack, icon.preview), alt: '' })] : []),
      ...(MAIN.includes(name) ? [el('span', {}, name)] : icon ? [] : [(name || 'Tout').slice(0, 2)]));
    tab.setAttribute('aria-label', name || 'Tout');
    tab.setAttribute('aria-pressed', name === cat);
    tab.onclick = () => {
      if (tab.classList.contains('locked')) return void ($('status').textContent = 'Choisis d\'abord une armure portée ou une épée en paladium.');
      cat = name; page = 0;
      $('title').textContent = name || 'Tout';
      for (const t of $('tabs').children) t.setAttribute('aria-pressed', t === tab);
      render();
    };
    return tab;
  }));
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
  for (const id of ['q', 'pack']) $(id).oninput = () => { page = 0; render(); };
  $('base').onchange = renderChosen;
  $('novanilla').onchange = () => { page = 0; render(); };
  $('add').onclick = () => toggle(viewed);
  $('animate').onchange = () => viewer?.setAnimated($('animate').checked);
  for (const [id, step] of [['prev', -1], ['next', 1]]) {
    $(id).onclick = () => { page += step; render(); $('tabs').scrollIntoView(); };
  }
  $('dl').onclick = download;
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
}).catch(() => $('status').textContent = 'Impossible de charger le catalogue.');
