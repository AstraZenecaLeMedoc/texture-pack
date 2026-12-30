// Aperçu 3D : mannequin, armures vanilla, modèles GeckoLib (format Bedrock), animations et .mcmeta
import * as THREE from 'three';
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
        material(map, !sx || !sy || !sz));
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

function pose(model, layers) {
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

function mannequin() {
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
const LAYER2 = [['body', 0.5], ['rightLeg', 0.5], ['leftLeg', 0.5]];    // jambières

// Construit l'objet 3D d'un choix du catalogue
async function build(item, url) {
  const file = end => {
    const path = item.files.find(f => f.endsWith(end));
    return path && url(item.pack, path);
  };
  const object = new THREE.Group(), updates = [];
  let model = null, animations = {};

  if (file('/model.json')) {
    const skin = await texture(file('/texture.png'), file('/texture.png.mcmeta'));
    model = bedrockModel(await json(file('/model.json')), skin.tex);
    if (file('/animation.json')) animations = (await json(file('/animation.json'))).animations || {};
    updates.push(skin.animate);
    object.add(model.root);
  } else if (item.cat === 'Armures portées') {
    for (const [suffix, pieces] of [['_1.png', LAYER1], ['_2.png', LAYER2]]) {
      if (!file(suffix)) continue;
      const skin = await texture(file(suffix));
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
  scene.add(mannequin());
  return { renderer, scene, camera };
}

// Armure complète + idle ; sinon unequip
function defaults(animations) {
  const form = ['full', 'not_full'].find(n => animations[n]) || '';
  const others = Object.keys(animations).filter(n => n !== 'full' && n !== 'not_full');
  const anim = ['idle', 'unequip'].find(n => animations[n]) || others[0] || '';
  return { form, anim };
}

export function createViewer(url, isArmor) {
  const box = $('viewer');
  const main = stage(box.clientWidth, box.clientHeight);
  main.renderer.setPixelRatio(devicePixelRatio);
  box.append(main.renderer.domElement);
  main.camera.position.set(55, 40, -125);   // assez loin pour voir les ailes
  const controls = new OrbitControls(main.camera, main.renderer.domElement);
  controls.target.set(0, 18, 0);
  controls.update();

  const thumb = stage(240, 300);
  let armor = null, weapon = null, start = performance.now(), queue = Promise.resolve(), request = 0;

  const option = name => new Option(name, name);
  const restart = () => { start = performance.now(); };
  $('form').onchange = $('anim').onchange = restart;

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

  async function show(item) {
    const wanted = ++request;
    const built = await build(item, url);
    if (wanted !== request) return;
    if (isArmor(item)) {
      if (armor) main.scene.remove(armor.object);
      armor = built;
      controlsFor(built);
    } else {
      if (weapon) main.scene.remove(weapon.object);
      weapon = built;
      built.object.position.set(7, 13, -2);   // main droite
      built.object.rotation.x = rad(-40);       // lame vers l'avant
      built.object.scale.setScalar(0.7);        // échelle de display.json
    }
    main.scene.add(built.object);
    $('viewing').textContent = `${item.name} · ${item.pack}`;
  }

  // Modèle seul (arme, outil...), cadré automatiquement
  const solo = new THREE.Scene();
  function renderAlone(object) {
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
  function frameArmor(object) {
    const bounds = new THREE.Box3(new THREE.Vector3(-8, 0, -4), new THREE.Vector3(8, 32, 4));
    object.updateMatrixWorld(true);
    object.traverseVisible(o => { if (o.isMesh) bounds.expandByObject(o); });
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const direction = new THREE.Vector3(35, 12, -75).normalize();
    return { center: sphere.center, position: direction.multiplyScalar(sphere.radius * 3).add(sphere.center) };
  }

  function paint(card, time) {
    const { built, item, canvas } = card;
    const { form, anim } = defaults(built.animations);
    built.updates.forEach(update => update(time));
    if (built.model) pose(built.model, layersFor(built, form, anim === 'idle' ? anim : '', time));   // sans idle : pose fixe
    if (isArmor(item)) {
      thumb.scene.add(built.object);
      card.view ||= frameArmor(built.object);
      thumb.camera.position.copy(card.view.position);
      thumb.camera.lookAt(card.view.center);
      thumb.renderer.render(thumb.scene, thumb.camera);
      thumb.scene.remove(built.object);
    } else {
      renderAlone(built.object);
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

  function thumbnail(canvas, item) {
    const job = queue.then(async () => {
      if (!built3D.has(item)) built3D.set(item, await build(item, url));
      for (const old of live.keys()) if (!old.isConnected) { live.delete(old); onScreen.unobserve(old); }
      canvas.width = 240; canvas.height = 300;
      const card = { canvas, item, built: built3D.get(item), visible: true };
      paint(card, 0);
      live.set(canvas, card);
      onScreen.observe(canvas);
    });
    queue = job.catch(() => {});
    return job;
  }

  function setAnimated(on) {
    animated = on;
    if (!on) for (const card of live.values()) paint(card, 0);
  }

  return { show, thumbnail, setAnimated };
}
