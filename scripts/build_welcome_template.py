#!/usr/bin/env python3
"""
Builds welcome_template.bin from welcome.gif for runtime name personalization
(see welcome_gif.js). Pure preprocessing — not needed on the server.

Usage: python3 scripts/build_welcome_template.py
Requires: pip install pillow
"""
import gzip
import io
import math
import struct
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SRC_GIF = ROOT / "welcome.gif"
OUT_BIN = ROOT / "welcome_template.bin"
FONT_PATH = "/system/fonts/BarlowSemiCondensed-ExtraBold.ttf"

OUT_W, OUT_H = 640, 360            # 960x540 scaled 2/3
KEEP_FRAMES = 30                   # 60 frames @50ms -> 30 frames @100ms (same 3s loop)
DELAY_MS = 100

# Inner fill area of the blank box in 640x360 space (border stroke stays visible).
BOX_X, BOX_Y, BOX_W, BOX_H, BOX_R = 143, 260, 354, 54, 8
FILL_RGB = (5, 21, 52)             # exact interior color of the original box
GLOW_RGB = (79, 214, 255)          # cyan glow matching the banner

TIERS = [30, 25, 20, 16, 13]       # font sizes (px at 640x360)
GLYPH_CHARS = "".join(chr(c) for c in range(32, 127)) + "…"
TRACKING = 2                       # extra px between letters (scaled per tier)


def load_frames():
    im = Image.open(SRC_GIF)
    n = im.n_frames
    step = max(1, n // KEEP_FRAMES)
    frames = []
    for i in range(0, n, step):
        im.seek(i)
        frames.append(im.convert("RGB").resize((OUT_W, OUT_H), Image.LANCZOS))
        if len(frames) >= KEEP_FRAMES:
            break
    return frames


def build_palette(frames):
    # Sample pixels from every frame into one RGB montage for quantization.
    sample = []
    for fr in frames:
        small = fr.resize((160, 90), Image.BILINEAR)
        sample.append(small)
    cols, rows = 6, math.ceil(len(sample) / 6)
    montage = Image.new("RGB", (160 * cols, 90 * rows), FILL_RGB)
    for i, s in enumerate(sample):
        montage.paste(s, ((i % cols) * 160, (i // cols) * 90))
    q = montage.quantize(colors=236, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    raw = q.getpalette()[: 236 * 3]
    palette = [tuple(raw[i:i + 3]) for i in range(0, len(raw), 3)]
    # Fixed colors used by the name overlay (exact, so glyph stamps map cleanly).
    fixed = [FILL_RGB, (255, 255, 255), GLOW_RGB,
             (200, 240, 255), (140, 225, 255), (90, 200, 240),
             (40, 120, 170), (20, 70, 110), (10, 40, 75)]
    for c in fixed:
        if c not in palette:
            palette.append(c)
    # De-dup while keeping order; clamp to 255 so index 255 can be the "transparent" glyph marker.
    seen = set()
    out = []
    for c in palette:
        if c in seen:
            continue
        seen.add(c)
        out.append(c)
    out = out[:255]
    if FILL_RGB not in out:
        out[-1] = FILL_RGB
    return out


def nearest_index(palette, rgb):
    best, bd = 0, 1 << 60
    r, g, b = rgb
    for i, (pr, pg, pb) in enumerate(palette):
        d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2
        if d < bd:
            bd, best = d, i
    return best


def map_frames(frames, palette):
    flat = []
    for c in palette:
        flat.extend(c)
    flat += [0] * (768 - len(flat))
    pal_img = Image.new("P", (1, 1))
    pal_img.putpalette(flat)
    out = []
    for fr in frames:
        idx = fr.quantize(palette=pal_img, dither=Image.Dither.NONE)
        out.append(idx.tobytes())
    return out


def render_glyph_baseline(ch, font_ss, font_1x, size, palette, ss=3):
    """Draw at supersampled font size with baseline anchor 'ls'; return baseline-relative stamp metrics."""
    ascent, descent = font_ss.getmetrics()
    pad = max(6, size // 2)
    W = int(size * 1.8) + pad * 2
    H = int((ascent + descent) / ss) + pad * 2
    SW, SH = W * ss, H * ss
    base_x, base_y = pad * ss, pad * ss + ascent
    mask = Image.new("L", (SW, SH), 0)
    d = ImageDraw.Draw(mask)
    d.text((base_x, base_y), ch, font=font_ss, fill=255, anchor="ls")
    mb = mask.getbbox()
    if mb is None:
        return None
    adv = font_1x.getlength(ch)
    glow = mask.filter(ImageFilter.GaussianBlur(radius=max(2, size * 0.08) * ss / 2))
    glow_alpha = glow.point(lambda v: int(v * 0.5))
    active = Image.new("L", (SW, SH), 0)
    active = Image.composite(Image.new("L", (SW, SH), 255), active, glow.point(lambda v: 255 if v > 16 else 0))
    active = Image.composite(Image.new("L", (SW, SH), 255), active, mask)
    ab = active.getbbox()
    base = Image.new("RGB", (SW, SH), FILL_RGB)
    base = Image.composite(Image.new("RGB", (SW, SH), GLOW_RGB), base, glow_alpha)
    base = Image.composite(Image.new("RGB", (SW, SH), (255, 255, 255)), base, mask)
    x0, y0, x1, y1 = ab
    tw, th = max(1, round((x1 - x0) / ss)), max(1, round((y1 - y0) / ss))
    rgb_small = base.crop((x0, y0, x1, y1)).resize((tw, th), Image.LANCZOS)
    alpha_small = active.crop((x0, y0, x1, y1)).resize((tw, th), Image.LANCZOS)
    px = rgb_small.load()
    ap = alpha_small.load()
    pixels = bytearray()
    for yy in range(th):
        for xx in range(tw):
            pixels.append(255 if ap[xx, yy] < 24 else nearest_index(palette, px[xx, yy]))
    return {
        "code": ord(ch),
        "advance": int(round(adv)),
        "ox": int(round((x0 - base_x) / ss)),
        "oy": int(round((y0 - base_y) / ss)),
        "w": tw,
        "h": th,
        "pixels": bytes(pixels),
    }


def build_tiers(palette):
    tiers = []
    for size in TIERS:
        font_ss = ImageFont.truetype(FONT_PATH, size * 3)
        font_1x = ImageFont.truetype(FONT_PATH, size)
        glyphs = []
        ref = render_glyph_baseline("H", font_ss, font_1x, size, palette)
        cap_h = 0
        if ref:
            cap_h = -ref["oy"]  # top of H above baseline
        for ch in GLYPH_CHARS:
            g = render_glyph_baseline(ch, font_ss, font_1x, size, palette)
            if g is None:
                g = {"code": ord(ch), "advance": int(round(font_1x.getlength(ch))), "ox": 0, "oy": 0, "w": 0, "h": 0, "pixels": b""}
            glyphs.append(g)
        tiers.append({"size": size, "capH": cap_h, "glyphs": glyphs})
    return tiers


def main():
    print("Loading frames...")
    frames = load_frames()
    print("Frames:", len(frames), f"{OUT_W}x{OUT_H}")
    palette = build_palette(frames)
    fill_index = palette.index(FILL_RGB)
    print("Palette colors:", len(palette), "fill index:", fill_index)
    mapped = map_frames(frames, palette)
    print("Building glyph atlas...")
    tiers = build_tiers(palette)

    # ---- serialize ----
    head = io.BytesIO()
    head.write(b"MBWG1")
    head.write(struct.pack("<HHHH", OUT_W, OUT_H, len(mapped), DELAY_MS))
    head.write(struct.pack("<H", len(palette)))
    for c in palette:
        head.write(bytes(c))
    head.write(struct.pack("<B", fill_index))
    head.write(struct.pack("<HHHHB", BOX_X, BOX_Y, BOX_W, BOX_H, BOX_R))
    head.write(struct.pack("<B", len(tiers)))
    for t in tiers:
        head.write(struct.pack("<BBH", t["size"], t["capH"], len(t["glyphs"])))
        for g in t["glyphs"]:
            head.write(struct.pack("<HBbbBB", g["code"], g["advance"], g["ox"], g["oy"], g["w"], g["h"]))
            head.write(g["pixels"])

    frames_raw = b"".join(mapped)
    frames_gz = gzip.compress(frames_raw, compresslevel=9)
    head.write(struct.pack("<I", len(frames_gz)))
    head.write(frames_gz)
    data = head.getvalue()
    OUT_BIN.write_bytes(data)
    print(f"Wrote {OUT_BIN.name}: {len(data)/1024:.0f} KB (header+glyphs {(len(data)-len(frames_gz))/1024:.0f} KB, frames gz {len(frames_gz)/1024:.0f} KB, raw frames {len(frames_raw)/1024:.0f} KB)")


if __name__ == "__main__":
    main()
