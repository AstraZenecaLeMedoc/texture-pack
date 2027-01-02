#!/usr/bin/env python3
"""Parcourt packs/ et écrit :
  store/  les textures à envoyer sur R2, chaque contenu une seule fois, nommé d'après son empreinte
  data/   le catalogue du site (un fichier par catégorie) et la liste des fichiers de chaque pack
À lancer sur son PC ; les dossiers de packs/ ne sont jamais modifiés."""
import hashlib, itertools, json, re, shutil, sys, zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import couleurs, filtre

ROOT = Path(__file__).resolve().parent.parent
PACKS = ROOT / "packs"
IGNORE = {"trucs", "__MACOSX", "__pas_col", "Nouveau dossier"}  # dossiers de brouillons
# Pseudo-pack (un nom impossible pour un dossier) : la référence, montrée à la place de ce qui manque au pack
REF = "*référence"

def strip(name):   # sans les codes de couleur, que la console n'affiche pas
    return re.sub("§.", "", name)

def keep(p):
    return (p.is_file() and not p.name.startswith(".") and p.name != "Thumbs.db"
            and p.suffix.lower() not in {".zip", ".bbmodel", ".pdn", ".db"}
            and not IGNORE & set(p.parts))

def is_layer(path):
    head = path.read_bytes()[:24]
    width, height = int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")
    return width == height * 2

def progress(label, done, total):
    """Barre de progression (caractères simples, pour le terminal Windows)."""
    if not sys.stdout.isatty() and done < total: return   # journal GitHub : une ligne par étape
    filled = 30 * done // max(total, 1)
    start = "\r" if sys.stdout.isatty() else ""
    print(f"{start}{label:<22} [{'#' * filled}{'-' * (30 - filled)}] {100 * done // max(total, 1):3d} %",
          end="\n" if done >= total else "", flush=True)

def fingerprint(path):
    """Empreinte du contenu ; pour un PNG, on ignore les métadonnées et la compression."""
    data = path.read_bytes()
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        kept, pixels, pos = b"", b"", 8
        while pos + 8 <= len(data):
            size, kind = int.from_bytes(data[pos:pos + 4], "big"), data[pos + 4:pos + 8]
            chunk = data[pos + 8:pos + 8 + size]
            if kind in (b"IHDR", b"PLTE", b"tRNS"): kept += chunk
            if kind == b"IDAT": pixels += chunk
            pos += size + 12
        try:
            data = kept + zlib.decompress(pixels)
        except zlib.error:
            pass
    return hashlib.md5(data).hexdigest()

STICKS = {"damagestick", "hyperjumpstick", "teleportstick", "healstick", "jumpstick",
          "speedstick", "stickofgod", "strenghtstick"}
CHESTS = re.compile(r"assets/(minecraft/textures/entity/chest/(?!.*copie)|ironchest/textures/model/|"
                    r"palamod/textures/models/[^/]*chest\.png)")

# Vanilla conservé quand on retire le reste : obsidienne, enclumes, minerais, bedrock, potions, ender pearls
KEPT_VANILLA = re.compile(r"assets/minecraft/textures/("
    r"blocks/(obsidian|anvil_\w+|\w+_ore|bedrock|(diamond|emerald|gold|iron|coal|redstone|lapis)_block)"
    r"|items/(diamond|emerald|iron_ingot|gold_ingot|gold_nugget|coal|redstone_dust|quartz|dye_powder_blue|potion_\w+|ender_pearl)"
    r"|misc/enchanted_item_glint)\.png")

def is_vanilla(path):
    path = path.lower()
    return path.startswith("assets/minecraft/") and not KEPT_VANILLA.match(path.removesuffix(".mcmeta"))

def machines(rel):
    """Liquides et machines : (catégorie, nom, champs en plus, textures remplacées par ce choix)."""
    pm = "assets/palamod/textures/blocks/"
    for r in sorted(rel):
        if r.startswith(pm + "fluids/") and r.endswith("_still.png"):
            name = r.rsplit("/", 1)[1].removesuffix("_still.png")
            faces = {"side": r, "top": r, "bottom": r}
            flowing = pm + f"fluids/{name}_flowing.png"
            if flowing in rel: faces["side"] = flowing
            yield "Liquides", name, {"faces": faces}, set(faces.values())

    # Multiblocs : 3 étages (du bas vers le haut), lignes de l'arrière vers l'avant
    smeltery, golem = pm + "smeltery/", "assets/guardiangolem/textures/blocks/"
    multiblocks = [
        ("Grinder", {"B": {"front": smeltery + "grinder_block_front.png", "side": smeltery + "grinder_block_side.png"},
                     "C": {"side": smeltery + "grinder_casing_block.png"},
                     "F": {"side": smeltery + "grinder_frame_block.png"},
                     "L": {"side": "assets/minecraft/textures/blocks/lava_still.png"}},
         [["FFF", "FCF", "FFF"], ["FCF", "CLC", "FBF"], ["FFF", "FCF", "FFF"]]),
        ("Guardian Box", {"B": {"side": golem + "guardian_box_block.png"},
                          "F": {"side": golem + "guardian_box_frame.png"},
                          "L": {"side": pm + "fluids/angelicwater_still.png"}},
         [["FFF", "FFF", "FFF"], ["FFF", "FLF", "FBF"], ["FFF", "FFF", "FFF"]]),
    ]
    for name, blocks, layers in multiblocks:
        blocks = {code: {role: r for role, r in faces.items() if r in rel} for code, faces in blocks.items()}
        if "side" not in blocks["B"] or "side" not in blocks["F"]:
            continue
        # le liquide du centre n'est qu'affiché : choisir la machine ne remplace pas la lave ou l'eau
        own = {r for code, faces in blocks.items() if code != "L" for r in faces.values()}
        extra = {r for r in blocks.get("L", {}).values()}
        extra |= {r + ".mcmeta" for r in extra if r + ".mcmeta" in rel}
        yield "Machines", name, {"multi": {"blocks": blocks, "layers": layers}, "extra": sorted(extra),
                                 "preview": blocks["B"].get("front") or blocks["B"]["side"]}, own

    m = pm + "machines/"
    simple = [("Bow machine", "bow_machine_block_side", None, "bow_machine_block_top"),
              ("Paladium Furnace", "paladium_furnace_side", "paladium_furnace_front_on", None),
              ("Paladium Machine", "paladium_machine_block_side", None, "paladium_machine_block_top"),
              ("Forge", "forge_side", "forge_front_on", "forge_top")]
    for r in sorted(rel):
        found = re.match(re.escape(m) + r"cobblebreaker/cobblebreaker_(\w+)_side\.png$", r)
        if found:
            stem = f"cobblebreaker/cobblebreaker_{found[1]}"
            simple.append((f"Cobblebreaker {found[1]}", stem + "_side", stem + "_front", stem + "_top"))
    golem = "assets/guardiangolem/textures/blocks/guardian_keeper"
    if golem + ".png" in rel:
        faces = {role: r for role, r in (("side", golem + ".png"), ("top", golem + "_top.png")) if r in rel}
        yield "Machines", "Guardian Keeper", {"faces": faces}, set(faces.values())
    for name, side, front, top in simple:
        faces = {role: m + stem + ".png" for role, stem in (("side", side), ("front", front), ("top", top))
                 if stem and m + stem + ".png" in rel}
        if "side" not in faces: continue
        fields, own = {"faces": faces}, set(faces.values())
        if front and front.endswith("_front_on"):   # allumée / éteinte, en alternance
            states = [r for r in (m + front + ".png", m + front.removesuffix("on") + "off.png") if r in rel]
            if states:
                faces["front"] = states[0]
                own |= set(states)
                if len(states) == 2: fields["states"] = states
        yield "Machines", name, fields, own

def block_models(rel):
    """Obsidiennes, enclumes, spikes, cave blocks et slime pads : (catégorie, nom, faces, autres fichiers)."""
    vanilla = "assets/minecraft/textures/blocks/"
    if vanilla + "obsidian.png" in rel:
        yield "Obsidienne", "obsidian", {"side": vanilla + "obsidian.png"}, []
    if vanilla + "bedrock.png" in rel:
        yield "Obsidienne", "bedrock", {"side": vanilla + "bedrock.png"}, []
    palamod = "assets/palamod/textures/blocks/"
    lower, upper = (palamod + f"decorative/obsidianblockdoor_{n}.png" for n in ("lower", "upper"))
    if lower in rel and upper in rel:
        yield "Obsidienne", "obsidian_door", {"side": lower, "upper": upper}, []
    if palamod + "decorative/obsidiantrapdoor.png" in rel:
        yield "Obsidienne", "obsidian_trapdoor", {"side": palamod + "decorative/obsidiantrapdoor.png"}, []
    for r in sorted(rel):
        if r.startswith(palamod + "caveblock/") and r.endswith(".png"):
            yield "Pillage", Path(r).stem, {"side": r}, []
        if r.startswith("assets/palaspawner/textures/blocks/spawner_structure_") and r.endswith(".png"):
            yield "Obsidienne", Path(r).stem, {"side": r}, []
        if r.startswith(palamod + "slime/") and r.endswith(".png"):
            yield "Slime Pad", Path(r).stem, {"side": r}, []
    top = vanilla + "anvil_top_damaged_0.png"
    if vanilla + "anvil_base.png" in rel and top in rel:
        damaged = [r for r in (vanilla + f"anvil_top_damaged_{n}.png" for n in (1, 2)) if r in rel]
        yield "Enclume", "anvil", {"side": vanilla + "anvil_base.png", "top": top}, damaged

    groups, anvils, spikes = {}, {}, {}
    for r in sorted(rel):
        if not r.startswith("assets/palamod/textures/blocks/") or not r.endswith(".png"): continue
        folder, stem = r.split("/blocks/")[1].rsplit("/", 1)[0], Path(r).stem
        if folder == "pillage/effects" and "obsi" in stem:
            m = re.match(r"(.+?)(?:_(top|side|bottom|front))?(_off)?$", stem)
            group = groups.setdefault(m[1], ({}, []))
            if m[3]: group[1].append(r)
            else: group[0][m[2] or "side"] = r
        elif folder == "anvil" and (m := re.match(r"(.+)_(base|top)$", stem)):
            anvils.setdefault(m[1], {})["side" if m[2] == "base" else "top"] = r
        elif folder == "spike" and (m := re.match(r"(.+)_([12])$", stem)):
            spikes.setdefault(m[1], {})["bottom" if m[2] == "1" else "side"] = r
    for name, (faces, extra) in groups.items():
        if "side" in faces: yield "Obsidienne", name, faces, extra
    for name, faces in anvils.items():
        if "side" in faces: yield "Enclume", name, faces, []
    for name, faces in spikes.items():
        if "side" in faces: yield "Spike", name, faces, []

# Armures : un ensemble réunit ses modèles (3D ou portés) et ses objets.
# Modèles propres au mod (disposition de texture identique à un joueur) : ensemble -> (nom, fichiers)
CUSTOM_ARMORS = {
    "travel": ("Set Slimy + Jump + Travel", {"slimy_helmet": "helmet", "jumparmor": "chest",
                                             "travel_leggings": "leggings", "travel_boots": "boots"}),
    "travel_hood": ("HoodHelmet", {"hoodhelmet": "helmet"}),
    "travel_scuba": ("ScubaArmor", {"scubaarmor": "helmet"}),
}
TRAVEL = {"travel_slimy": ("travel", "helmet"), "travel_jumpchest": ("travel", "chestplate"),
          "travel_leggings": ("travel", "leggings"), "travel_boots": ("travel", "boots"),
          "travel_hood": ("travel_hood", "helmet"), "travel_scuba": ("travel_scuba", "helmet")}

SINGLE = {"assets/palamod/textures/items/roller.png": ("roller", "boots"),   # un seul objet par ensemble
          "assets/palamod/textures/items/jetpack.png": ("jetpack", "chestplate")}

def armor_piece(path):
    """(ensemble, emplacement, niveau) d'un objet d'armure, sinon None. Chemin en minuscules."""
    if "/textures/items/" not in path or not path.endswith(".png"): return None
    name = path.rsplit("/", 1)[1][:-4]
    if name.startswith("empty_armor_slot") or "placeholder" in name: return None   # pas des armures
    if name in TRAVEL: return (*TRAVEL[name], None)
    if path in SINGLE: return (*SINGLE[path], None)
    m = re.fullmatch(r"(.+?)_(helmet|chestplate|leggings|boots)(?:_level_(\d))?(?:_overlay)?", name)
    return (m[1], m[2], int(m[3]) if m[3] else None) if m else None

def minerals(rel):
    """(nom, {block, ore, gem}) : bloc, filon et objet 2D d'un même minerai."""
    mc, pm = "assets/minecraft/textures/", "assets/palamod/textures/"
    vanilla = {"diamond": "diamond", "emerald": "emerald", "gold": "gold_ingot", "iron": "iron_ingot",
               "coal": "coal", "redstone": "redstone_dust", "lapis": "dye_powder_blue", "quartz": "quartz"}
    for name, gem in vanilla.items():
        block = {"side": f"{mc}blocks/{name}_block.png"}
        if name == "quartz":
            block = {role: f"{mc}blocks/quartz_block_{role}.png" for role in ("side", "top", "bottom")}
        yield name, block, f"{mc}blocks/{name}_ore.png", f"{mc}items/{gem}.png"
    modded = [("amethyst", "amethyst/amethyst_block", "amethyst_ingot"),
              ("titane", "titane/titane_block", "titane_ingot"),
              ("paladium", "paladium/paladium_block", "paladium_ingot"),
              ("paladium_green", "gpaladium/gpaladium_block", "paladium_green_ingot"),
              ("findium", "findium/findium_block", "findium"),
              ("trixium", "trixium/trixium_block", "trixium")]
    for name, block, gem in modded:
        yield name, {"side": f"{pm}blocks/{block}.png"}, f"{pm}blocks/ores/{name}_ore.png", f"{pm}items/materials/{gem}.png"

PALAMOD_ITEMS = "assets/palamod/textures/items/"
BY_PATH = [(cat, re.compile(PALAMOD_ITEMS + pattern + r"\.png$")) for cat, pattern in [
    ("Hammers", r"hammer/[^/]+"), ("Fastswords", r"fastsword/[^/]+"), ("Broadswords", r"broadsword/[^/]+"),
    ("Builder wands", r"builder_wand_(amethyst|endium|paladium|titane)"),
    ("Potion launcher", r"weapons/potion_launcher"), ("Deltaplane", r"hangglider"),
    ("Backpacks", r"[^/]*backpack"), ("Infernal Knocker", r"infernalknocker"),
    ("Aimant", r"magnet"), ("Boule de neige", r"bionic_snowball"),
    ("Pillage", r"explosive/[^/]+"), ("Pillage", r"(unclaimfinder/)?[^/]*unclaimfinder[^/]*")]]

def category(name, path):
    """Chemin en minuscules."""
    for cat, pattern in BY_PATH:
        if pattern.match(path): return cat
    if path == "assets/minecraft/textures/items/ender_pearl.png": return "Ender pearl"
    if CHESTS.match(path): return "Coffres"   # avant « models » : les coffres Paladium y sont rangés
    if "/textures/models/" in path: return "Autres"   # accessoires portés (sword_hat...)
    if path == "assets/minecraft/textures/misc/enchanted_item_glint.png": return "Enchanted item glint"
    if name.lower() in STICKS and "/items/" in path: return "Sticks"
    if path.startswith("assets/palavanillagui/textures/gui/hotbar/"): return "Interface"
    if "/gui/" in path: return "Autres"
    n = name.lower()
    for key, words in [("Épées", ["sword"]), ("Pioches", ["pickaxe"]), ("Haches", ["_axe"]), ("Pelles", ["shovel"])]:
        if any(w in n for w in words):
            return key
    if "/blocks/" in path: return "Blocs"
    return "Objets" if "/items/" in path else "Autres"

allowed = filtre.reference()
if not allowed:
    sys.exit("Dossier de référence introuvable (TexturesPaladium…/assets à côté de packs) : rien n'est fait.")

items, manifests = [], {}
packs = sorted((p for p in PACKS.iterdir() if p.is_dir()),
               key=lambda p: re.sub("§.", "", p.name).lower())   # sans les codes de couleur
roots = {p.name: p for p in packs}
roots[REF] = filtre.DOSSIER
for number, (owner, pack) in enumerate(roots.items()):
    progress("1/3 Lecture des packs", number, len(roots))
    files = [p for p in sorted(pack.rglob("*")) if keep(p)]
    # Les packs n'écrivent pas les noms avec les mêmes majuscules : on compare tout en minuscules,
    # puis on remet les vrais noms à la fin.
    real = {r.lower(): r for r in (p.relative_to(pack).as_posix() for p in files) if not filtre.exclu(r, allowed)}
    rel = set(real)
    manifests[owner] = sorted(r for r in real.values() if r.lower() != "pack.mcmeta")
    used, first_item = set(), len(items)
    stem = lambda r: Path(real[r]).stem

    def add(key, name, cat, preview, paths, **fields):
        items.append({"pack": owner, "key": key, "name": name, "cat": cat,
                      "preview": preview, "anim": preview + ".mcmeta" if preview + ".mcmeta" in rel else None,
                      "files": sorted(paths), **fields})
        used.update(paths)

    def meta(paths):
        return set(paths) | {r + ".mcmeta" for r in paths if r + ".mcmeta" in rel}

    # Marteau Ancient : une arme, avec un état normal et un par pierre légendaire (modèle fixe)
    hammer = "assets/palamod/textures/items/ancient_hammer/"
    folder = lambda d: {r for r in rel if r.rsplit("/", 1)[0] == d}
    if hammer + "normal/model.json" in rel and hammer + "normal/texture.png" in rel:
        extra = meta({r for r in (hammer + "corrupted.png",) if r in rel})
        add(hammer + "normal", "ancient_hammer (3D)", "Marteau Ancient", hammer + "normal/texture.png",
            folder(hammer + "normal") | extra, stone="normal")
    for stone in ("chaos", "fortune", "invisibility", "jobs", "power", "teleportation"):
        # modèle commun aux six : copié avec le choix, sans les mettre en concurrence
        model, skin = hammer + "evolve/model.json", f"{hammer}evolve/legendarystone_{stone}.png"
        if model in rel and skin in rel:
            anim = f"{hammer}effect/{stone}/anim"
            paths = folder(anim) | folder(f"{hammer}effect/{stone}/player") | meta({skin})
            add(anim, f"ancient_hammer {stone} (3D)", "Marteau Ancient", skin, paths,
                also=[model], model=model, stone=stone)

    # Modèles 3D : un dossier avec model.json = un seul choix
    for d in sorted({r.rsplit("/", 1)[0] for r in rel if r.endswith("/model.json") and "/models/" in r}):
        parts = d.split("/")
        if parts[-1] in {"bien", "bleu"}:   # variantes de travail
            used.update(r for r in rel if r.startswith(d + "/"))
            continue
        paths = list(folder(d))
        shown = real[d + "/model.json"].rsplit("/", 1)[0].split("/")
        name = " ".join(shown[parts.index("models") + 2:]) or shown[-1]
        preview = d + "/texture.png" if d + "/texture.png" in rel else None
        if "armor" in parts:
            if not preview: continue
            where = parts[parts.index("armor") + 1:]
            level = re.fullmatch(r"level_(\d)", where[-1])
            add(f"armor:{where[0]}:{level[1] if level else 0}", name + " (3D)", "Armures", preview, paths,
                set=where[0], level=int(level[1]) if level else None, m="3d")
        else:   # joindre l'icône 2D du même nom
            icon = f"assets/{parts[1]}/textures/items/{parts[-1]}.png"
            if icon in rel:
                paths += meta({icon})
                preview = icon
            if preview: add(d, name + " (3D)", category(name, d), preview, paths)

    # Objets d'armure : une case par pièce
    pieces = {}
    for r in sorted(rel - used):
        found = armor_piece(r)
        if found: pieces.setdefault(found, []).append(r)
    for (armor, slot, level), paths in pieces.items():
        preview = next((r for r in paths if not r.endswith("_overlay.png")), paths[0])
        add(f"armor:{armor}:{level or 0}:{slot}", stem(preview), "Armures", preview, meta(paths),
            set=armor, slot=slot, level=level)

    for name, block, ore, gem in minerals(rel):
        faces = {role: r for role, r in block.items() if r in rel}
        # Bloc vanilla hors exceptions (quartz) à part : « Sans vanilla » le masque sans masquer le filon
        if faces and all(map(is_vanilla, faces.values())):
            add(f"Minerais:{name}_block", f"{name}_block", "Minerais", faces["side"], meta(faces.values()),
                faces=faces, ore=None, gem=None)
            faces = {}
        parts = {"faces": faces if "side" in faces else None,
                 "ore": ore if ore in rel else None, "gem": gem if gem in rel else None}
        paths = set(faces.values()) | {r for r in (parts["ore"], parts["gem"]) if r}
        if not paths: continue
        add(f"Minerais:{name}", name, "Minerais", parts["gem"] or parts["ore"] or faces["side"], meta(paths), **parts)

    endium = {side: f"{PALAMOD_ITEMS}materials/endium_{part}.png"
              for side, part in (("top", "nugget"), ("right", "ingot"), ("bottom", "fragment"))}
    endium = {side: r for side, r in endium.items() if r in rel}
    if endium:
        add("Minerais:endium", "endium", "Minerais", endium.get("right") or next(iter(endium.values())),
            meta(endium.values()), stack=endium)

    bow = [r for r in (f"{PALAMOD_ITEMS}weapons/paladium_bow{n}.png" for n in ("", "_0", "_1", "_2")) if r in rel]
    if bow:
        add("arc:paladium", "paladium_bow", "Arc", bow[0], meta(bow), cycle=bow)

    bottle, liquid = (f"assets/minecraft/textures/items/potion_{n}.png" for n in ("bottle_splash", "overlay"))
    if bottle in rel and liquid in rel:
        for label, tint in (("de soin", "#f82423"), ("de poison", "#4e9331")):
            add("potion", f"potion_jetable {label}", "Potions", bottle, meta([bottle, liquid]), overlay=liquid, tint=tint)

    for armor, (name, wanted) in CUSTOM_ARMORS.items():
        skins = {f"assets/palamod/textures/models/{skin}.png": kind for skin, kind in wanted.items()}
        skins = {r: kind for r, kind in skins.items() if r in rel}
        if skins:
            add(f"armor:{armor}:0", name, "Armures", next(iter(skins)), skins, set=armor, m="custom", pieces=skins)

    for cat, name, fields, own in machines(rel):
        add(f"{cat}:{name}", name, cat, fields.get("preview") or fields["faces"]["side"], meta(own),
            **{k: v for k, v in fields.items() if k != "preview"})

    for cat, name, faces, extra in block_models(rel - used):
        add(f"{cat}:{name}", name, cat, faces["side"], meta(set(faces.values()) | set(extra)), faces=faces)

    roller = "assets/palamod/textures/models/roller.png"   # un calque unique, comme des bottes
    if roller in rel:
        add("armor:roller:0", "roller", "Armures", roller, meta([roller]), set="roller", m="worn")

    # Armures classiques portées : calques _1 et _2 (images deux fois plus larges que hautes)
    layers = {}
    for r in sorted(rel - used):
        m = re.fullmatch(r".*/textures/models/(?:armor/)?([^/]+?)_[12](_overlay)?\.png", r)
        if m and (m[2] or is_layer(pack / real[r])):
            layers.setdefault(m[1], []).append(r)
    for name, paths in sorted(layers.items()):
        base = [r for r in paths if not r.endswith("_overlay.png")]
        if not base: continue
        armor = re.sub(r"_(armor|layer)$", "", name)
        add(f"armor:{armor}:0", armor if armor == "jetpack" else stem(base[0])[:-2], "Armures", base[0], meta(paths), set=armor, m="worn")

    # Viseur et particules de coups : des choix de l'interface, montrés recadrés (x, y, largeur, hauteur)
    for label, r, crop in (("viseur", "assets/minecraft/textures/gui/icons.png", [0, 0, 1 / 16, 1 / 16]),
                           ("particules", "assets/minecraft/textures/particle/particles.png", [1 / 16, 1 / 4, 1 / 8, 1 / 16])):
        if r in rel:
            add(f"Interface:{label}", label, "Interface", r, meta([r]), crop=crop)

    for r in sorted(rel - used):
        if r.endswith(".png") and "/textures/" in r:
            name = stem(r)
            cat = category(name, r)
            if cat in ("Hammers", "Fastswords", "Broadswords"): name = f"{cat[:-1].lower()}_{name}"
            add(r, name, cat, r, meta([r]))

    def actual(value):   # remet les majuscules d'origine
        if isinstance(value, str): return real.get(value, value)
        if isinstance(value, list): return [actual(v) for v in value]
        if isinstance(value, dict): return {actual(k): actual(v) for k, v in value.items()}
        return value
    for item in items[first_item:]:
        for field in item.keys() - {"pack", "key", "name", "cat", "set", "slot", "m"}:
            item[field] = actual(item[field])

progress("1/3 Lecture des packs", len(roots), len(roots))

# ---------- empreintes ----------
# Les empreintes sont gardées d'un build à l'autre : on ne relit que les fichiers nouveaux ou modifiés
# (taille ou dates différentes). Pour tout recalculer, supprimer empreintes.json.
CACHE = ROOT / "empreintes.json"
try:
    cache = json.loads(CACHE.read_text(encoding="utf-8"))
except (OSError, ValueError):
    cache = {}
total = sum(map(len, manifests.values()))
prints, kept, done, computed = {}, {}, 0, 0
for pack, paths in manifests.items():
    for r in paths:
        path, key = roots[pack] / r, f"{pack}/{r}"
        stat = path.stat()
        state = [stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns]
        old = cache.get(key)
        if old and old[:3] == state:
            digest = old[3]
        else:
            digest = fingerprint(path)
            computed += 1
        kept[key] = [*state, digest]
        prints[pack, r] = digest + Path(r).suffix.lower()
        done += 1
        if done % 200 == 0 or done == total: progress("2/3 Empreintes", done, total)
temporary = CACHE.with_suffix(".tmp")   # remplacé d'un coup : un build interrompu ne l'abîme pas
temporary.write_text(json.dumps(kept, separators=(",", ":")), encoding="utf-8")
temporary.replace(CACHE)
print(f"empreintes : {computed} calculées, {total - computed} reprises du build précédent")

# ---------- objets : doublons dans un pack, puis entre les packs ----------
def hidden(item):
    # plus de catégorie « Autres », et l'interface se limite à la barre du joueur
    return item["cat"] == "Autres" or any("/textures/items/patern/" in f or ("/gui/" in f and "crop" not in item and not
        f.startswith("assets/palavanillagui/")) or "/textures/items/toolpart/" in f for f in map(str.lower, item["files"]))

def hashed(item, pack):
    """Empreintes de tout ce que le choix utilise."""
    refs = set(item["files"]) | set(item.get("extra", [])) | set(item.get("also", []))
    if item["anim"]: refs.add(item["anim"])
    return {r: prints[pack, r] for r in sorted(refs) if (pack, r) in prints}

seen, groups = {}, {}
for item in items:
    paths = item["files"]
    # le viseur et les particules restent visibles avec « Sans vanilla »
    item["vanilla"] = "crop" not in item and all(is_vanilla(f) for f in paths)
    if hidden(item): continue
    pack = item["pack"]
    if not any(f.startswith("assets/minecraft/") for f in paths):
        # même contenu sous un autre chemin du même pack : un seul choix qui remplace tous les emplacements
        twin = (pack, item["cat"], item["name"].lower(),
                tuple(sorted(f.rsplit("/", 1)[1] + prints[pack, f] for f in paths)))
        first = seen.setdefault(twin, item)
        if first is not item:
            first["files"] = sorted(set(first["files"]) | set(paths))
            continue
    groups.setdefault(id(item), item)

names = [p.name for p in packs]
number = {name: n for n, name in enumerate(names)}
shared, reference = {}, {}
for item in groups.values():
    pack = item.pop("pack")
    hashes = hashed(item, pack)
    if pack == REF:   # à part du catalogue : ce n'est pas un choix (et le vanilla ne manque jamais)
        if not item["vanilla"]: reference.setdefault((item["cat"], item["key"], item["name"]), {**item, "h": hashes})
        continue
    identity = json.dumps([item, hashes], sort_keys=True, ensure_ascii=False)
    entry = shared.setdefault(identity, {**item, "h": hashes, "p": []})
    if number[pack] not in entry["p"]: entry["p"].append(number[pack])

# ---------- store : un fichier par contenu ----------
STORE, DATA = ROOT / "store", ROOT / "data"
wanted = {}
for (pack, r), h in prints.items():
    if pack != REF: wanted.setdefault(h, PACKS / pack / r)
for entry in reference.values():   # de la référence, seulement ce que le site montre
    for r, h in entry["h"].items():
        wanted.setdefault(h, roots[REF] / r)
for n, (h, source) in enumerate(wanted.items(), 1):
    target = STORE / h[:2] / h
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    if n % 200 == 0 or n == len(wanted): progress("3/3 Copie dans store", n, len(wanted))
for old in STORE.glob("[0-9a-f][0-9a-f]/*"):   # ce qui n'est plus utilisé
    if old.name not in wanted: old.unlink()

# ---------- couleurs ----------
colored = couleurs.colorer(list(shared.values()), wanted, progress)

# ---------- catalogue ----------
def write(path, value):
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode())

if DATA.exists(): shutil.rmtree(DATA)
(DATA / "p").mkdir(parents=True)
by_cat = {}
for n, entry in enumerate(sorted(shared.values(), key=lambda e: e["p"][0])):
    entry["id"] = n
    # « is not » et non « not in » : 0 == False en Python, et le premier objet a le numéro 0
    by_cat.setdefault(entry["cat"], []).append({k: v for k, v in entry.items() if v is not None and v is not False})

# icônes des onglets : quelques textures 2D, pour ne pas charger les catégories au démarrage
PREFER = [r"paladiumCore|_backpack", r"paladium_pickaxe|_pickaxe", r"paladium_sword|_sword", r"StickOfGod|Stick$",
          r"^dynamite$", r"slime_green"]
index = {"packs": names, "cats": {}, "icons": [], "colors": colored, "ref": True}
size, biggest = 0, 0
for n, (cat, entries) in enumerate(sorted(by_cat.items())):
    written = write(DATA / f"c{n}.json", entries)
    size, biggest = size + written, max(biggest, written)
    index["cats"][cat] = {"file": f"c{n}.json", "vanilla": all(e.get("vanilla") for e in entries)}
    flat = [e for e in entries if not e.get("anim") and not any(f.endswith("/model.json") for f in e["files"])]
    picks = [flat[0]] if flat else []
    for pattern in PREFER:
        picks += [e for e in flat if re.search(pattern, e["name"])][:1]
    index["icons"] += list({e["id"]: e for e in picks}.values())
size += write(DATA / "index.json", index)
size += write(DATA / "ref.json", [{k: v for k, v in e.items() if v is not None and v is not False}
                                  for e in reference.values()])
for name, paths in manifests.items():
    if name == REF: continue
    files = {r: prints[name, r] for r in paths}
    size += write(DATA / "p" / f"{number[name]}.json",
                  {"files": {r: h for r, h in files.items() if not is_vanilla(r)},
                   "vanilla": {r: h for r, h in files.items() if is_vanilla(r)}})

bytes_store = sum(f.stat().st_size for f in STORE.glob("??/*"))
print(f"store : {len(wanted)} fichiers ({bytes_store / 1e9:.2f} Go) pour {total - len(manifests[REF])} fichiers dans les packs")
print(f"data  : {size / 1e6:.1f} Mo (plus grosse catégorie : {biggest / 1e6:.1f} Mo)")
print(sum(map(len, by_cat.values())), "choix dans le catalogue")

# ---------- packs en double ----------
# On compare ce que le site publie (chemins et contenus) ; rien n'est supprimé, c'est à toi de choisir
SIMILAR = 0.95
contents = {name: {(r.lower(), prints[name, r]) for r in paths} for name, paths in manifests.items() if paths and name != REF}
doubles = []
for (a, first), (b, second) in itertools.combinations(contents.items(), 2):
    if min(len(first), len(second)) < SIMILAR * max(len(first), len(second)): continue
    common = len(first & second)
    ratio = common / (len(first) + len(second) - common)
    if ratio >= SIMILAR: doubles.append((ratio, a, b, len({r for r, _ in first ^ second})))
if doubles:
    print("\nATTENTION, packs en double :")
    for ratio, a, b, differ in sorted(doubles, reverse=True):
        label = f"presque identiques ({differ} fichier(s) différent(s))" if differ else "identiques"
        print(f"  {label} : « {strip(a)} » et « {strip(b)} »")
    print("Pour en retirer un, supprime son dossier dans packs et relance le build.")
else:
    print("Aucun pack en double.")
