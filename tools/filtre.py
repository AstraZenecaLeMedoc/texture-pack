"""Quelles textures publier. Règles reprises de 3_nettoyer.py : rien n'est supprimé de packs/,
les fichiers écartés ne sont simplement pas envoyés ni affichés."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Gardés malgré les règles, parce que le site les affiche (catégories Coffres et Armures portées).
# Chemins à partir de assets, en minuscules. Vider la liste pour suivre les règles à la lettre.
GARDER = (
    "minecraft/textures/entity/chest/",
    "ironchest/textures/model/",
    "minecraft/textures/models/armor/",
)

# Dossiers supprimés s'ils sont directement sous assets
DIRECTS = {v.lower() for v in """
achievement announcement apocalypse apollon ariane backtothefuture badlands
bet betternei bibliocraft blueprintmod cerbere chronos common customnpcs
faction helios lindworm lobbymod nei palaautomation palaboss palachats
palaclicker palacommunityevent palaforge-utils palafoundry palagame
palakeybind palaloyalty palamarket palamenu palanpc palapass palarpg
palaschematic palashop palatebex palatrade palavoicechat palawarzoneevent
palawiki profile randomthings ranking rhadamanthe secretroomsmod
terraincontrol translate weapons yggdrasil zephyr-ui
""".split()}

# Dossiers et fichiers supprimés (chemins à partir de assets)
CHEMINS = {v.lower() for v in """
minecraft/textures/font minecraft/textures/map minecraft/textures/painting
minecraft/lang minecraft/mcpatcher/mob ironchest/textures/gui
minecraft/optifine minecraft/shaders minecraft/textures/entity
guardiangolem/textures/gui palamod/textures/customnpcs
palamod/textures/ironchest/blockstates palamod/textures/ironchest/gui
palamod/textures/ironchest/lang palamod/textures/ironchest/models
palamod/textures/ironchest/textures/blocks
palamod/textures/ironchest/textures/gui
palamod/textures/ironchest/textures/model/crystal_chest.png
palamod/textures/ironchest/textures/model/diamond_chest.png
palamod/textures/ironchest/textures/model/gold_chest.png
palamod/textures/ironchest/textures/model/iron_chest.png
minecraft/textures/models/accessories palamod/textures/gui
palamod/textures/entity palamod/textures/alchimiste palamod/animations
palamod/boss palamod/geo palamod/icons palamod/lang palamod/shader
palamod/spells palamod/textures/cosmetics palamod/textures/entities
palamod/textures/helios palamod/textures/painting palamod/textures/potions
palamod/textures/ui minecraft/font minecraft/mcpatcher/font
minecraft/mcpatcher/misc minecraft/textures/blocksalt
minecraft/textures/mob_effect minecraft/textures/models/armor
minecraft/textures/overlay
palamod/textures/blocks/leave
palamod/textures/blocks/flowers
palamod/textures/armors
palamod/textures/spells
""".split()}

# Dans minecraft/textures/gui, tout est supprimé sauf ceci
GUI_GARDER = {"icons.png", "title"}

# Fichiers supprimés d'après leur nom, n'importe où dans un pack
MOTS = ("enargite", "epidote", "nepheline", "volcanite", "blood", "copie")
DEBUTS = ("._", "_")
EXTENSIONS = (".db", ".ini", ".pdn")


DOSSIER = None   # le dossier de référence utilisé, une fois reference() appelée


def reference():
    """Chemins (à partir de assets) des textures du dossier TexturesPaladiumJJ_MM_AAAA le plus récent.
    Les autres dossiers (TexturesPaladiumAntiXRay, copies...) sont ignorés."""
    dated = []
    for folder in ROOT.glob("TexturesPaladium*"):
        m = re.fullmatch(r"TexturesPaladium(\d\d)_(\d\d)_(\d{4})", folder.name)
        if m: dated.append((m[3], m[2], m[1], folder))   # année, mois, jour
    global DOSSIER
    for *_, folder in sorted(dated, reverse=True):
        for assets in (folder / "assets", folder / "Assets"):
            found = {f.relative_to(assets).as_posix().lower() for f in assets.rglob("*")
                     if f.is_file() and f.name.lower().endswith(".png")} if assets.is_dir() else set()
            if found:
                DOSSIER = folder
                print(f"référence : {folder.name} ({len(found)} textures)")
                return found
    return None


def exclu(chemin, autorisees):
    """chemin : à partir du dossier du pack, ex. assets/minecraft/textures/items/apple.png"""
    nom = chemin.rsplit("/", 1)[-1].lower()
    nom_interdit = (nom.startswith(DEBUTS) or nom.endswith(EXTENSIONS) or any(m in nom for m in MOTS))
    if not chemin.lower().startswith("assets/"):   # certains packs écrivent « Assets »
        return nom_interdit
    rel = chemin[len("assets/"):].lower()
    if rel.startswith(GARDER):
        return nom_interdit
    parts = rel.split("/")
    for i in range(1, len(parts) + 1):   # le fichier ou un de ses dossiers est dans la liste
        debut, dernier = "/".join(parts[:i]), parts[i - 1]
        parent = "/".join(parts[:i - 1])
        if (debut in CHEMINS or (parent == "" and i < len(parts) and dernier in DIRECTS)
                or (parent == "minecraft/textures/gui" and dernier not in GUI_GARDER)):
            return True
    texture = rel.removesuffix(".mcmeta")   # un .png.mcmeta suit son .png
    return nom_interdit or (texture.endswith(".png") and texture not in autorisees)
