// Aperçu 3D : mannequin, armures vanilla, modèles GeckoLib (format Bedrock), animations et .mcmeta
import * as THREE from 'three';
import { formatted } from './format.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = id => document.getElementById(id);
const FACES = ['east', 'west', 'up', 'down', 'south', 'north'];   // ordre de BoxGeometry
const rad = THREE.MathUtils.degToRad;
const cache = new Map();

function load(key, make) {
  if (!cache.has(key)) cache.set(key, make().catch(e => { cache.delete(key); throw e; }));
  return cache.get(key);
}
const json = src => load(src, async () => {
  const r = await fetch(src);
  if (!r.ok) throw new Error('Fichier introuvable : ' + src);
  return r.json();
});

async function texture(src, mcmeta) {
  const base = await load('tex:' + src, () => new THREE.TextureLoader().loadAsync(src));
  const tex = base.clone();
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  let animate = () => {};
  const a = mcmeta && (await json(mcmeta).catch(() => ({}))).animation;
  if (a) {
    const { width, height } = tex.image;
    const h = a.height || a.width || width;
    const count = Math.max(1, Math.floor(height / h));
    const frames = a.frames || [...Array(count).keys()];
    tex.repeat.y = 1 / count;
    animate = t => {
      const f = frames[Math.floor(t * 20 / (a.frametime || 1)) % frames.length];
      tex.offset.y = 1 - ((f.index ?? f) + 1) / count;
    };
    animate(0);
  }
  return { tex, animate };
}

function boxUV([u, v], [w, h, d], mirror) {
  const [W, H, D] = [w, h, d].map(Math.floor);
  const uv = {
    east: [u, v + D, u + D, v + D + H],
    north: [u + D, v + D, u + D + W, v + D + H],
    west: [u + D + W, v + D, u + 2 * D + W, v + D + H],
    south: [u + 2 * D + W, v + D, u + 2 * D + 2 * W, v + D + H],
    up: [u + D + W, v + D, u + D, v],
    down: [u + D + 2 * W, v, u + D + W, v + D],
  };
  if (mirror) {
    [uv.east, uv.west] = [uv.west, uv.east];
    for (const f of FACES) [uv[f][0], uv[f][2]] = [uv[f][2], uv[f][0]];
  }
  return uv;
}

function faceUV(faces) {
  const uv = {};
  for (const f of FACES) {
    if (!faces[f]) continue;
    const [u, v] = faces[f].uv, [w, h] = faces[f].uv_size;
    uv[f] = f === 'up' || f === 'down' ? [u + w, v + h, u, v] : [u, v, u + w, v + h];
  }
  return uv;
}

// Boîte avec ses UV ; les faces absentes ne sont pas dessinées
function boxGeometry(size, uv, tw, th) {
  const geo = new THREE.BoxGeometry(...size);
  const attr = geo.attributes.uv, index = [];
  FACES.forEach((face, i) => {
    if (!uv[face]) return;
    const [u1, v1, u2, v2] = uv[face], n = i * 4;
    [[u1, v1], [u2, v1], [u1, v2], [u2, v2]].forEach(([u, v], k) => attr.setXY(n + k, u / tw, 1 - v / th));
    index.push(...geo.index.array.slice(i * 6, i * 6 + 6));
  });
  geo.setIndex(index);
  geo.clearGroups();
  return geo;
}

const material = (map, flat) => new THREE.MeshBasicMaterial({
  map, alphaTest: 0.1, transparent: true, side: flat ? THREE.FrontSide : THREE.DoubleSide,
});

// Repère Bedrock -> three.js : X inversé, rotations X et Y inversées
function rotate(object, [x, y, z]) {
  object.rotation.set(rad(-x), rad(-y), rad(z), 'ZYX');
}

function bedrockModel(file, map) {
  const geo = file['minecraft:geometry'][0];
  const { texture_width: tw, texture_height: th } = geo.description;
  const root = new THREE.Group(), bones = {};
  const pivot = p => new THREE.Vector3(-(p?.[0] || 0), p?.[1] || 0, p?.[2] || 0);

  for (const b of geo.bones) {
    const group = new THREE.Group();
    group.userData = { pivot: pivot(b.pivot), rot: b.rotation || [0, 0, 0], parent: b.parent };
    bones[b.name] = group;
    for (const c of b.cubes || []) {
      const [sx, sy, sz] = c.size, [ox, oy, oz] = c.origin;
      const grow = 2 * (c.inflate ?? b.inflate ?? 0);
      const uv = Array.isArray(c.uv) ? boxUV(c.uv, c.size, c.mirror ?? b.mirror) : faceUV(c.uv);
      const mesh = new THREE.Mesh(
        boxGeometry([sx + grow, sy + grow, sz + grow], uv, tw, th),
        // calque « outline » : un cube retourné dont on ne voit que le fond, ce qui dessine le contour
        material(map, !sx || !sy || !sz || (!!b.properties?.outline && (sx + grow) * (sy + grow) * (sz + grow) < 0)));
      const center = new THREE.Vector3(-(ox + sx / 2), oy + sy / 2, oz + sz / 2);
      const p = c.pivot ? pivot(c.pivot) : center;
      const holder = new THREE.Group();
      holder.position.copy(p).sub(group.userData.pivot);
      rotate(holder, c.rotation || [0, 0, 0]);
      mesh.position.copy(center).sub(p);
      holder.add(mesh);
      group.add(holder);
    }
  }
  for (const group of Object.values(bones)) {
    const parent = bones[group.userData.parent];
    group.userData.home = group.userData.pivot.clone();
    if (parent) group.userData.home.sub(parent.userData.pivot);
    group.position.copy(group.userData.home);
    rotate(group, group.userData.rot);
    (parent || root).add(group);
  }
  return { root, bones };
}

// ---- Animations ----
const EASE = {
  Sine: t => 1 - Math.cos(t * Math.PI / 2),
  Quad: t => t * t,
  Cubic: t => t * t * t,
  Back: t => t * t * (2.70158 * t - 1.70158),
};
function ease(name, t) {
  const m = /^ease(InOut|In|Out)(\w+)$/.exec(name || ''), f = m && EASE[m[2]];
  if (!f) return t;
  if (m[1] === 'In') return f(t);
  if (m[1] === 'Out') return 1 - f(1 - t);
  return t < 0.5 ? f(2 * t) / 2 : 1 - f(2 - 2 * t) / 2;
}
function vector(k, side) {
  if (k?.[side] !== undefined) return vector(k[side]);
  if (k?.vector !== undefined) return vector(k.vector);
  if (k?.post !== undefined) return vector(k.post);
  return (Array.isArray(k) ? k : [k, k, k]).map(n => Number(n) || 0);
}
function sample(channel, t) {
  if (typeof channel !== 'object' || Array.isArray(channel) || channel.vector || channel.post) return vector(channel);
  const keys = Object.keys(channel).sort((a, b) => a - b);
  const next = keys.findIndex(k => Number(k) > t);
  if (next === 0) return vector(channel[keys[0]], 'pre');
  if (next < 0) return vector(channel[keys.at(-1)], 'post');
  const a = keys[next - 1], b = keys[next];
  const from = vector(channel[a], 'post'), to = vector(channel[b], 'pre');
  const p = ease(channel[b].easing, (t - a) / (b - a));
  return from.map((v, i) => v + (to[i] - v) * p);
}

export function pose(model, layers) {
  for (const [name, bone] of Object.entries(model.bones)) {
    let rot = null, pos = null, scale = [1, 1, 1];
    for (const { anim, time } of layers) {
      const b = anim?.bones?.[name];
      if (!b) continue;
      const len = anim.animation_length || 1;
      // les animations jouées une seule fois recommencent après une pause d'une seconde
      const t = anim.loop === true ? time % len : Math.min(time % (len + 1), len);
      if (b.rotation) rot = sample(b.rotation, t);
      if (b.position) pos = sample(b.position, t);
      if (b.scale) scale = sample(b.scale, t).map((v, i) => v * scale[i]);
    }
    rotate(bone, bone.userData.rot.map((v, i) => v + (rot?.[i] || 0)));
    bone.position.copy(bone.userData.home);
    if (pos) bone.position.add(new THREE.Vector3(-pos[0], pos[1], pos[2]));
    bone.scale.set(...scale);
    bone.visible = scale.every(v => Math.abs(v) > 1e-4);
  }
}

// ---- Mannequin et armures vanilla ----
// [taille, centre, uv de l'armure, miroir]   (le bras droit du personnage est en +X)
const PARTS = {
  head: [[8, 8, 8], [0, 28, 0], [0, 0]],
  body: [[8, 12, 4], [0, 18, 0], [16, 16]],
  rightArm: [[4, 12, 4], [6, 18, 0], [40, 16]],
  leftArm: [[4, 12, 4], [-6, 18, 0], [40, 16], true],
  rightLeg: [[4, 12, 4], [2, 6, 0], [0, 16]],
  leftLeg: [[4, 12, 4], [-2, 6, 0], [0, 16], true],
};

export function mannequin() {
  const group = new THREE.Group();
  for (const [size, center] of Object.values(PARTS)) {
    const box = new THREE.BoxGeometry(...size);
    const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0x777c86 }));
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0x4a4e57 })));
    mesh.position.set(...center);
    group.add(mesh);
  }
  return group;
}

function layer(map, pieces) {
  const group = new THREE.Group();
  for (const [name, inflate, uvStart] of pieces) {
    const [size, center, uv, mirror] = PARTS[name];
    const mesh = new THREE.Mesh(
      boxGeometry(size.map(s => s + 2 * inflate), boxUV(uvStart || uv, size, mirror), 64, 32),
      material(map));
    mesh.position.set(...center);
    group.add(mesh);
  }
  return group;
}

const LAYER1 = [['head', 1], ['head', 1.5, [32, 0]], ['body', 1.01], ['rightArm', 1], ['leftArm', 1],
                ['rightLeg', 1], ['leftLeg', 1]];                       // casque, plastron, bottes
const PIECES = {
  helmet: [['head', 1], ['head', 1.5, [32, 0]]],
  chest: [['body', 1.01], ['rightArm', 1], ['leftArm', 1]],
  leggings: [['body', 0.5], ['rightLeg', 0.5], ['leftLeg', 0.5]],
  boots: [['rightLeg', 1], ['leftLeg', 1]],
};
const LAYER2 = [['body', 0.5], ['rightLeg', 0.5], ['leftLeg', 0.5]];    // jambières

// Coffre vanilla / IronChest (simple ou double), d'après la disposition de sa texture
async function chest(item, url) {
  const skin = await texture(url(item.pack, item.preview), item.anim && url(item.pack, item.anim));
  const wide = skin.tex.image.width === skin.tex.image.height * 2;
  const tw = wide ? 128 : 64, w = wide ? 30 : 14;
  const object = new THREE.Group();
  for (const [size, center, uv] of [
    [[w, 10, 14], [0, 5, 0], [0, 19]],      // cuve
    [[w, 5, 14], [0, 11.5, 0], [0, 0]],     // couvercle
    [[2, 4, 1], [0, 9, 7.5], [0, 0]],       // loquet
  ]) {
    const mesh = new THREE.Mesh(boxGeometry(size, boxUV(uv, size), tw, 64), material(skin.tex));
    mesh.rotation.y = Math.PI;
    mesh.position.set(...center);
    object.add(mesh);
  }
  return { object, model: null, animations: {}, updates: [skin.animate] };
}

// objets posés seuls (sans mannequin) : les blocs, quelle que soit leur catégorie, et les coffres
const isBlock = item => !!item.faces || !!item.multi || ['Minerais', 'Coffres'].includes(item.cat);

// Texture de bloc : une image à la fois, même pour les très longues bandes animées
export async function frameTexture(item, path, url) {
  const src = url(item.pack, path);
  const img = await load('img:' + src, () => new THREE.ImageLoader().loadAsync(src));
  const meta = [...item.files, ...(item.extra || [])].includes(path + '.mcmeta')
    ? (await json(url(item.pack, path + '.mcmeta')).catch(() => ({}))).animation : null;
  const w = meta?.width || img.width;
  const h = meta?.height || Math.min(img.height, w);
  // liquide qui coule : le jeu n'affiche qu'un quart de l'image sur une face
  const crop = path.toLowerCase().endsWith('_flowing.png') ? 2 : 1;
  const count = Math.max(1, Math.floor(img.height / h));
  const frames = meta?.frames || [...Array(count).keys()];
  const canvas = Object.assign(document.createElement('canvas'), { width: w / crop, height: h / crop });
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  let current = -1;
  const animate = t => {
    const f = meta ? frames[Math.floor(t * 20 / (meta.frametime || 1)) % frames.length] : 0;
    const index = f.index ?? f;
    if (index === current) return;
    current = index;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, index * h, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    tex.needsUpdate = true;
  };
  animate(0);
  return { tex, animate };
}

const textures = async (item, paths, url) =>
  new Map(await Promise.all([...new Set(paths)].map(async p => [p, await frameTexture(item, p, url)])));

// Ombrage des faces comme en jeu : +x, -x, +y, -y, +z, -z
const SHADE = [0.65, 0.65, 1, 0.5, 0.82, 0.82];
const lit = (map, face) => new THREE.MeshBasicMaterial({
  map, alphaTest: 0.1, color: new THREE.Color().setScalar(SHADE[face]).convertSRGBToLinear(), side: THREE.DoubleSide,
});

// Pavé placé dans un bloc de 16 : chaque face prend la partie de texture correspondante
export function part(from, to, maps) {
  const size = to.map((v, i) => v - from[i]);
  const geo = new THREE.BoxGeometry(...size);
  geo.translate(...from.map((v, i) => v + size[i] / 2 - (i === 1 ? 0 : 8)));
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let n = 0; n < pos.count; n++) {
    const face = Math.floor(n / 4), x = pos.getX(n) + 8, y = pos.getY(n), z = pos.getZ(n) + 8;
    if (face < 2) uv.setXY(n, (face ? z : 16 - z) / 16, y / 16);
    else if (face < 4) uv.setXY(n, x / 16, (16 - z) / 16);
    else uv.setXY(n, (face === 4 ? x : 16 - x) / 16, y / 16);
  }
  return new THREE.Mesh(geo, maps.map(lit));
}

function pyramid(side, bottom) {
  const object = new THREE.Group();
  const corners = [[-8, 0, 8], [8, 0, 8], [8, 0, -8], [-8, 0, -8]];
  corners.forEach((a, n) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...corners[(n + 1) % 4], 0, 16, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    object.add(new THREE.Mesh(geo, lit(side, [4, 0, 5, 1][n])));
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), lit(bottom, 3));
  floor.rotation.x = Math.PI / 2;
  object.add(floor);
  return object;
}

// Minerai : bloc et filon en 3D, objet 2D au-dessus
async function mineral(item, url) {
  const object = new THREE.Group(), parts = {}, updates = [];
  const cube = async (name, faces, x) => {
    const built = await blockModel({ ...item, cat: 'bloc', faces }, url);
    built.object.position.x = x;
    object.add(built.object);
    updates.push(...built.updates);
    parts[name] = built.object;
  };
  // endium : trois objets, en haut, à droite et en bas
  if (item.stack) {
    const spots = { top: [0, 24], right: [12, 12], bottom: [0, 0] };
    parts.stack = {};
    for (const [side, path] of Object.entries(item.stack)) {
      const { tex, animate } = await frameTexture(item, path, url);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), material(tex));
      plane.position.set(spots[side][0], spots[side][1], 0);
      plane.rotation.y = Math.PI;
      object.add(plane);
      updates.push(animate);
      parts.stack[side] = tex.image;
    }
    return { object, parts, model: null, animations: {}, updates };
  }
  await Promise.all([item.faces && cube('block', item.faces, item.ore || item.gem ? 11 : 0), item.ore && cube('ore', { side: item.ore }, -11)]);
  if (item.gem) {
    const { tex, animate } = await frameTexture(item, item.gem, url);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), material(tex));
    plane.position.y = 26;
    plane.rotation.y = Math.PI;
    object.add(plane);
    updates.push(animate);
    parts.gem = tex.image;
  }
  return { object, parts, model: null, animations: {}, updates };
}

async function blockModel(item, url) {
  const loaded = await textures(item, [...Object.values(item.faces), ...(item.states || [])], url);
  const map = role => loaded.get(item.faces[role] || item.faces.side).tex;
  const object = new THREE.Group();
  if (item.cat === 'Spike') {
    object.add(pyramid(map('side'), map('bottom')));
  } else if (item.cat === 'Enclume') {
    const iron = Array(6).fill(map('side'));
    const head = [...iron];
    head[2] = map('top');
    object.add(part([2, 0, 2], [14, 4, 14], iron), part([4, 4, 3], [12, 5, 13], iron),
               part([6, 5, 4], [10, 10, 12], iron), part([3, 10, 0], [13, 16, 16], head));
  } else if (item.faces.upper) {   // porte : deux panneaux de 3 d'épaisseur
    for (const [role, y] of [['side', 0], ['upper', 16]]) {
      const half = part([0, 0, 13], [16, 16, 16], Array(6).fill(map(role)));
      half.position.set(0, y, -6.5);
      object.add(half);
    }
  } else if (item.cat === 'Slime Pad') {   // une plaque fine
    object.add(part([0, 0, 0], [16, 4, 16], Array(6).fill(map('side'))));
  } else if (/trapdoor/.test(item.name)) {
    object.add(part([0, 0, 0], [16, 3, 16], Array(6).fill(map('side'))));
  } else {
    object.add(part([0, 0, 0], [16, 16, 16],
      ['side', 'side', 'top', 'bottom', 'front', 'side'].map(map)));
  }
  const updates = [...loaded.values()].map(t => t.animate);
  if (item.states) {   // machine allumée puis éteinte
    const front = object.children[0].material[4];
    updates.push(t => { front.map = loaded.get(item.states[Math.floor(t / 1.5) % 2]).tex; });
  }
  return { object, model: null, animations: {}, updates };
}

// Multibloc 3 x 3 x 3, centré ; `explode` écarte les étages
async function multiblock(item, url) {
  const { blocks, layers } = item.multi;
  const loaded = await textures(item, Object.values(blocks).flatMap(Object.values), url), kinds = {};
  // texture absente du pack : gris, ou la couleur du liquide (le jeu garderait la texture par défaut)
  const plain = code => new THREE.MeshBasicMaterial({
    color: code !== 'L' ? 0x777777 : item.name === 'Grinder' ? 0xd9661c : 0x35c4dd,
  });
  for (const [code, faces] of Object.entries(blocks)) {
    if (faces.side) {
      kinds[code] = ['side', 'side', 'top', 'bottom', 'front', 'side'].map(r => loaded.get(faces[r] || faces.side).tex);
    }
  }
  const object = new THREE.Group();
  const floors = layers.map((rows, y) => {
    const floor = new THREE.Group();
    rows.forEach((row, z) => [...row].forEach((code, x) => {
      const cube = part([0, 0, 0], [16, 16, 16], kinds[code] || Array(6).fill(null));
      if (!kinds[code]) cube.material = plain(code);
      cube.position.set((x - 1) * 16, 0, (z - 1) * 16);
      floor.add(cube);
    }));
    floor.position.y = (y - 1) * 16 - 8;
    object.add(floor);
    return floor;
  });
  const explode = on => floors.forEach((f, y) => { f.position.y = (y - 1) * (on ? 44 : 16) - 8; });
  return { object, explode, model: null, animations: {}, updates: [...loaded.values()].map(t => t.animate) };
}

// Reflet violet de l'enchantement, par-dessus les parties visibles de l'armure
async function addGlint(built, src) {
  const glint = (await load('glint:' + src, () => new THREE.TextureLoader().loadAsync(src))).clone();
  glint.wrapS = glint.wrapT = THREE.RepeatWrapping;
  glint.needsUpdate = true;
  const time = { value: 0 }, meshes = [];
  built.object.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) {
    mesh.add(new THREE.Mesh(mesh.geometry, new THREE.ShaderMaterial({
      uniforms: { skin: { value: mesh.material.map }, glint: { value: glint }, time },
      vertexShader: `varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D skin; uniform sampler2D glint; uniform float time; varying vec2 vUv;
        vec2 turn(vec2 p, float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)) * p; }
        void main() {
          if (texture2D(skin, vUv).a < 0.1) discard;
          vec3 a = texture2D(glint, turn(vUv * 0.6, 0.52) + vec2(0.0, time * 0.07)).rgb;
          vec3 b = texture2D(glint, turn(vUv * 0.6, -0.52) + vec2(0.0, time * 0.11)).rgb;
          gl_FragColor = vec4((a + b) * vec3(0.5, 0.25, 0.8), 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      side: mesh.material.side,
    })));
  }
  built.updates.push(t => { time.value = t; });
}

// Construit l'objet 3D d'un choix du catalogue
export async function build(item, url) {
  if (item.cat === 'Coffres') return chest(item, url);
  if (item.cat === 'Minerais') return mineral(item, url);
  if (item.multi) return multiblock(item, url);
  if (item.faces) return blockModel(item, url);
  const file = end => {
    const path = item.files.find(f => f.toLowerCase().endsWith(end));
    return path && url(item.pack, path);
  };
  const object = new THREE.Group(), updates = [];
  let model = null, animations = {};

  if (item.model) {   // modèle fixe, désigné par le catalogue (marteau avec une pierre)
    const [skin, geometry] = await Promise.all([
      texture(url(item.pack, item.preview), item.anim && url(item.pack, item.anim)), json(url(item.pack, item.model))]);
    model = bedrockModel(geometry, skin.tex);
    updates.push(skin.animate);
    object.add(model.root);
  } else if (file('/model.json')) {
    const [skin, geometry, moves] = await Promise.all([
      texture(file('/texture.png'), file('/texture.png.mcmeta')), json(file('/model.json')),
      file('/animation.json') ? json(file('/animation.json')) : {}]);
    model = bedrockModel(geometry, skin.tex);
    animations = moves.animations || {};
    updates.push(skin.animate);
    object.add(model.root);
  } else if (item.pieces) {
    const skins = await Promise.all(Object.entries(item.pieces).map(async ([path, kind]) => {
      const meta = item.files.includes(path + '.mcmeta') && url(item.pack, path + '.mcmeta');
      return [await texture(url(item.pack, path), meta), kind];
    }));
    for (const [skin, kind] of skins) {
      object.add(layer(skin.tex, PIECES[kind]));
      updates.push(skin.animate);
    }
  } else if (item.m === 'worn') {
    for (const [suffix, pieces] of [['_1.png', LAYER1], ['_2.png', LAYER2]]) {
      const path = file(suffix) || (suffix === '_1.png' && file('roller.png'));   // le roller n'a pas de _1
      if (!path) continue;
      const skin = await texture(path);
      object.add(layer(skin.tex, pieces));
    }
  } else {   // arme en 2D : l'image tenue dans la main
    const skin = await texture(url(item.pack, item.preview), item.anim && url(item.pack, item.anim));
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), material(skin.tex));
    plane.rotation.y = Math.PI / 2;
    plane.position.set(0, 5, -5);
    updates.push(skin.animate);
    object.add(plane);
  }
  return { object, model, animations, updates };
}

function stage(width, height) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(width, height);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, width / height, 1, 1000);
  camera.position.set(35, 30, -75);
  camera.lookAt(0, 18, 0);
  const dummy = mannequin();
  scene.add(dummy);
  return { renderer, scene, camera, dummy };
}

// Armure complète + idle ; sinon unequip
export function defaults(animations) {
  const form = ['full', 'not_full'].find(n => animations[n]) || '';
  const others = Object.keys(animations).filter(n => n !== 'full' && n !== 'not_full');
  const anim = ['idle', 'unequip'].find(n => animations[n]) || others[0] || '';
  return { form, anim };
}

const fromBehind = item => item.set === 'jetpack';   // les réservoirs sont dans le dos

export function createViewer(url, isArmor) {
  const box = $('viewer');
  const main = stage(box.clientWidth || 300, box.clientHeight || 300);
  main.renderer.setPixelRatio(devicePixelRatio);
  box.append(main.renderer.domElement);
  main.camera.position.set(55, 40, -125);   // assez loin pour voir les ailes
  const controls = new OrbitControls(main.camera, main.renderer.domElement);
  controls.target.set(0, 18, 0);
  controls.update();
  // l'aperçu suit la taille de son cadre
  new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    main.renderer.setSize(w, h);
    main.camera.aspect = w / h;
    main.camera.updateProjectionMatrix();
  }).observe(box);

  const thumb = stage(240, 300);
  let armor = null, weapon = null, behind = false, start = performance.now(), request = 0;

  const option = name => new Option(name, name);
  const restart = () => { start = performance.now(); };
  $('form').onchange = $('anim').onchange = restart;

  let exploded = false;
  function layout() {   // multibloc assemblé, ou par étages et penché pour voir l'intérieur
    armor.explode(exploded);
    armor.object.position.set(0, 18, 0);
    armor.object.scale.setScalar(exploded ? 0.42 : 0.55);
    armor.object.rotation.x = exploded ? -rad(30) : 0;
    $('layers').textContent = exploded ? 'Assembler' : 'Voir par étages';
  }
  $('layers').onclick = () => { exploded = !exploded; layout(); };

  function layersFor(built, form, anim, time) {
    const a = built.animations;
    // equip / unequip décrivent déjà les deux formes : on les joue seules
    const names = /equip/.test(anim) ? [anim] : [form, anim];
    return names.filter(Boolean).map(n => ({ anim: a[n], time }));
  }

  main.renderer.setAnimationLoop(now => {
    const t = Math.max(0, now - start) / 1000;   // jamais négatif
    for (const built of [armor, weapon]) {
      if (!built) continue;
      built.updates.forEach(update => update(t));
      if (built.model) pose(built.model, layersFor(built, $('form').value, $('anim').value, t));
    }
    main.renderer.render(main.scene, main.camera);
  });

  function controlsFor(built) {
    const names = Object.keys(built.animations);
    const forms = ['full', 'not_full'].filter(n => names.includes(n));
    const anims = names.filter(n => !forms.includes(n));
    $('form').replaceChildren(...forms.map(n => new Option(n === 'full' ? 'Armure complète' : 'Armure partielle', n)));
    $('anim').replaceChildren(...anims.map(option));
    const { form, anim } = defaults(built.animations);
    $('form').value = form;
    $('anim').value = anim;
    $('formLabel').hidden = !forms.length;
    $('animLabel').hidden = !anims.length;
    restart();
  }

  async function show(item, glint) {
    const wanted = ++request;
    const built = await build(item, url);
    if (glint) await addGlint(built, url(glint.pack, glint.preview));
    if (wanted !== request) return;
    const isProp = isBlock(item);
    if (isArmor(item) || isProp) {
      if (armor) main.scene.remove(armor.object);
      armor = built;
      controlsFor(built);
    } else {
      if (weapon) main.scene.remove(weapon.object);
      weapon = built;
      built.object.position.set(7, 13, -2);   // main droite
      built.object.rotation.x = rad(-40);       // lame vers l'avant
      built.object.scale.setScalar(0.7);        // échelle de display.json
      if (armor?.prop) { main.scene.remove(armor.object); armor = null; }
    }
    if (isProp) {   // coffres et blocs s'affichent seuls, face à la caméra
      built.prop = true;
      built.object.position.set(0, { Coffres: 7, Minerais: 1 }[item.cat] ?? 6, 0);
      built.object.rotation.y = Math.PI;
      built.object.scale.setScalar(item.cat === 'Minerais' ? 1.2 : 1.5);
      if (item.faces?.upper) { built.object.position.y = 2; built.object.scale.setScalar(1); }
      if (/trapdoor/.test(item.name)) built.object.position.y = 16;
    }
    $('layers').hidden = !armor?.explode;
    if (built.explode) { exploded = false; layout(); }
    if (fromBehind(item) !== behind) {   // la caméra passe de l'autre côté du mannequin
      behind = !behind;
      main.camera.position.x *= -1;
      main.camera.position.z *= -1;
      controls.update();
    }
    main.dummy.visible = !isProp;
    if (weapon) weapon.object.visible = !isProp;
    main.scene.add(built.object);
    $('viewing').replaceChildren(`${item.name} · `, formatted(item.pack),
      ...(glint ? [' + enchantement (', formatted(glint.pack), ')'] : []));
  }

  // Modèle seul (arme, outil...), cadré automatiquement
  const solo = new THREE.Scene();
  function renderAlone(object, isProp) {
    if (isProp) {
      solo.add(object);
      const bounds = new THREE.Box3().setFromObject(object, true);
      const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
      const half = Math.max(size.x, size.z, size.y * 0.62) * 0.95;
      const camera = new THREE.OrthographicCamera(-half * 0.8, half * 0.8, half, -half, 1, 1000);
      camera.position.set(90, 90, 160).add(center);
      camera.lookAt(center);
      thumb.renderer.render(solo, camera);
      return void solo.remove(object);
    }
    const tilted = new THREE.Group();
    tilted.add(object);
    tilted.rotation.x = rad(-45);   // en diagonale, comme une icône
    solo.add(tilted);
    const bounds = new THREE.Box3().setFromObject(tilted, true);
    const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
    const half = Math.max(size.y, size.z / 0.8, size.x / 0.8) * 0.55 || 8;
    const camera = new THREE.OrthographicCamera(-half * 0.8, half * 0.8, half, -half, 1, 1000);
    camera.position.copy(center).add(new THREE.Vector3(200, 0, 0));
    camera.lookAt(center);
    thumb.renderer.render(solo, camera);
    solo.remove(tilted);
  }

  // ---- Vignettes de la bibliothèque : un seul moteur de rendu pour toutes ----
  const built3D = new Map();    // choix -> modèle déjà construit
  const live = new Map();       // canvas -> vignette
  let animated = true, cursor = 0;
  const onScreen = new IntersectionObserver(entries => {
    for (const e of entries) { const card = live.get(e.target); if (card) card.visible = e.isIntersecting; }
  });

  // Recule la caméra pour que tout tienne (ailes comprises)
  function frameArmor(object, back) {
    const bounds = new THREE.Box3(new THREE.Vector3(-8, 0, -4), new THREE.Vector3(8, 32, 4));
    object.updateMatrixWorld(true);
    object.traverseVisible(o => { if (o.isMesh) bounds.expandByObject(o); });
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const direction = new THREE.Vector3(35, 12, back ? 75 : -75).normalize();
    return { center: sphere.center, position: direction.multiplyScalar(sphere.radius * 3).add(sphere.center) };
  }

  // Vignette d'un minerai : bloc en haut, filon en bas, objet à droite
  function paintMineral(ctx, built) {
    const { block, ore, gem, stack } = built.parts;
    if (stack) {
      ctx.imageSmoothingEnabled = false;
      const spots = { top: [50, 30], right: [130, 110], bottom: [50, 190] };
      for (const [side, img] of Object.entries(stack)) ctx.drawImage(img, ...spots[side], 90, 90);
      return;
    }
    for (const [cube, y] of [[block, 6], [ore, 135]]) {
      if (!cube) continue;
      const home = cube.parent, x = cube.position.x;
      cube.position.x = 0;
      cube.rotation.y = Math.PI;
      renderAlone(cube, true);
      const alone = !ore && !gem;   // un bloc seul se centre
      ctx.drawImage(thumb.renderer.domElement, 0, 30, 240, 240, alone ? 37 : 0, alone ? 68 : y, 165, 165);
      cube.rotation.y = 0;
      cube.position.x = x;
      home.add(cube);
    }
    ctx.imageSmoothingEnabled = false;
    if (gem) ctx.drawImage(gem, 148, 108, 90, 90);
  }

  function paint(card, time) {
    const { built, item, canvas } = card;
    const { form, anim } = defaults(built.animations);
    built.updates.forEach(update => update(time));
    if (built.model) pose(built.model, layersFor(built, form, anim === 'idle' ? anim : '', time));   // sans idle : pose fixe
    if (item.cat === 'Minerais') {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, 240, 300);
      return paintMineral(ctx, built);
    }
    if (isArmor(item)) {
      thumb.scene.add(built.object);
      card.view ||= frameArmor(built.object, fromBehind(item));
      thumb.camera.position.copy(card.view.position);
      thumb.camera.lookAt(card.view.center);
      thumb.renderer.render(thumb.scene, thumb.camera);
      thumb.scene.remove(built.object);
    } else {
      renderAlone(built.object, isBlock(item));
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 240, 300);
    ctx.drawImage(thumb.renderer.domElement, 0, 0);
  }

  const moves = built => built.animations && (Object.keys(built.animations).length || built.updates.length);

  function tick(now) {
    requestAnimationFrame(tick);
    if (!animated) return;
    const cards = [...live.values()].filter(c => c.visible && moves(c.built));
    const deadline = performance.now() + 12;   // le reste de l'image sert à la page
    for (let n = 0; n < cards.length && performance.now() < deadline; n++) {
      const card = cards[cursor++ % cards.length];
      paint(card, Math.max(0, now) / 1000);
    }
  }
  requestAnimationFrame(tick);

  // au plus 8 modèles chargés en même temps
  const waiting = [];
  let loading = 0;
  function next() {
    while (loading < 8 && waiting.length) {
      const { canvas, item, done, fail } = waiting.shift();
      if (!canvas.isConnected) { done(); continue; }   // page quittée : inutile de charger
      loading++;
      thumbnailNow(canvas, item).then(done, fail).finally(() => { loading--; next(); });
    }
  }

  async function thumbnailNow(canvas, item) {
    if (!built3D.has(item)) built3D.set(item, build(item, url).catch(e => { built3D.delete(item); throw e; }));
    const built = await built3D.get(item);
    if (!canvas.isConnected) return;
    for (const old of live.keys()) if (!old.isConnected) { live.delete(old); onScreen.unobserve(old); }
    canvas.width = 240; canvas.height = 300;
    const card = { canvas, item, built, visible: true };
    paint(card, 0);
    live.set(canvas, card);
    onScreen.observe(canvas);
  }

  function thumbnail(canvas, item) {
    return new Promise((done, fail) => { waiting.push({ canvas, item, done, fail }); next(); });
  }

  function setAnimated(on) {
    animated = on;
    if (!on) for (const card of live.values()) paint(card, 0);
  }

  return { show, thumbnail, setAnimated };
}
