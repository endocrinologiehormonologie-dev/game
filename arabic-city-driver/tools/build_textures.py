#!/usr/bin/env python3
"""Build arabic-city-driver/textures.js from the photos in textures/source/.

The game embeds its textures as data URIs so that index.html still works when
opened straight from disk (WebGL refuses to read file:// images otherwise).

Foliage photos must be shot on a plain white background: the script keys the
white out, straightens the palm frond and derives a dry-frond variant. Swap any
file in textures/source/ and re-run:

    pip install pillow numpy
    python3 arabic-city-driver/tools/build_textures.py
    python3 arabic-city-driver/tools/build_textures.py --preview /tmp/preview
"""
import argparse
import base64
import io
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "textures" / "source"
OUT = ROOT / "textures.js"

FOLIAGE_SIZE = 1024
SURFACE_SIZE = 512

# Direction of the palm frond's stem in the source photo, degrees clockwise
# from straight up. The script rotates it upright, then straightens the rachis.
FROND_TILT = 37.0


def load(name):
    return Image.open(SRC / name).convert("RGB")


# --------------------------------------------------------------------- foliage
def key_white(img):
    """Photo on white -> RGBA with the background removed and no white fringe."""
    rgb = np.asarray(img, dtype=np.float32)
    dist = (255.0 - rgb).max(axis=2)
    alpha = np.clip((dist - 22.0) / (64.0 - 22.0), 0.0, 1.0)
    safe = np.maximum(alpha, 0.05)[..., None]
    colour = np.clip((rgb - (1.0 - alpha[..., None]) * 255.0) / safe, 0, 255)
    colour[alpha < 0.05] = 0
    return np.dstack([colour, alpha * 255.0])


def bleed(rgba, steps=12):
    """Grow leaf colour into transparent texels so compression/filtering stays clean."""
    colour = rgba[..., :3].copy()
    known = rgba[..., 3] > 127
    for _ in range(steps):
        acc = np.zeros_like(colour)
        cnt = np.zeros(known.shape, dtype=np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            k = np.roll(known, (dy, dx), axis=(0, 1))
            acc += np.roll(colour, (dy, dx), axis=(0, 1)) * k[..., None]
            cnt += k
        grow = (~known) & (cnt > 0)
        colour[grow] = acc[grow] / cnt[grow, None]
        known = known | grow
    colour[~known] = rgba[..., :3][rgba[..., 3] > 127].mean(axis=0)
    out = rgba.copy()
    out[..., :3] = colour
    return out


def to_image(rgba):
    return Image.fromarray(np.clip(rgba + 0.5, 0, 255).astype(np.uint8), "RGBA")


def crop_to_alpha(img, pad=4):
    a = np.asarray(img)[..., 3]
    ys, xs = np.nonzero(a > 40)
    return img.crop((max(int(xs.min()) - pad, 0), max(int(ys.min()) - pad, 0),
                     min(int(xs.max()) + pad, img.width), min(int(ys.max()) + pad, img.height)))


def straighten_frond(img):
    """Rotate the frond upright and shift each row so the stem runs down the middle."""
    img = crop_to_alpha(img.rotate(FROND_TILT, resample=Image.BICUBIC, expand=True))
    a = np.asarray(img, dtype=np.float32)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    # The rachis is the only yellow-olive structure; leaflets are blue-green.
    stem = (al > 200) & (r > 120) & (g > 120) & (b < 110) & (r > g * 0.86)
    ys, xs = np.nonzero(stem)
    keep = np.abs(xs - np.median(xs)) < img.width * 0.22
    ys, xs = ys[keep], xs[keep]
    coeff = np.polyfit(ys, xs, 3)
    rows = np.arange(img.height, dtype=np.float32)
    centre = np.polyval(coeff, np.clip(rows, ys.min(), ys.max()))
    half = int(max(centre.max(), img.width - centre.min())) + 2
    out = np.zeros((img.height, half * 2, 4), dtype=np.float32)
    for y in range(img.height):
        shift = int(round(half - centre[y]))
        lo, hi = max(shift, 0), min(shift + img.width, half * 2)
        out[y, lo:hi] = a[y, lo - shift:hi - shift]
    out = to_image(out)
    # Crop symmetrically so the stem stays exactly at u = 0.5.
    al = np.asarray(out)[..., 3]
    cols = np.nonzero((al > 40).any(axis=0))[0]
    reach = max(half - cols.min(), cols.max() - half) + 4
    vrows = np.nonzero((al > 40).any(axis=1))[0]
    return out.crop((half - reach, max(vrows.min() - 4, 0), half + reach, vrows.max() + 1))


def dry_variant(img):
    a = np.asarray(img, dtype=np.float32)
    lum = a[..., 0] * 0.3 + a[..., 1] * 0.59 + a[..., 2] * 0.11
    brown = np.dstack([lum * 1.28 + 26, lum * 0.98 + 16, lum * 0.6 + 8])
    return to_image(np.dstack([brown, a[..., 3]]))


def finish_foliage(img):
    size = img.size
    rgba = bleed(np.asarray(img.resize((FOLIAGE_SIZE, FOLIAGE_SIZE), Image.LANCZOS), dtype=np.float32))
    return to_image(rgba), size[0] / size[1]


def foliage():
    frond = straighten_frond(to_image(key_white(load("palm_frond.jpg"))))
    canopy = crop_to_alpha(to_image(key_white(load("tree_canopy.jpg"))))
    crown_src = to_image(key_white(load("round_crown.jpg")))
    crown = crop_to_alpha(crown_src)
    # Drop the little trunk under the generated crown: keep rows with a wide leaf mass.
    widths = (np.asarray(crown)[..., 3] > 127).sum(axis=1)
    last = int(np.nonzero(widths > crown.width * 0.16)[0].max())
    crown = crop_to_alpha(crown.crop((0, 0, crown.width, last + 1)))
    out = {}
    for name, img in (("frond", frond), ("frondDry", dry_variant(frond)),
                      ("canopy", canopy), ("crown", crown)):
        out[name] = finish_foliage(img)
    return out


# -------------------------------------------------------------------- surfaces
def seamless(img, band=0.18):
    """Variance-preserving blend with a half-offset copy to hide tile seams."""
    a = np.asarray(img, dtype=np.float32)
    n = a.shape[0]
    shifted = np.roll(a, (n // 2, n // 2), axis=(0, 1))
    d = np.minimum(np.arange(n), n - 1 - np.arange(n)) / (n * band)
    w1 = np.clip(d, 0, 1)
    w = np.minimum.outer(w1, w1)[..., None]
    mean = a.mean(axis=(0, 1))
    blend = ((a - mean) * w + (shifted - mean) * (1 - w)) / np.sqrt(w * w + (1 - w) ** 2) + mean
    return Image.fromarray(np.clip(blend + 0.5, 0, 255).astype(np.uint8), "RGB")


def soften(img, strength):
    """Pull pixels towards the average colour to calm noisy close-up detail."""
    a = np.asarray(img, dtype=np.float32)
    mean = a.mean(axis=(0, 1))
    return Image.fromarray(np.clip((a - mean) * strength + mean + 0.5, 0, 255).astype(np.uint8), "RGB")


def frac_crop(img, x0, y0, x1, y1):
    w, h = img.size
    return img.crop((round(x0 * w), round(y0 * h), round(x1 * w), round(y1 * h)))


def surfaces():
    square = (SURFACE_SIZE, SURFACE_SIZE)

    def tile(name):
        return seamless(load(name).resize(square, Image.LANCZOS))

    def facade(name, x0, y0, x1, y1):
        return frac_crop(load(name), x0, y0, x1, y1).resize(square, Image.LANCZOS)

    return {
        "asphalt": soften(tile("asphalt.jpg"), 0.62),
        "grass": tile("grass.jpg"),
        "barkPalm": tile("palm_bark.jpg"),
        "barkTree": tile("tree_bark.jpg"),
        # 4x4 slabs cropped on the joint lines, so it repeats exactly.
        "sidewalk": facade("sidewalk.jpg", 3 / 1254, 3 / 1254, 1.0, 1.0),
        # Facades are cropped to whole window bays and floors.
        "facadeSpanish": facade("facade_spanish.jpg", 388 / 1536, 324 / 1024, 1146 / 1536, 1.0),
        "facadeDeco": facade("facade_deco.jpg", 282 / 1402, 267 / 1122, 1106 / 1402, 1115 / 1122),
        "facadeGlass": facade("facade_glass.jpg", 8 / 1254, 8 / 1254, 1248 / 1254, 1249 / 1254),
        "facadeStucco": facade("facade_stucco.jpg", 13 / 1374, 8 / 1145, 1363 / 1374, 782 / 1145),
    }


# ---------------------------------------------------------------------- output
def data_uri(img, **opts):
    buf = io.BytesIO()
    img.save(buf, "WEBP", **opts)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", help="also write the processed images to this folder")
    args = ap.parse_args()

    fol = foliage()
    surf = surfaces()
    data = {}
    for name, (img, aspect) in fol.items():
        data[name] = data_uri(img, quality=86, method=6, alpha_quality=92)
    for name, img in surf.items():
        data[name] = data_uri(img, quality=84, method=6)
    aspects = {name: round(aspect, 4) for name, (_, aspect) in fol.items()}

    OUT.write_text(
        "// Generated by tools/build_textures.py - do not edit by hand.\n"
        f"window.TEXTURE_ASPECT = {json.dumps(aspects)};\n"
        f"window.TEXTURE_DATA = {json.dumps(data, indent=0)};\n")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB)")
    for name, uri in data.items():
        print(f"  {name:14s} {len(uri) // 1024:5d} KB" + (f"  aspect {aspects[name]}" if name in aspects else ""))

    if args.preview:
        out = Path(args.preview)
        out.mkdir(parents=True, exist_ok=True)
        for name, (img, _) in fol.items():
            img.save(out / f"{name}.png")
        for name, img in surf.items():
            img.save(out / f"{name}.png")


if __name__ == "__main__":
    main()
