"""Couleurs des textures, pour la recherche par couleur du site.

Chaque contenu n'est analysé qu'une fois : le résultat est gardé dans couleurs.json.
Il faut Pillow (python -m pip install pillow) ; sans lui, le site n'a simplement pas le filtre."""
import colorsys, json
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    Image = None

# Même ordre que COLORS dans app.js : le numéro d'une couleur est son bit dans le catalogue
NOMS = ("rouge", "orange", "jaune", "vert", "cyan", "bleu", "violet", "rose", "marron", "blanc", "gris", "noir")
PART_MINIMALE = {"blanc": 50, "gris": 50, "noir": 50}   # en % des pixels visibles
PART_COULEUR = 30
CACHE = Path(__file__).resolve().parent.parent / "couleurs.json"
VERSION = 1   # à augmenter si le classement change, pour tout recalculer


def famille(r, g, b):
    teinte, saturation, valeur = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    teinte *= 360
    if valeur < 0.2:
        return "noir"
    if saturation < 0.22:
        return "blanc" if valeur > 0.72 else "noir" if valeur < 0.3 else "gris"
    if teinte < 15 or teinte >= 345:
        return "rose" if saturation < 0.55 and valeur > 0.8 else "rouge"
    if teinte < 45:
        return "marron" if valeur < 0.6 else "orange"
    if teinte < 70:
        return "marron" if valeur < 0.45 else "jaune"
    for limite, nom in ((165, "vert"), (200, "cyan"), (255, "bleu"), (315, "violet")):
        if teinte < limite:
            return nom
    return "rose"


def analyser(path):
    """Part (en %) de chaque couleur parmi les pixels visibles ; None si l'image est illisible ou vide."""
    try:
        with Image.open(path) as source:
            image = source.convert("RGBA")
        if image.width * image.height > 128 * 128:   # un échantillon suffit pour les grandes
            image = image.resize((min(image.width, 128), min(image.height, 128)), Image.NEAREST)
        pixels = image.getcolors(image.width * image.height)
    except Exception:   # une image abîmée ne doit pas arrêter le build
        return None
    comptes, total = dict.fromkeys(NOMS, 0), 0
    for nombre, (r, g, b, a) in pixels:
        if a >= 128:
            comptes[famille(r, g, b)] += nombre
            total += nombre
    return [round(100 * comptes[n] / total) for n in NOMS] if total else None


def masque(parts):
    """Les couleurs d'un choix (un bit chacune) d'après les parts de ses textures."""
    parts = [p for p in parts if p]
    if not parts:
        return 0
    moyennes = [sum(colonne) / len(parts) for colonne in zip(*parts)]
    trouvees = sum(1 << n for n, (nom, part) in enumerate(zip(NOMS, moyennes))
                   if part >= PART_MINIMALE.get(nom, PART_COULEUR))
    # un choix bariolé se range quand même sous sa couleur la plus présente
    return trouvees or 1 << moyennes.index(max(moyennes))


def colorer(entries, sources, progress):
    """Ajoute « color » à chaque choix. sources : empreinte -> fichier. Renvoie False sans Pillow."""
    if Image is None:
        print("couleurs : Pillow n'est pas installé (python -m pip install pillow), pas de recherche par couleur")
        return False
    try:
        cache = json.loads(CACHE.read_text(encoding="utf-8"))
        textures = cache["textures"] if cache["version"] == VERSION else {}
    except (OSError, ValueError, KeyError, TypeError):
        textures = {}

    def images(entry):
        if entry.get("tint") or entry.get("crop"):   # potion : la couleur du liquide ; feuilles : aucune
            return []
        return [entry["h"][f] for f in entry["files"] if f in entry["h"] and f.lower().endswith(".png")]

    wanted = {h for e in entries for h in images(e)}
    missing = sorted(wanted - textures.keys())
    for n, h in enumerate(missing, 1):
        textures[h] = analyser(sources[h])
        if n % 200 == 0 or n == len(missing): progress("Couleurs", n, len(missing))
    temporary = CACHE.with_suffix(".tmp")
    temporary.write_text(json.dumps({"version": VERSION, "textures": {h: textures[h] for h in sorted(wanted)}},
                                    separators=(",", ":")), encoding="utf-8")
    temporary.replace(CACHE)
    for e in entries:
        if e.get("tint"):
            rgb = bytes.fromhex(e["tint"].lstrip("#"))
            e["color"] = 1 << NOMS.index(famille(*rgb))
        else:
            e["color"] = masque([textures[h] for h in images(e)])   # 0 pour le viseur et les particules
    return True
