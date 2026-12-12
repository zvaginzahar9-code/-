"""
Marks with no drawing anywhere get an illustration of their product TYPE (drawKind "photo"):
a white-background product card from research/free-refs/cards (made from a free-licence photo or
from a text description, see cards.json). Within a type the marks differ only in size, so one
picture serves the whole group; the site captions it as an illustration of the type.

  python -I scripts/type_photos.py [--images]

Edits src/data/products.json in place (idempotent; also run at the end of build_products.py).
--images: (re)writes public/products/photo-<card>.webp (1200 px) and photo-<card>-s.webp (480 px).
"""
import json, os, sys

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CARDS = os.path.join(SITE, "..", "research", "free-refs", "cards")

# "<category id>/<group title>" -> card stem (cards/card_<stem>.png)
TYPE = {
    "contact/Стойки повышенной длины": "kontaktnaya_set",
    "piles/Ростверки": "rostverki",
    "piles/Балки металлические": "balki",
    "hardware/Траверсы ТМ": "traversy",
    "hardware/Траверсы ТВ, В": "traversy",
    "hardware/Траверсы Т": "traversy",
    "hardware/Крюки": "kryuki",
    "hardware/Крепления укоса": "kreplenie_ukosa",
    "hardware/Оголовки": "ogolovki",
    "hardware/Стяжки": "styazhki",
    "hardware/Кронштейны": "kronshteyny",
    "lep/Промежуточные опоры": "opory_lep_110",
    "lep/Унифицированные промежуточные": "opory_lep_110",
    "lep/Анкерно-угловые опоры": "anker_ugl",
    "lep/Унифицированные анкерно-угловые": "anker_ugl",
    "lep/Многогранные опоры": "mnogogran_opory",
    "antenna/Антенные мачты": "antennye_machty",
    "antenna/Опоры радиорелейной связи РРЛ": "rrl",
    "antenna/Опоры двойного назначения ОДН": "odn",
    "concrete/Фундаментные опорные плиты": "plity",
}
# a group can hold different kinds of product: the mark name picks the card first
BY_NAME = [("телескопическ", "teleskop_machta")]


def card_for(cat_id, group_title, name):
    for key, stem in BY_NAME:
        if key in name.lower():
            return stem
    return TYPE.get(f"{cat_id}/{group_title}")


def apply(path=os.path.join(SITE, "src", "data", "products.json")):
    d = json.load(open(path, encoding="utf-8"))
    used, n = set(), 0
    for c in d["categories"]:
        for g in c["groups"]:
            for it in g["items"]:
                if it.get("draw") and it.get("drawKind") != "photo":
                    continue
                stem = card_for(c["id"], g["title"], it["name"])
                if not stem:
                    continue
                it.update(draw=f"photo-{stem}", drawKind="photo", series=False)
                used.add(stem)
                n += 1
    json.dump(d, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"type photos: {n} marks, {len(used)} cards")
    return used


def images(stems):
    from PIL import Image
    out = os.path.join(SITE, "public", "products")
    for s in sorted(stems):
        im = Image.open(os.path.join(CARDS, f"card_{s}.png")).convert("RGB")
        for suffix, size in (("", 1200), ("-s", 480)):
            t = im.copy()
            t.thumbnail((size, size), Image.LANCZOS)
            t.save(os.path.join(out, f"photo-{s}{suffix}.webp"), "WEBP", quality=82, method=6)


if __name__ == "__main__":
    used = apply()
    if "--images" in sys.argv:
        images(used)
