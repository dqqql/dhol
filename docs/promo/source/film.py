"""匕首港 · 今晚，开团。 | Original 2D motion design, 16 bars at 120 bpm."""

import os
import subprocess
from contextlib import contextmanager
from functools import lru_cache
from math import cos, pi, sin, sqrt
from pathlib import Path

import numpy as np
import skia as sk
from scipy.spatial import ConvexHull

W, H, FPS, LENGTH = 1920, 1080, 30, 32
INK, PAPER, WHITE = "#101216", "#F5F4F0", "#FFFFFF"
BLUE, RED, SUN = "#004BD6", "#E6332A", "#FFBE34"
NAVY, ICE, FOAM, SKY = "#072668", "#DEE9F7", "#ACD7FB", "#609BFF"
DARK, DARK2 = "#091834", "#122C57"
TAU = 2 * pi
FONTS = Path(os.environ.get("DHOL_FONT_DIR", "/usr/share/fonts"))
faces = [
    sk.Typeface.MakeFromFile(str(FONTS / f), i)
    for f, i in [
        ("opentype/noto/NotoSansCJK-Bold.ttc", 2),
        ("opentype/noto/NotoSansCJK-Regular.ttc", 2),
        ("truetype/dejavu/DejaVuSans-Bold.ttf", 0),
        ("truetype/dejavu/DejaVuSansMono-Bold.ttf", 0),
    ]
]
if not all(faces):
    raise SystemExit("Missing fonts. See README.md.")


def clip(a):
    return max(0.0, min(1.0, a))


def lerp(a, b, t):
    return a + (b - a) * t


def at(t, a, b):
    return clip((t - a) / (b - a))


def smooth(t, a=0, b=1):
    k = at(t, a, b)
    return k * k * (3 - 2 * k)


def out(t, a=0, b=1):
    return 1 - (1 - at(t, a, b)) ** 3


def pop(t, a=0, b=1):
    k = at(t, a, b) - 1
    return 1 + 2.1 * k**3 + 1.1 * k * k


def polar(x, y, r, a):
    return x + r * cos(a), y + r * sin(a)


@lru_cache(2048)
def rgb(c):
    return tuple(int(c[i : i + 2], 16) for i in (1, 3, 5))


def mix(c, d, f):
    return "#%02x%02x%02x" % tuple(round(lerp(x, y, clip(f))) for x, y in zip(rgb(c), rgb(d)))


def color(c, alpha=1):
    return sk.ColorSetARGB(round(255 * clip(alpha)), *rgb(c))


@lru_cache(4096)
def _paint(c, w, a):
    p = sk.Paint(AntiAlias=True, Color=color(c, a / 255))
    if w:
        p.setStyle(sk.Paint.kStroke_Style)
        p.setStrokeWidth(w)
        p.setStrokeJoin(sk.Paint.kRound_Join)
        p.setStrokeCap(sk.Paint.kRound_Cap)
    return p


def paint(c, w=0, a=1):
    return _paint(c, round(w, 2), round(clip(a) * 255))


@contextmanager
def move(x=0, y=0, s=1, rot=0, sy=None):
    cv.save()
    cv.translate(x, y)
    if rot:
        cv.rotate(rot)
    cv.scale(s, s if sy is None else sy)
    try:
        yield
    finally:
        cv.restore()


@contextmanager
def mask(path):
    cv.save()
    cv.clipPath(path, doAntiAlias=True)
    try:
        yield
    finally:
        cv.restore()


def box(x, y, w, h, c, stroke=0, a=1, r=0):
    z = sk.Rect.MakeXYWH(x, y, w, h)
    if r:
        cv.drawRoundRect(z, r, r, paint(c, stroke, a))
    else:
        cv.drawRect(z, paint(c, stroke, a))


def circ(x, y, r, c, stroke=0, a=1):
    if r > 0:
        cv.drawCircle(x, y, r, paint(c, stroke, a))


def oval(x, y, w, h, c, stroke=0, a=1):
    cv.drawOval(sk.Rect.MakeXYWH(x - w, y - h, w * 2, h * 2), paint(c, stroke, a))


def arc(x, y, r, start, end, c, w=3, a=1):
    if abs(end - start) > 0.01:
        cv.drawArc(sk.Rect.MakeXYWH(x - r, y - r, 2 * r, 2 * r), start, end - start, False, paint(c, w, a))


def line(x, y, xx, yy, c=INK, w=3, a=1):
    cv.drawLine(x, y, xx, yy, paint(c, w, a))


def path(pts, close=True):
    p = sk.Path()
    p.moveTo(*pts[0])
    for v in pts[1:]:
        if len(v) == 2:
            p.lineTo(*v)
        elif len(v) == 4:
            p.quadTo(*v)
        else:
            p.cubicTo(*v)
    if close:
        p.close()
    return p


def poly(pts, c, stroke=0, w=0, a=1):
    z = path(pts)
    cv.drawPath(z, paint(c, 0, a))
    if stroke:
        cv.drawPath(z, paint(stroke, w, a))


def curve(pts, c=INK, w=4, a=1):
    cv.drawPath(path(pts, False), paint(c, w, a))


def segs(p, f=1, start=0):
    pm = sk.PathMeasure(p, False)
    q = sk.Path()
    pm.getSegment(pm.getLength() * clip(start), pm.getLength() * clip(f), q, True)
    return q


def dash(p, c, w=5, d=16, g=12, phase=0, a=1):
    brush = sk.Paint(paint(c, w, a))
    brush.setPathEffect(sk.DashPathEffect.Make([d, g], phase))
    cv.drawPath(p, brush)


@lru_cache(128)
def font(n, k):
    f = sk.Font(faces[k], n)
    f.setHinting(sk.FontHinting.kNone)
    f.setSubpixel(True)
    f.setLinearMetrics(True)
    return f


def txt(s, x, y, n, c=INK, align="left", k=0, a=1, weight=0):
    f = font(n, k)
    x -= f.measureText(s) * {"left": 0, "center": 0.5, "right": 1}[align]
    cv.drawString(s, x, y, f, paint(c, 0, a))
    if weight:
        cv.drawString(s, x, y, f, paint(c, weight, a))


def center(s, x, y, n, c=INK, k=0, a=1, weight=0):
    txt(s, x, y, n, c, "center", k, a, weight)


def rise(s, x, y, n, c, t, delay=0, step=0.045, weight=2):
    for i, ch in enumerate(s):
        k = out(t, delay + step * i, delay + step * i + 0.47)
        if k:
            txt(ch, x + i * n, y + n * 0.45 * (1 - k), n, c, a=k, weight=weight)


def shine(x, y, r, c=SUN, rot=0):
    if r < 0.1:
        return
    with move(x, y, r, rot):
        poly(
            [
                (0, -1),
                (0.13, -0.13, 0.74, 0),
                (0.13, 0.13, 0, 1),
                (-0.13, 0.13, -0.74, 0),
                (-0.13, -0.13, 0, -1),
            ],
            c,
        )


def spark(x, y, r, c, u, n=10):
    k = out(u)
    if u <= 0 or u >= 1:
        return
    for j in range(n):
        a = j * TAU / n + 0.12
        line(*polar(x, y, r * k, a), *polar(x, y, r * (k + 0.28 * sin(pi * u)), a), c, 7 * (1 - u))


def arrow(x, y, c, s=1, ang=0):
    with move(x, y, s, ang):
        line(-23, 0, 23, 0, c, 6)
        curve([(6, -16), (23, 0), (6, 16)], c, 6)


def cursor(x, y, k=1, press=0, rot=0, c=INK):
    if k <= 0.002:
        return
    with move(x, y, k * (1 - 0.2 * press), rot):
        poly([(0, 0), (6, 64), (23, 49), (40, 78), (53, 70), (36, 41), (58, 34)], c, WHITE, 5)


def ring(x, y, r, c, u):
    if 0 < u < 1:
        circ(x, y, r * out(u), c, 10 * (1 - u), 1 - u)


def marker(x, y, c=BLUE, s=1):
    with move(x, y, s):
        poly([(0, -31), (25, -10), (16, 22), (-16, 22), (-25, -10)], c)
        poly([(0, -17), (12, 3), (0, 15), (-12, 3)], PAPER)
        poly([(0, -7), (5, 2), (0, 7), (-5, 2)], c)


def brand(x, y, dark=False):
    ink = PAPER if dark else INK
    marker(x + 27, y - 13, SUN if dark else BLUE)
    txt("匕首港", x + 72, y, 42, ink, weight=1)
    line(x + 226, y - 30, x + 226, y + 3, ink, 2, 0.6)
    txt("DHOL", x + 250, y - 3, 31, ink, k=2)


def wave(t, y, a, w, c, speed=70, phase=0):
    pp = []
    for x in range(-30, 1970, 18):
        theta = TAU * (x - speed * t) / w + phase
        pp.append((x, y + a * (sin(theta) + 0.33 * sin(1.6 * theta + 1))))
    poly(pp + [(1970, 1410), (-30, 1410)], c)


def beacon(x, y, s, t, night=False, beam=True):
    """A geometric harbour light, shared by sea, chart, and closing ident."""
    with move(x, y, s):
        if beam:
            k = 0.5 + 0.5 * sin(1.6 * t)
            poly(
                [(0, -347), (-1940, -370 + 490 * k), (-1940, -720 + 480 * k)],
                SUN,
                a=0.20 if night else 0.32,
            )
            poly(
                [(0, -347), (-1560, -710 + 450 * k), (-1560, -772 + 450 * k)],
                SUN,
                a=0.11 if night else 0.18,
            )
        # Tower
        pts = [(-47, -291), (47, -291), (87, 0), (-87, 0)]
        poly(pts, PAPER)
        with mask(path(pts)):
            for dy in (-42, 85, 212):
                poly([(-130, -266 + dy), (130, -364 + dy), (130, -296 + dy), (-130, -198 + dy)], RED)
            poly([(19, -303), (38, 5), (126, 5), (125, -308)], NAVY, a=0.25)
        curve(pts + [pts[0]], INK, 5)
        for i in range(3):
            box(-10, -246 + 81 * i, 20, 36, INK, r=9)
        box(-20, -49, 40, 55, INK, r=11)
        box(-72, -307, 144, 17, INK)
        box(-47, -370, 94, 64, SUN)
        for j in range(-2, 3):
            line(22 * j, -370, 22 * j, -308, INK, 5)
        box(-60, -375, 120, 8, INK)
        poly([(-60, -375), (0, -420), (60, -375)], INK)
        poly([(-35, -384), (0, -412), (13, -384)], RED)
        line(0, -418, 0, -456, INK, 5)
        poly([(0, -452), (58, -446 + sin(t * 4) * 9), (0, -427)], RED)
        for x0 in range(-70, 71, 20):
            line(x0, -332, x0, -307, INK, 3)
        line(-70, -332, 70, -332, INK, 4)
        circ(0, -348, 15, WHITE)
        circ(0, -348, 46 + sin(6 * t) * 8, SUN, a=0.24)
        shine(0, -348, 44 + sin(6 * t) * 8, WHITE)
        poly([(-216, 64), (-120, -8), (-51, -18), (16, -4), (122, -30), (237, 17), (261, 80)], INK)
        poly([(11, -1), (122, -30), (154, -14), (102, -11), (60, 21)], "#495D75")
        poly([(-211, 61), (-120, -8), (-70, -13), (-126, 32)], BLUE)


def boat(x, y, s, t, night=False):
    with move(x, y + 5 * sin(3 * t), s, 4 * sin(2.3 * t)):
        for dy in (8, 19, 31):
            line(-172 - dy - 10 * sin(t * 4), dy, -40, dy, WHITE, 3, 0.7)
        line(0, -141, 0, -11, INK, 6)
        poly([(0, -141), (-49, -128 + 5 * sin(t * 6)), (0, -118)], RED if not night else SUN)
        poly([(8, -124), (86, -30), (8, -30)], WHITE, INK, 3)
        poly([(-7, -105), (-62, -18), (-7, -29)], SUN, INK, 3)
        poly([(-90, -13), (111, -27), (80, 7), (-57, 7)], INK)
        poly([(-76, -8), (91, -20), (75, -5), (-69, 0)], RED)
        for j in range(5):
            circ(-53 + j * 26, -5 - j * 1.8, 2.7, PAPER)
        curve([(55, 8), (116, 7, 127, 0)], WHITE, 4)


def birds(t, x, y, s=1, c=INK):
    for i, (dx, dy, k) in enumerate(((0, 0, 1), (92, 37, 0.79), (174, -34, 0.65), (-67, -46, 0.54))):
        a = sin(4.2 * t + i * 1.7)
        with move(
            x + dx * s + t * 17, y + dy * s + 10 * sin(0.8 * t + i * 0.8), s * k, -5 + 6 * sin(t + i)
        ):
            poly(
                [
                    (-42, -9 - 13 * a),
                    (-21, -18, 0, -2),
                    (16, -21, 42, -15 - 10 * a),
                    (19, -12, 1, 9),
                    (-22, -12, -42, -9 - 13 * a),
                ],
                c,
            )


def sea(t, night=False):
    if night:
        box(0, 0, W, H, DARK)
        for i in range(53):
            x = (1329 * i + 433) % 1872 + 26
            y = (211 * i + 17) % 690 + 18
            r = 2 + (i % 5 == 0) * 3
            circ(x, y, r, FOAM, a=0.20 + 0.35 * (0.5 + 0.5 * sin(t * 1.9 + i)))
        for i, (x, y, r) in enumerate(
            [(986, 434, 23), (1758, 278, 31), (1243, 154, 15), (1110, 270, 17), (1809, 574, 20)]
        ):
            shine(x, y, r * (0.78 + 0.2 * sin(t * 2 + i)), SUN if i % 2 else PAPER)
    else:
        box(0, 0, W, H, PAPER)
    # Rising sun, celestial arcs
    u = out(t, -0.13, 0.84)
    x, y = (1498, 456) if not night else (1482, 447)
    y += 109 * (1 - u) - 8 * t
    with move(x, y, 0.85 + 0.15 * u):
        for j in (0, 1):
            circ(0, 0, 356 + 31 * j, FOAM if night else BLUE, 2, 0.23)
        for j in range(96):
            a = TAU * j / 96 + t * 0.04
            if j % 3 != 0:
                continue
            line(*polar(0, 0, 368, a), *polar(0, 0, 379, a), FOAM if night else BLUE, 2, 0.42)
        circ(0, 0, 322, SUN if night else "#F64432")
        if night:
            with mask(sk.Path.Circle(0, 0, 322)):
                circ(105, -72, 276, DARK)
        else:
            for j in range(8):
                box(-336, 90 + j * 31, 675, 1 + j * 2, PAPER)
        for j in range(3):
            line(
                -442 + j * 69 + 42 * sin(t * 0.8),
                26 + 52 * j,
                -129 + j * 56 + 42 * sin(t * 0.8),
                26 + j * 52,
                DARK if night else PAPER,
                8 + j * 3,
            )
    # Landscapes
    for i in range(2):
        pts = [
            (760, 808),
            (964, 731),
            (1104, 782),
            (1299, 697),
            (1418, 727),
            (1600, 666),
            (1800, 628),
            (1960, 588),
            (1960, 1060),
            (740, 1080),
        ]
        with move(-77 * i * t / 4, 0):
            if not i:
                poly(pts, DARK2 if night else ICE)
            else:
                poly(
                    [
                        (940, 864),
                        (1505, 705),
                        (1645, 709),
                        (1810, 661),
                        (2050, 698),
                        (2050, 1124),
                        (929, 1155),
                    ],
                    "#204981" if night else FOAM,
                )
    birds(t, 994, 255, 1.0, PAPER if night else INK)
    beacon(1530, 762 + 54 * (1 - u), 1.28, t, night, False)
    wave(t, 807, 15, 670, "#2358A5" if night else "#4788EF", 34)
    for j in range(19):
        yy = 814 + j * 5
        xx = 1540 + sin(t * 2.3 + j) * 45
        line(xx - 80 + 3 * j, yy, xx + 81 - j * 3, yy, SUN if night else PAPER, 3, 0.73)
    wave(t, 868, 21, 843, "#164386" if night else BLUE, 72, 2.1)
    boat(930 + t * 68, 899, 1.27, t, night)
    wave(t, 918, 20, 825, "#0C306E" if night else "#0038A7", 89, 0.52)
    wave(t, 991, 31, 1193, "#071D43" if night else NAVY, 121, 0.6)
    for j in range(38):
        x = (j * 157 + 37 * t) % 2060 - 110
        y = 880 + (j * 53) % 188 + sin(0.037 * x + t * 2) * 6
        line(x, y, x + 17 + (j % 7) * 7, y, WHITE, 2 + j % 2, 0.36)
    # Reflected rotating beam
    a = -0.18 + 0.25 * sin(t * 1.7)
    with move(1530, 317, 1, a * 57):
        poly([(0, 0), (1094, -166), (1094, 96)], SUN, a=0.31)
        poly([(0, 0), (1049, -132), (1049, -79)], WHITE, a=0.44)
        poly([(0, 0), (-498, 55), (-498, -53)], SUN, a=0.18)
        shine(0, 0, 62 + 11 * sin(t * 5), WHITE)
    for x, y, r in [(1830, 408, 24), (1243, 635, 30), (1079, 501, 12)]:
        shine(x, y, r * (0.8 + 0.2 * cos(t * 3 + x)), SUN if night else BLUE, 5 * sin(t))


def intro(t):
    sea(t)
    with move(0, 45 * (1 - out(t, -0.16, 0.5))):
        brand(130, 135)
    rise("今晚，", 114, 396, 202, INK, t, -0.2, 0.079, 7)
    rise("开团", 109, 649, 239, BLUE, t, 0.25, 0.092, 8)
    circ(655, 617, 38 * pop(t, 0.69, 0.99), RED)
    line(135, 694, 135 + 607 * out(t, 0.82, 1.35), 694, INK, 4)
    p = out(t, 0.9, 1.45)
    txt("《匕首之心》在线跑团桌", 114, 764 + 18 * (1 - p), 52, INK, a=p)
    k = pop(t, 0.65, 1.21)
    shine(849, 368, 42 * k, RED, t * 14)
    shine(820, 414, 18 * k, SUN, 12 - t * 17)


def ending(t):
    sea(t, True)
    p = out(t, -0.21, 0.47)
    with move(138, 157 + 38 * (1 - p), p):
        marker(24, -12, SUN, 1.12)
        txt("DHOL", 80, 3, 42, PAPER, k=2)
    rise("匕首港", 108, 483, 257, PAPER, t, -0.13, 0.068, 8)
    p = out(t, 0.12, 0.62)
    txt("《匕首之心》在线跑团桌", 107, 587 + (1 - p) * 16, 59, FOAM, a=p)
    with move(139, 672 + 30 * (1 - p)):
        k = out(t, 0.38, 0.85)
        box(0, 0, 675 * k, 109, SUN)
        v = out(t, 0.59, 1.03)
        txt("screenol.pages.dev", 32, 73, 47, INK, k=2, a=v)
        if v > 0.5:
            arrow(625 + 5 * sin(4 * t), 55, INK, 1.15)


def portrait(who, t):
    # All four portraits use the same 200-unit local space, clipped to the token.
    ink = INK
    blink = 1 - 0.91 * max(0, cos(t * 1.85 + who * 2)) ** 110
    if who == 0:  # Windchime
        poly([(-91, 104), (-62, 56), (0, 34), (64, 54), (95, 104)], BLUE, ink, 5)
        poly([(-54, 47), (7, 85), (60, 43)], WHITE)
        poly([(-59, 48), (-12, 86), (65, 46), (68, 29), (0, 55)], RED, ink, 4)
        poly(
            [
                (-74, -85),
                (-21, -52),
                (18, -53),
                (75, -86),
                (64, -12),
                (78, 11),
                (24, 52),
                (0, 62),
                (-30, 51),
                (-84, 11),
                (-64, -9),
            ],
            "#F37B31",
            ink,
            5,
        )
        poly([(-62, -66), (-57, -28), (-36, -49)], ink)
        poly([(59, -66), (55, -28), (34, -49)], ink)
        poly(
            [
                (-78, 10),
                (-51, -6, -19, 22),
                (0, 15),
                (16, 21),
                (47, -9, 74, 11),
                (19, 53),
                (0, 58),
                (-25, 48),
            ],
            PAPER,
        )
        poly([(-13, 21), (12, 21), (0, 34)], ink, ink, 3)
        curve([(-9, 40), (0, 43, 8, 39)], ink, 3)
        for x in (-31, 31):
            oval(x, -6, 5, 10 * blink, ink)
            line(x - 7, -21, x + 4, -24, PAPER, 5)
        circ(44, 65, 13, SUN, 3)
    if who == 1:  # Night watch
        poly(
            [
                (-76, 27),
                (-68, -6),
                (-86, -73),
                (-28, -53),
                (0, -54),
                (28, -52),
                (86, -75),
                (70, -6),
                (68, 25),
                (64, 108),
                (-75, 104),
            ],
            NAVY,
            INK,
            4,
        )
        poly([(-52, 37), (0, 57), (52, 37), (64, 105), (-64, 105)], PAPER)
        for j in (-1, 1):
            x = j * 35
            circ(x, -6, 39, WHITE, 0)
            circ(x, -6, 37, INK, 5)
            circ(x, -6, 26, SUN)
            oval(x, -6, 14, 18 * blink, INK)
            circ(x + 5, -14, 4, WHITE, a=blink)
            line(x - 22 * j, -37, x + 20 * j, -47, INK, 9)
        poly([(-11, 25), (0, 45), (11, 25), (0, 17)], SUN, INK, 3)
        for i in range(3):
            x = 30 * i - 30
            curve([(x - 9, 66), (x, 82, x + 9, 66)], NAVY, 4)
    if who == 2:  # Sailor
        poly([(-76, 107), (-63, 54), (0, 33), (64, 54), (76, 108)], RED, INK, 5)
        poly(
            [
                (-73, -74),
                (-21, -48),
                (21, -48),
                (70, -77),
                (69, -16),
                (77, 16),
                (33, 59),
                (0, 64),
                (-45, 54),
                (-75, 20),
                (-67, -15),
            ],
            ink,
        )
        poly([(-59, -54), (-50, -24), (-35, -40)], RED)
        poly([(59, -54), (50, -24), (35, -40)], RED)
        for j in (-1, 1):
            x = 31 * j
            oval(x, -5, 16, 19 * blink, SUN)
            oval(x, -5, 6, 14 * blink, ink)
            for i in range(3):
                line(j * 49, 17 + 7 * i, j * 88, 11 + 13 * i, INK, 3.5)
        poly([(-9, 21), (9, 21), (0, 28)], RED)
        curve([(-16, 34), (-11, 40, 0, 30), (12, 39, 16, 32)], WHITE, 3)
        box(-61, 66, 122, 8, WHITE)
        box(-61, 86, 122, 8, WHITE)
    if who == 3:  # Fog squid
        oval(0, -13, 58, 67, NAVY)
        for j in (-1, 1):
            for i in range(3):
                curve(
                    [
                        ((9 + i * 15) * j, 17),
                        (
                            (6 + 21 * i) * j,
                            69 - i * 13,
                            (34 + 18 * i) * j,
                            92 - i * 35,
                            (43 + i * 22) * j,
                            53 - i * 33,
                        ),
                    ],
                    NAVY,
                    15 - i * 2,
                )
            x = j * 26
            oval(x, -12, 21, 23 * blink, WHITE)
            oval(x - j * 6, -8, 10, 15 * blink, RED)
            line(x - 24 * j, -18, x + 21 * j, -41, NAVY, 17)
        arc(-2, -16, 48, 217, 262, SKY, 5)


def token(x, y, r, who, t, rot=0):
    if r < 1:
        return
    with move(x, y, r / 100, rot):
        circ(5, 8, 104, INK)
        circ(0, 0, 101, WHITE)
        circ(0, 0, 101, INK, 5)
        circ(0, 0, 92, (SUN, FOAM, "#FF966A", RED)[who])
        with mask(sk.Path.Circle(0, 0, 91)):
            portrait(who, t)
        circ(0, 0, 92, INK, 3)


def invitation(t, follow=False):
    box(0, 0, W, H, BLUE)
    for i in range(5):
        r = 545 + 139 * i + 24 * sin(t * 0.97)
        circ(960, 561, r, ICE, 2, 0.18)
        x, y = polar(960, 561, r, 0.97 + i * 1.8 + t * 0.19)
        circ(x, y, 6, WHITE, a=0.8)
    for i, (x, y, k) in enumerate(
        [(285, 409, 37), (1659, 298, 35), (1566, 534, 17), (1870, 768, 26), (94, 805, 14), (544, 159, 23)]
    ):
        shine(x, y, k * (0.7 + 0.3 * sin(t * 4 + i)), WHITE if i % 2 else SUN, t * 9)
    p = out(t, -0.24, 0.37)
    center("一个链接，围坐一桌。", 960, 204 + 40 * (1 - p), 109, PAPER, weight=4, a=p)
    click = 1.13
    k = out(t, click, click + 0.22)
    q = out(t, -0.08, 0.45)
    panel_y = 394 + 124 * (1 - q)
    for i, (x, y) in enumerate([(398, 760), (960, 712), (1522, 760)]):
        p = path([(960, 444), (960, 626, x, 490, x, y)], False)
        f = smooth(t, 1.23 + i * 0.095, 1.82 + i * 0.095)
        if f:
            dash(segs(p, f), PAPER, 4, 14, 15, phase=-t * 42)
    with move(960, panel_y, q):
        box(-491, -90, 1014, 212, INK)
        box(-507, -106, 1014, 212, PAPER)
        box(-507, -106, 1014, 212, INK, 6)
        with move(-403, 4, 1.21):
            poly(
                [
                    (-36, -4),
                    (0, -37),
                    (36, -4),
                    (30, -4),
                    (30, 29),
                    (9, 29),
                    (9, 4),
                    (-9, 4),
                    (-9, 29),
                    (-30, 29),
                    (-30, -4),
                ],
                INK,
            )
        txt("雾灯湾", -324, 28, 72, weight=2)
        line(-11, -61, -11, 61, INK, 2, 0.35)
        with move(251, 0, 1 - 0.055 * max(0, 1 - abs((t - click) * 9))):
            box(-207, -66, 414, 132, SUN if t >= click else INK)
            if t < click:
                with move(-128, -2, 1, -28):
                    box(-44, -12, 51, 24, PAPER, 7, r=12)
                    box(-4, -12, 51, 24, PAPER, 7, r=12)
                center("分享链接", 39, 20, 57, PAPER)
            else:
                curve([(-168, 0), (-151, 17), (-124, -17)], INK, 9)
                center("链接已复制", 37, 18, 50)
    for i, (x, y, who, name) in enumerate(
        [(398, 772, 1, "老鸮"), (960, 741, 0, "风铃"), (1522, 772, 2, "阿墨")]
    ):
        p = pop(t, 1.57 + i * 0.19, 2.12 + i * 0.19)
        if p <= 0:
            continue
        r = 129 + (who == 0) * 19
        spark(x, y, r * 1.26, SUN, t - 1.62 - i * 0.19, 9)
        if not (who == 0 and follow):
            token(x, y + 6 * sin(t * 2 + i), r * p, who, t, (1 - p) * 25)
        center(name, x, y + r + 77, 43, WHITE, a=p)
    u = smooth(t, 0.28, 1.02)
    v = smooth(t, 1.31, 1.9)
    cursor(
        1792 - u * 527 + 471 * v,
        777 - u * 345 + 185 * v,
        out(t, 0.21, 0.47) * (1 - v),
        max(0, 1 - abs((t - click) * 8)),
    )
    spark(1266, 434, 101, SUN, (t - click) * 1.7, 11)
    ring(1266, 434, 113, SUN, (t - click) * 2)


def sheet(t, follow=False):
    box(0, 0, W, H, PAPER)
    for i in range(3):
        r = 510 + 45 * i
        circ(1502, 567, r, BLUE, 2, 0.17)
        a = t * 0.35 + i * 2.5
        circ(*polar(1502, 567, r, a), 6, BLUE, a=0.9)
    for i, (x, y, k) in enumerate([(951, 193, 36), (906, 813, 20), (1720, 924, 16), (1814, 317, 27)]):
        shine(x, y, k * (0.8 + 0.2 * sin(t * 3 + i)), RED if i % 2 else BLUE, t * 7)
    brand(130, 142)
    rise("把角色卡", 115, 396, 147, INK, t, 0.08, 0.049, 5)
    rise("直接送上桌", 115, 582, 147, BLUE, t, 0.37, 0.045, 5)
    circ(890, 559, 24 * pop(t, 0.73, 0.96), RED)
    p = out(t, 0.76, 1.27)
    with move(132, 716 + 49 * (1 - p)):
        txt("DHSheet", 0, 0, 55, INK, k=2, a=p)
        txt("/", 312, 0, 54, RED, k=2, a=p)
        txt("PbDH", 383, 0, 55, INK, k=2, a=p)
        if p > 0.01:
            with move(0, 56, p):
                line(0, 0, 490, 0, INK, 5)
                arrow(496, 0, INK)
    # A single enlarged graphic card; same name, resources and modifier reappear in combat.
    k = out(t, -0.12, 0.69)
    f = out(t, 0.19, 0.96)
    with move(1405 + 615 * (1 - k), 551 - 5 * t, 0.981 + 0.006 * t, -12 * (1 - k)):
        for side in (-1, 1):
            with move(48 * f * side, 24, 1, side * 11 * f):
                box(-319, -381, 638, 762, SUN if side == -1 else BLUE)
                box(-319, -381, 638, 762, INK, 5)
        box(-318, -393, 673, 823, INK)
        box(-335, -410, 670, 820, WHITE)
        box(-335, -410, 670, 820, INK, 6)
        box(-332, -407, 664, 223, ICE)
        line(-335, -184, 335, -184, INK, 5)
        txt("风铃", -53, -290, 78, INK, weight=3)
        txt("游侠  ·  2 级", -49, -227, 39, INK)
        for i, (label, c, m, n) in enumerate(
            [
                ("希望", BLUE, 2, 6),
                ("生命", RED, 1, 6),
                ("压力", "#A77400", 0, 6),
                ("护甲槽", "#425471", 0, 3),
            ]
        ):
            y = -112 + i * 84
            txt(label, -282, y + 14, 40, c)
            for j in range(n):
                x = -94 + j * 68
                p = out(t, 0.52 + i * 0.065 + j * 0.042, 0.85 + i * 0.065 + j * 0.042)
                if p <= 0:
                    continue
                with move(x, y, p, 45 if not i else 0):
                    r = 16.5 if not i else 22
                    box(-r, -r, r * 2, r * 2, c if j < m else WHITE)
                    box(-r, -r, r * 2, r * 2, c, 4)
        line(-294, 197, 294, 197, INK, 3)
        for j, (l, v) in enumerate([("闪避", "12"), ("敏捷", "+2"), ("护甲值", "3")]):
            x = -202 + j * 201
            center(l, x, 265, 37, INK)
            center(v, x, 349, 68, BLUE if j == 1 else INK, 2)
            if j < 2:
                line(x + 102, 230, x + 102, 360, INK, 2, 0.25)
    # Match transfer from invitation to the tabletop.
    q = smooth(t, -0.28, 0.56)
    x, y = lerp(960, 1232, q), lerp(741, 261 - 5 * t, q)
    r = lerp(148, 89, q)
    if not follow:
        token(x, y, r, 0, t, 18 * sin(q * pi))
    ring(x, y, 181, BLUE, (t - 0.53) * 1.6)
    spark(x, y, 134, RED, (t - 0.52) * 1.72, 8)


def rose(x, y, r, t):
    with move(x, y, r / 100):
        circ(0, 0, 75, BLUE, 2, 0.72)
        circ(0, 0, 80, BLUE, 1, 0.72)
        for j in range(8):
            with move(0, 0, 0.65 if j % 2 else 1, 45 * j + t * 1.5):
                poly([(-15, -15), (0, -96), (15, -15)], PAPER, BLUE, 2)
                poly([(0, 0), (0, -96), (15, -15)], BLUE)
        circ(0, 0, 8, RED)


def land(x, y, z, rotation=0):
    with move(x, y, z, rotation):
        p = [
            (-176, 24),
            (-134, -5),
            (-145, -54),
            (-34, -88),
            (78, -64),
            (93, -29),
            (153, -22),
            (182, 24),
            (102, 78),
            (14, 88),
            (-15, 71),
            (-75, 85),
            (-119, 59),
            (-176, 24),
        ]
        for s, c in [(1.28, "#76BFFA"), (1.18, "#97CFFB"), (1.09, "#BBE9F9")]:
            with move(0, 0, s):
                poly(p, c)
        poly(p, "#F4D193", NAVY, 3)
        with move(-6, -3, 0.83):
            poly(p, "#66AF87")
        for dx, dy, k in [(-92, 14, 0.8), (-58, 31, 1.0), (30, -11, 0.76), (58, 17, 1), (85, 0, 0.73)]:
            with move(dx, dy, k):
                poly([(-18, 10), (0, -48), (18, 10)], "#296668")
                poly([(-17, 9), (0, -46), (0, 10)], "#3B8980")
                line(0, 7, 0, 18, INK, 3)


def reef(x, y, s):
    with move(x, y, s):
        for dx, dy, r in [(-58, 3, 36), (0, -11, 62), (48, 25, 24)]:
            oval(dx, dy + 15, r * 1.04, 12, WHITE)
            poly(
                [
                    (dx - r * 0.81, dy + 13),
                    (dx - r * 0.2, dy - r),
                    (dx + r * 0.15, dy - r * 0.72),
                    (dx + r * 0.9, dy + 13),
                ],
                NAVY,
                INK,
                3,
            )
            poly([(dx - r * 0.78, dy + 12), (dx - r * 0.21, dy - r), (dx + r * 0.17, dy - r * 0.74)], SKY)


def chart(t):
    box(-2500, -1500, 6500, 4100, "#A3D4F5")
    # Subtly animated water underneath a square tactical grid
    for j in range(-70, 125):
        x = (j * 493) % 3109 - 350
        y = (j * 181) % 1675 - 320
        dx = 6 * sin(t * 1.8 + j)
        for i in range(2):
            line(
                x + dx - 11 * i,
                y + 8 * i,
                x + dx + 17 + 12 * i,
                y + 8 * i,
                PAPER,
                3,
                0.7 if not i else 0.36,
            )
    for x, y, r, ang in [
        (315, 53, 2.3, -5),
        (460, 1104, 1.39, 16),
        (772, 592, 0.88, 8),
        (1578, 59, 1.62, 3),
        (2048, 902, 1.89, -25),
        (126, 769, 0.59, 20),
    ]:
        land(x, y, r, ang)
    for x, y, s in [
        (1217, 874, 1.2),
        (842, 728, 0.5),
        (627, 500, 0.4),
        (1097, 228, 0.59),
        (1436, 817, 0.57),
        (2021, 548, 1.5),
    ]:
        reef(x, y, s)
    beacon(1544, 120, 0.52, t, False, False)
    for i in range(-6, 30):
        line(i * 112, -800, i * 112, 1740, NAVY, 1.8, 0.22)
    for i in range(-8, 17):
        line(-640, i * 112, 3300, i * 112, NAVY, 1.8, 0.22)
    rose(1690, 879, 116, t)


def pin(x, y, c, k, t):
    if k <= 0:
        return
    with move(x, y, k):
        circ(0, 0, 47, WHITE, 7)
        circ(0, 0, 39, c, 7)
        for j in range(4):
            a = j * TAU / 4 + t * 1.5
            line(*polar(0, 0, 29, a), *polar(0, 0, 64, a), c, 7)
        circ(0, 0, 10, c)


def maphud(t):
    k = out(t, -0.23, 0.41)
    with move(95 - 790 * (1 - k), 81):
        box(13, 14, 652, 215, INK)
        box(0, 0, 652, 215, PAPER)
        box(0, 0, 652, 215, INK, 5)
        txt("共享地图", 33, 103, 88, INK, weight=3)
        line(414, 35, 414, 105, INK, 2, 0.38)
        # A hand-drawn annotation tool glyph and a clear, non-interactive path label
        for i in range(3):
            with move(470 + i * 63, 69, 1, -35 if not i else 0):
                if not i:
                    poly([(-11, -29), (11, -29), (11, 16), (0, 30), (-11, 16)], BLUE)
                    line(-11, -15, 11, -15, PAPER, 3)
                elif i == 1:
                    circ(0, 0, 21, INK, 5)
                else:
                    box(-19, -19, 38, 38, INK, 5)
        p = out(t, 0.04, 0.52)
        txt("一起画出航线。", 35, 179, 47, BLUE, a=p)
    p = out(t, 0.16, 0.75)
    with move(113 - 440 * (1 - p), 877):
        box(8, 8, 347, 105, INK)
        box(0, 0, 347, 105, WHITE)
        box(0, 0, 347, 105, INK, 5)
        txt("画笔", 26, 68, 41)
        for i, c in enumerate([BLUE, RED, INK]):
            circ(168 + 63 * i, 52, 23, c)
            if not i:
                circ(168 + 63 * i, 52, 29, BLUE, 3)


def label(x, y, s, c=INK, n=39):
    w = font(n, 0).measureText(s) + 52
    box(x - w / 2, y - n - 13, w, n + 32, c, r=5)
    center(s, x, y, n, PAPER)


def voyage(t, follow=False):
    k = out(t, -0.31, 0.5)
    with move(976 + 45 - 14 * t, 546, 1.16 - 0.134 * k + 0.012 * t, 5 - 4 * k - 0.6 * t):
        with move(-960, -540):
            chart(t)
            route = path(
                [(392, 731), (449, 337, 736, 240, 1005, 390), (1138, 465, 934, 577, 1084, 694)], False
            )
            end = smooth(t, 0.37, 2.16)
            prog = smooth(t, 1.05, 3.08)
            pm = sk.PathMeasure(route, False)
            if end > 0:
                cv.drawPath(segs(route, end), paint(WHITE, 16))
                cv.drawPath(segs(route, end), paint(BLUE, 9))
            pin(1084, 694, BLUE, pop(t, 1.92, 2.22), t)
            q = smooth(t, 2.34, 3.01)
            for j in (1, 2):
                arc(
                    1512,
                    504,
                    93 + j * 37 + 19 * sin(4 * t),
                    t * 46 + j * 204,
                    t * 46 + j * 204 + 255 * q,
                    RED,
                    4,
                    0.53,
                )
            token(1512, 504, 103 * pop(t, 2.31, 2.9), 3, t, 10 * sin(2 * t))
            if t > 2.91:
                label(1512, 683, "雾海巨鱿", INK, 35)
            token(632 + 148 * prog, 821 + 53 * prog, 75, 2, t)
            u = pm.getPosTan(pm.getLength() * prog)[0]
            if not follow:
                token(u.x(), u.y(), 92, 0, t, 10 * sin(3.1 * t) * sin(pi * prog))
            v = pm.getPosTan(pm.getLength() * end)[0]
            cursor(
                v.x() + 4 + 80 * smooth(t, 2.18, 2.49),
                v.y() + 1 + 55 * smooth(t, 2.18, 2.49),
                1.12 * out(t, 0.22, 0.51) * (1 - smooth(t, 2.18, 2.54)),
                0.47,
            )
            spark(1512, 504, 175, RED, (t - 2.56) * 1.55, 8)
    maphud(t)


def editor(t):
    with move(960, 540, 1.07 + 0.045 * smooth(t, 0, 3), -0.6):
        with move(-960, -540):
            chart(4 + t)
            box(-500, -500, 3040, 2240, DARK, a=0.62)
            token(1084, 694, 102, 0, t)
            token(1512, 504, 118, 3, t, 5 * sin(t * 2))
            label(1512, 313, "难度 15", INK, 41)
            label(1084, 872, "风铃", BLUE, 38)
            p = smooth(t, 1.25, 2.26)
            q = path([(1167, 661), (1280, 529, 1419, 554)], False)
            dash(segs(q, p), WHITE, 6, 13, 18, -t * 69)
            if p > 0:
                circ(1512, 504, 141 * p, SUN, 5)
                for i in range(4):
                    a = TAU * i / 4 + 0.3 * t
                    curve(
                        [
                            polar(1512, 504, 172, a - 0.065),
                            polar(1512, 504, 141, a),
                            polar(1512, 504, 172, a + 0.065),
                        ],
                        SUN,
                        7,
                    )
    k = out(t, -0.25, 0.52)
    with move(-965 * (1 - k), 0):
        poly([(0, 0), (1001, 0), (882, 1080), (0, 1080)], INK)
        poly([(0, 0), (990, 0), (870, 1080), (0, 1080)], PAPER)
        txt("行动编辑器", 99, 137, 56, BLUE)
        line(416, 91, 416, 138, INK, 2, 0.34)
        txt("可选自动化", 452, 134, 41, INK)
        rise("拼出你的招式", 89, 291, 122, INK, t, -0.1, 0.046, 4)
        circ(856, 274, 20 * pop(t, 0.33, 0.57), RED)
        box(100, 364, 705, 103, INK)
        txt("破浪", 137, 438, 61, WHITE)
        for i in range(3):
            circ(716 + 24 * i, 418, 6, PAPER)
        rows = [
            ("选择目标", "单体目标", NAVY, 0),
            ("投掷检定", "敏捷 +2", BLUE, 0),
            ("如果命中", "", SUN, 0),
            ("移动棋子", "击退", RED, 1),
        ]
        for j, (s, v, c, indent) in enumerate(rows):
            q = pop(t, 0.39 + 0.39 * j, 0.94 + 0.39 * j)
            if q <= 0:
                continue
            w = 705 - 60 * indent
            x, y = 100 + 60 * indent, 484 + 119 * j
            px = x + (1 - q) * 330
            with move(px, y + 16 * (1 - q)):
                if indent:
                    curve([(-32, -16), (-32, 52), (-3, 52)], INK, 6)
                box(6, 7, w, 101, INK)
                box(0, 0, w, 101, c)
                box(0, 0, w, 101, INK, 4)
                ink = INK if c == SUN else PAPER
                for a in range(2):
                    for b in range(3):
                        circ(30 + a * 12, 39 + 12 * b, 3.4, ink)
                txt(s, 74, 67, 48, ink)
                if v:
                    box(w - 238, 15, 217, 71, WHITE)
                    center(v, w - 130, 64, 39, INK)
                else:
                    arrow(w - 61, 52, INK, 0.9, 90)
    # The cast is the next beat, not an extra fake control in the editor.
    q = pop(t, 2.12, 2.61)
    if q > 0.01:
        with move(1300, 783, q):
            box(9, 9, 383, 129, INK)
            box(0, 0, 383, 129, SUN)
            box(0, 0, 383, 129, INK, 5)
            center("破浪", 151, 87, 63)
            arrow(301, 65, INK, 1.31)
    q = smooth(t, 2.23, 3.14)
    cursor(1812 - q * 246, 1012 - 153 * q, 1.26 * out(t, 2.15, 2.46), max(0, 1 - abs(3.32 - t) * 9))
    spark(1566, 859, 122, SUN, (t - 3.32) * 1.77)
    ring(1566, 859, 169, PAPER, (t - 3.32) * 2.2)


def unit(x):
    return x / np.linalg.norm(x)


def dodecahedron():
    # A 3D solid projected onto the print, so the numbers rotate with their facets.
    phi = (1 + sqrt(5)) / 2
    vs = [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    vs.extend(np.roll((0, i / phi, j * phi), k) for i in (-1, 1) for j in (-1, 1) for k in range(3))
    points = np.array(vs) / sqrt(3)
    faces = {}
    for eq in ConvexHull(points).equations:
        ids = tuple(np.where(abs(points @ eq[:3] + eq[3]) < 1e-6)[0])
        faces[ids] = eq[:3]
    frames = []
    for indices, normal in sorted(faces.items()):
        p = points[list(indices)]
        m = p.mean(axis=0)
        v = unit(m - p[0])
        u = unit(np.cross(v, normal))
        a = np.arctan2((p - m) @ v, (p - m) @ u)
        frames.append((p[a.argsort()], np.stack([u, v, normal]), m))
    positions = np.array([F[2] for F in frames])
    opposite = np.argmin(positions @ positions.T, axis=1)
    assert len(frames) == 12
    return frames, opposite


D12, OPPOSITE = dodecahedron()


def rotation(a, b, c):
    x = np.array([[1, 0, 0], [0, cos(a), -sin(a)], [0, sin(a), cos(a)]])
    y = np.array([[cos(b), 0, sin(b)], [0, 1, 0], [-sin(b), 0, cos(b)]])
    z = np.array([[cos(c), -sin(c), 0], [sin(c), cos(c), 0], [0, 0, 1]])
    return z @ y @ x


def dice(t, x, y, r, c, value, sgn):
    p = out(t, -0.24, 2.18)
    spin = (1 - p) * TAU * 1.69
    if t >= 2.13:
        spin += 0.17 * sin((t - 2.13) * 18) * max(0, 1 - (t - 2.13) / 0.48) ** 2
    orient = rotation(sgn * 0.76 * spin, spin * 0.93, (0.54 * sgn) * spin) @ D12[0][1]
    numbers = [None] * 12
    remaining = [value] + [v for v in range(1, 7) if v not in (value, 13 - value)]
    for i in range(12):
        if numbers[i] is not None:
            continue
        n = remaining.pop(0)
        numbers[i] = n
        numbers[OPPOSITE[i]] = 13 - n
    for j in (2, 1, 0):
        rr = r * (1 + j * 0.029)
        with move(x - sgn * j * 31 * (1 - p), y + j * (10 + 6 * (1 - p))):
            for i, (points, axes, mid) in enumerate(D12):
                axes2 = axes @ orient.T
                u, v, n = axes2
                if n[2] < 1e-5:
                    continue
                pp = (points @ orient.T)[:, :2] * rr
                if j > 0:
                    poly(pp, INK if j == 1 else PAPER, INK if j == 1 else PAPER, 8)
                    continue
                shade = n @ np.array([-0.37, -0.7, 0.63])
                col = (
                    mix(c, WHITE, max(0, shade - 0.38) * 0.42)
                    if shade > 0.4
                    else mix(c, INK, 0.4 * (0.45 - shade))
                )
                if i == 0:
                    col = c
                poly(pp, col, WHITE, 5)
                if n[2] > 0.09:
                    mx, my = (orient @ mid)[:2] * r
                    with move():
                        cv.concat(
                            sk.Matrix.MakeAll(
                                *[float(b) for b in (u[0], v[0], mx, u[1], v[1], my, 0, 0, 1)]
                            )
                        )
                        nf = int(r * (0.51 if i == 0 else 0.35))
                        center(str(numbers[i]), 0, 0.37 * nf, nf, WHITE, 2)
                        if numbers[i] in (6, 9):
                            line(-nf * 0.16, nf * 0.48, nf * 0.16, nf * 0.48, PAPER, 5)


def roll(t):
    div = 960 + 73 * sin(t * 3) * (1 - out(t, 1, 2.1))
    box(0, 0, W, H, BLUE)
    poly([(div + 121, -2), (W, -2), (W, H), (div - 121, H)], "#D93026")
    line(div + 121, -10, div - 121, H + 10, PAPER, 10)
    for j in range(2):
        sgn = 1 - 2 * j
        k = out(t, -0.25 + j * 0.11, 0.72 + j * 0.11)
        x = 960 - sgn * (463 + 498 * (1 - k)) + 120 * sin(t * 3.4) * sgn * (1 - out(t, 0.6, 2.1))
        y = 503 - 66 * abs(sin(t * 5.6 + j * 0.77)) * (1 - clip(t / 2)) - 0.5 if t < 2 else 503
        c = BLUE if not j else "#DF342A"
        r = (251 + 33 * sin(t * 5) * (1 - out(t, 0.5, 1.3))) * (0.84 + 0.16 * k)
        for d in range(2):
            rr = 302 + 26 * d + 38 * (1 - out(t, 0.1, 2))
            circ(x, y, rr, WHITE, 2, 0.4)
            for i in range(3):
                a = t * sgn * 72 + d * 21 + 120 * i
                arc(x, y, rr, a, a + 18, SUN if i == 0 else WHITE, 5)
            for i in range(6):
                a = (t * 0.47 + d * 0.11) * sgn + i * TAU / 6
                circ(*polar(x, y, rr, a), 4, WHITE)
        dice(t - j * 0.092, x, y, r, c, (11, 5)[j], sgn)
        p = out(t, -0.09 + j * 0.2, 0.43 + j * 0.2)
        center(("希望", "恐惧")[j], 960 - sgn * 463, 135 + 46 * (1 - p), 97, WHITE, a=p, weight=4)
        spark(x, y, 355, SUN, (t - 2.09 - j * 0.09) * 1.55, 14)
        ring(x, y, 346, WHITE, (t - 2.07 - j * 0.09) * 1.85)
        for i in range(4):
            a = t * 0.21 + TAU * i / 4 + 0.23
            xx, yy = polar(960 - sgn * 463, 491, 388, a)
            if abs(yy - 514) < 258:
                shine(xx, yy, 28 * (0.73 + 0.19 * sin(i + t * 4)), SUN)
    before = 1 - smooth(t, 1.69, 2.1)
    if before:
        with move(960, 939 + 104 * (1 - before)):
            box(-274, -73, 548, 120, INK)
            center("掷骰中…", 0, 10, 60, PAPER)
    p = pop(t, 1.92, 2.38)
    if p > 0.001:
        with move(960, 942, p):
            box(-513, -76, 1050, 146, INK)
            box(-525, -88, 1050, 146, PAPER)
            box(-525, -88, 1050, 146, INK, 6)
            for i, (s, c) in enumerate(
                [("11", BLUE), ("+", INK), ("5", RED), ("+", INK), ("2", INK), ("=", INK), ("18", INK)]
            ):
                k = pop(t, 2.1 + i * 0.064, 2.35 + i * 0.064)
                if not k:
                    continue
                x = (i - 3) * 135
                if i == 6:
                    box(x - 85, -77, 170, 124, SUN)
                center(s, x, 18 + 14 * (1 - k), 91 if i == 6 else 83, c, 2, a=k)


def blast(t, x, y, finish):
    # Hand-animated impact: curved spray, rotating print rays, halftone and sparks.
    if t <= 0 or t >= finish:
        return
    u = t / finish
    for i in range(2):
        a = (0.1 + 0.9 * u) * TAU + i * pi
        arc(x, y, 247 * out(u, 0, 0.63), a * 57.3, a * 57.3 + 167, WHITE, 20 * (1 - u), 1 - u * u)
    for j in range(39):
        a = j * TAU / 39 + 0.1 * sin(j * 303)
        r = (235 + 175 * (0.5 + 0.5 * sin(311 * j))) * out(u, 0, 0.74)
        r0 = r * smooth(u, 0.04, 0.94)
        c = (BLUE, WHITE, SUN, WHITE, SKY, WHITE)[j % 6]
        pts = [
            polar(x, y, r0, a),
            polar(x, y, r0 + 0.41 * (r - r0), a - 0.06),
            polar(x, y, r, a + 0.052),
            polar(x, y, r0 + 0.43 * (r - r0), a + 0.062),
        ]
        poly(pts, c, a=clip(1.28 - 1.38 * u))
        if not j % 3:
            shine(*polar(x, y, 1.21 * r, a), 38 * (1 - u), c, t * 118)
        for n in range(4):
            circ(*polar(x, y, r * (1 + 0.061 * n), a), 8 * (1 - u) * (1 - n * 0.2), c)
    circ(x, y, 131 * (1 - smooth(u, 0.18, 0.51)), PAPER)


def success(t):
    k = out(t, -0.31, 0.39)
    hit = 0.69
    q = smooth(t, hit, hit + 0.72)
    impact = clip(1 - (t - hit) / 0.47) if t > hit else 0
    dx = impact * sin(44 * t) * 24
    with move(
        960 + dx, 540 + dx * 0.48, 1.23 - 0.18 * k + 0.1 * sin(t * 0.94), 1.4 * sin(t * 2) + 2 * impact
    ):
        with move(-1206, -557):
            chart(t + 6)
            box(-510, -420, 3180, 2190, DARK, a=0.35 * (1 - out(t, 0.8, 2.55)))
            x, y = 1502 + 404 * q, 500 - 159 * q
            token(x, y, 113, 3, t, 66 * q + 7 * sin(3 * t))
            token(882 + 329 * smooth(t, 1.64, 3.94), 684 - 231 * smooth(t, 1.64, 3.94), 112, 0, t)
            token(614 + 297 * smooth(t, 1.89, 4.06), 784 - 162 * smooth(t, 1.89, 4.06), 81, 2, t)
            if t <= 1.18:
                for j in range(6):
                    s = t - j * 0.027
                    q1 = smooth(s, -0.12, hit)
                    q0 = smooth(s, 0.25, hit + 0.19)
                    h = (j - 2) * 23
                    p = path([(987, 668), (1287, 772 + h, 1228, 320 + h, 1520, 508 + h * 0.33)], False)
                    if q1 > q0:
                        cv.drawPath(
                            segs(p, q1, q0),
                            paint((BLUE, ICE, SKY, BLUE, WHITE, SUN)[j], (81, 32, 26, 21, 13, 8)[j]),
                        )
            blast(t - hit, 1512, 504, 1.29)
    p = pop(t, 0.36, 0.84)
    if p > 0.01:
        u = 1 - smooth(t, 2.11, 2.43)
        with move(620 - 1340 * (1 - u), 221, p, -3):
            box(-410, -90, 891, 166, INK)
            box(-423, -104, 891, 166, SUN)
            box(-423, -104, 891, 166, INK, 6)
            center("带着希望，命中！", 44, 17, 100, INK, weight=3)
            spark(452, -40, 137, PAPER, (t - 0.73) * 1.49, 7)
    q = out(t, 1.96, 2.67)
    if q:
        with move(0, 315 * (1 - q)):
            poly([(-20, 776), (1940, 722), (1940, 1150), (-20, 1150)], INK)
            with move(960, 958, 1, -1.6):
                center("故事，交给你们。", 41, 0, 122, WHITE, weight=4)
                shine(-590, -47, 45, SUN, t * 23)
                shine(602, -47, 45, SUN, t * 23)


# Every cut is keyed to the next downbeat; tokens and seas bridge the shots.
SCENES = [intro, invitation, sheet, voyage, editor, roll, success, ending]


def frame(t):
    idx = min(7, int(t // 4))
    transition = int((t + 0.31) // 4)
    a = t - 4 * transition
    if transition < 1 or transition > 7 or a < -0.31 or a > 0.31:
        SCENES[idx](t - 4 * idx)
        return
    k = smooth(a, -0.31, 0.31)
    if transition == 1:
        intro(a + 4)
        x, y = 1528, 316
        r = k * 1920
        circ(x, y, r, SUN)
        circ(x, y, r * 0.975, PAPER)
        with mask(sk.Path.Circle(x, y, r * 0.94)):
            invitation(a)
    elif transition == 2:
        invitation(4 + a, True)
        x = lerp(-360, 2020, k)
        poly([(-500, -5), (x + 341, -5), (x, H + 5), (-500, H + 5)], SUN)
        with mask(path([(-500, -5), (x + 246, -5), (x - 95, H + 5), (-500, H + 5)])):
            sheet(a, True)
        q = smooth(a, -0.28, 0.56)
        token(lerp(960, 1232, q), lerp(741, 261 - 5 * a, q), lerp(148, 89, q), 0, a, 18 * sin(pi * q))
    elif transition == 3:
        sheet(4 + a, True)
        x = lerp(1232, 427, k)
        y = lerp(241, 732, k) - 159 * sin(k * pi)
        r = 1760 * k
        circ(x, y, r + 12, BLUE)
        circ(x, y, r, PAPER)
        with mask(sk.Path.Circle(x, y, r * 0.96)):
            voyage(a, True)
        token(x, y, 89 + 75 * sin(k * pi), 0, a, 360 * k)
    elif transition == 4:
        voyage(4 + a)
        y = lerp(-291, 1375, k)
        poly([(-4, -320), (1924, -320), (1924, y - 240), (-4, y + 61)], BLUE)
        with mask(path([(-4, -320), (1924, -320), (1924, y - 289), (-4, y + 12)])):
            editor(a)
    elif transition in (5, 6):
        opening = transition == 6
        if opening:
            roll(a + 4)
        else:
            editor(4 + a)
        w = 1170 * k
        if opening:
            p = [(1081 - w, -2), (1081 + w, -2), (839 + w, H + 2), (839 - w, H + 2)]
            if k > 0:
                poly(p, PAPER, PAPER, 18)
                with mask(path(p)):
                    success(a)
        else:
            edges = sk.Path()
            edges.addPath(path([(-300, -3), (w, -3), (w - 242, 1083), (-300, 1083)]))
            edges.addPath(path([(W + 300, -3), (W + 300, 1083), (W - w, 1083), (W - w + 242, -3)]))
            cv.drawPath(edges, paint(PAPER, 28))
            with mask(edges):
                roll(a)
    else:
        success(4 + a)
        y = lerp(H + 285, -314, k)
        for i, c in enumerate((PAPER, SKY, BLUE, DARK)):
            wave(t * 2, y - 126 + 62 * i, 71, 2051, c, 115, i * 0.27)
        pp = [(x, y + 155 + 55 * sin(0.003 * x + k * 3)) for x in range(-28, 2001, 27)]
        with mask(path(pp + [(2000, 1400), (-28, 1400)])):
            ending(a)


def render(filename, *, start=0, duration=LENGTH, width=W, fps=FPS, crf=20, rate="slow"):
    global cv
    height = width * 9 // 16
    pixels = np.empty((height, width, 4), dtype=np.uint8)
    info = sk.ImageInfo.Make(
        width, height, sk.ColorType.kBGRA_8888_ColorType, sk.AlphaType.kPremul_AlphaType
    )
    surface = sk.Surface.MakeRasterDirect(info, pixels)
    cv = surface.getCanvas()
    cv.scale(width / W, width / W)
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-s",
        f"{width}x{height}",
        "-pix_fmt",
        "bgra",
        "-r",
        str(fps),
        "-i",
        "-",
        "-an",
        "-vf",
        "scale=out_color_matrix=bt709,format=yuv420p",
        "-colorspace",
        "bt709",
        "-color_trc",
        "bt709",
        "-color_primaries",
        "bt709",
        "-c:v",
        "libx264",
        "-threads",
        "6",
        "-preset",
        rate,
        "-crf",
        str(crf),
        "-movflags",
        "+faststart",
        filename,
    ]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as enc:
        for i in range(round(duration * fps)):
            frame(start + i / fps)
            surface.flushAndSubmit()
            enc.stdin.write(pixels)
            if i % (4 * fps) == 0:
                print(f"{start + i / fps:5.1f}s", flush=True)
        enc.stdin.close()
        if enc.wait():
            raise RuntimeError("FFmpeg failed")


if __name__ == "__main__":
    render("visuals.mp4")
