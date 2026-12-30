const $ = id => document.getElementById(id);
const url = (pack, path) => ['packs', pack, ...path.split('/')].map(encodeURIComponent).join('/');
const chosen = new Map();   // clé de l'objet -> choix (un seul pack par objet)
let items = [], limit = 120, viewer = null, viewed = null;

const isArmor = i => i.cat.startsWith('Armures');
const is3D = i => isArmor(i) || i.files.some(f => f.endsWith('/model.json'));
const isWeapon = i => i.cat === 'Épées' && !i.files.some(f => f.includes('/patern/'));


async function get(pack, path, type = 'blob') {
  const r = await fetch(url(pack, path));
  if (!r.ok) throw new Error(`Fichier introuvable : ${pack}/${path}`);
  return r[type]();
}

// Aperçu, avec animation si la texture a un .mcmeta
async function draw(canvas, item) {
  const img = new Image();
  img.src = url(item.pack, item.preview);
  await img.decode();
  let w = img.width, h = img.height, frames = [0], time = 1;
  if (item.anim) {
    const a = (await get(item.pack, item.anim, 'json').catch(() => ({}))).animation;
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
    const job = viewer && is3D(item) ? viewer.thumbnail(e.target, item) : draw(e.target, item);
    job.catch(err => { console.warn(err); draw(e.target, item); });
  }
});

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function render() {
  const q = $('q').value.trim().toLowerCase();
  const found = items.filter(i =>
    (!q || (i.name + ' ' + i.cat).toLowerCase().includes(q)) &&
    (!$('cat').value || i.cat === $('cat').value) &&
    (!$('pack').value || i.pack === $('pack').value));
  $('status').textContent = found.length ? `${found.length} résultat(s)` : 'Aucun résultat.';
  $('grid').replaceChildren(...found.slice(0, limit).map(item => {
    const canvas = el('canvas', { item, className: viewer && is3D(item) ? 'big' : '' });
    const card = el('button', { className: 'card' }, canvas, item.name, el('small', {}, item.pack));
    card.item = item;
    card.onclick = () => {
      if (!viewer || !(isArmor(item) || isWeapon(item))) return toggle(item);
      // on regarde seulement : l'ajout se fait avec le bouton
      viewed = item;
      updateSelection();
      viewer.show(item).catch(console.warn);
    };
    watcher.observe(canvas);
    return card;
  }));
  $('more').hidden = found.length <= limit;
  updateSelection();
}

function updateSelection() {
  for (const card of $('grid').children) {
    card.setAttribute('aria-pressed', chosen.get(card.item.key) === card.item);
    card.classList.toggle('viewed', card.item === viewed);
  }
  $('add').hidden = !viewed;
  if (viewed) $('add').textContent = chosen.get(viewed.key) === viewed ? 'Retirer du pack' : 'Ajouter au pack';
}

function toggle(item) {
  if (chosen.get(item.key) === item) chosen.delete(item.key);
  else {
    // retire les choix qui écriraient les mêmes fichiers
    for (const [k, c] of chosen) if (c.files.some(f => item.files.includes(f))) chosen.delete(k);
    chosen.set(item.key, item);
  }
  updateSelection(); renderChosen();
}

function renderChosen() {
  $('count').textContent = chosen.size;
  $('dl').disabled = !chosen.size && !$('base').value;
  $('chosen').replaceChildren(...[...chosen.values()].map(item => {
    const x = el('button', { textContent: '×', title: 'Retirer', onclick: () => toggle(item) });
    return el('li', {}, `${item.name} · ${item.pack}`, x);
  }));
}

async function download() {
  const button = $('dl');
  button.disabled = true; button.textContent = 'Préparation…';
  try {
    const files = new Map();   // chemin dans le pack -> pack d'origine
    const base = $('base').value;
    for (const i of items) if (i.pack === base) i.files.forEach(f => files.set(f, base));
    for (const c of chosen.values()) {
      // une texture choisie ne doit pas garder l'animation du pack de base
      c.files.forEach(f => files.delete(f + '.mcmeta'));
      c.files.forEach(f => files.set(f, c.pack));
    }
    const zip = new JSZip();
    zip.file('pack.mcmeta', JSON.stringify({ pack: { pack_format: 1, description: 'Mon pack personnalisé' } }, null, 2));
    const list = [...files];
    for (let n = 0; n < list.length; n += 20) {
      await Promise.all(list.slice(n, n + 20).map(async ([path, pack]) => zip.file(path, await get(pack, path))));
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
  select.replaceChildren(new Option(label, ''), ...values.map(v => new Option(v, v)));
}

Promise.all([
  fetch('catalogue.json').then(r => r.json()),
  import('./viewer.js').then(m => m.createViewer(url, isArmor))
    .catch(e => { console.warn(e); $('viewing').textContent = 'Aperçu 3D indisponible.'; return null; })
]).then(([data, v]) => {
  viewer = v;
  items = data;
  const packs = [...new Set(items.map(i => i.pack))];
  options($('cat'), 'Toutes les catégories', [...new Set(items.map(i => i.cat))].sort());
  options($('pack'), 'Tous les packs', packs);
  options($('base'), 'Aucun', packs);
  for (const id of ['q', 'cat', 'pack']) $(id).oninput = () => { limit = 120; render(); };
  $('base').onchange = renderChosen;
  $('add').onclick = () => toggle(viewed);
  $('animate').onchange = () => viewer?.setAnimated($('animate').checked);
  $('more').onclick = () => { limit += 120; render(); };
  $('dl').onclick = download;
  render();
}).catch(() => $('status').textContent = 'Impossible de charger le catalogue.');
