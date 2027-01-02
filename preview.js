// Onglet « Aperçu » : le pack en jeu (première personne) et la vitrine de ses blocs et armures
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { formatted, strip } from './format.js';
import { build, defaults, frameTexture, mannequin, part, pose } from './viewer.js';

const $ = id => document.getElementById(id);
const rad = THREE.MathUtils.degToRad;
const HOTBAR = 'texturepack-hotbar';
const MIN_CLICK = 50;   // 20 clics par seconde au plus
const CRIT_CHANCE = 0.25;

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const image = src => new Promise((done, fail) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => done(img);
  img.onerror = () => fail(new Error('Image illisible : ' + src));
  img.src = src;
});
function pixels(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
// ---------- l'objet tenu en main ----------
// Comme le jeu : l'image 2D a une épaisseur d'un seizième, avec une tranche au bord de chaque pixel visible
function extrude(canvas) {
  const W = canvas.width, H = Math.min(canvas.height, canvas.width * 4);
  const data = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  const opaque = (x, y) => x >= 0 && y >= 0 && x < W && y < H && data[(y * W + x) * 4 + 3] >= 26;
  const position = [], uv = [], color = [];
  const shade = s => new THREE.Color().setScalar(s).convertSRGBToLinear().r;
  const quad = (points, uvs, light) => {
    for (const n of [0, 1, 2, 0, 2, 3]) {
      position.push(...points[n]);
      uv.push(...uvs[n]);
      color.push(light, light, light);
    }
  };
  const D = -1 / 16;
  const whole = [[1, 0], [0, 0], [0, 1], [1, 1]];   // l'image est retournée, comme dans le jeu
  quad([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], whole, shade(1));
  quad([[0, 0, D], [0, 1, D], [1, 1, D], [1, 0, D]], [whole[0], whole[3], whole[2], whole[1]], shade(0.8));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!opaque(x, y)) continue;
      const x0 = 1 - (x + 1) / W, x1 = 1 - x / W, y0 = 1 - (y + 1) / H, y1 = 1 - y / H;
      const spot = Array(4).fill([(x + 0.5) / W, 1 - (y + 0.5) / H]);
      if (!opaque(x, y - 1)) quad([[x0, y1, 0], [x1, y1, 0], [x1, y1, D], [x0, y1, D]], spot, shade(0.9));
      if (!opaque(x, y + 1)) quad([[x0, y0, D], [x1, y0, D], [x1, y0, 0], [x0, y0, 0]], spot, shade(0.55));
      if (!opaque(x - 1, y)) quad([[x1, y0, 0], [x1, y0, D], [x1, y1, D], [x1, y1, 0]], spot, shade(0.7));
      if (!opaque(x + 1, y)) quad([[x0, y0, D], [x0, y0, 0], [x0, y1, 0], [x0, y1, D]], spot, shade(0.7));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return geometry;
}

const from = item => item.ref ? 'texture par défaut' : strip(item.pack);
const hasModel = item => !!item.model || item.files.some(f => f.toLowerCase().endsWith('/model.json'));
const isCube = item => !!(item.faces || item.multi || item.cat === 'Coffres') && !item.gem && !item.stack;
// Les objets qu'on peut tenir : ni les modèles d'armure, ni l'interface, ni les textures de blocs seules
export const holdable = item => !item.m && !['Interface', 'Enchanted item glint', 'Liquides', 'Blocs'].includes(item.cat);

async function heldObject(item, url, icon) {
  const object = new THREE.Group(), updates = [];
  if (hasModel(item)) {   // modèle 3D : rangé dans le même plan que l'image d'une arme
    const built = await build(item, url);
    const turned = new THREE.Group(), tilted = new THREE.Group();
    turned.add(built.object);
    // le marteau ancien a sa grosse face du côté opposé aux épées : on le retourne pour qu'elle frappe vers l'avant
    turned.rotation.y = item.cat === 'Marteau Ancient' ? -Math.PI / 2 : Math.PI / 2;
    tilted.add(turned);
    tilted.rotation.z = rad(45);
    const bounds = new THREE.Box3().setFromObject(turned, true);
    const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
    turned.position.sub(center);
    const scale = 1.08 / Math.max(size.x, size.y, size.z, 1);
    tilted.scale.setScalar(scale);
    tilted.position.set(0.5, 0.5, -1 / 32);
    object.add(tilted);
    const { form, anim } = defaults(built.animations);
    updates.push(...built.updates, t => built.model && pose(built.model,
      [form, anim === 'idle' ? anim : ''].filter(Boolean).map(n => ({ anim: built.animations[n], time: t }))));
    return { object, updates, flat: true };
  }
  if (isCube(item)) {
    const built = await build(item, url);
    const bounds = new THREE.Box3().setFromObject(built.object, true);
    const size = bounds.getSize(new THREE.Vector3());
    const turned = new THREE.Group();
    turned.add(built.object);
    built.object.position.sub(bounds.getCenter(new THREE.Vector3()));
    turned.scale.setScalar(1 / Math.max(size.x, size.y, size.z, 16));
    turned.rotation.y = rad(90);
    object.add(turned);
    return { object, updates: built.updates, flat: false };
  }
  let canvas, map;
  if (item.tint || item.cycle) {   // image composée par le site
    canvas = await icon(item);
    map = pixels(canvas);
  } else {
    const path = item.gem || item.preview;
    const { tex, animate } = await frameTexture(item, path, url);
    canvas = tex.image;
    map = tex;
    updates.push(animate);
  }
  object.add(new THREE.Mesh(extrude(canvas), new THREE.MeshBasicMaterial({
    map, alphaTest: 0.1, vertexColors: true, side: THREE.DoubleSide,
  })));
  return { object, updates, flat: true };
}

// Placement de la main, repris des transformations de la 1.7.10
function handMatrix(swing, equip, flat) {
  const matrix = new THREE.Matrix4(), step = new THREE.Matrix4();
  const move = (x, y, z) => matrix.multiply(step.makeTranslation(x, y, z));
  const turn = (axis, degrees) => matrix.multiply(step[`makeRotation${axis}`](rad(degrees)));
  const grow = s => matrix.multiply(step.makeScale(s, s, s));
  const root = Math.sin(Math.sqrt(swing) * Math.PI), square = Math.sin(swing * swing * Math.PI);
  move(-root * 0.4, Math.sin(Math.sqrt(swing) * Math.PI * 2) * 0.2, -Math.sin(swing * Math.PI) * 0.2);
  move(0.56, -0.52 - (1 - equip) * 0.6, -0.72);
  turn('Y', 45);
  turn('Y', -square * 20);
  turn('Z', -root * 20);
  turn('X', -root * 80);
  grow(0.4);
  if (flat) {
    move(0, -0.3, 0);
    grow(1.5);
    turn('Y', 50);
    turn('Z', 335);
    move(-0.9375, -0.0625, 0);
  }
  return matrix;
}

// ---------- particules de coups ----------
const COUNT = 1200;
function particles(map) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map, alphaTest: 0.1, side: THREE.DoubleSide }), COUNT);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.setColorAt(0, new THREE.Color());
  return mesh;
}
// Sans particles.png dans le pack : une petite étoile dessinée par le site
function star() {
  const canvas = el('canvas', { width: 8, height: 8 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  for (const [x, y, w, h] of [[3, 0, 2, 8], [0, 3, 8, 2], [2, 2, 4, 4]]) ctx.fillRect(x, y, w, h);
  return canvas;
}
function tile(sheet, index) {   // la feuille fait 16 x 16 cases
  const size = sheet.width / 16;
  const canvas = el('canvas', { width: size, height: size });
  canvas.getContext('2d').drawImage(sheet, index % 16 * size, Math.floor(index / 16) * size, size, size, 0, 0, size, size);
  return canvas;
}

// ---------- la vitrine ----------
const ZONES = [   // par ordre d'importance : de l'avant (près de la caméra) vers le fond, et de gauche à droite
  ['Armures', 'Armures'], ['Obsidienne', 'Obsidiennes'], ['Enclume', 'Enclumes'], ['Spike', 'Spikes'],
  ['Liquides', 'Liquides'], ['Machines', 'Machines'], ['Coffres', 'Coffres'], ['Pillage', 'Pillage'],
  ['Minerais', 'Minerais'], ['Slime Pad', 'Slime Pads'], ['Autres', 'Autres blocs'],
];
// La liste à côté de la vitrine suit le même ordre, puis viennent les objets
const CATS = [['Armures', 'Armures'], ['Obsidienne', 'Obsidiennes'], ['Enclume', 'Enclumes'], ['Spike', 'Spikes'],
  ['Liquides', 'Liquides'], ['Machines', 'Machines'], ['Coffres', 'Coffres'], ['Pillage', 'Pillage'],
  ['Minerais', 'Minerais'], ['Slime Pad', 'Slime Pads'], ['Blocs', 'Autres blocs']];
const NOT_ITEMS = ['Interface', 'Enchanted item glint'];
const SEEN = 3;   // un type absent du pack n'est signalé que s'il est dans au moins trois packs
const MODDED = /^assets\/(palamod\/textures\/blocks|palaspawner\/textures\/blocks|jobs\/textures\/blocks|guardiangolem\/textures\/blocks)\/(?!fluids\/|spike\/|ancient_hammer\/)/i;
const stem = path => path.split('/').pop().replace(/\.png$/i, '');

// Les textures moddées isolées (TNT, spawners, hopper...) réunies en blocs d'après leur nom
function looseBlocks(list) {
  const groups = new Map();
  for (const item of list) {
    if (item.cat !== 'Blocs') continue;
    const path = item.files.find(f => f.toLowerCase().endsWith('.png'));
    if (!path || !MODDED.test(path)) continue;
    const found = stem(path).toLowerCase().match(/^(.*?)(?:_(top|side|bottom|front|outside|inside))?$/);
    const name = found[1], role = found[2] === 'outside' ? 'side' : found[2] || 'side';
    if (role === 'inside') continue;
    const key = path.slice(0, path.lastIndexOf('/') + 1).toLowerCase() + name;
    if (!groups.has(key)) groups.set(key, { key, name, faces: {}, zone: key.includes('/pillage/') ? 'Pillage' : 'Autres' });
    groups.get(key).faces[role] ||= [item, path];
  }
  // le dessus des spawners est commun à tous
  const top = [...groups.values()].find(g => g.name === 'spawner' && g.faces.top);
  if (top) {
    groups.delete(top.key);
    for (const group of groups.values()) if (group.name.endsWith('_spawner')) group.faces.top ||= top.faces.top;
  }
  return [...groups.values()];
}

// Chaque type de bloc de la vitrine, qu'il soit dans le pack ou pas
function showcaseEntries(list, everything) {
  const zoneOf = i => i.cat === 'Minerais' ? (i.faces || i.ore ? 'Minerais' : null)
    : ['Obsidienne', 'Machines', 'Coffres', 'Liquides', 'Enclume', 'Spike', 'Slime Pad'].includes(i.cat) ? i.cat
    : i.cat === 'Pillage' && i.faces ? 'Pillage' : null;
  const label = i => i.cat === 'Coffres' ? stem(i.preview) : i.name;
  const entries = new Map();
  for (const item of list) {
    const zone = zoneOf(item);
    if (zone && !entries.has(item.key)) entries.set(item.key, { zone, name: label(item), item });
  }
  for (const group of looseBlocks(list)) entries.set(group.key, group);
  const keysOf = group => Object.values(group.faces).map(([item]) => item.key);
  // les types absents du pack : ceux qu'on voit dans au moins trois packs du site
  const known = new Map();
  for (const item of everything) {
    const zone = zoneOf(item);
    if (!zone || item.vanilla) continue;   // le vanilla n'est jamais « manquant » (sauf les exceptions, non marquées)
    if (!known.has(item.key)) known.set(item.key, { zone, name: label(item), cat: item.cat, keys: new Set([item.key]), owners: new Set() });
    for (const pack of item.owners) known.get(item.key).owners.add(pack);
  }
  for (const group of looseBlocks(everything)) {
    if (!known.has(group.key)) known.set(group.key, { zone: group.zone, name: group.name, cat: 'Blocs', keys: new Set(), owners: new Set() });
    for (const key of keysOf(group)) known.get(group.key).keys.add(key);
    for (const [item] of Object.values(group.faces)) for (const pack of item.owners) known.get(group.key).owners.add(pack);
  }
  for (const [key, { zone, name, cat, keys, owners }] of known) {
    if (!entries.has(key) && owners.size >= SEEN) entries.set(key, { key, zone, name, missing: true, find: { cat, name, keys: [...keys], missing: true } });
  }
  return [...entries.values()].sort((a, b) => !!a.missing - !!b.missing || a.name.localeCompare(b.name, 'fr', { numeric: true }));
}

// Chaque item et bloc du site, avec la texture du pack quand il y en a une
function checklist(list, everything) {
  const chosen = new Map();
  for (const item of list) if (!chosen.has(item.key)) chosen.set(item.key, item);
  // un même fichier peut être rangé sous deux catégories : il compte comme présent dans les deux
  const stamps = new Set(list.flatMap(i => i.files.map(f => f.toLowerCase() + '|' + i.h[f])));
  const types = new Map();
  for (const item of everything) {
    if (NOT_ITEMS.includes(item.cat)) continue;
    let type = types.get(item.key);
    if (!type) types.set(item.key, type = { common: item, owned: null, owners: new Set() });
    else if (item.owners.length > type.common.owners.length) type.common = item;
    if (!type.owned && item.files.every(f => stamps.has(f.toLowerCase() + '|' + item.h[f]))) type.owned = item;
    for (const pack of item.owners) type.owners.add(pack);
  }
  const entries = [];
  for (const [key, { common, owned, owners }] of types) {
    const item = chosen.get(key) || owned;
    if (item || (owners.size >= SEEN && !common.vanilla)) entries.push({ key, cat: common.cat, item: item || common, missing: !item });
  }
  return entries;
}

// Une armure par ensemble et par niveau, le modèle 3D de préférence
export function armorModels(list) {
  const sets = new Map();
  for (const item of list) {
    if (!item.m) continue;
    const key = `${item.set}:${item.level || 0}`;
    if (!sets.has(key) || (item.m === '3d' && sets.get(key).m !== '3d')) sets.set(key, item);
  }
  return [...sets.values()];
}

const armorKey = item => `${item.set}:${item.level || 0}`;
// Les ensembles absents du pack qu'on peut montrer avec leur texture par défaut
function missingArmors(list, everything, reference) {
  const have = new Set(armorModels(list).map(armorKey));
  const usual = new Map(armorModels(reference).map(i => [armorKey(i), i]));
  const known = new Map();
  for (const item of everything) {
    if (!item.m || item.vanilla) continue;
    const id = armorKey(item);
    if (!known.has(id)) known.set(id, { keys: new Set(), owners: new Set() });
    known.get(id).keys.add(item.key);
    for (const pack of item.owners) known.get(id).owners.add(pack);
  }
  return [...known].filter(([id, { owners }]) => !have.has(id) && usual.has(id) && owners.size >= SEEN)
    .map(([id, { keys }]) => ({ item: usual.get(id), keys: [...keys] }));
}
// Les textures par défaut, une par sorte d'objet
function byKey(reference) {
  const map = new Map();
  for (const item of reference) if (!item.vanilla && !map.has(item.key)) map.set(item.key, item);
  return map;
}

async function armorStand(item, url) {
  const group = new THREE.Group(), updates = [];
  const body = mannequin();
  body.traverse(o => { if (o.isMesh) o.material.color.set(0x474c57); });
  group.add(body);
  if (item) {
    const built = await build(item, url);
    group.add(built.object);
    const { form, anim } = defaults(built.animations);
    updates.push(...built.updates, t => built.model && pose(built.model,
      [form, anim === 'idle' ? anim : ''].filter(Boolean).map(n => ({ anim: built.animations[n], time: t }))));
  }
  return { object: group, updates };
}

async function looseCube(group, url) {
  const faces = {}, updates = [];
  await Promise.all(Object.entries(group.faces).map(async ([role, [item, path]]) => {
    const { tex, animate } = await frameTexture(item, path, url);
    faces[role] = tex;
    updates.push(animate);
  }));
  const side = faces.side || faces.front || faces.top || faces.bottom;
  const maps = ['side', 'side', 'top', 'bottom', 'front', 'side'].map(role => faces[role] || side);
  return { object: part([0, 0, 0], [16, 16, 16], maps), updates };
}

function ghost() {
  const box = new THREE.BoxGeometry(14, 14, 14);
  const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false }));
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0x55606c, transparent: true, opacity: 0.7 })));
  mesh.position.y = 7;
  mesh.userData.ghost = true;
  return { object: mesh, updates: [] };
}

// Ce qui manque au pack : la texture par défaut, à demi transparente (et entourée, pour un bloc)
function fade({ object, updates }, outline) {
  object.traverse(o => {
    if (!o.isMesh) return;
    for (const material of [o.material].flat()) {
      if (material.isShaderMaterial) { material.visible = false; continue; }
      Object.assign(material, { transparent: true, opacity: 0.45, needsUpdate: true });
    }
  });
  if (outline) {
    const box = new THREE.Box3().setFromObject(object, true), size = box.getSize(new THREE.Vector3());
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)),
      new THREE.LineBasicMaterial({ color: 0x55606c, transparent: true, opacity: 0.7 }));
    box.getCenter(edges.position);
    object.updateMatrixWorld();
    object.worldToLocal(edges.position);
    object.add(edges);
  }
  return { object, updates };
}

function sign(text) {
  const canvas = el('canvas', { width: 512, height: 96 });
  const ctx = canvas.getContext('2d');
  ctx.font = '56px "Pixelify Sans", monospace';
  const width = Math.min(512, ctx.measureText(text).width + 48);
  ctx.fillStyle = '#1b1b1fdd';
  ctx.fillRect(256 - width / 2, 8, width, 80);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }));
  sprite.material.map.colorSpace = THREE.SRGBColorSpace;
  sprite.scale.set(5.3, 1, 1);
  sprite.renderOrder = 2;
  return sprite;
}

// Range des objets côte à côte, en passant à la ligne ; renvoie la taille occupée
function arrange(holder, objects, limit) {
  const GAP = 0.7;
  const rows = [[]];
  let width = 0;
  for (const object of objects) {
    const size = new THREE.Box3().setFromObject(object, true).getSize(new THREE.Vector3());
    const w = Math.max(1, size.x), d = Math.max(1, size.z);
    if (rows.at(-1).length && width + GAP + w > limit) { rows.push([]); width = 0; }
    width += (rows.at(-1).length ? GAP : 0) + w;
    rows.at(-1).push({ object, w, d });
  }
  const widths = rows.map(row => row.reduce((sum, o) => sum + o.w, GAP * (row.length - 1)));
  const depths = rows.map(row => Math.max(0, ...row.map(o => o.d)));
  const total = { w: Math.max(3, ...widths), d: depths.reduce((sum, d) => sum + d, GAP * (rows.length - 1)) };
  let z = total.d / 2;   // la première rangée devant, près de la caméra
  rows.forEach((row, n) => {
    z -= depths[n];
    let x = -widths[n] / 2;
    for (const { object, w } of row) {
      const bounds = new THREE.Box3().setFromObject(object, true);
      const center = bounds.getCenter(new THREE.Vector3());
      object.position.x += x + w / 2 - center.x;
      object.position.z += z + depths[n] / 2 - center.z;
      object.position.y -= bounds.min.y;
      holder.add(object);
      x += w + GAP;
    }
    z -= GAP;
  });
  return total;
}

// ---------- la page ----------
export function createPreview(api) {
  const { url } = api;
  const stage = $('stage'), hud = $('hud');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.autoClear = false;
  stage.prepend(renderer.domElement);

  // Scène « 1ère personne »
  const game = new THREE.Scene();
  game.background = new THREE.Color();
  const eyes = new THREE.PerspectiveCamera(70, 1, 0.05, 100);
  eyes.position.set(0, 1.62, 0);
  eyes.lookAt(0, 1.05, -2.6);   // le mannequin un peu haut, au-dessus de la barre d'accès rapide
  const dummy = new THREE.Group();
  dummy.position.set(0, 0, -2.6);
  dummy.rotation.y = Math.PI;
  dummy.scale.setScalar(1.8 / 32);
  game.add(dummy);
  const handScene = new THREE.Scene();
  const handCamera = new THREE.PerspectiveCamera(70, 1, 0.05, 20);
  const hand = new THREE.Group();
  hand.matrixAutoUpdate = false;
  handScene.add(hand);

  // Scène « aperçu du pack »
  const show = new THREE.Scene();
  show.background = new THREE.Color();
  // pas de ciel : un fond uni, de la couleur des cases des groupes, qui suit le thème
  const paint = () => {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--slot').trim();
    game.background.set(color);
    show.background.set(color);
  };
  paint();
  new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  const world = new THREE.Group();
  show.add(world);
  const orbitCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  const orbit = new OrbitControls(orbitCamera, renderer.domElement);
  orbit.maxPolarAngle = rad(86);

  let mode = 'game', active = false, turn = 0, framed = '';
  let list = [], everything = [], reference = [], held = null, dummyBuilt = null, showUpdates = [];
  let slots = Array(9).fill(null), selected = 0, picking = -1;
  let swingStart = -1e9, equipStart = -1e9, lastClick = -1e9, hurtStart = -1e9;
  let sharp = [], critical = [], magicMesh = null, critMesh = null, particleSource;
  let heldTurn = 0, dummyTurn = 0, showTurn = 0, showSignature = '';
  const cache = new Map();   // objet -> sa construction 3D dans la vitrine
  const idOf = item => item.key + '\n' + item.name;

  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(HOTBAR)); } catch {}
  if (!Array.isArray(stored)) stored = null;

  // --- objet en main et barre d'accès rapide ---
  function items() {
    const byId = new Map();
    for (const item of list) if (holdable(item) && !byId.has(idOf(item))) byId.set(idOf(item), item);
    // ce qui manque au pack se tient avec sa texture par défaut, comme en jeu
    const owned = new Set(list.map(i => i.key)), known = new Set(everything.map(i => i.key));
    for (const item of reference) {
      if (holdable(item) && !item.vanilla && known.has(item.key) && !owned.has(item.key)) byId.set(idOf(item), item);
    }
    return byId;
  }
  function fillSlots() {
    const byId = items();
    if (stored) slots = Array.from({ length: 9 }, (_, n) => byId.get(stored[n]) || null);
    else {   // pas encore réglée : tes choix d'abord, puis un objet de chaque sorte
      const order = ['Épées', 'Pioches', 'Haches', 'Marteau Ancient', 'Hammers', 'Arc', 'Potions', 'Sticks', 'Obsidienne'];
      const rank = i => (api.isChosen(i) ? 0 : i.ref ? 200 : 100) + (order.indexOf(i.cat) + 1 || order.length + 1)
        + (/^paladium_?[a-z]+$/i.test(i.name) ? 0 : 0.5);
      const sorted = [...byId.values()].sort((a, b) => rank(a) - rank(b));
      const seen = new Set();
      const varied = sorted.filter(i => api.isChosen(i) || (!seen.has(i.cat) && seen.add(i.cat)));
      const picked = [...new Set([...varied, ...sorted])];
      slots = Array.from({ length: 9 }, (_, n) => picked[n] || null);
    }
  }
  function keepSlots() {
    stored = slots.map(item => item && idOf(item));
    try { localStorage.setItem(HOTBAR, JSON.stringify(stored)); } catch {}
  }

  async function hold() {
    const wanted = ++heldTurn, item = slots[selected];
    const built = item ? await heldObject(item, url, api.iconCanvas).catch(e => (console.warn(e), null)) : null;
    if (wanted !== heldTurn) return;
    hand.clear();
    held = built;
    if (built) hand.add(built.object);
    equipStart = performance.now();
    $('holding').textContent = item ? item.name : '';
  }

  function select(n) {
    if (n === selected) return;
    selected = n;
    for (const [i, slot] of [...hud.querySelectorAll('.hslot')].entries()) slot.setAttribute('aria-current', i === n);
    drawSlotFrames();
    hold();
  }

  // --- interface du joueur (les textures de l'interface du pack, sinon des formes simples) ---
  let pieces = new Map();
  function sprite(name, x, y, w, h) {
    const item = pieces.get(name);
    const node = item ? el('img', { crossOrigin: 'anonymous', src: url(item.pack, item.preview), alt: '' })
      : el('i', { className: 'plain ' + name });
    for (const [property, value] of Object.entries({ left: x, bottom: y, width: w, height: h })) {
      node.style[property] = `calc(var(--s) * ${value}px)`;
    }
    return node;
  }
  function drawSlotFrames() {
    for (const [n, slot] of [...hud.querySelectorAll('.hslot')].entries()) {
      slot.firstChild.replaceWith(sprite(n === selected ? 'slot_selected' : 'slot', 0, 0, 20, n === selected ? 21.5 : 21));
    }
  }
  function drawHud() {
    pieces = new Map([...reference, ...list].filter(i => i.cat === 'Interface').map(i => [i.name.toLowerCase(), i]));
    const nodes = [];
    for (let n = 0; n < 10; n++) {
      nodes.push(sprite('heart_full', n * 8, 29.5, 9, 9), sprite('food_full', 101 + n * 8, 29.5, 9, 9),
                 sprite('armor_full', n * 8, 53, 9, 9), sprite('armor_full', n * 8, 45.5, 9, 9),
                 sprite(n < 3 ? 'armor_full' : 'armor_empty', n * 8, 38, 9, 9));
    }
    for (const x of [0, 101.7]) {   // la barre d'expérience, coupée par le niveau
      const bar = el('i', { className: 'xp' });
      bar.style.left = `calc(var(--s) * ${x}px)`;
      nodes.push(bar);
    }
    nodes.push(el('i', { className: 'level-text' }, 'LV.14'));
    slots.forEach((item, n) => {
      const button = el('button', { className: 'hslot', title: item ? `${item.name} (${from(item)})` : 'Case vide',
        onclick: () => { select(n); openPicker(n); } }, el('i'));
      button.style.left = `calc(var(--s) * ${n * 20.2}px)`;
      button.setAttribute('aria-label', `Case ${n + 1} : ${item ? item.name : 'vide'}`);
      button.setAttribute('aria-current', n === selected);
      if (item) {
        const canvas = el('canvas', { className: 'icon' });
        button.append(canvas);
        queueMicrotask(() => api.watch(canvas, item));
      }
      nodes.push(button);
    });
    hud.replaceChildren(...nodes);
    drawSlotFrames();
  }

  // --- choix de l'objet d'une case ---
  function openPicker(n) {
    picking = n;
    $('picker').hidden = false;
    $('pickerTitle').textContent = `Case ${n + 1}`;
    $('pickerSearch').value = '';
    fillPicker();
    if (matchMedia('(pointer: fine)').matches) $('pickerSearch').focus();
  }
  const closePicker = () => { $('picker').hidden = true; picking = -1; };
  function fillPicker() {
    const q = $('pickerSearch').value.trim().toLowerCase();
    const groups = new Map();
    for (const item of items().values()) {
      if (q && !`${item.name} ${item.cat}`.toLowerCase().includes(q)) continue;
      if (!groups.has(item.cat)) groups.set(item.cat, []);
      groups.get(item.cat).push(item);
    }
    const nodes = [];
    for (const [cat, group] of [...groups].sort((a, b) => api.catRank(a[0]) - api.catRank(b[0]))) {
      nodes.push(el('h3', {}, cat));
      nodes.push(el('div', { className: 'choices' }, ...group.slice(0, 300).map(item => {
        const canvas = el('canvas', { className: 'icon' });
        const button = el('button', { className: item.ref ? 'choice usual' : 'choice', title: `${item.name} (${from(item)})`, onclick: () => {
          slots[picking] = item;
          keepSlots(); closePicker(); drawHud(); hold();
        } }, canvas);
        button.setAttribute('aria-label', item.name);
        queueMicrotask(() => api.watch(canvas, item));
        return button;
      })));
    }
    $('pickerList').replaceChildren(...(nodes.length ? nodes
      : [el('p', {}, list.some(holdable) ? 'Aucun objet trouvé.' : 'Le pack ne contient encore aucun objet.')]));
  }
  $('pickerSearch').oninput = fillPicker;
  $('pickerClose').onclick = closePicker;
  $('pickerEmpty').onclick = () => { slots[picking] = null; keepSlots(); closePicker(); drawHud(); hold(); };

  // --- viseur, particules et mannequin ---
  async function drawCrosshair() {
    const canvas = $('crosshair');
    const src = await api.sheet('viseur');
    const ctx = canvas.getContext('2d');
    const img = src ? await image(src).catch(() => null) : null;
    canvas.width = canvas.height = img ? img.width / 16 : 16;
    ctx.imageSmoothingEnabled = false;
    if (img) ctx.drawImage(img, 0, 0, canvas.width, canvas.width, 0, 0, canvas.width, canvas.width);
    else {
      ctx.fillStyle = '#fff';
      ctx.fillRect(7, 3, 2, 10);
      ctx.fillRect(3, 7, 10, 2);
    }
  }
  async function loadParticles() {
    const src = await api.sheet('particules');
    if (src === particleSource) return;
    particleSource = src;
    const img = src ? await image(src).catch(() => null) : null;
    for (const mesh of [magicMesh, critMesh]) if (mesh) game.remove(mesh);
    magicMesh = particles(pixels(img ? tile(img, 66) : star()));   // coup normal (arme avec Tranchant)
    critMesh = particles(pixels(img ? tile(img, 65) : star()));    // coup critique
    game.add(magicMesh, critMesh);
    sharp = []; critical = [];
  }

  async function dressDummy() {
    const models = [...armorModels(list), ...missingArmors(list, everything, reference).map(m => m.item)];
    const select = $('dummyArmor');
    const before = select.value;
    select.replaceChildren(new Option('Aucune', ''), ...models.map(i => new Option(`${i.name} · ${from(i)}`, idOf(i))));
    // sans armure tant qu'on n'en a pas choisi une
    select.value = [...select.options].some(o => o.value === before) ? before : '';
    const wanted = ++dummyTurn;
    const item = models.find(i => idOf(i) === select.value);
    const built = await armorStand(item, url).catch(e => (console.warn(e), armorStand(null, url)));
    if (wanted !== dummyTurn) return;
    dummy.clear();
    dummyBuilt = built;
    dummy.add(built.object);
  }
  $('dummyArmor').onchange = dressDummy;

  // --- coups ---
  function burst(now, pool, color) {
    const ticks = [0, 50, 100];   // comme le jeu : trois vagues d'une vingtaine d'essais
    for (const delay of ticks) {
      for (let n = 0; n < 16; n++) {
        const d = [0, 0, 0].map(() => Math.random() * 2 - 1);
        if (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 > 1) continue;
        if (pool.length >= COUNT) pool.shift();
        const gray = Math.random() * 0.3 + 0.6;
        pool.push({
          born: now + delay, age: 0,
          life: Math.max(1, Math.floor(6 / (Math.random() * 0.8 + 0.6))),
          x: d[0] * 0.15, y: 0.9 + d[1] * 0.45, z: -2.6 + d[2] * 0.15,
          vx: d[0] * 0.4, vy: (d[1] + 0.2) * 0.4, vz: d[2] * 0.4,
          size: (Math.random() * 0.5 + 0.5) * 0.3,
          rgb: color(gray),
        });
      }
    }
  }
  function hit() {
    const now = performance.now();
    if (now - lastClick < MIN_CLICK) return;
    lastClick = now;
    if (now - swingStart > 150) swingStart = now;   // le jeu relance le geste à mi-course
    hurtStart = now;
    burst(now, sharp, g => [g * 0.3, g * 0.8, g]);
    const crit = Math.random() < CRIT_CHANCE;
    if (crit) burst(now, critical, g => [g, g, g]);
    stage.dataset.hits = +(stage.dataset.hits || 0) + 1;
    stage.dataset.crits = +(stage.dataset.crits || 0) + crit;
  }

  const dummyColor = new THREE.Color(), shift = new THREE.Matrix4(), instance = new THREE.Matrix4(), tint = new THREE.Color();
  function updateParticles(now, pool, mesh, isCrit) {
    if (!mesh) return;
    let count = 0;
    for (let n = pool.length - 1; n >= 0; n--) {
      const p = pool[n];
      if (now < p.born) continue;
      const age = Math.floor((now - p.born) / 50);   // en ticks de jeu
      while (p.age < Math.min(age, p.life)) {
        p.x += p.vx; p.y += p.vy; p.z += p.vz;
        p.vx *= 0.7; p.vy = p.vy * 0.7 - 0.02; p.vz *= 0.7;
        if (isCrit) { p.rgb[1] *= 0.96; p.rgb[2] *= 0.9; }
        p.age++;
      }
      if (age >= p.life) { pool.splice(n, 1); continue; }
      instance.makeScale(p.size, p.size, p.size).setPosition(p.x, p.y, p.z);
      mesh.setMatrixAt(count, instance);
      mesh.setColorAt(count, tint.setRGB(...p.rgb, THREE.SRGBColorSpace));
      count++;
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    stage.dataset[isCrit ? 'critParticles' : 'particles'] = count;
  }

  // --- vitrine ---
  async function buildShowcase() {
    if (!everything.length) return;   // le pack n'est pas encore lu
    const wantGhosts = $('ghosts').checked;
    const usual = byKey(reference), usualBlocks = new Map(looseBlocks(reference).map(g => [g.key, g]));
    // « manquant » : seulement ce qui existe dans la référence (ça écarte les doublons de noms entre packs)
    const entries = showcaseEntries(list, everything).filter(e => !e.missing
      || wantGhosts && (!reference.length || usual.has(e.key) || usualBlocks.has(e.key)));
    const armors = armorModels(list);
    const absent = wantGhosts ? missingArmors(list, everything, reference) : [];
    const perRow = orbitCamera.aspect < 1.2 ? 2 : 3;   // une scène étroite : moins de groupes côte à côte
    const signature = [perRow, wantGhosts, reference.length, ...list.map(i => i.pack + idOf(i))].join('|');
    if (signature === showSignature) return;
    showSignature = signature;
    const wanted = ++showTurn;
    const total = entries.length + armors.length + absent.length;
    let done = 0;
    const progress = () => { if (wanted === showTurn) $('loading').textContent = ++done < total ? `Chargement ${done}/${total}…` : ''; };
    const make = async (key, factory) => {
      if (!cache.has(key)) cache.set(key, factory().catch(e => { cache.delete(key); throw e; }));
      try { return await cache.get(key); }
      catch (e) { console.warn(e); return ghost(); }
      finally { progress(); }
    };
    const cube = group => make('cube:' + Object.values(group.faces).map(([i, p]) => i.pack + p).join(), () => looseCube(group, url));
    // un type absent : le bloc par défaut s'il est dans la référence, sinon un cube vide
    const placeholder = async entry => {
      const group = usualBlocks.get(entry.key), item = usual.get(entry.key);
      if (!group && !item) return (progress(), ghost());
      const made = await (group ? cube(group) : make(item, () => build(item, url)));
      if (!made.faded) { made.faded = true; if (!made.object.userData.ghost) fade(made, true); }
      return made;
    };
    const built = await Promise.all([
      ...absent.map(async ({ item, keys }) => ({
        zone: 'Armures', name: item.name, item, missing: true, find: { cat: 'Armures', name: item.name, keys, missing: true },
        ...await make('absent:' + armorKey(item), async () => fade(await armorStand(item, url))),
      })),
      ...armors.map(async item => ({ zone: 'Armures', name: item.name, item, ...await make(item, () => armorStand(item, url)) })),
      ...entries.map(async entry => {
        const made = entry.missing ? await placeholder(entry)
          : entry.faces ? await cube(entry)
          : await make(entry.item, () => build(entry.item, url));
        return { ...entry, ...made };
      }),
    ]);
    if (wanted !== showTurn) return;
    $('loading').textContent = total ? '' : 'Le pack ne contient encore aucun bloc ni armure.';
    world.clear();
    showUpdates = [];
    const zones = [];
    for (const [zone, title] of ZONES) {
      const content = built.filter(b => b.zone === zone).sort((a, b) => !!a.missing - !!b.missing);
      if (!content.length) continue;
      const holder = new THREE.Group();
      const objects = content.map(entry => {
        const wrap = new THREE.Group(), inner = new THREE.Group();
        inner.add(entry.object);
        inner.scale.setScalar((zone === 'Armures' ? 0.9 : 1) / 16);
        // les armures et les minerais regardent vers l'avant
        if (zone === 'Armures' || zone === 'Minerais') inner.rotation.y = Math.PI;
        wrap.add(inner);
        if (zone === 'Liquides' && !entry.object.userData.ghost) {   // un petit bassin
          for (const [x, z] of [[1, 0], [0, 1], [1, 1]]) {
            const copy = inner.clone();
            copy.position.set(x, 0, z);
            wrap.add(copy);
          }
        }
        wrap.userData.label = entry.missing ? [entry.name, null] : [entry.name, entry.item?.pack || Object.values(entry.faces)[0][0].pack];
        wrap.userData.find = entry.find;
        showUpdates.push(...entry.updates);
        return wrap;
      });
      const limit = { Armures: 12, Machines: 14, Obsidienne: 12, Coffres: 13, Minerais: 12 }[zone] || 7;
      const size = arrange(holder, objects, limit);
      const height = new THREE.Box3().setFromObject(holder, true).max.y;
      const label = sign(title);
      label.position.set(0, height + 0.8, -size.d / 2);
      holder.add(label);
      zones.push({ holder, w: Math.max(size.w + 1, 5.5), d: size.d + 1 });
    }
    const rows = [];
    for (let n = 0; n < zones.length; n += perRow) rows.push(zones.slice(n, n + perRow));
    const SPACE = 1.6;
    const depth = rows.reduce((sum, zones) => sum + Math.max(...zones.map(z => z.d)), SPACE * (rows.length - 1));
    let z = -depth / 2, widest = 6;
    for (const zones of rows.reverse()) {   // les groupes les plus importants devant
      const d = Math.max(...zones.map(o => o.d));
      const w = zones.reduce((sum, o) => sum + o.w, SPACE * (zones.length - 1));
      widest = Math.max(widest, w);
      let x = -w / 2;
      for (const zone of zones) {
        zone.holder.position.set(x + zone.w / 2, 0, z + d / 2);
        world.add(zone.holder);
        x += zone.w + SPACE;
      }
      z += d + SPACE;
    }
    if (total) frameWorld();
  }
  // Recule la caméra juste assez pour voir toute la vitrine ; tant que sa taille ne change pas, on garde la vue
  function frameWorld() {
    const box = new THREE.Box3().setFromObject(world, true);
    const size = box.getSize(new THREE.Vector3());
    const now = `${Math.round(size.x / 3)} ${Math.round(size.z / 3)} ${orbitCamera.aspect.toFixed(1)}`;   // ou la forme de l'écran
    if (now === framed) return;
    framed = now;
    const center = box.getCenter(new THREE.Vector3()).setY(0);
    const direction = new THREE.Vector3(0, 0.68, 0.74).normalize();
    // les coins de chaque groupe, pas ceux du tout : la vue serre au plus près
    const corners = world.children.flatMap(holder => {
      const b = new THREE.Box3().setFromObject(holder, true);
      return [b.min.x, b.max.x].flatMap(x => [0, b.max.y * 0.8].flatMap(y => [b.min.z, b.max.z].map(z => new THREE.Vector3(x, y, z))));
    });
    // les premiers plans paraissent plus grands : on décale le point visé pour centrer l'image en hauteur
    for (let pass = 0; pass < 4; pass++) {
      let points, distance = 8;
      for (; distance < 200; distance *= 1.04) {
        orbitCamera.position.copy(direction).multiplyScalar(distance).add(center);
        orbitCamera.lookAt(center);
        orbitCamera.updateMatrixWorld();
        points = corners.map(c => c.clone().project(orbitCamera));
        if (points.every(p => Math.abs(p.x) < 0.98 && Math.abs(p.y) < 0.96)) break;
      }
      if (pass < 3) center.z -= (Math.min(...points.map(p => p.y)) + Math.max(...points.map(p => p.y))) / 2 * distance * 0.5;
    }
    orbit.target.copy(center);
    orbit.update();
  }

  // La liste des items et blocs : une case grisée pour ce qui n'est pas encore dans le pack
  const seen = new IntersectionObserver(found => {
    for (const { isIntersecting, target } of found) {
      if (!isIntersecting) continue;
      seen.unobserve(target);
      api.watch(target, target.item);
    }
  });
  function fillChecklist() {
    if (!everything.length) return;
    const wantMissing = $('ghosts').checked;
    const groups = new Map();
    const usual = byKey(reference);
    for (const entry of checklist(list, everything)) {
      if (entry.missing && reference.length && !usual.has(entry.key)) continue;
      if (!groups.has(entry.cat)) groups.set(entry.cat, []);
      groups.get(entry.cat).push(entry);
    }
    const titles = new Map(CATS);
    const box = $('checklist'), scroll = box.scrollTop;
    seen.disconnect();
    const nodes = [];
    for (const [cat, entries] of [...groups].sort((a, b) => api.tabRank(a[0]) - api.tabRank(b[0]))) {
      const have = entries.filter(e => !e.missing).length;
      const shown = entries.filter(e => wantMissing || !e.missing)
        .sort((a, b) => a.missing - b.missing || (cat === 'Armures' ? a.key.localeCompare(b.key) : a.item.name.localeCompare(b.item.name, 'fr', { numeric: true })));
      if (!shown.length) continue;
      nodes.push(el('h3', {}, titles.get(cat) || cat, el('small', {}, `${have} / ${entries.length}`)));
      nodes.push(el('div', { className: 'choices' }, ...shown.map(({ key, item, missing }) => {
        const canvas = el('canvas', { className: 'icon' });
        const standIn = missing && usual.get(key);
        canvas.item = missing ? standIn || api.sample(item) : item;
        const text = missing ? `${item.name} : pas encore dans le pack` : `${item.name} (${strip(item.pack)})`;
        const button = el('button', { className: !missing ? 'choice' : standIn ? 'choice missing usual' : 'choice missing', title: text,
          onclick: () => api.find({ cat, name: item.name, keys: [key], missing }) }, canvas);
        button.setAttribute('aria-label', text);
        seen.observe(canvas);
        return button;
      })));
    }
    box.replaceChildren(...(nodes.length ? nodes : [el('p', {}, 'Le pack ne contient encore rien.')]));
    box.scrollTop = scroll;
  }
  $('ghosts').onchange = () => { buildShowcase(); fillChecklist(); };

  // nom du bloc sous la souris
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  function under(event) {
    const bounds = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
    ray.setFromCamera(pointer, orbitCamera);
    let node = ray.intersectObject(world, true).find(h => h.object.isMesh)?.object;
    while (node && !node.userData.label) node = node.parent;
    return node;
  }
  function hover(event) {
    const tip = $('hover');
    const node = under(event);
    tip.hidden = !node;
    renderer.domElement.style.cursor = node?.userData.find ? 'pointer' : '';
    if (!node) return;
    const [name, pack] = node.userData.label;
    tip.replaceChildren(name, el('small', {}, pack ? formatted(pack) : 'pas encore dans le pack : clique pour la choisir'));
    const frame = stage.getBoundingClientRect();
    tip.style.left = `${Math.min(event.clientX - frame.left + 12, frame.width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${Math.max(4, event.clientY - frame.top - tip.offsetHeight - 8)}px`;
  }

  // --- commandes ---
  renderer.domElement.addEventListener('pointerdown', e => {
    if (mode === 'game' && e.button === 0) { e.preventDefault(); hit(); }
  });
  renderer.domElement.addEventListener('pointermove', e => { if (mode === 'show') hover(e); });
  // un clic (sans faire tourner la vue) sur un bloc manquant ouvre le catalogue sur ce bloc
  let pressed = null;
  renderer.domElement.addEventListener('pointerdown', e => {
    if (mode !== 'show') return;
    hover(e);
    pressed = e.button === 0 ? [e.clientX, e.clientY] : null;
  });
  renderer.domElement.addEventListener('pointerup', e => {
    if (mode !== 'show' || !pressed || Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 6) return;
    const wanted = under(e)?.userData.find;
    if (wanted) { $('hover').hidden = true; api.find(wanted); }
  });
  renderer.domElement.addEventListener('pointerleave', () => { $('hover').hidden = true; });
  stage.addEventListener('wheel', e => {
    if (mode !== 'game' || !$('picker').hidden) return;
    e.preventDefault();
    select((selected + (e.deltaY > 0 ? 1 : 8)) % 9);
  }, { passive: false });
  document.addEventListener('keydown', e => {
    if (!active) return;
    if (e.key === 'Escape') closePicker();
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (mode === 'game' && digit && !e.target.matches('input, textarea, select')) select(digit[1] - 1);
  });
  $('fullscreen').onclick = () => document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen?.();
  $('fullscreen').hidden = !stage.requestFullscreen;

  function setMode(next) {
    mode = next;
    stage.dataset.mode = mode;
    renderer.domElement.style.cursor = '';
    for (const node of document.querySelectorAll('[data-for]')) node.hidden = node.dataset.for !== mode;
    orbit.enabled = mode === 'show';
    $('hover').hidden = true;
    closePicker();
    resize();
    if (mode === 'show') { buildShowcase(); fillChecklist(); }
    else { $('loading').textContent = ''; showSignature = ''; }
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = stage;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    for (const camera of [eyes, handCamera, orbitCamera]) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    // la taille de l'interface suit celle de l'écran, comme sur la capture : un peu moins de la moitié en largeur
    const s = Math.max(1, Math.min(3.4, w * (w < 600 ? 0.9 : 0.38) / 182, h / 245));
    stage.style.setProperty('--s', s);
    if (active && mode === 'show') buildShowcase();
  }
  new ResizeObserver(resize).observe(stage);

  renderer.setAnimationLoop(null);
  function frame(now) {
    const t = api.animated() ? now / 1000 : 0;
    renderer.clear();
    if (mode === 'show') {
      for (const update of showUpdates) update(t);
      renderer.render(show, orbitCamera);
      return;
    }
    dummyBuilt?.updates.forEach(update => update(t));
    held?.updates.forEach(update => update(t));
    // coup reçu : le mannequin rougit un instant, sans bouger
    const hurt = Math.max(0, 1 - (now - hurtStart) / 300);
    dummyColor.setRGB(1, 1 - hurt * 0.65, 1 - hurt * 0.65);
    dummy.traverse(o => {
      if (!o.isMesh) return;
      const material = o.material;
      material.userData.base ||= material.color.clone();
      material.color.copy(material.userData.base).multiply(dummyColor);
    });
    const progress = (now - swingStart) / 300;
    const swing = progress >= 0 && progress < 1 ? progress : 0;
    if (held) {
      hand.matrix.copy(handMatrix(swing, Math.min(1, (now - equipStart) / 200), held.flat));
      // écran moins large que celui du jeu : la main se rapproche du centre pour rester visible
      const closer = Math.min(0.45, Math.max(0, 1.9 - handCamera.aspect) * 0.5);
      hand.matrix.premultiply(shift.makeTranslation(0.07 - closer, 0, 0));
      // un peu plus grand, depuis le coin en bas à droite, pour la taille vue en jeu
      const half = Math.tan(rad(35)) * 0.72;
      if (held.flat) {
        hand.matrix.premultiply(shift.makeTranslation(-half * handCamera.aspect, half, 0.72));
        hand.matrix.premultiply(shift.makeScale(1.35, 1.35, 1.35));
        hand.matrix.premultiply(shift.makeTranslation(half * handCamera.aspect, -half, -0.72));
      }
      hand.matrixWorldNeedsUpdate = true;
    }
    updateParticles(now, sharp, magicMesh, false);
    updateParticles(now, critical, critMesh, true);
    renderer.render(game, eyes);
    renderer.clearDepth();
    renderer.render(handScene, handCamera);
  }

  // Relit le pack ; appelé à l'ouverture de l'onglet et à chaque changement
  async function refresh() {
    const wanted = ++turn;
    $('loading').textContent = 'Chargement…';
    let pack;
    try { pack = await api.effective(); }
    catch (e) { console.warn(e); if (wanted === turn) $('loading').textContent = 'Chargement impossible, réessaie.'; return; }
    if (wanted !== turn) return;
    ({ list, everything, reference } = pack);
    $('loading').textContent = '';
    for (const name of ['viseur', 'particules']) {
      const select = $(name), { packs, current } = api.sheetChoices(name);
      select.replaceChildren(new Option('Par défaut', ''), ...packs.map(p => new Option(strip(p), p)));
      select.value = current;
      select.onchange = () => api.setSheet(name, select.value);
      select.parentElement.dataset.empty = packs.length ? '' : '1';
    }
    const previous = slots[selected];
    fillSlots();
    drawHud();
    if (!previous || !slots[selected] || previous !== slots[selected] || !held) hold();
    if (!$('picker').hidden) fillPicker();
    dressDummy();
    drawCrosshair();
    loadParticles();
    if (mode === 'show') { buildShowcase(); fillChecklist(); }
  }

  function open(wanted) {
    active = true;
    setMode(wanted);
    renderer.setAnimationLoop(frame);
    refresh();
  }
  function close() {
    active = false;
    closePicker();
    renderer.setAnimationLoop(null);
    if (document.fullscreenElement) document.exitFullscreen();
  }
  return { open, close, refresh };
}
