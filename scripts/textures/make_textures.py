"""Generate every Neon Rain texture: tileable PBR walls/grounds, facade
base+emissive pairs, neon signs, billboards, vending fronts and tram windows.

Pure Pillow, deterministic (seeded). Outputs:
  assets/world/textures/neon/*.png   (tileables used by three.js and Blender)
  <work>/*.jpg|png                   (facades/signs embedded into GLBs by Blender)

Run:  py -3 scripts/textures/make_textures.py [--work DIR] [--only tile|facade|sign]
"""
import argparse
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NEON = os.path.join(ROOT, "assets", "world", "textures", "neon")
DEFAULT_WORK = r"C:\Users\miloh\AppData\Local\Temp\opencode\neon-tex"

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\impact.ttf",
    r"C:\Windows\Fonts\bahnschrift.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\consolab.ttf",
]


def clamp(v):
    return max(0, min(255, int(v)))


def font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def mix(a, b, t):
    return tuple(clamp(a[i] + (b[i] - a[i]) * t) for i in range(3))


def scale_col(c, k):
    return tuple(clamp(v * k) for v in c)


def grain(img, amount=14, seed=1):
    rng = random.Random(seed)
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y][:3]
            n = rng.randint(-amount, amount)
            px[x, y] = (clamp(r + n), clamp(g + n), clamp(b + n))
    return img


def normal_from_height(himg, strength=2.0, wrap=True):
    w, h = himg.size
    src = himg.load()
    out = Image.new("RGB", (w, h))
    p = out.load()
    for y in range(h):
        y0 = (y - 1) % h if wrap else max(0, y - 1)
        y1 = (y + 1) % h if wrap else min(h - 1, y + 1)
        for x in range(w):
            x0 = (x - 1) % w if wrap else max(0, x - 1)
            x1 = (x + 1) % w if wrap else min(w - 1, x + 1)
            dx = (src[x0, y] - src[x1, y]) * strength
            dy = (src[x, y0] - src[x, y1]) * strength
            nz = 255.0
            ln = math.sqrt(dx * dx + dy * dy + nz * nz)
            p[x, y] = (clamp(dx / ln * 127 + 128), clamp(dy / ln * 127 + 128), clamp(nz / ln * 127 + 128))
    return out


def save(img, path, quality=90):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if path.lower().endswith((".jpg", ".jpeg")):
        img.convert("RGB").save(path, quality=quality)
    else:
        img.save(path)
    return path


# ------------------------------------------------------------------ tileables


def brick(size=256, seed=11, col=(122, 64, 50), vary=20):
    rng = random.Random(seed)
    base = Image.new("RGB", (size, size), (48, 34, 34))
    height = Image.new("L", (size, size), 46)
    px, hp = base.load(), height.load()
    rows, cols = 8, 4
    bh, bw = size // rows, size // cols
    for r in range(rows):
        off = bw // 2 if r % 2 else 0
        for c in range(-1, cols + 2):
            x0 = c * bw + off + 2
            x1 = x0 + bw - 3
            y0 = r * bh + 2
            y1 = y0 + bh - 4
            s = rng.randint(-vary, vary)
            tint = (clamp(col[0] + s + rng.randint(-6, 6)), clamp(col[1] + s // 2), clamp(col[2] + s // 3))
            for y in range(max(0, y0), min(size, y1)):
                for x in range(x0, x1):
                    px[x % size, y] = tint
                    hp[x % size, y] = rng.randint(170, 235)
    # damp streaks + soot
    for _ in range(18):
        x = rng.randint(0, size - 1)
        y0 = rng.randint(0, size)
        ln = rng.randint(12, 60)
        for y in range(y0, y0 + ln):
            r, g, b = px[x, y % size]
            px[x, y % size] = (clamp(r * 0.8), clamp(g * 0.8), clamp(b * 0.82))
    grain(base, 10, seed + 1)
    return base, normal_from_height(height, 2.4)


def concrete(size=256, seed=23, col=(92, 98, 110)):
    rng = random.Random(seed)
    img = Image.new("RGB", (size, size), col)
    height = Image.new("L", (size, size), 150)
    dr, hp = ImageDraw.Draw(img), height.load()
    # panel seams
    for k in (size // 2,):
        dr.line([(0, k), (size, k)], fill=(52, 56, 66), width=3)
        dr.line([(k, 0), (k, size)], fill=(56, 60, 70), width=2)
    # blotches
    for _ in range(24):
        cx, cy, rr = rng.randint(0, size), rng.randint(0, size), rng.randint(8, 34)
        dark = rng.random() < 0.6
        for y in range(cy - rr, cy + rr):
            for x in range(cx - rr, cx + rr):
                if (x - cx) ** 2 + (y - cy) ** 2 > rr * rr:
                    continue
                r, g, b = img.getpixel((x % size, y % size))
                k = 0.86 if dark else 1.12
                img.putpixel((x % size, y % size), (clamp(r * k), clamp(g * k), clamp(b * k)))
    # cracks & streaks
    for _ in range(7):
        x, y = rng.randint(0, size), rng.randint(0, size)
        for _ in range(rng.randint(4, 12)):
            nx, ny = x + rng.randint(-10, 10), y + rng.randint(4, 16)
            dr.line([(x % size, y % size), (nx % size, ny % size)], fill=(46, 50, 60), width=1)
            x, y = nx, ny
    for y in range(size):
        for x in range(size):
            hp[x, y] = clamp(height.getpixel((x, y)) + rng.randint(-14, 14))
    grain(img, 9, seed + 2)
    return img, normal_from_height(height, 1.6)


def metal(size=256, seed=31, base=(52, 62, 78)):
    rng = random.Random(seed)
    img = Image.new("RGB", (size, size), base)
    dr = ImageDraw.Draw(img)
    height = Image.new("L", (size, size), 150)
    hd = ImageDraw.Draw(height)
    for x in range(0, size, size // 4):
        dr.line([(x, 0), (x, size)], fill=scale_col(base, 0.6), width=3)
        hd.line([(x, 0), (x, size)], fill=60, width=4)
    for y in (8, size // 2, size - 10):
        dr.line([(0, y), (size, y)], fill=scale_col(base, 0.72), width=2)
    for x in range(10, size, size // 4):
        for y in range(10, size, 46):
            dr.ellipse([x - 3, y - 3, x + 3, y + 3], fill=scale_col(base, 1.45))
    for _ in range(26):  # scratches
        x, y = rng.randint(0, size), rng.randint(0, size)
        dr.line([(x, y), (x + rng.randint(-24, 24), y + rng.randint(-8, 8))], fill=scale_col(base, 1.3), width=1)
    grain(img, 6, seed + 1)
    return img, normal_from_height(height, 1.8)


def plaza(size=512, seed=41):
    rng = random.Random(seed)
    img = Image.new("RGB", (size, size), (26, 32, 44))
    dr = ImageDraw.Draw(img)
    n = 4
    cell = size // n
    for r in range(n):
        for c in range(n):
            s = rng.randint(-8, 12)
            col = (48 + s, 56 + s, 72 + s)
            x0, y0 = c * cell + 3, r * cell + 3
            dr.rectangle([x0, y0, x0 + cell - 6, y0 + cell - 6], fill=col)
            for _ in range(6):
                px, py = rng.randint(x0, x0 + cell - 10), rng.randint(y0, y0 + cell - 10)
                dr.line([(px, py), (px + rng.randint(8, 30), py + rng.randint(-2, 2))], fill=scale_col(col, 0.84), width=1)
    for y in range(0, size, cell):
        dr.line([(0, y), (size, y)], fill=(12, 15, 22), width=3)
    for x in range(0, size, cell):
        dr.line([(x, 0), (x, size)], fill=(12, 15, 22), width=3)
    for _ in range(12):  # wet dark patches
        cx, cy, rr = rng.randint(0, size), rng.randint(0, size), rng.randint(20, 60)
        patch = Image.new("L", (size, size), 0)
        ImageDraw.Draw(patch).ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=90)
        patch = patch.filter(ImageFilter.GaussianBlur(12))
        img = Image.composite(Image.new("RGB", (size, size), (16, 22, 34)), img, patch.point(lambda v: int(v * 1.6)))
    grain(img, 8, seed + 1)
    # normal from grout lines
    height = Image.new("L", (size, size), 165)
    hd = ImageDraw.Draw(height)
    for y in range(0, size, cell):
        hd.line([(0, y), (size, y)], fill=40, width=4)
    for x in range(0, size, cell):
        hd.line([(x, 0), (x, size)], fill=40, width=4)
    normal = normal_from_height(height, 2.0)
    arm = Image.new("RGB", (size, size), (215, 96, 12))
    ad = ImageDraw.Draw(arm)
    for y in range(0, size, cell):
        ad.line([(0, y), (size, y)], fill=(150, 150, 12), width=4)
    for x in range(0, size, cell):
        ad.line([(x, 0), (x, size)], fill=(150, 150, 12), width=4)
    return img, normal, arm


def deck(size=256, seed=53):
    rng = random.Random(seed)
    base = (40, 48, 62)
    img = Image.new("RGB", (size, size), base)
    dr = ImageDraw.Draw(img)
    height = Image.new("L", (size, size), 120)
    hd = ImageDraw.Draw(height)
    step = size // 8
    for y in range(0, size, step):
        for x in range(0, size, step):
            cx, cy = x + step // 2, y + step // 2
            col = scale_col(base, 1.13)
            dr.polygon([(cx, cy - 4), (cx + 4, cy), (cx, cy + 4), (cx - 4, cy)], fill=col)
            hd.polygon([(cx, cy - 4), (cx + 4, cy), (cx, cy + 4), (cx - 4, cy)], fill=200)
            dr.line([(x, 0), (x, size)], fill=scale_col(base, 0.72), width=1)
    dr.rectangle([0, 0, size - 1, size - 1], outline=scale_col(base, 0.55), width=3)
    for _ in range(14):  # wet streaks along the plates
        x = rng.randint(0, size - 1)
        y0 = rng.randint(0, size)
        ln = rng.randint(20, 70)
        for y in range(y0, y0 + ln):
            r, g, b = img.getpixel((x, y % size))
            img.putpixel((x, y % size), (clamp(r * 0.82), clamp(g * 0.84), clamp(b * 0.88)))
    grain(img, 5, seed + 1)
    normal = normal_from_height(height, 1.9)
    arm = Image.new("RGB", (size, size), (205, 122, 84))
    return img, normal, arm


# -------------------------------------------------------------------- helpers


def glow_text(canvas, xy, text, fnt, color, anchor="mm", glow=8, strength=1.0):
    """Draw glowing neon text onto an RGB canvas (additive-ish)."""
    layer = Image.new("RGB", canvas.size, (0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.text(xy, text, font=fnt, fill=color, anchor=anchor)
    blur1 = layer.filter(ImageFilter.GaussianBlur(glow))
    blur2 = layer.filter(ImageFilter.GaussianBlur(max(1, glow // 3)))
    base_px = canvas.load()
    for im, k in ((blur1, 0.9 * strength), (blur2, 0.9 * strength)):
        px = im.load()
        for y in range(canvas.size[1]):
            for x in range(canvas.size[0]):
                r, g, b = px[x, y]
                if r or g or b:
                    br, bg, bb = base_px[x, y]
                    base_px[x, y] = (clamp(br + r * k), clamp(bg + g * k), clamp(bb + b * k))
    d2 = ImageDraw.Draw(canvas)
    core = mix(color, (255, 255, 255), 0.55)
    d2.text(xy, text, font=fnt, fill=core, anchor=anchor)


def glyph(draw, x, y, s, rng, color, width=3):
    """A fictional glyph built from strokes inside an s x s box."""
    kind = rng.randint(0, 4)
    if kind == 0:
        draw.line([(x, y + s // 2), (x + s, y + s // 2)], fill=color, width=width)
        draw.line([(x + s // 2, y), (x + s // 2, y + s)], fill=color, width=width)
    elif kind == 1:
        draw.rectangle([x + 2, y + 2, x + s - 2, y + s - 2], outline=color, width=width)
        draw.line([(x + 4, y + s // 2), (x + s - 4, y + s // 2)], fill=color, width=width)
    elif kind == 2:
        draw.arc([x, y, x + s, y + s], 20, 300, fill=color, width=width)
        draw.line([(x + s // 2, y + s // 2), (x + s, y + s // 2)], fill=color, width=width)
    elif kind == 3:
        draw.line([(x + 2, y + 2), (x + s - 2, y + 2), (x + 2, y + s - 2), (x + s - 2, y + s - 2)], fill=color, width=width)
    else:
        draw.line([(x + 2, y + s // 2), (x + s // 2, y + 2), (x + s - 2, y + s // 2), (x + s // 2, y + s - 2), (x + 2, y + s // 2)], fill=color, width=width)


def grain_rect(img, rng, box, color, n=40):
    dr = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    for _ in range(n):
        x, y = rng.randint(x0, x1), rng.randint(y0, y1)
        dr.point((x, y), fill=color)


# ---------------------------------------------------------- facades and signs


def facade_pair(work, name, opts):
    w = opts.get("w", 512)
    h = opts.get("h", 512)
    rng = random.Random(opts.get("seed", hash(name) & 0xFFFF))
    wall = opts.get("wall", (86, 50, 44))
    style = opts.get("style", "brick")
    shop = opts.get("shop", "SHOP")
    accent = opts.get("accent", (255, 70, 200))
    floors = opts.get("floors", 4)
    cols = opts.get("cols", 4)
    ground = int(h * opts.get("ground_frac", 0.3))
    base = Image.new("RGB", (w, h), wall)
    emis = Image.new("RGB", (w, h), (0, 0, 0))
    bd, ed = ImageDraw.Draw(base), ImageDraw.Draw(emis)

    # wall pattern
    if style == "brick":
        bh = 12
        for r in range(0, h, bh):
            off = (r // bh % 2) * 14
            bd.line([(0, r), (w, r)], fill=scale_col(wall, 0.62), width=1)
            for x in range(-off, w, 28):
                bd.line([(x, r), (x, r + bh)], fill=scale_col(wall, 0.7), width=1)
                if rng.random() < 0.12:
                    bd.rectangle([x + 1, r + 1, x + 26, r + bh - 1], fill=mix(wall, scale_col(wall, rng.uniform(0.75, 1.2)), 0.5))
    elif style == "panel":
        for x in range(0, w, 64):
            bd.line([(x, 0), (x, h)], fill=scale_col(wall, 0.6), width=2)
        for y in range(0, h, 96):
            bd.line([(0, y), (w, y)], fill=scale_col(wall, 0.66), width=2)
        for _ in range(10):
            x, y = rng.randint(0, w - 40), rng.randint(0, h - 60)
            bd.rectangle([x, y, x + rng.randint(20, 50), y + rng.randint(10, 40)], fill=scale_col(wall, rng.uniform(0.86, 1.12)))
    else:  # concrete
        grain_rect(base, rng, (0, 0, w - 1, h - 1), scale_col(wall, 0.8), 1200)
        for y in range(0, h, 128):
            bd.line([(0, y), (w, y)], fill=scale_col(wall, 0.72), width=2)

    # upper floors windows
    top = int(h * 0.06)
    gy = h - ground
    floor_h = max(24, (ground - top) // max(1, floors))
    for f in range(floors):
        y0 = top + f * floor_h + 8
        y1 = y0 + floor_h - 16
        if y1 - y0 < 8 or y1 > gy - 4:
            continue
        # ledge
        bd.line([(0, y1 + 4), (w, y1 + 4)], fill=scale_col(wall, 0.55), width=3)
        bd.line([(0, y1 + 6), (w, y1 + 6)], fill=scale_col(wall, 1.25), width=1)
        for c in range(cols):
            x0 = int(w * (c + 0.5) / cols - w * 0.34 / cols)
            x1 = int(w * (c + 0.5) / cols + w * 0.34 / cols)
            if style == "capsule":
                x0, x1 = int(w * (c + 0.18) / cols), int(w * (c + 0.82) / cols)
            # frame + glass
            bd.rectangle([x0 - 3, y0 - 3, x1 + 3, y1 + 3], fill=scale_col(wall, 0.36))
            lit = rng.random() < opts.get("lit", 0.62)
            if lit:
                warm = rng.random() < opts.get("warm", 0.62)
                col = (255, rng.randint(150, 215), rng.randint(70, 150)) if warm else (rng.randint(120, 180), rng.randint(210, 245), 255)
                dim = rng.uniform(0.55, 1.0)
                col = scale_col(col, dim)
                bd.rectangle([x0, y0, x1, y1], fill=mix(col, wall, 0.25))
                ed.rectangle([x0 + 2, y0 + 2, x1 - 2, y1 - 2], fill=col)
                if rng.random() < 0.5:  # curtains / blinds / furniture silhouettes
                    y1c = y0 + max(3, min(y1 - y0 - 3, int((y1 - y0) * rng.uniform(0.2, 0.5))))
                    if y1c > y0 + 2 and x1 - 2 > x0 + 2:
                        ed.rectangle([x0 + 2, y0 + 2, x1 - 2, y1c], fill=scale_col(col, 0.45))
                if rng.random() < 0.35:
                    ed.rectangle([x0 + 6, y1 - 6, x1 - 8, y1 - 2], fill=(10, 12, 18))
            else:
                bd.rectangle([x0, y0, x1, y1], fill=(12, 16, 26))
                ed.rectangle([x0, y0, x1, y1], fill=(4, 6, 12))
            # mullions
            bd.line([((x0 + x1) // 2, y0), ((x0 + x1) // 2, y1)], fill=scale_col(wall, 0.36), width=2)
            bd.rectangle([x0 - 3, y0 - 3, x1 + 3, y1 + 3], outline=scale_col(wall, 0.5), width=1)
            # AC unit hint under some windows
            if f > 0 and rng.random() < 0.35:
                ax0, ay0 = x0 + 6, y1 - 12
                bd.rectangle([ax0, ay0, ax0 + 26, ay0 + 16], fill=(74, 80, 90), outline=(36, 40, 48))
                for ly in range(ay0 + 3, ay0 + 14, 3):
                    bd.line([(ax0 + 3, ly), (ax0 + 23, ly)], fill=(44, 48, 56), width=1)

    # cornice
    bd.rectangle([0, 0, w, top], fill=scale_col(wall, 0.5))
    bd.line([(0, top), (w, top)], fill=scale_col(wall, 1.4), width=2)

    # ground floor / storefront
    bd.rectangle([0, gy, w, h], fill=scale_col(wall, 0.34))
    ed.rectangle([0, gy, w, h], fill=(0, 0, 0))
    sign_h = max(22, int(ground * 0.3))
    sy0, sy1 = gy, gy + sign_h
    # sign band
    bd.rectangle([0, sy0, w, sy1], fill=(14, 16, 24))
    ed.rectangle([0, sy0, w, sy1], fill=(6, 8, 14))
    glow_text(emis, (w // 2, (sy0 + sy1) // 2), shop, font(max(16, int(sign_h * 0.72))), accent, anchor="mm", glow=6)
    glow_text(base, (w // 2, (sy0 + sy1) // 2), shop, font(max(16, int(sign_h * 0.72))), mix(accent, (255, 255, 255), 0.2), anchor="mm", glow=6, strength=0.5)
    # shop windows
    wx0, wy0, wx1, wy1 = int(w * 0.05), sy1 + 6, int(w * 0.95), h - 8
    shop_warm = opts.get("shop_warm", True)
    scol = (255, 190, 110) if shop_warm else (150, 225, 255)
    door_w = int((wx1 - wx0) * 0.2)
    panels = 3 if opts.get("shop_panels", 3) == 3 else 2
    pw = (wx1 - wx0 - door_w - 10 * panels) // panels
    for i in range(panels):
        px0 = wx0 + i * (pw + 8)
        bd.rectangle([px0 - 3, wy0 - 3, px0 + pw + 3, wy1 + 3], fill=(18, 20, 28))
        bd.rectangle([px0, wy0, px0 + pw, wy1], fill=mix(scol, (20, 24, 32), 0.45))
        ed.rectangle([px0, wy0, px0 + pw, wy1], fill=scale_col(scol, rng.uniform(0.62, 0.9)))
        # silhouettes: shelves / counter / hanging things
        for _ in range(3):
            sy = rng.randint(wy0 + 8, wy1 - 8)
            ed.rectangle([px0 + 3, sy, px0 + pw - 3, sy + rng.randint(2, 4)], fill=(20, 22, 30))
        if rng.random() < 0.6:
            ed.rectangle([px0 + 6, wy1 - 14, px0 + pw - 8, wy1 - 2], fill=(16, 18, 26))
        bd.line([(px0 + pw // 2, wy0), (px0 + pw // 2, wy1)], fill=(16, 18, 26), width=2)
    # door
    dx0 = wx1 - door_w
    bd.rectangle([dx0, wy0 - 3, wx1 + 3, wy1 + 3], fill=(20, 22, 30))
    bd.rectangle([dx0 + 4, wy0 + 4, wx1 - 2, wy1 - 2], fill=(32, 40, 54))
    ed.rectangle([dx0 + 8, wy0 + 8, wx1 - 6, wy0 + (wy1 - wy0) // 2], fill=scale_col(scol, 0.4))
    # neon trim line under sign
    ed.rectangle([0, sy1 - 2, w, sy1], fill=accent)

    # grime streaks
    for _ in range(18):
        x = rng.randint(0, w - 1)
        y0 = rng.randint(top, h - 20)
        ln = rng.randint(14, max(18, h // 5))
        for y in range(y0, min(h, y0 + ln)):
            r, g, b = base.getpixel((x, y))
            base.putpixel((x, y), (clamp(r * 0.78), clamp(g * 0.78), clamp(b * 0.8)))
    grain(base, 5, rng.randint(0, 9999))
    base_path = os.path.join(work, name + "-base.jpg")
    emit_path = os.path.join(work, name + "-emit.jpg")
    save(base, base_path, 88)
    save(emis, emit_path, 86)
    return base_path, emit_path


def window_grid(work, name, w=192, h=512, cols=5, rows=16, wall=(42, 46, 60), lit=0.55, seed=3, warm=0.55):
    rng = random.Random(seed)
    base = Image.new("RGB", (w, h), wall)
    emis = Image.new("RGB", (w, h), (0, 0, 0))
    bd, ed = ImageDraw.Draw(base), ImageDraw.Draw(emis)
    cw, rh = w / cols, h / rows
    for r in range(rows):
        for c in range(cols):
            x0, x1 = int(c * cw + cw * 0.22), int(c * cw + cw * 0.78)
            y0, y1 = int(r * rh + rh * 0.22), int(r * rh + rh * 0.76)
            bd.rectangle([x0 - 2, y0 - 2, x1 + 2, y1 + 2], fill=scale_col(wall, 0.45))
            bd.rectangle([x0, y0, x1, y1], fill=(14, 18, 28))
            if rng.random() < lit:
                col = (255, rng.randint(160, 215), rng.randint(80, 150)) if rng.random() < warm else (150, rng.randint(205, 240), 255)
                ed.rectangle([x0, y0, x1, y1], fill=scale_col(col, rng.uniform(0.5, 0.95)))
    for r in range(0, rows, 4):
        bd.line([(0, r * rh), (w, r * rh)], fill=scale_col(wall, 0.7), width=2)
    grain(base, 4, seed)
    base_path = os.path.join(work, name + "-base.jpg")
    emit_path = os.path.join(work, name + "-emit.jpg")
    save(base, base_path, 86)
    save(emis, emit_path, 86)
    return base_path, emit_path


def sign_image(work, name, text, color, w=256, h=512, vertical=False, font_size=None, bg=(8, 10, 16)):
    img = Image.new("RGB", (w, h), bg)
    dr = ImageDraw.Draw(img)
    dr.rectangle([3, 3, w - 4, h - 4], outline=scale_col(color, 0.55), width=2)
    dr.rectangle([8, 8, w - 9, h - 9], outline=scale_col(color, 0.25), width=1)
    if vertical:
        n = len(text)
        fs = font_size or min(w - 40, int((h - 48) / max(1, n) * 0.82))
        f = font(fs)
        step = (h - 40) / max(1, n)
        for i, ch in enumerate(text):
            glow_text(img, (w // 2, int(20 + step * (i + 0.5))), ch, f, color, anchor="mm", glow=6)
    else:
        fs = font_size or int(min(h * 0.62, (w - 36) / max(1, len(text)) * 1.55))
        glow_text(img, (w // 2, h // 2), text, font(fs), color, anchor="mm", glow=7)
    # small bulb dots column
    for y in range(18, h - 14, 22):
        dr.ellipse([w - 18, y, w - 12, y + 6], fill=mix(color, (255, 255, 255), 0.5))
    path = os.path.join(work, name + ".jpg")
    save(img, path, 88)
    return path


def billboard_image(work, name, title, sub, c1, c2, w=512, h=256, seed=1):
    rng = random.Random(seed)
    img = Image.new("RGB", (w, h), (10, 10, 20))
    dr = ImageDraw.Draw(img)
    for i in range(0, w, 8):
        col = mix(c1, c2, i / w)
        dr.rectangle([i, 0, i + 8, h], fill=scale_col(col, 0.22))
    # big art block: simple shape motif
    for _ in range(5):
        cx, cy, rr = rng.randint(40, w - 120), rng.randint(20, h - 60), rng.randint(20, 60)
        dr.ellipse([cx, cy, cx + rr, cy + rr], outline=scale_col(c2, 0.9), width=4)
    glow_text(img, (w // 2, int(h * 0.42)), title, font(int(h * 0.36)), c1, anchor="mm", glow=10)
    glow_text(img, (w // 2, int(h * 0.8)), sub, font(int(h * 0.14)), c2, anchor="mm", glow=4)
    dr.rectangle([2, 2, w - 3, h - 3], outline=scale_col(c1, 0.8), width=4)
    path = os.path.join(work, name + ".jpg")
    save(img, path, 88)
    return path


def vending_image(work, name, brand, accent, w=128, h=256, seed=5):
    rng = random.Random(seed)
    img = Image.new("RGB", (w, h), (12, 15, 24))
    dr = ImageDraw.Draw(img)
    dr.rectangle([4, 4, w - 5, 30], fill=scale_col(accent, 0.35))
    glow_text(img, (w // 2, 17), brand, font(15), accent, anchor="mm", glow=3)
    cols, rows = 4, 6
    for r in range(rows):
        for c in range(cols):
            x0, y0 = 8 + c * 28, 38 + r * 26
            col = [(255, 90, 90), (90, 220, 255), (255, 205, 90), (150, 255, 150), (255, 120, 220)][rng.randint(0, 4)]
            dr.rectangle([x0, y0, x0 + 20, y0 + 18], fill=scale_col(col, 0.85))
            dr.rectangle([x0 + 3, y0 + 3, x0 + 17, y0 + 8], fill=mix(col, (255, 255, 255), 0.5))
    dr.rectangle([10, 200, w - 11, 228], fill=(20, 24, 34), outline=accent)
    dr.rectangle([16, 234, w - 17, 248], fill=scale_col(accent, 0.6))
    path = os.path.join(work, name + ".jpg")
    save(img, path, 88)
    return path


def tram_windows(work, name, w=512, h=96):
    img = Image.new("RGB", (w, h), (10, 12, 18))
    dr = ImageDraw.Draw(img)
    n = 7
    for i in range(n):
        x0, x1 = int(i * w / n + 8), int((i + 1) * w / n - 10)
        col = (255, 214, 150) if i % 3 else (190, 235, 255)
        dr.rectangle([x0, 14, x1, h - 18], fill=scale_col(col, 0.85))
        dr.line([((x0 + x1) // 2, 14), ((x0 + x1) // 2, h - 18)], fill=(16, 18, 24), width=3)
        dr.rectangle([x0 + 4, h - 34, x1 - 4, h - 26], fill=(20, 22, 30))
    dr.rectangle([0, h - 10, w, h], fill=(240, 180, 90))
    path = os.path.join(work, name + ".jpg")
    save(img, path, 88)
    return path


FACADES = [
    ("arcade-hall", dict(w=512, h=448, style="panel", wall=(30, 36, 52), shop="ARCADE", accent=(60, 230, 255), floors=2, cols=4, ground_frac=0.42, shop_warm=False, shop_panels=3, lit=0.8, seed=101)),
    ("pachinko", dict(w=512, h=512, style="brick", wall=(70, 38, 44), shop="PACHINKO", accent=(255, 190, 60), accent2=(255, 70, 60), floors=3, cols=3, ground_frac=0.34, lit=0.75, seed=102)),
    ("karaoke-tower", dict(w=384, h=640, style="panel", wall=(40, 30, 58), shop="KARAOKE", accent=(255, 90, 230), floors=6, cols=3, ground_frac=0.2, lit=0.6, seed=103)),
    ("capsule-hotel", dict(w=512, h=448, style="capsule", wall=(44, 50, 64), shop="CAPSULE", accent=(80, 240, 210), floors=5, cols=7, ground_frac=0.22, lit=0.7, shop_warm=False, seed=104)),
    ("cyber-cafe", dict(w=512, h=384, style="panel", wall=(26, 40, 48), shop="NET CAFE", accent=(60, 255, 220), floors=2, cols=5, ground_frac=0.44, shop_warm=False, shop_panels=3, lit=0.85, seed=105)),
    ("noodle-bar", dict(w=512, h=256, style="brick", wall=(74, 46, 34), shop="NOODLE", accent=(255, 140, 60), floors=1, cols=3, ground_frac=0.62, lit=0.9, shop_panels=3, seed=106)),
    ("post-office", dict(w=448, h=320, style="brick", wall=(74, 62, 48), shop="POST OFFICE", accent=(255, 205, 110), floors=2, cols=3, ground_frac=0.42, lit=0.55, seed=107)),
    ("storefront-a", dict(w=384, h=384, style="brick", wall=(84, 52, 42), shop="PAWN", accent=(255, 80, 170), floors=2, cols=2, ground_frac=0.4, lit=0.6, seed=108)),
    ("storefront-b", dict(w=384, h=384, style="panel", wall=(34, 42, 58), shop="TATTOO", accent=(130, 110, 255), floors=2, cols=3, ground_frac=0.4, lit=0.65, seed=109)),
    ("storefront-c", dict(w=384, h=384, style="brick", wall=(58, 64, 72), shop="BOOKS", accent=(120, 255, 170), floors=3, cols=3, ground_frac=0.34, lit=0.55, warm=0.8, seed=110)),
    ("apartment-a", dict(w=448, h=640, style="brick", wall=(78, 48, 44), shop="HOTEL", accent=(255, 110, 120), floors=6, cols=4, ground_frac=0.22, lit=0.55, seed=111)),
    ("apartment-b", dict(w=448, h=640, style="concrete", wall=(66, 72, 86), shop="24H", accent=(90, 210, 255), floors=6, cols=4, ground_frac=0.2, lit=0.5, seed=112)),
    ("stair-house", dict(w=256, h=256, style="panel", wall=(30, 36, 48), shop="UP", accent=(255, 190, 80), floors=0, cols=1, ground_frac=1.0, lit=0, seed=113)),
]

SIGNS = [
    ("sign-noodle", "NOODLE", (255, 150, 70), 256, 512, True),
    ("sign-arcade", "ARCADE", (60, 230, 255), 256, 512, True),
    ("sign-pachinko", "PACHINKO", (255, 190, 60), 512, 256, False),
    ("sign-karaoke", "KARAOKE", (255, 90, 230), 256, 512, True),
    ("sign-hotel", "HOTEL", (90, 220, 255), 256, 512, True),
    ("sign-cafe", "CAFE", (60, 255, 210), 512, 256, False),
    ("sign-24h", "24H", (255, 80, 110), 512, 256, False),
    ("sign-open", "OPEN", (255, 80, 170), 512, 256, False),
    ("sign-bar", "BAR", (255, 120, 60), 512, 256, False),
    ("sign-market", "MARKET", (255, 200, 90), 512, 256, False),
    ("sign-ramen", "RAMEN", (255, 130, 70), 512, 256, False),
    ("sign-tea", "TEA", (150, 255, 160), 512, 256, False),
    ("sign-skewer", "SKEWERS", (255, 160, 80), 512, 256, False),
]

BILLBOARDS = [
    ("billboard-cola", "DREAM COLA", "TASTE THE STATIC", (255, 80, 170), (90, 220, 255), 201),
    ("billboard-noodle", "NOODLE 24H", "OPEN ALL NIGHT", (255, 180, 70), (255, 90, 90), 202),
    ("billboard-cat", "LUCKY CAT", "PAWN & REPAIR", (120, 255, 180), (255, 200, 80), 203),
    ("billboard-taxi", "RAIN TAXI", "AUTOMATED · ALWAYS", (240, 220, 80), (90, 200, 255), 204),
    ("billboard-karaoke", "KARAOKE", "SING TO NOBODY", (255, 90, 230), (130, 110, 255), 205),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", default=DEFAULT_WORK)
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    work = args.work
    os.makedirs(work, exist_ok=True)
    os.makedirs(NEON, exist_ok=True)
    only = args.only

    if not only or only == "tile":
        b, bn = brick()
        save(b, os.path.join(NEON, "brick-base.png")); save(bn, os.path.join(NEON, "brick-normal.png"))
        c, cn = concrete()
        save(c, os.path.join(NEON, "concrete-base.png")); save(cn, os.path.join(NEON, "concrete-normal.png"))
        m, mn = metal()
        save(m, os.path.join(NEON, "metal-base.png")); save(mn, os.path.join(NEON, "metal-normal.png"))
        p, pn, pa = plaza()
        save(p, os.path.join(NEON, "plaza-diff.png")); save(pn, os.path.join(NEON, "plaza-nor.png")); save(pa, os.path.join(NEON, "plaza-arm.png"))
        d, dn, da = deck()
        save(d, os.path.join(NEON, "deck-diff.png")); save(dn, os.path.join(NEON, "deck-nor.png")); save(da, os.path.join(NEON, "deck-arm.png"))
        print("tileables written to", NEON)

    if not only or only == "facade":
        # 1.5x the base layout so the embedded facades stay crisp when seen
        # from across a 25 m lane.
        for name, opts in FACADES:
            scaled = dict(opts)
            scaled["w"] = int(round(opts.get("w", 512) * 1.5))
            scaled["h"] = int(round(opts.get("h", 512) * 1.5))
            facade_pair(work, name, scaled)
        window_grid(work, "skyline-a", seed=301, wall=(34, 40, 58), lit=0.5)
        window_grid(work, "skyline-b", seed=302, wall=(46, 38, 50), lit=0.55, cols=4, warm=0.7)
        window_grid(work, "skyline-c", seed=303, wall=(30, 46, 52), lit=0.45, cols=6, warm=0.35)
        for name, title, sub, c1, c2, seed in BILLBOARDS:
            billboard_image(work, name, title, sub, c1, c2, seed=seed)
        vending_image(work, "vending-a", "DRINK", (80, 220, 255), seed=5)
        vending_image(work, "vending-b", "NOODLE", (255, 140, 70), seed=6)
        tram_windows(work, "tram-windows")
        print("facades/billboards/vending/tram written to", work)

    if not only or only == "sign":
        for name, text, color, w, h, vertical in SIGNS:
            sign_image(work, name, text, color, w, h, vertical)
        print("signs written to", work)


if __name__ == "__main__":
    main()
