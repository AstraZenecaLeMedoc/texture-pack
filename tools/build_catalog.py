#!/usr/bin/env python3
"""Parcourt packs/ et écrit catalogue.json (lancé automatiquement par GitHub)."""
import json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACKS = ROOT / "packs"
IGNORE = {"trucs", "__MACOSX", "__pas_col", "Nouveau dossier"}  # dossiers de brouillons

def keep(p):
    return (p.is_file() and not p.name.startswith(".") and p.name != "Thumbs.db"
            and p.suffix.lower() not in {".zip", ".bbmodel", ".pdn", ".db"}
            and not IGNORE & set(p.parts))

def is_layer(path):
    head = path.read_bytes()[:24]
    width, height = int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")
    return width == height * 2

def category(name, path):
    n = name.lower()
    for key, words in [("Épées", ["sword"]), ("Pioches", ["pickaxe"]), ("Haches", ["_axe"]),
                       ("Pelles", ["shovel"]), ("Casques", ["helmet", "hood"]),
                       ("Plastrons", ["chestplate", "jumpchest"]), ("Jambières", ["leggings"]),
                       ("Bottes", ["boots"])]:
        if any(w in n for w in words):
            return key
    if "/blocks/" in path: return "Blocs"
    if "/gui/" in path: return "Interface"
    return "Objets" if "/items/" in path else "Autres"

items = []
for pack in sorted(p for p in PACKS.iterdir() if p.is_dir()):
    files = [p for p in sorted(pack.rglob("*")) if keep(p)]
    rel = {p.relative_to(pack).as_posix() for p in files}
    used = set()

    def add(key, name, cat, preview, paths):
        items.append({"pack": pack.name, "key": key, "name": name, "cat": cat,
                      "preview": preview, "anim": preview + ".mcmeta" if preview + ".mcmeta" in rel else None,
                      "files": sorted(paths)})
        used.update(paths)

    # Modèles 3D : un dossier avec model.json = un seul choix
    for d in sorted({r.rsplit("/", 1)[0] for r in rel if r.endswith("/model.json") and "/models/" in r}):
        parts = d.split("/")
        if parts[-1] in {"bien", "Bleu"}:   # variantes de travail
            used.update(r for r in rel if r.startswith(d + "/"))
            continue
        paths = [r for r in rel if r.rsplit("/", 1)[0] == d]
        name = " ".join(parts[parts.index("models") + 2:]) or parts[-1]
        is_armor = "armor" in parts
        if not is_armor:  # joindre l'icône 2D du même nom
            icon = f"assets/{parts[1]}/textures/items/{parts[-1]}.png"
            if icon in rel:
                paths += [r for r in (icon, icon + ".mcmeta") if r in rel]
        preview = next((r for r in paths if r.endswith("/texture.png")), None)
        if not is_armor:
            preview = next((r for r in paths if "/textures/items/" in r and r.endswith(".png")), preview)
        if preview:
            add(d, name + " (3D)", "Armures 3D" if is_armor else category(name, d), preview, paths)

    # Armures classiques portées : calques _1 et _2 (images deux fois plus larges que hautes)
    layers = {}
    for r in sorted(rel - used):
        m = re.match(r"(.*/textures/models/.+?)_([12])\.png$", r)
        if m and is_layer(pack / r): layers.setdefault(m[1], []).append(r)
    for stem, paths in sorted(layers.items()):
        add(stem, stem.rsplit("/", 1)[1], "Armures portées", paths[0], paths)

    for r in sorted(rel - used):
        if r.endswith(".png") and "/textures/" in r:
            name = Path(r).stem
            add(r, name, category(name, r), r, [x for x in (r, r + ".mcmeta") if x in rel])

(ROOT / "catalogue.json").write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
print(len(items), "choix dans le catalogue")
