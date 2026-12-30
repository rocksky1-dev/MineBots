#!/usr/bin/env python3
"""
MineBots custom emoji generator (Python + Pillow).

Generates 25 attractive, glow-styled 128x128 PNG/GIF emojis into ../emojis/:
ticket, announce, gift, party, star, warn, question, trophy, rocket, cart,
coupon, music, image, video, clip, clock, verified, support, shop, bot_ai,
owner, admin, member, stats, link.

Run:  python3 scripts/make_emojis.py
"""

import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(HERE, "..", "emojis"))
os.makedirs(OUT_DIR, exist_ok=True)

W = 256          # drawing canvas (2x supersample)
OUT = 128        # final emoji size
SS = 2
TAU = math.pi * 2

FONT_CANDIDATES = [
    "/system/fonts/BarlowSemiCondensed-Bold.ttf",
    "/system/fonts/Roboto-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]


def font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    try:
        return ImageFont.load_default(size)
    except Exception:
        return ImageFont.load_default()


def vgrad(w, h, c1, c2):
    g = Image.new("RGBA", (1, h))
    for y in range(h):
        t = y / max(1, h - 1)
        g.putpixel((0, y), (
            int(c1[0] * (1 - t) + c2[0] * t),
            int(c1[1] * (1 - t) + c2[1] * t),
            int(c1[2] * (1 - t) + c2[2] * t),
            255,
        ))
    return g.resize((w, h))


def grad_poly(size, pts, c1, c2, mask_fn=None):
    """Polygon filled with vertical gradient."""
    mask = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(mask)
    md.polygon(pts, fill=255)
    if mask_fn:
        mask_fn(md)
    grad = vgrad(size, size, c1, c2)
    grad.putalpha(mask)
    return grad


def grad_rrect(size, box, radius, c1, c2):
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(box, radius=radius, fill=255)
    grad = vgrad(size, size, c1, c2)
    grad.putalpha(mask)
    return grad


def grad_ellipse(size, box, c1, c2):
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse(box, fill=255)
    grad = vgrad(size, size, c1, c2)
    grad.putalpha(mask)
    return grad


def text_mask(size, text, size_px, xy, anchor="mm", stroke=0):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.text(xy, text, font=font(size_px), fill=255, anchor=anchor, stroke_width=stroke, stroke_fill=255)
    return m


def glow_of(img, radius=10, boost=1.5):
    blur = img.filter(ImageFilter.GaussianBlur(radius))
    r, g, b, a = blur.split()
    a = a.point(lambda v: min(255, int(v * boost)))
    blur.putalpha(a)
    return blur


def canvas():
    return Image.new("RGBA", (W, W), (0, 0, 0, 0))


def add(base, layer, glow=0, glow_boost=1.5):
    if glow:
        base.alpha_composite(glow_of(layer, glow, glow_boost))
    base.alpha_composite(layer)
    return base


def pulse(t, amt=0.06, phase=0.0):
    return 1.0 + amt * math.sin(TAU * (t + phase))


def scaled(img, s):
    if abs(s - 1.0) < 0.001:
        return img
    w = max(1, int(W * s))
    r = img.resize((w, w), Image.LANCZOS)
    out = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    out.alpha_composite(r, ((W - w) // 2, (W - w) // 2))
    return out


def sparkle(base, cx, cy, r, color=(255, 255, 255, 255), alpha=255, rot=0.0):
    """4-point sparkle star."""
    layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    pts = []
    for i in range(8):
        ang = rot + i * math.pi / 4
        rad = r if i % 2 == 0 else r * 0.32
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    d.polygon(pts, fill=(color[0], color[1], color[2], int(alpha)))
    base.alpha_composite(glow_of(layer, 5, 1.4))
    base.alpha_composite(layer)


def star_pts(cx, cy, outer, inner, n=5, rot=-math.pi / 2):
    pts = []
    for i in range(n * 2):
        ang = rot + i * math.pi / n
        rad = outer if i % 2 == 0 else inner
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    return pts


def check_mark(base, cx, cy, size, width=22, color=(255, 255, 255, 255)):
    layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    pts = [
        (cx - size * 0.48, cy + size * 0.02),
        (cx - size * 0.12, cy + size * 0.38),
        (cx + size * 0.54, cy - size * 0.36),
    ]
    d.line(pts, fill=color, width=width, joint="curve")
    for x, y in (pts[0], pts[1], pts[2]):
        d.ellipse((x - width / 2, y - width / 2, x + width / 2, y + width / 2), fill=color)
    add(base, layer, glow=6, glow_boost=1.2)


# ----------------------------------------------------------------------------
# Individual icon renderers. Each takes t in [0,1) (animation phase).
# ----------------------------------------------------------------------------

def icon_ticket(t):
    b = canvas()
    s = pulse(t, 0.04)
    layer = canvas()
    # ticket body
    body = grad_rrect(W, (34, 76, 222, 180), 24, (124, 58, 237), (59, 130, 246))
    layer.alpha_composite(body)
    d = ImageDraw.Draw(layer)
    # notches on sides
    d.ellipse((22, 112, 50, 140), fill=(0, 0, 0, 0))
    d.ellipse((206, 112, 234, 140), fill=(0, 0, 0, 0))
    # perforation line
    for y in range(92, 168, 14):
        d.rounded_rectangle((164, y, 168, y + 7), radius=2, fill=(255, 255, 255, 190))
    # left star
    d.polygon(star_pts(96, 128, 30, 13), fill=(253, 224, 71, 255))
    d.polygon(star_pts(96, 126, 20, 9), fill=(254, 249, 195, 255))
    # right stub bars
    d.rounded_rectangle((180, 104, 206, 113), radius=4, fill=(255, 255, 255, 235))
    d.rounded_rectangle((180, 124, 212, 133), radius=4, fill=(255, 255, 255, 210))
    d.rounded_rectangle((180, 144, 198, 153), radius=4, fill=(255, 255, 255, 180))
    # shine diagonal
    hi = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hi)
    hd.polygon([(60, 76), (98, 76), (58, 180), (34, 180)], fill=(255, 255, 255, 40))
    layer.alpha_composite(hi)
    b = add(b, layer, glow=12, glow_boost=1.35)
    # sparkles orbiting
    tw = 0.55 + 0.45 * math.sin(TAU * t)
    sparkle(b, 205, 70, 15 + 4 * math.sin(TAU * (t + 0.25)), (253, 224, 71), 230 * tw, rot=t * math.pi)
    sparkle(b, 46, 62, 10, (255, 255, 255), 200, rot=-t * math.pi)
    return scaled(b, s)


def icon_announce(t):
    b = canvas()
    layer = canvas()
    # handle
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((84, 170, 112, 224), radius=10, fill=(180, 83, 9, 255))
    layer.alpha_composite(grad_poly(W, [(58, 118), (150, 74), (150, 172), (58, 146)], (251, 146, 60), (239, 68, 68)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((146, 66, 176, 180), radius=13, fill=(253, 224, 71, 255))
    d.rounded_rectangle((152, 78, 160, 168), radius=4, fill=(255, 255, 255, 150))
    # mouth dark
    layer.alpha_composite(grad_ellipse(W, (148, 64, 184, 182), (120, 53, 15), (180, 83, 9)))
    d = ImageDraw.Draw(layer)
    d.ellipse((156, 76, 174, 170), fill=(30, 20, 10, 255))
    b = add(b, layer, glow=10, glow_boost=1.3)
    # sound waves
    waves = canvas()
    wd = ImageDraw.Draw(waves)
    for i in range(3):
        ph = (t + i / 3) % 1.0
        alpha = int(255 * (1 - ph))
        rad = 20 + ph * 56
        bbox = (184 - 0 + i * 0, 124 - rad, 184 + rad * 1.35, 124 + rad)
        wd.arc((170, 124 - rad, 170 + rad * 2.0, 124 + rad), start=-55, end=55, fill=(56, 189, 248, alpha), width=9)
    b.alpha_composite(glow_of(waves, 5, 1.2))
    b.alpha_composite(waves)
    return scaled(b, pulse(t, 0.035))


def icon_gift(t):
    b = canvas()
    layer = canvas()
    layer.alpha_composite(grad_rrect(W, (56, 120, 200, 210), 16, (244, 63, 94), (190, 24, 93)))
    layer.alpha_composite(grad_rrect(W, (46, 92, 210, 136), 14, (251, 113, 133), (225, 29, 72)))
    d = ImageDraw.Draw(layer)
    # ribbon
    d.rectangle((112, 92, 144, 210), fill=(253, 224, 71, 255))
    d.rectangle((46, 108, 210, 122), fill=(253, 224, 71, 255))
    d.rectangle((118, 92, 126, 210), fill=(255, 255, 255, 90))
    # bow loops
    layer.alpha_composite(grad_ellipse(W, (66, 46, 130, 102), (253, 224, 71), (245, 158, 11)))
    layer.alpha_composite(grad_ellipse(W, (126, 46, 190, 102), (253, 224, 71), (245, 158, 11)))
    d = ImageDraw.Draw(layer)
    d.ellipse((106, 66, 150, 104), fill=(217, 119, 6, 255))
    d.ellipse((112, 72, 144, 98), fill=(254, 240, 138, 255))
    # highlights
    d.rounded_rectangle((66, 132, 78, 196), radius=5, fill=(255, 255, 255, 70))
    b = add(b, layer, glow=12, glow_boost=1.3)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 206, 70, 14 + 5 * tw, (253, 224, 71), 240, rot=t * math.pi)
    sparkle(b, 42, 190, 11, (255, 255, 255), 210, rot=-t * math.pi)
    sparkle(b, 214, 188, 9, (125, 211, 252), 200 * tw, rot=t * 2 * math.pi)
    return scaled(b, pulse(t, 0.04))


def icon_party(t):
    b = canvas()
    layer = canvas()
    # cone
    layer.alpha_composite(grad_poly(W, [(70, 200), (146, 62), (190, 182)], (253, 224, 71), (251, 146, 60)))
    d = ImageDraw.Draw(layer)
    # stripes
    d.polygon([(96, 160), (150, 84), (166, 120)], fill=(56, 189, 248, 235))
    d.polygon([(118, 196), (166, 120), (180, 158)], fill=(244, 63, 94, 230))
    # opening rim
    layer.alpha_composite(grad_ellipse(W, (124, 42, 182, 86), (255, 255, 255), (226, 232, 240)))
    d = ImageDraw.Draw(layer)
    d.ellipse((134, 50, 174, 78), fill=(30, 27, 60, 255))
    b = add(b, layer, glow=10, glow_boost=1.3)
    # confetti
    colors = [(244, 63, 94), (56, 189, 248), (253, 224, 71), (168, 85, 247), (52, 211, 153), (251, 146, 60)]
    conf = canvas()
    cd = ImageDraw.Draw(conf)
    for i in range(16):
        ang = -math.pi * 0.75 + (i / 15.0) * math.pi * 1.5
        ph = (t + i * 0.17) % 1.0
        dist = 46 + ph * 92
        cx = 150 + math.cos(ang) * dist * 0.95
        cy = 62 + math.sin(ang) * dist * 0.9
        if cy > 210 or cx > 238 or cx < 20:
            continue
        size = 6 + (i % 3) * 2
        col = colors[i % len(colors)] + (int(255 * (1 - ph * 0.65)),)
        if i % 3 == 0:
            cd.ellipse((cx - size, cy - size, cx + size, cy + size), fill=col)
        else:
            cd.rounded_rectangle((cx - size, cy - size, cx + size, cy + size), radius=3, fill=col)
    b.alpha_composite(glow_of(conf, 3, 1.2))
    b.alpha_composite(conf)
    return scaled(b, pulse(t, 0.04))


def icon_star(t):
    b = canvas()
    layer = canvas()
    d = ImageDraw.Draw(layer)
    pts = star_pts(128, 134, 86 + 5 * math.sin(TAU * t), 38 + 2 * math.sin(TAU * t))
    mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(mask).polygon(pts, fill=255)
    grad = vgrad(W, W, (254, 240, 138), (245, 158, 11))
    grad.putalpha(mask)
    layer.alpha_composite(grad)
    d = ImageDraw.Draw(layer)
    d.polygon(star_pts(128, 134, 56, 25), fill=(255, 251, 235, 110))
    d.polygon(star_pts(116, 116, 26, 12), fill=(255, 255, 255, 170))
    b = add(b, layer, glow=14, glow_boost=1.5)
    sparkle(b, 204, 62, 13 + 4 * math.sin(TAU * (t + 0.25)), (255, 255, 255), 230, rot=t * math.pi)
    return scaled(b, pulse(t, 0.05))


def icon_warn(t):
    b = canvas()
    layer = canvas()
    pts = [(128, 36), (228, 212), (28, 212)]
    layer.alpha_composite(grad_poly(W, pts, (253, 224, 71), (245, 158, 11)))
    d = ImageDraw.Draw(layer)
    d.line([(128, 52), (210, 200)], fill=(255, 255, 255, 90), width=10)
    # inner rounded triangle shadow
    layer.alpha_composite(grad_poly(W, [(128, 74), (190, 184), (66, 184)], (251, 191, 36), (234, 88, 12)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((116, 106, 142, 158), radius=12, fill=(30, 27, 60, 255))
    d.ellipse((116, 166, 142, 192), fill=(30, 27, 60, 255))
    b = add(b, layer, glow=12, glow_boost=1.4)
    return scaled(b, pulse(t, 0.045))


def icon_question(t):
    b = canvas()
    layer = canvas()
    m = text_mask(W, "?", 190, (128, 120), stroke=4)
    grad = vgrad(W, W, (196, 181, 253), (99, 102, 241))
    grad.putalpha(m)
    layer.alpha_composite(grad)
    d = ImageDraw.Draw(layer)
    d.ellipse((104, 198, 152, 230), fill=(129, 140, 248, 255))
    d.ellipse((116, 204, 134, 220), fill=(255, 255, 255, 180))
    b = add(b, layer, glow=14, glow_boost=1.5)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 204, 64, 15 + 4 * tw, (253, 224, 71), 240, rot=t * math.pi)
    sparkle(b, 48, 80, 10, (255, 255, 255), 200, rot=-t * math.pi)
    return scaled(b, pulse(t, 0.05))


def icon_trophy(t):
    b = canvas()
    layer = canvas()
    # handles
    d = ImageDraw.Draw(layer)
    d.arc((36, 72, 104, 152), start=80, end=280, fill=(245, 158, 11, 255), width=14)
    d.arc((152, 72, 220, 152), start=260, end=100, fill=(245, 158, 11, 255), width=14)
    # cup
    layer.alpha_composite(grad_poly(W, [(70, 52), (186, 52), (172, 140), (128, 176), (84, 140)], (254, 240, 138), (245, 158, 11)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((114, 170, 142, 206), radius=6, fill=(217, 119, 6, 255))
    layer.alpha_composite(grad_rrect(W, (78, 200, 178, 228), 10, (253, 224, 71), (217, 119, 6)))
    d = ImageDraw.Draw(layer)
    d.ellipse((98, 64, 112, 132), fill=(255, 255, 255, 90))
    d.polygon(star_pts(128, 102, 20, 8), fill=(255, 255, 255, 220))
    b = add(b, layer, glow=12, glow_boost=1.4)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 202, 58, 13 + 4 * tw, (255, 255, 255), 240, rot=t * math.pi)
    sparkle(b, 52, 170, 10, (253, 224, 71), 220, rot=-t * math.pi)
    return scaled(b, pulse(t, 0.04))


def icon_rocket(t):
    b = canvas()
    bob = 4 * math.sin(TAU * t)
    layer = canvas()
    d = ImageDraw.Draw(layer)
    # fins
    layer.alpha_composite(grad_poly(W, [(86, 142), (46, 190), (94, 186)], (56, 189, 248), (37, 99, 235)))
    layer.alpha_composite(grad_poly(W, [(170, 142), (210, 190), (162, 186)], (56, 189, 248), (37, 99, 235)))
    # body
    layer.alpha_composite(grad_poly(W, [(128, 28), (176, 92), (176, 158), (166, 188), (90, 188), (80, 158), (80, 92)], (255, 255, 255), (203, 213, 225)))
    d = ImageDraw.Draw(layer)
    # nose cone
    layer.alpha_composite(grad_poly(W, [(128, 28), (156, 76), (100, 76)], (251, 113, 133), (225, 29, 72)))
    d = ImageDraw.Draw(layer)
    # window
    layer.alpha_composite(grad_ellipse(W, (106, 92, 150, 136), (125, 211, 252), (2, 132, 199)))
    d = ImageDraw.Draw(layer)
    d.ellipse((112, 98, 130, 116), fill=(255, 255, 255, 170))
    d.rounded_rectangle((82, 150, 174, 162), radius=5, fill=(239, 68, 68, 255))
    b = add(b, layer, glow=10, glow_boost=1.25)
    # flame
    flame_len = 44 + 14 * math.sin(TAU * (t * 2))
    fl = canvas()
    fd = ImageDraw.Draw(fl)
    fd.polygon([(100, 188), (156, 188), (128, 188 + flame_len)], fill=(251, 146, 60, 235))
    fd.polygon([(110, 188), (146, 188), (128, 188 + flame_len * 0.72)], fill=(253, 224, 71, 245))
    fd.polygon([(120, 188), (136, 188), (128, 188 + flame_len * 0.42)], fill=(255, 255, 255, 245))
    b.alpha_composite(glow_of(fl, 8, 1.5))
    b.alpha_composite(fl)
    # reposition rocket slightly
    out = canvas()
    out.alpha_composite(b, (0, int(bob)))
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(out, 54, 74, 12 + 3 * tw, (253, 224, 71), 230, rot=t * math.pi)
    sparkle(out, 204, 128, 9, (255, 255, 255), 200, rot=-t * math.pi)
    return out


def icon_cart(t):
    b = canvas()
    layer = canvas()
    d = ImageDraw.Draw(layer)
    # handle
    d.line([(40, 58), (76, 58), (92, 170)], fill=(56, 189, 248, 255), width=14, joint="curve")
    d.ellipse((34, 46, 58, 70), fill=(125, 211, 252, 255))
    # basket
    layer.alpha_composite(grad_poly(W, [(84, 82), (222, 82), (198, 160), (104, 160)], (56, 189, 248), (37, 99, 235)))
    d = ImageDraw.Draw(layer)
    for x in (118, 148, 178):
        d.line([(x, 94), (x - 6, 148)], fill=(255, 255, 255, 90), width=6)
    d.line([(96, 114), (214, 114)], fill=(255, 255, 255, 100), width=6)
    # wheels
    for cx in (112, 186):
        d.ellipse((cx - 18, 178, cx + 18, 214), fill=(30, 27, 60, 255))
        d.ellipse((cx - 8, 188, cx + 8, 204), fill=(148, 163, 184, 255))
    b = add(b, layer, glow=12, glow_boost=1.35)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 208, 52, 13 + 4 * tw, (253, 224, 71), 240, rot=t * math.pi)
    return scaled(b, pulse(t, 0.04))


def icon_coupon(t):
    b = canvas()
    layer = canvas()
    layer.alpha_composite(grad_rrect(W, (30, 78, 226, 178), 20, (45, 212, 191), (6, 182, 212)))
    d = ImageDraw.Draw(layer)
    # cutout notches
    d.ellipse((18, 114, 46, 142), fill=(0, 0, 0, 0))
    d.ellipse((210, 114, 238, 142), fill=(0, 0, 0, 0))
    # dashed border
    for x in range(50, 210, 16):
        d.line([(x, 90), (x + 8, 90)], fill=(255, 255, 255, 150), width=4)
        d.line([(x, 166), (x + 8, 166)], fill=(255, 255, 255, 150), width=4)
    # dashed divider
    for y in range(92, 166, 14):
        d.rounded_rectangle((164, y, 168, y + 7), radius=2, fill=(255, 255, 255, 190))
    # % text
    m = text_mask(W, "%", 96, (100, 128), stroke=2)
    grad = vgrad(W, W, (255, 255, 255), (224, 242, 254))
    grad.putalpha(m)
    layer.alpha_composite(grad)
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((182, 106, 208, 116), radius=5, fill=(255, 255, 255, 220))
    d.rounded_rectangle((182, 128, 204, 138), radius=5, fill=(255, 255, 255, 190))
    b = add(b, layer, glow=12, glow_boost=1.3)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 208, 60, 12 + 4 * tw, (253, 224, 71), 240, rot=t * math.pi)
    return scaled(b, pulse(t, 0.035))


def icon_music(t):
    b = canvas()
    layer = canvas()
    # note heads
    layer.alpha_composite(grad_ellipse(W, (46, 158, 112, 212), (244, 114, 182), (168, 85, 247)))
    layer.alpha_composite(grad_ellipse(W, (142, 132, 208, 186), (244, 114, 182), (168, 85, 247)))
    d = ImageDraw.Draw(layer)
    # stems + beam
    d.rounded_rectangle((96, 56, 112, 188), radius=6, fill=(216, 180, 254, 255))
    d.rounded_rectangle((192, 30, 208, 162), radius=6, fill=(216, 180, 254, 255))
    d.polygon([(96, 56), (208, 30), (208, 62), (96, 88)], fill=(192, 132, 252, 255))
    d.ellipse((58, 166, 84, 188), fill=(255, 255, 255, 140))
    b = add(b, layer, glow=12, glow_boost=1.35)
    # sound bars
    bars = canvas()
    bd = ImageDraw.Draw(bars)
    for i, x in enumerate((30, 222)):
        h = 18 + 22 * (0.5 + 0.5 * math.sin(TAU * (t + i * 0.35)))
        bd.rounded_rectangle((x - 5, 128 - h, x + 5, 128 + h), radius=5, fill=(125, 211, 252, 190))
    b.alpha_composite(glow_of(bars, 4, 1.2))
    b.alpha_composite(bars)
    return scaled(b, pulse(t, 0.045))


def icon_image(t):
    b = canvas()
    layer = canvas()
    layer.alpha_composite(grad_rrect(W, (34, 52, 222, 204), 22, (125, 211, 252), (37, 99, 235)))
    d = ImageDraw.Draw(layer)
    # inner sky
    layer.alpha_composite(grad_rrect(W, (50, 68, 206, 188), 14, (224, 242, 254), (186, 230, 253)))
    d = ImageDraw.Draw(layer)
    # sun
    layer.alpha_composite(grad_ellipse(W, (154, 82, 194, 122), (253, 224, 71), (251, 146, 60)))
    # mountains
    layer.alpha_composite(grad_poly(W, [(50, 188), (104, 112), (150, 188)], (52, 211, 153), (5, 150, 105)))
    layer.alpha_composite(grad_poly(W, [(104, 188), (158, 128), (206, 188)], (110, 231, 183), (13, 148, 136)))
    d = ImageDraw.Draw(layer)
    d.polygon([(104, 112), (118, 132), (106, 136), (96, 130)], fill=(255, 255, 255, 220))
    # border highlight
    d.rounded_rectangle((34, 52, 222, 204), radius=22, outline=(255, 255, 255, 120), width=6)
    b = add(b, layer, glow=12, glow_boost=1.3)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 204, 56, 12 + 4 * tw, (253, 224, 71), 230, rot=t * math.pi)
    return scaled(b, pulse(t, 0.035))


def icon_video(t):
    b = canvas()
    layer = canvas()
    layer.alpha_composite(grad_rrect(W, (30, 62, 226, 194), 30, (251, 113, 133), (225, 29, 72)))
    d = ImageDraw.Draw(layer)
    # film edges
    for x in range(48, 212, 24):
        d.rounded_rectangle((x, 72, x + 12, 82), radius=3, fill=(255, 255, 255, 120))
        d.rounded_rectangle((x, 174, x + 12, 184), radius=3, fill=(255, 255, 255, 120))
    # play button
    layer.alpha_composite(grad_poly(W, [(104, 94), (176, 128), (104, 162)], (255, 255, 255), (254, 226, 226)))
    b = add(b, layer, glow=14, glow_boost=1.4)
    ring = canvas()
    rd = ImageDraw.Draw(ring)
    rad = 92 + 8 * t
    rd.ellipse((128 - rad, 128 - rad, 128 + rad, 128 + rad), outline=(253, 224, 71, int(180 * (1 - t))), width=6)
    b.alpha_composite(ring)
    return scaled(b, pulse(t, 0.04))


def icon_clip(t):
    b = canvas()
    layer = canvas()
    d = ImageDraw.Draw(layer)
    # outer paperclip loop
    d.rounded_rectangle((72, 44, 176, 206), radius=52, outline=(203, 213, 225, 255), width=22)
    d.rounded_rectangle((98, 86, 184, 190), radius=42, outline=(56, 189, 248, 255), width=22)
    d.rounded_rectangle((86, 62, 158, 190), radius=36, outline=(125, 211, 252, 255), width=16)
    # highlights
    d.rounded_rectangle((78, 58, 90, 110), radius=6, fill=(255, 255, 255, 130))
    layer = layer.rotate(-28, resample=Image.BICUBIC, center=(128, 128))
    b = add(b, layer, glow=12, glow_boost=1.3)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 202, 60, 12 + 4 * tw, (125, 211, 252), 235, rot=t * math.pi)
    return scaled(b, pulse(t, 0.04))


def icon_clock(t):
    b = canvas()
    layer = canvas()
    layer.alpha_composite(grad_ellipse(W, (28, 28, 228, 228), (103, 232, 249), (37, 99, 235)))
    d = ImageDraw.Draw(layer)
    d.ellipse((48, 48, 208, 208), fill=(248, 250, 252, 255))
    # ticks
    for i in range(12):
        ang = i * TAU / 12
        r1, r2 = 70, 78 if i % 3 else 66
        d.line(
            [(128 + math.cos(ang) * r1, 128 + math.sin(ang) * r1), (128 + math.cos(ang) * r2, 128 + math.sin(ang) * r2)],
            fill=(100, 116, 139, 255), width=5 if i % 3 else 7,
        )
    # hands
    a_min = -math.pi / 2 + TAU * t
    a_hr = -math.pi / 2 + TAU * t / 12 + 1.0
    d.line([(128, 128), (128 + math.cos(a_hr) * 40, 128 + math.sin(a_hr) * 40)], fill=(30, 41, 59, 255), width=12)
    d.line([(128, 128), (128 + math.cos(a_min) * 62, 128 + math.sin(a_min) * 62)], fill=(37, 99, 235, 255), width=8)
    d.ellipse((116, 116, 140, 140), fill=(251, 146, 60, 255))
    d.ellipse((121, 121, 129, 129), fill=(255, 255, 255, 200))
    b = add(b, layer, glow=13, glow_boost=1.35)
    return b


def icon_verified(t):
    b = canvas()
    layer = canvas()
    d = ImageDraw.Draw(layer)
    # scalloped badge
    pts = []
    for i in range(24):
        ang = i * TAU / 24
        rad = 92 if i % 2 == 0 else 82
        pts.append((128 + math.cos(ang) * rad, 128 + math.sin(ang) * rad))
    layer.alpha_composite(grad_poly(W, pts, (103, 232, 249), (37, 99, 235)))
    layer.alpha_composite(grad_ellipse(W, (48, 48, 208, 208), (59, 130, 246), (29, 78, 216)))
    d = ImageDraw.Draw(layer)
    d.ellipse((64, 64, 192, 192), fill=(37, 99, 235, 255))
    b = add(b, layer, glow=14, glow_boost=1.4)
    check_mark(b, 128, 128, 92, width=24)
    return scaled(b, pulse(t, 0.045))


def icon_support(t):
    b = canvas()
    layer = canvas()
    d = ImageDraw.Draw(layer)
    # headband
    d.arc((44, 36, 212, 204), start=180, end=360, fill=(167, 139, 250, 255), width=22)
    d.arc((54, 46, 202, 194), start=200, end=340, fill=(255, 255, 255, 110), width=7)
    # ear cups
    layer.alpha_composite(grad_rrect(W, (34, 104, 86, 178), 20, (196, 181, 253), (124, 58, 237)))
    layer.alpha_composite(grad_rrect(W, (170, 104, 222, 178), 20, (196, 181, 253), (124, 58, 237)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((48, 118, 58, 164), radius=5, fill=(255, 255, 255, 110))
    d.rounded_rectangle((184, 118, 194, 164), radius=5, fill=(255, 255, 255, 110))
    # mic boom
    d.arc((96, 150, 194, 236), start=0, end=110, fill=(56, 189, 248, 255), width=12)
    d.ellipse((176, 206, 206, 232), fill=(56, 189, 248, 255))
    b = add(b, layer, glow=12, glow_boost=1.35)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 204, 58, 12 + 4 * tw, (253, 224, 71), 230, rot=t * math.pi)
    return scaled(b, pulse(t, 0.04))


def icon_shop(t):
    b = canvas()
    layer = canvas()
    # building
    layer.alpha_composite(grad_rrect(W, (40, 110, 216, 214), 14, (226, 232, 240), (148, 163, 184)))
    d = ImageDraw.Draw(layer)
    # door + windows
    d.rounded_rectangle((112, 146, 152, 214), radius=8, fill=(37, 99, 235, 255))
    d.ellipse((136, 180, 144, 188), fill=(253, 224, 71, 255))
    d.rounded_rectangle((62, 146, 96, 184), radius=8, fill=(125, 211, 252, 255))
    d.rounded_rectangle((168, 146, 202, 184), radius=8, fill=(125, 211, 252, 255))
    d.line([(79, 148), (79, 182)], fill=(255, 255, 255, 170), width=5)
    d.line([(185, 148), (185, 182)], fill=(255, 255, 255, 170), width=5)
    # awning
    for i, x in enumerate(range(36, 220, 31)):
        col = (244, 63, 94, 255) if i % 2 == 0 else (255, 255, 255, 255)
        layer.alpha_composite(grad_poly(W, [(x, 82), (x + 31, 82), (x + 37, 128), (x - 6, 128)], (251, 113, 133) if i % 2 == 0 else (255, 255, 255), (225, 29, 72) if i % 2 == 0 else (226, 232, 240)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((36, 72, 220, 88), radius=8, fill=(253, 224, 71, 255))
    # sign
    d.rounded_rectangle((92, 32, 164, 66), radius=10, fill=(37, 99, 235, 255))
    d.rounded_rectangle((104, 44, 152, 54), radius=4, fill=(255, 255, 255, 230))
    b = add(b, layer, glow=11, glow_boost=1.3)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 208, 48, 12 + 4 * tw, (253, 224, 71), 235, rot=t * math.pi)
    return scaled(b, pulse(t, 0.035))


def icon_bot_ai(t):
    b = canvas()
    bob = 3 * math.sin(TAU * t)
    layer = canvas()
    d = ImageDraw.Draw(layer)
    # antenna
    d.line([(128, 54), (128, 34)], fill=(196, 181, 253, 255), width=10)
    layer.alpha_composite(grad_ellipse(W, (112, 14, 144, 46), (253, 224, 71), (251, 146, 60)))
    # ears
    layer.alpha_composite(grad_rrect(W, (28, 102, 54, 154), 10, (125, 211, 252), (59, 130, 246)))
    layer.alpha_composite(grad_rrect(W, (202, 102, 228, 154), 10, (125, 211, 252), (59, 130, 246)))
    # head
    layer.alpha_composite(grad_rrect(W, (44, 52, 212, 202), 40, (167, 139, 250), (79, 70, 229)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((60, 68, 196, 186), radius=30, outline=(255, 255, 255, 70), width=6)
    # visor
    d.rounded_rectangle((68, 86, 188, 158), radius=26, fill=(15, 23, 42, 255))
    # eyes (blink + glow)
    blink = 1.0 if not (0.46 <= t <= 0.54) else 0.25
    eye_h = int(20 * blink)
    for cx, col in ((104, (103, 232, 249)), (152, (244, 114, 182))):
        eye = Image.new("RGBA", (W, W), (0, 0, 0, 0))
        ed = ImageDraw.Draw(eye)
        ed.ellipse((cx - 15, 122 - eye_h, cx + 15, 122 + eye_h), fill=col + (255,))
        ed.ellipse((cx - 7, 118 - max(4, eye_h // 2), cx + 3, 128 - max(4, eye_h // 2)), fill=(255, 255, 255, 220))
        layer.alpha_composite(glow_of(eye, 6, 1.4))
        layer.alpha_composite(eye)
    # mouth
    d = ImageDraw.Draw(layer)
    for x in (114, 128, 142):
        d.ellipse((x - 4, 170, x + 4, 178), fill=(224, 231, 255, 210))
    b = add(b, layer, glow=13, glow_boost=1.4)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 204, 44, 11 + 3 * tw, (253, 224, 71), 230, rot=t * math.pi)
    out = canvas()
    out.alpha_composite(b, (0, int(bob)))
    return out


def icon_owner(t):
    b = canvas()
    layer = canvas()
    pts = [(38, 182), (58, 84), (100, 128), (128, 58), (156, 128), (198, 84), (218, 182)]
    layer.alpha_composite(grad_poly(W, pts, (254, 240, 138), (245, 158, 11)))
    d = ImageDraw.Draw(layer)
    # base band
    layer.alpha_composite(grad_rrect(W, (44, 172, 212, 212), 14, (253, 224, 71), (217, 119, 6)))
    d = ImageDraw.Draw(layer)
    # jewels
    for x, col in ((128, (244, 63, 94)), (82, (56, 189, 248)), (174, (168, 85, 247))):
        d.ellipse((x - 12, 180, x + 12, 204), fill=col + (255,))
        d.ellipse((x - 5, 184, x + 2, 191), fill=(255, 255, 255, 200))
    # points
    for x, y in ((58, 84), (128, 58), (198, 84)):
        layer.alpha_composite(grad_ellipse(W, (x - 13, y - 13, x + 13, y + 13), (255, 255, 255), (253, 224, 71)))
    d = ImageDraw.Draw(layer)
    d.polygon([(68, 168), (88, 118), (102, 156)], fill=(255, 255, 255, 80))
    b = add(b, layer, glow=14, glow_boost=1.45)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 208, 56, 15 + 5 * tw, (255, 255, 255), 240, rot=t * math.pi)
    sparkle(b, 46, 72, 11, (253, 224, 71), 220, rot=-t * math.pi)
    return scaled(b, pulse(t, 0.04))


def icon_admin(t):
    b = canvas()
    layer = canvas()
    pts = [(128, 28), (212, 62), (204, 140), (128, 228), (52, 140), (44, 62)]
    layer.alpha_composite(grad_poly(W, pts, (103, 232, 249), (37, 99, 235)))
    d = ImageDraw.Draw(layer)
    inner = [(128, 52), (188, 78), (182, 134), (128, 198), (74, 134), (68, 78)]
    d.polygon(inner, fill=(29, 78, 216, 255))
    # bolt
    d.polygon([(138, 76), (100, 134), (124, 134), (114, 180), (158, 118), (134, 118)], fill=(253, 224, 71, 255))
    d.line([(128, 36), (128, 48)], fill=(255, 255, 255, 160), width=6)
    b = add(b, layer, glow=13, glow_boost=1.4)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 206, 58, 12 + 4 * tw, (255, 255, 255), 235, rot=t * math.pi)
    return scaled(b, pulse(t, 0.045))


def icon_member(t):
    b = canvas()
    layer = canvas()
    # shoulders
    layer.alpha_composite(grad_ellipse(W, (40, 140, 216, 268), (125, 211, 252), (37, 99, 235)))
    # head
    layer.alpha_composite(grad_ellipse(W, (84, 42, 172, 140), (224, 242, 254), (147, 197, 253)))
    d = ImageDraw.Draw(layer)
    # little hair/cap
    d.pieslice((82, 40, 174, 132), 180, 360, fill=(59, 130, 246, 255))
    d.rounded_rectangle((120, 62, 136, 74), radius=4, fill=(255, 255, 255, 180))
    b = add(b, layer, glow=12, glow_boost=1.3)
    # verified badge
    badge = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    bd = ImageDraw.Draw(badge)
    bd.ellipse((158, 142, 222, 206), fill=(34, 197, 94, 255))
    bd.ellipse((163, 147, 217, 201), outline=(255, 255, 255, 120), width=5)
    b.alpha_composite(glow_of(badge, 7, 1.3))
    b.alpha_composite(badge)
    check_mark(b, 190, 174, 42, width=11)
    return scaled(b, pulse(t, 0.04))


def icon_stats(t):
    b = canvas()
    layer = canvas()
    layer.alpha_composite(grad_rrect(W, (28, 40, 228, 216), 24, (30, 41, 59), (15, 23, 42)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((28, 40, 228, 216), radius=24, outline=(99, 102, 241, 180), width=6)
    # grid lines
    for y in (84, 122, 160, 194):
        d.line([(48, y), (208, y)], fill=(148, 163, 184, 55), width=3)
    # animated bars
    bars = [(58, (103, 232, 249), 0.0), (98, (129, 140, 248), 0.18), (138, (192, 132, 252), 0.36), (178, (244, 114, 182), 0.54)]
    for x, col, ph in bars:
        h = 54 + 26 * (0.5 + 0.5 * math.sin(TAU * (t + ph)))
        layer.alpha_composite(grad_rrect(W, (x, 194 - h, x + 28, 194), 8, col, tuple(max(0, c - 70) for c in col)))
    d = ImageDraw.Draw(layer)
    # trend arrow
    d.line([(58, 108), (104, 92), (140, 72), (196, 56)], fill=(253, 224, 71, 255), width=9, joint="curve")
    d.polygon([(196, 56), (174, 56), (190, 76)], fill=(253, 224, 71, 255))
    b = add(b, layer, glow=12, glow_boost=1.3)
    return scaled(b, pulse(t, 0.03))


def icon_link(t):
    b = canvas()
    layer = canvas()
    d = ImageDraw.Draw(layer)
    # two interlocking rounded chain links
    d.rounded_rectangle((34, 94, 148, 162), radius=34, outline=(125, 211, 252, 255), width=24)
    d.rounded_rectangle((108, 94, 222, 162), radius=34, outline=(56, 189, 248, 255), width=24)
    d.rounded_rectangle((46, 100, 120, 144), radius=22, outline=(224, 242, 254, 130), width=6)
    d.rounded_rectangle((156, 110, 206, 156), radius=22, outline=(224, 242, 254, 110), width=6)
    # center spark
    layer = layer.rotate(-26, resample=Image.BICUBIC, center=(128, 128))
    b = add(b, layer, glow=13, glow_boost=1.4)
    tw = 0.5 + 0.5 * math.sin(TAU * t)
    sparkle(b, 204, 58, 14 + 5 * tw, (253, 224, 71), 240, rot=t * math.pi)
    sparkle(b, 48, 196, 11, (125, 211, 252), 210, rot=-t * math.pi)
    return scaled(b, pulse(t, 0.045))


ICONS = [
    ("mb_ticket", icon_ticket, True),
    ("mb_announce", icon_announce, True),
    ("mb_gift", icon_gift, True),
    ("mb_party", icon_party, True),
    ("mb_star", icon_star, True),
    ("mb_warn", icon_warn, True),
    ("mb_question", icon_question, True),
    ("mb_trophy", icon_trophy, True),
    ("mb_rocket", icon_rocket, True),
    ("mb_cart", icon_cart, True),
    ("mb_coupon", icon_coupon, True),
    ("mb_music", icon_music, True),
    ("mb_image", icon_image, True),
    ("mb_video", icon_video, True),
    ("mb_clip", icon_clip, True),
    ("mb_clock", icon_clock, True),
    ("mb_verified", icon_verified, True),
    ("mb_support", icon_support, True),
    ("mb_shop", icon_shop, True),
    ("mb_bot_ai", icon_bot_ai, True),
    ("mb_owner", icon_owner, True),
    ("mb_admin", icon_admin, True),
    ("mb_member", icon_member, True),
    ("mb_stats", icon_stats, True),
    ("mb_link", icon_link, True),
]

ANIM_FRAMES = 10
ANIM_MS = 80


def render_frames(fn, animated):
    n = ANIM_FRAMES if animated else 1
    frames = []
    for i in range(n):
        t = i / n if animated else 0.0
        img = fn(t).resize((OUT, OUT), Image.LANCZOS)
        frames.append(img)
    return frames


def save_emoji(name, fn, animated):
    frames = render_frames(fn, animated)
    if not animated:
        path = os.path.join(OUT_DIR, f"{name}.png")
        frames[0].save(path, "PNG", optimize=True)
        return path, 1
    path = os.path.join(OUT_DIR, f"{name}.gif")
    # Quantize with shared palette for small animated GIFs while preserving transparency.
    sample = frames[0].convert("RGB").quantize(colors=96, method=Image.Quantize.MEDIANCUT)
    pal = sample.getpalette()
    pframes = []
    for f in frames:
        # composite over transparent, quantize using shared palette; index 255 reserved for transparency
        rr, gg, bb, aa = f.split()
        rgb = Image.merge("RGB", (rr, gg, bb))
        q = rgb.quantize(palette=sample, dither=Image.Dither.FLOYDSTEINBERG)
        mask = aa.point(lambda v: 0 if v < 110 else 255)
        q.paste(255, mask=Image.eval(mask, lambda v: 255 - v))
        q.info["transparency"] = 255
        pframes.append(q)
    pframes[0].save(
        path,
        "GIF",
        save_all=True,
        append_images=pframes[1:],
        duration=ANIM_MS,
        loop=0,
        disposal=2,
        transparency=255,
        optimize=True,
    )
    return path, len(frames)


def main():
    total = 0
    for name, fn, animated in ICONS:
        path, n = save_emoji(name, fn, animated)
        size = os.path.getsize(path)
        total += 1
        print(f"{os.path.basename(path):<20} {n:>2} frame(s)  {size/1024:6.1f} KB")
    print(f"Generated {total} emojis in {OUT_DIR}")


if __name__ == "__main__":
    main()
