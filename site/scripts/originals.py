"""Original typical-series sheets (files.stroyinf.ru scans) on the site.

    python -I scripts/originals.py ../research .

Mappings (each checked by reading the sheet's title block):
  research/series/found_lineup.json — towers of the lineup (src/data/catalog.json, field `orig`)
  research/series/found_v2.json     — products (src/data/products.json, drawKind "sheet")

Products whose only image was a photo/3D render of the source site (drawKind "picture") lose it:
renders of another company's site are not published; such an item shows its passport until an
original sheet is found for it.
"""
import json
import os
import re
import sys

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None  # album scans are large
from scipy import ndimage

RESEARCH, SITE = (os.path.abspath(a) for a in sys.argv[1:3])
SERIES = os.path.join(RESEARCH, "series")
INK = (28, 34, 38)


def clean(src, big, small, max_side=2400, rotate=0):
    """Uneven paper evened out to white, the lines in the site's ink, transparent background;
    a light preview on white for the cards. Returns the size of the big image."""
    if os.path.exists(big) and os.path.exists(small):
        with Image.open(big) as im:
            return im.size
    # scan "snow" is removed at full resolution, where the drawing lines are several pixels wide
    im = Image.open(src).convert("L").filter(ImageFilter.MedianFilter(5))
    if rotate:  # some albums are scanned sideways
        im = im.rotate(rotate, expand=True)
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    lum = np.asarray(im, dtype=np.float32)
    paper = ndimage.maximum_filter(ndimage.gaussian_filter(lum, 3), size=41)  # local paper tone
    ratio = lum / np.maximum(paper, 1)
    alpha = np.clip((0.86 - ratio) / 0.3, 0, 1)
    # scan speckle: tiny isolated dots are dropped
    lab, n = ndimage.label(alpha > 0.35)
    if n:
        sizes = ndimage.sum(np.ones_like(alpha), lab, range(1, n + 1))
        alpha[np.isin(lab, np.nonzero(sizes < 12)[0] + 1)] = 0
    rgba = np.zeros(lum.shape + (4,), np.uint8)
    rgba[..., :3] = INK
    rgba[..., 3] = (alpha * 255).astype(np.uint8)
    os.makedirs(os.path.dirname(big), exist_ok=True)
    Image.fromarray(rgba).save(big, "WEBP", quality=78, method=6)
    prev = Image.alpha_composite(Image.new("RGBA", im.size, (255, 255, 255, 255)), Image.fromarray(rgba))
    prev.thumbnail((560, 560), Image.LANCZOS)
    prev.convert("RGB").save(small, "WEBP", quality=82, method=6)
    return im.size


def load(name):
    p = os.path.join(SERIES, name)
    return [e for e in json.load(open(p, encoding="utf-8")) if e.get("verified")] if os.path.exists(p) else []


def stem_of(e):
    return "sheet-" + re.sub(r"[^\w.-]", "_", os.path.splitext(os.path.basename(e["file"]))[0])


# ---- towers of the lineup
cat_path = os.path.join(SITE, "src", "data", "catalog.json")
towers = json.load(open(cat_path, encoding="utf-8"))
lineup = {e["slug"]: e for e in load("found_lineup.json")}
for t in towers:
    t.pop("orig", None)
    e = lineup.get(t["slug"])
    if not e:
        continue
    stem = stem_of(e)
    out = os.path.join(SITE, "public", "catalog", "orig")
    w, h = clean(os.path.join(SERIES, e["file"]), os.path.join(out, stem + ".webp"), os.path.join(out, stem + "-s.webp"), rotate=e.get("rotate", 0))
    t["orig"] = {"src": f"catalog/orig/{stem}.webp", "w": w, "h": h, "series": e["series"], "title": e["sheet_title"], "url": e["page_url"]}
json.dump(towers, open(cat_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("towers with the original sheet:", sum(1 for t in towers if "orig" in t), "of", len(towers))

# ---- products
prod_path = os.path.join(SITE, "src", "data", "products.json")
data = json.load(open(prod_path, encoding="utf-8"))
v2 = {e["slug"]: e for e in load("found_v2.json")}
gained = dropped = 0
for c in data["categories"]:
    for g in c["groups"]:
        for it in g["items"]:
            e = v2.get(it["slug"])
            if e:
                stem = stem_of(e)
                out = os.path.join(SITE, "public", "products")
                clean(os.path.join(SERIES, e["file"]), os.path.join(out, stem + ".webp"), os.path.join(out, stem + "-s.webp"), 2000, e.get("rotate", 0))
                it.update(draw=stem, drawKind="sheet", sheet={"series": e["series"], "title": e["sheet_title"], "url": e["page_url"]})
                it.pop("base", None)
                gained += 1
            elif it.get("drawKind") == "picture":
                it.update(draw=None, drawKind=None)
                dropped += 1
        counts = {}
        for it in g["items"]:
            if it["draw"]:
                counts[it["draw"]] = counts.get(it["draw"], 0) + 1
        for it in g["items"]:
            it["series"] = bool(it["draw"] and counts[it["draw"]] > 1)
json.dump(data, open(prod_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("products: original sheets", gained, "| pictures of the source site removed", dropped)
