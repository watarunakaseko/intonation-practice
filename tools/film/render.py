"""Composite the screencasts on a 60 fps clock, with vector typography and diagrams."""

from bisect import bisect_right
from functools import lru_cache
from math import pi, sin, cos
import json
import sys
import av
import soundfile as sf
from pathlib import Path
import subprocess
import tempfile
import os
import numpy as np
import skia as sk
from PIL import Image
import cairosvg
from common import (
    ROOT,
    D,
    FILM,
    story,
    P,
    PHRASE,
    take,
    PULSE,
    SCORE,
    COUNT,
    CHANGE,
    BEAT,
    BALANCE,
    RHYTHM,
    END,
    FPS,
    purpose,
    data,
)

W, H = 1920, 1080
pixels = np.empty((H, W, 4), np.uint8)
surface = sk.Surface.MakeRasterDirect(sk.ImageInfo.MakeN32Premul(W, H), pixels, W * 4)
c = surface.getCanvas()
ink, navy, blue, teal, sea, white = 0xFF172B40, 0xFF132F4A, 0xFF24558A, 0xFF007980, 0xFF58D4C6, 0xFFFFFFFF
pale, muted, line = 0xFFE0F2F2, 0xFF415E75, 0xFFC1D7E4


def paint(col, alpha=1, stroke=0):
    p = sk.Paint(AntiAlias=True, Color=col)
    p.setAlphaf(min(1, max(0, alpha)))
    if stroke:
        p.setStyle(sk.Paint.kStroke_Style)
        p.setStrokeWidth(stroke)
        p.setStrokeCap(sk.Paint.kRound_Cap)
    return p


def clamp(v):
    return min(1, max(0, v))


def ease(v):
    u = clamp(v)
    return u * u * (3 - 2 * u)


def out(v):
    return 1 - (1 - clamp(v)) ** 3


def lerp(a, b, u):
    return a + (b - a) * u


def rect(x, y, w, h):
    return sk.Rect.MakeXYWH(x, y, w, h)


def box(x, y, w, h, r, col, a=1, stroke=0):
    c.drawRoundRect(rect(x, y, w, h), r, r, paint(col, a, stroke))


def circle(x, y, r, col, a=1, stroke=0):
    c.drawCircle(x, y, r, paint(col, a, stroke))


def rule(x, y, X, Y, col, w=2, a=1):
    c.drawLine(x, y, X, Y, paint(col, a, w))


@lru_cache(None)
def face(f):
    family = "Serif" if f == "title" else "Sans"
    weight = "Regular" if f == "reg" else "Bold"
    return sk.Typeface.MakeFromFile(
        "/usr/share/fonts/opentype/noto/Noto" + family + "CJK-" + weight + ".ttc", 0
    )


@lru_cache(200)
def font(size, f):
    ft = sk.Font(face(f), size)
    ft.setSubpixel(True)
    ft.setHinting(sk.FontHinting.kNone)
    return ft


def text(s, x, y, size, col=ink, align="center", a=1, f="bold", limit=1800):
    ft = font(size, f)
    if ft.measureText(s) > limit:
        ft = font(int(size * limit / ft.measureText(s)), f)
    w = ft.measureText(s)
    c.drawString(
        s, x - (w / 2 if align == "center" else w if align == "right" else 0), y, ft, paint(col, a)
    )


sample = sk.SamplingOptions(sk.FilterMode.kLinear)


def picture(pic, x, y, w, h=None, alpha=1, src=None):
    h = h or w * pic.height() / pic.width()
    c.drawImageRect(
        pic, src or rect(0, 0, pic.width(), pic.height()), rect(x, y, w, h), sample, paint(white, alpha)
    )


def clip(x, y, w, h, r):
    c.save()
    c.clipRRect(sk.RRect.MakeRectXY(rect(x, y, w, h), r, r), doAntiAlias=True)


logo = sk.Image.MakeFromEncoded(
    sk.Data.MakeWithCopy(cairosvg.svg2png(url=str(ROOT / "logo.svg"), output_width=1600))
)
logo = logo.makeRasterImage()
artwork = Image.open(ROOT / "materials/performance-cycle/standard.webp").convert("RGBA")
artwork.thumbnail((1098, 810), Image.Resampling.LANCZOS)
art = sk.Image.fromarray(np.array(artwork), colorType=sk.ColorType.kRGBA_8888_ColorType)


def staff(t, y, a):
    for j in range(5):
        path = sk.Path()
        path.moveTo(-10, y + 29 * j)
        path.cubicTo(
            540,
            y + 29 * j - 205 + 40 * sin(0.85 * t),
            1220,
            y + 29 * j + 190 + 54 * cos(0.6 * t),
            1935,
            y + 29 * j - 90,
        )
        c.drawPath(path, paint(blue if j % 2 == 0 else teal, a, 2.3))
    for i in range(6):
        u = (0.031 * t + i / 6) % 1
        v = 1 - u
        x = -10 * v**3 + 3 * 540 * v * v * u + 3 * 1220 * u * u * v + 1935 * u**3
        yy = (
            y
            + 29 * [2, 0, 1, 3, 4, 2][i]
            + 3 * v * v * u * (-205 + 40 * sin(0.85 * t))
            + 3 * v * u * u * (190 + 54 * cos(0.6 * t))
            - 90 * u**3
        )
        c.save()
        c.translate(x, yy)
        c.rotate(-18)
        c.drawOval(rect(-16, -11, 32, 22), paint(teal if i % 2 else blue, a * 3.8))
        c.restore()


def gradient():
    p = sk.Paint()
    p.setShader(sk.GradientShader.MakeLinear([(0, 50), (1780, 1230)], [0xFFE3EFF8, 0xFFFBFDFD, 0xFFE0F2F1]))
    c.drawPaint(p)
    return sk.Image.fromarray(pixels.copy(), colorType=sk.ColorType.kBGRA_8888_ColorType)


wash = gradient()


def bg(t, hero=False):
    c.drawImage(wash, 0, 0)
    staff(t, 798 if hero else 763, 0.32 if hero else 0.14)
    if hero:
        staff(t + 6, 58, 0.095)


def hero(t, end=False, poster=False):
    bg(t, True)
    d = out((t - 0.12) / 1.19) if not (end or poster) else out((t + 0.22) / 0.86)
    h = out((t - 0.56) / 0.96) if not end else out(t / 0.86)
    w = 1260 + 32 * ease(t / 6)
    x = 960 - w / 2
    y = 284 + 14 * (1 - h)
    pivot = x + w * 0.094
    shift = (960 - pivot) * (1 - d)
    for i in range(3):
        u = (t * 0.37 + i / 3) % 1
        circle(pivot + shift, y + w * 0.1, 103 + 224 * u, teal, (1 - u) ** 2 * 0.44, 3)
    clip(x + shift - 4, y - 4, 0.188 * w + 4, w * 0.21, 0)
    picture(logo, x + shift, y, w, alpha=out((t + 0.03) * 3))
    c.restore()
    clip(x + w * 0.188, y - 4, w * 0.812 * h, w * 0.21, 0)
    picture(logo, x, y, w, alpha=h)
    c.restore()
    if poster:
        text("音楽を学ぶ過程を支える。", 960, 214, 44, teal)
    k = out((t - 0.64) / 0.65) if not end else out((t - 0.55) / 0.67)
    rule(960 - 90 * k, 555, 960 + 90 * k, 555, teal, 5, k)
    ft = font(54, "title")
    left = 960 - ft.measureText(purpose) / 2
    for i, s in enumerate(purpose):
        a = out((t - 0.64 - 0.039 * i) / 0.5) if not end else out((t - 0.6 - 0.018 * i) / 0.42)
        text(s, left, 662 + 23 * (1 - a), 54, ink, "left", a, "title")
        left += ft.measureText(s)
    if end:
        text(data["appUrl"], 960, 774, 34, blue, a=ease((t - 1.1) / 0.8))
        text(
            "ナレーション・日本語カウント　VOICEVOX Nemo",
            960,
            1006,
            30,
            muted,
            a=ease((t - 1.05) / 0.65),
            f="reg",
        )


night = 0xFF0A243D
gold = 0xFFEAAD56
cloud = 0xFFF6F9FD
cues = json.loads((D / "cues.json").read_text())
arcs = json.loads((P / "arms.json").read_text())
guides = json.loads((ROOT / "basics/conductor-guides.json").read_text())["measures"]


@lru_cache(35)
def load(file):
    pic = sk.Image.open(str(file))
    assert pic is not None, file
    return pic.makeRasterImage()


def pic(name):
    return load(P / (name + ".png"))


@lru_cache(None)
def reel(key):
    return sorted(
        (t, j) for j, t in enumerate(json.loads((D / "shots" / key / "meta.json").read_text())["times"])
    )


def frame(key, at):
    a = reel(key)
    k = max(0, bisect_right(a, (at, 10000)) - 1)
    return load(D / "shots" / key / f"{a[k][1]:04}.jpg")


def window(pic, x, y, w, h, cx, cy, width, r=18):
    height = width * h / w
    cx = max(width / 2, min(pic.width() - width / 2, cx))
    cy = max(height / 2, min(pic.height() - height / 2, cy))
    clip(x, y, w, h, r)
    picture(pic, x, y, w, h, src=rect(cx - width / 2, cy - height / 2, width, height))
    c.restore()


def ripple(x, y, dt, color=teal):
    u = clamp(dt / 0.65)
    if 0 < u < 1:
        circle(x, y, 15 + 85 * out(u), color, (1 - u) ** 2, 6)
        circle(x, y, 11, color, 1 - u)


def sub(t):
    for a, b, s in cues:
        if a <= t < b and s != purpose:
            size = 47 if "［" not in s else 39
            w = font(size, "bold").measureText(s) + 94
            box(960 - w / 2, 936, w, 96, 24, night, 0.96)
            text(s, 960, 1000, size, white)
            return


def label(s, dark=False):
    col = sea if dark else teal
    rule(91, 88, 145, 88, col, 6)
    text(s, 172, 103, 40, white if dark else ink, "left")


@lru_cache(144)
def pendulum(k):
    svg = arcs[k]["svg"]
    return sk.Image.MakeFromEncoded(
        sk.Data.MakeWithCopy(cairosvg.svg2png(bytestring=svg.encode(), output_width=1296))
    ).makeRasterImage()


def metro(t, solo=False):
    j = round(t * FPS)
    start = round(3.6 * FPS)
    w = 1370 if solo else 1130
    x = 960 - w / 2 if solo else 30
    c.clear(cloud)
    if not solo:
        label("拍の流れを感じる")
        text("4/4     •     100 BPM", 1810, 103, 37, blue, "right")
    picture(pendulum(j % 72 + (72 if j > start + 2 else 0)), x, 134 if solo else 206, w)
    picture(pic(f"beat{j//36%4}"), x + w / 2 - 412, 851 if solo else 814, 824)
    if not solo:
        i = max(0, min(24, round((t - 3.6) * 20)))
        picture(pic(f"fader{i:02}"), 1180, 318, 677)
        if 1 <= i < 24:
            y = 318 + 677 / 510 * (235 - 71 * 0.5 * (1 - cos(pi * i / 24)))
            circle(1432, y, 48, teal, 0.12)
            circle(1432, y, 42, teal, 0.7, 3)


def hands(k, position=0):
    name = "keys" if k is None else f"key{k}"
    # Crop to one octave of the full keyboard, including all three sounding keys.
    window(pic(name), 0, 0, W, H, 1905 + position, 240, 1000, 0)


def motif(u):
    # Five pitches on a real B-flat staff. This inset is editorial notation,
    # not an interactive app screen. Bb C D C Bb, quarter x4 and one half.
    color = white
    for i in range(5):
        rule(303, 365 + 44 * i, 1617, 365 + 44 * i, color, 2, 0.53)
    # Crop the clef and key signature from the scale.
    picture(clef(), 302, 253, 283)
    for i, k in enumerate(PHRASE):
        x = 690 + 210 * i
        y = 453 - 22 * k
        active = 0 <= u < 3.6 and min(4, int((u + 1e-7) / BEAT)) == i
        col = sea if active else white
        c.save()
        c.translate(x, y)
        c.rotate(-19)
        c.drawOval(rect(-27, -17, 54, 34), paint(col))
        if i == 4:
            c.drawOval(rect(-16, -10, 32, 20), paint(night))
        c.restore()
        rule(x - 24, y, x - 24, y + 119, col, 5)
        ripple(x, y, u - i * BEAT, sea)
    rule(1609, 365, 1609, 541, color, 4)
    rule(1618, 365, 1618, 541, color, 8)


def opening(t):
    if t < 0.6:
        hands(0, 20 * t)
    elif t < 1.2:
        window(pic("staff1"), 0, 0, W, H, 494, 237, 1050, 0)
    elif t < 1.8:
        hands(2, -32 * (t - 1.2))
    elif t < 2.4:
        window(pic("staff1"), 0, 0, W, H, 601, 241, 1030, 0)
    elif t < 3.6:
        hands(0, 76 * ease(t - 2.4))
    elif t < 4.8:
        metro(t - 3.6, True)
    elif t < 5.4:
        window(pic("graph0"), 0, 0, W, H, 550 + 380 * (t - 4.8), 204, 776, 0)
    elif t < 6:
        page = pic("score")
        window(page, 0, 0, W, H, 1030 + 140 * (t - 5.4), 4160, 1550, 0)
    else:
        hero(t - 6)


def team(t):
    bg(t)
    picture(logo, 90, 76, 388)
    text("音楽の授業から、教材を育てる。", 92, 337, 76, ink, "left", f="title")
    entries = [
        ("音楽科教員", "課題を見つける"),
        ("ChatGPT", "相談・設計"),
        ("Codex", "実装・検証"),
        ("GitHub", "変更の管理"),
        ("GitHub Pages", "教材を公開"),
    ]
    for i, (name, role) in enumerate(entries):
        v = t - 0.94 * i - 0.62
        a = out(v / 0.68)
        x = 240 + 360 * i
        if i:
            rule(x - 311, 566, x - 311 + 262 * ease((v + 0.6) / 0.83), 566, teal, 4, 0.5)
        circle(x, 566, 40 * a, navy if i == 0 else teal)
        circle(x, 566, 49 * a, teal, 0.23, 2)
        text(str(i + 1), x, 581, 39, white, a=a)
        text(name, x, 704 + 20 * (1 - a), 45, ink, a=a)
        text(role, x, 776 + 20 * (1 - a), 35, muted, a=a)
    # A teacher remains the author and returns to the classroom for evaluation.
    v = out((t - 5.4) / 0.9)
    box(1337, 85, 480, 83, 42, navy, v)
    text("授業で確かめ、改善へ", 1577, 140, 35, white, a=v)


def cycle(t):
    c.clear(night)
    stages = [
        ("楽譜の把握", 0.5),
        ("音のイメージ", 1.85),
        ("演奏の準備", 3.1),
        ("演奏", 5.0),
        ("聴いて確かめる", 6.14),
    ]
    text("演奏のサイクル", 394, 159, 61, white, f="title")
    # Follow the clockwise order of the original printed material.
    center = (388, 533)
    r = 237
    circle(*center, r, white, 0.2, 4)

    def point(u):
        return center[0] + r * sin(2 * pi * u / 5), center[1] - r * cos(2 * pi * u / 5)

    idx = int(np.searchsorted([s for _, s in stages], [t], side="right")[0]) - 1
    phase = np.interp(t, [0] + [s for _, s in stages] + [8, 11.6], [-0.18, 0, 1, 2, 3, 4, 5, 10])
    path = sk.Path()
    for k in range(141):
        x, y = point(k / 140 * max(0, min(phase, 5)))
        if k:
            path.lineTo(x, y)
        else:
            path.moveTo(x, y)
    c.drawPath(path, paint(sea, 1, 5))
    for j, (_, at) in enumerate(stages):
        x, y = point(j)
        circle(x, y, 36, sea if t >= at else blue)
        text(str(j + 1), x, y + 14, 37, night if t >= at else white)
    circle(*point(phase), 13, gold)
    text(stages[max(0, idx)][0] if t < 8 else "次の表現へ", 388, 552, 49, white, limit=360)
    w = 1098
    x = 1310 - w / 2 + round(170 * (1 - out(t / 0.82)))
    y = 500 - w * art.height() / art.width() / 2
    clip(x, y, w, w * art.height() / art.width(), 22)
    picture(art, x, y, w)
    c.restore()


def imagine(t):
    if t < 46:
        c.drawImage(wash, 0, 0)
        u = t - 39.6
        label("音をイメージする")
        i = min(4, int((u + 1e-7) / BEAT))
        n = PHRASE[i] if 0 <= u < 3.6 else None
        w = 1586
        picture(pic("staff" if n is None else "staff" + str(n)), 167, 164, w)
        v = ease((t - 37.55) / 1.36)
        y = 617 + 260 * (1 - v)
        if v:
            window(pic("keys" if n is None else "key" + str(n)), 170, y, 1580, 280, 1880, 269, 1440, 14)
            if n is not None:
                ripple(170 + 1580 * ([1821, 1952, 2040][n] - 1160) / 1440, y + 78, u - i * BEAT)
        return
    if t < 49.92:
        c.clear(cloud)
        label("ひとつの音が、和音になる")
        u = 0 if t < 46.4 else 1 if t < 48.4 else 4
        window(frame("chord", u), 64, 197, 1792, 677, 683, 559, 1356)
        ripple(1157, 833, t - 46.4)
        ripple(960, 441, t - 48.4)
        return
    c.clear(night)
    label("同じ和音を、二つの響きで", True)
    on = t >= CHANGE
    for j, s in enumerate(("平均律", "純正律")):
        x = 540 + 840 * j
        a = 0.9 if j == on else 0.33
        text(s, x, 321, 85, white, a=a, f="title")
        rule(x - 200, 382, x + 200, 382, sea if not j else gold, 6, a)
    # Keep the real selected tuning, note, and chord mode together.
    window(frame("chord", 10.36 if on else 6.4), 120, 476, 1680, 390, 683, 460, 1350)
    if 53.6 <= t < 57.33:
        x = 540 if not on else 1380
        rule(
            x - 200,
            382,
            x - 200 + 400 * clamp((t - (CHANGE if on else 53.6)) / (1.93 if on else 1.8)),
            382,
            white,
            7,
        )


@lru_cache(None)
def rhythm_marks():
    # The app lights a blue dot on every beat. Sample the four dots in
    # the recorded 1366x810 viewport; reject a missed beat or a new layout.
    changes = []
    previous = 0
    for stamp, j in reel("rhythm"):
        with Image.open(D / "shots/rhythm" / f"{j:04}.jpg") as img:
            row = np.array(img.crop((600, 602, 767, 603)))[0]
        xs = np.where((row[:, 0] < 70) & (row[:, 2] > 150))[0]
        beat = round((xs.mean() - 25) / 38) + 1 if len(xs) > 9 else 0
        if beat != previous:
            changes.append((beat, stamp))
            previous = beat
    assert [k for k, _ in changes] == [1, 2, 3, 4] * 2 + [0], "Check beat marks and retake rhythm"
    marks = [stamp for _, stamp in changes]
    marks[-1] = round(marks[-1] - 1 / FPS, 2)
    return marks


def prepare(t):
    if t < 63.98:
        c.clear(cloud)
        label("目指す音を聴く")
        window(frame("band", 2.3 if t >= 62.45 else 1.3), 56, 177, 1808, 706, 683, 565, 1125)

    elif t < PULSE:
        c.clear(night)
        label("同じ音名を低い音域で　／　チューナーに合成音を入力", True)
        window(frame("tune", 0.9 + t - 63.98), 244, 155, 1432, 741, 1035, 494, 654)
    elif 76.8 <= t < RHYTHM:
        window(frame("rhythm", 0), 0, 0, W, H, 683, 463, 897, 0)
    elif t < 76.8:
        metro(t - PULSE)
    elif t < RHYTHM + 40 / 9:
        # The demo moves through eight beats at 108 bpm. The first visible
        # frame of each beat was logged separately (CDP and PCM time differ).
        marks = rhythm_marks()
        at = np.interp((t - RHYTHM) * 1.8, range(9), marks)
        window(frame("rhythm", at + 0.00001), 0, 0, W, H, 683, 463, 897, 0)
    else:
        window(frame("rhythm", 5.42), 0, 0, W, H, 683, 463, 897, 0)


@lru_cache(None)
def clef():
    # Match a 44-pixel staff to the app's original treble clef and key.
    src = Image.open(P / "staff.png").convert("L").crop((13, 38, 296, 412))
    a = np.full((src.height, src.width, 4), 255, np.uint8)
    a[:, :, 3] = 255 - np.asarray(src)
    return sk.Image.fromarray(a, colorType=sk.ColorType.kRGBA_8888_ColorType)


@lru_cache(None)
def envelope(n):
    x, r = sf.read(P / f"take{n}.wav")
    i = round(take(n)["start"] * r)
    return np.array([np.max(abs(a)) for a in np.array_split(x[i : i + round(3.6 * r)], 168)]) * 310


def wave(n, x, y, w, u, zoom=1):
    yvals = envelope(n)
    rule(x, y, x + w, y, white, 1, 0.3)
    for i, h in enumerate(yvals):
        d = x + i * w / len(yvals)
        h = h * zoom
        rule(
            d, y - h, d, y + h, sea if i / len(yvals) <= u else white, 5, 1 if i / len(yvals) <= u else 0.28
        )
    if 0 < u < 1:
        rule(x + w * u, y - 112 * zoom, x + w * u, y + 112 * zoom, gold, 4)


def graph(n, t, x, y, w):
    z = take(n)
    # SVG viewBox 330 x 150, xMidYMid meet inside the recorded CSS bounds.
    g = pic(f"graph{n}")
    h = w * g.height() / g.width()
    s = h / 150
    left = x + (w - 330 * s) * 0.5
    picture(g, x, y, w)
    if 0 <= t < 3.6:
        a, b = z["cursor"]
        at = left + (a + (b - a) * (t + z["start"])) * s
        rule(at, y + 8 * s, at, y + 137 * s, 0xFFD17A16, 2 * s)
    return left, s


def reflect(t):
    c.clear(night)
    if t < 87.6:
        label("どんなフレーズにしたい？", True)
        motif(-1)
        # Trace a breath over all five notes without implying a playback cursor.
        a = sk.Path()
        for i in range(round(150 * ease((t - 84) / 3.35)) + 1):
            u = i / 150
            if not i:
                a.moveTo(650, 280)
            else:
                a.lineTo(650 + 900 * u, 280 - 100 * sin(pi * u))
        c.drawPath(a, paint(gold, 1, 4))
    elif t < 91.6:
        label("ひと息で演奏する　／　合成音を録音", True)
        u = t - 87.6
        c.save()
        c.translate(0, -100)
        motif(u)
        c.restore()
        wave(0, 298, 634, 1324, u / 3.6, 0.83)
        window(pic("record0"), 254, 760, 1412, 140, 1338, 146, 2676, 12)
    elif t < 95:
        c.drawImage(wash, 0, 0)
        label("録音を聴き返す")
        q = out((t - 91.6) / 2.7)
        window(pic("review0"), 242, 169, 1436, 710, 720, 760 + 590 * q, 1420)
    elif t < 104.87:
        c.clear(cloud)
        label("録音を聴き返す　／　音程の記録")
        left, s = graph(0, t - 95, 63, 214, 1794)
        # Circle only the original measured samples; no invented graph values.
        a, b = take(0)["cursor"]
        x = left + (a + (b - a) * (1.5 + take(0)["start"])) * s
        u = ease((t - 98.7) / 0.46)
        box(x - 29 * s, 214 + 39 * s, 58 * s, 33 * s, 18, teal, u * 0.075)
        box(x - 29 * s, 214 + 39 * s, 58 * s, 33 * s, 18, teal, u, 4)
        text("３番目の音", x, 298, 39, teal, a=u)
    elif t < 111.45:
        label("音のつながりを変えてみる", True)
        u = t - 107.8
        for i, name in enumerate(["１回目", "２回目"]):
            y = 338 + 338 * i
            text(name, 200, y + 22, 53, white)
            if i == 0 or u >= 0:
                wave(i, 391, y, 1370, 1 if i == 0 else u / 3.6)
            else:
                rule(391, y, 1761, y, white, 2, 0.26)
                for j, k in enumerate(PHRASE):
                    x = 391 + 1370 * j / 6
                    a = out((u + 2.88 - 0.43 * j) / 0.5)
                    circle(x, y - 42 * k, 15 * a, sea)
                    if j:
                        rule(
                            x - 1370 / 6,
                            y - 42 * PHRASE[j - 1],
                            x - 1370 / 6 * (1 - a),
                            y - 42 * lerp(PHRASE[j - 1], k, a),
                            sea,
                            3,
                            a,
                        )
        text("録音の波形　／　合成音", 1786, 862, 31, pale, "right")
    else:
        c.clear(cloud)
        label("二つの録音を見比べる")
        for n in (0, 1):
            y = 137 + 383 * n
            text(["１回目", "２回目"][n], 243, y + 210, 47, blue)
            graph(n, -1, 414, y, 1142)
        at = 414 + 1142 * 0.48
        box(at - 66, 140, 135, 745, 19, teal, 0.094 * ease(t - 111.45))


def score_view(t):
    if t < 0:
        u = t + 3
        shot = frame("score", 0 if u < 0 else 0.86 + 0.75 * int(u / 0.75))
        c.clear(cloud)
        if u < 0:
            label("指揮者用スコアを開く")
            window(shot, 50, 164, 1820, 739, 683, 281, 1363)
        else:
            # Show the actual app count, switching at each scheduled beat.
            window(shot, 56, 82, 1808, 803, 683, 303, 1364)

        return
    page = pic("score")
    c.clear(white)
    label("指揮者用スコア　／　ロングトーン")
    # Piecewise timing from the same PDF coordinates as basics/ui.mjs guideX.
    bar = 1 + int(t / 3)
    meta = guides[str(bar)]
    assert meta["page"] == 6
    x = np.interp(t % 3 / 0.75, *zip(*meta["points"])) * page.width()
    y0 = page.height() * meta["box"][1]
    y1 = page.height() * meta["box"][3]
    width = 1664
    y = 4111
    ht = width * 734 / 1820
    window(page, 50, 150, 1820, 734, 1050, y, width, 0)
    gx = 960 + (x - 1050) * 1820 / width
    rule(
        gx,
        150 + 734 * clamp((y0 - y + ht / 2) / ht),
        gx,
        150 + 734 * clamp((y1 - y + ht / 2) / ht),
        0xFF0048C4,
        4,
        0.74,
    )
    for j in range(4):
        circle(1510 + 82 * j, 87, 15, blue if j == int(t / 0.75) % 4 else line)


def network(t):
    c.clear(night)
    label("端末間同期　／　試験運用の模式図", True)
    text("同じ拍で、音を分担する。", 960, 257, 69, white, f="title")
    for j in range(2):
        x = 408 + 1088 * j
        box(x - 238, 373, 476, 373, 38, white)
        text(["ホスト", "参加端末"][j], x, 448, 37, muted)
        text(["鍵盤", "クリック"][j], x, 676, 51, ink)
        if j:
            for k in range(4):
                circle(x - 102 + k * 68, 550, 18, teal if int(t / 0.6) % 4 == k else line)
        else:
            for n in range(8):
                box(
                    x - 140 + n * 35,
                    492,
                    34,
                    112,
                    5,
                    teal if n in [0, 2, 4] and t % 0.6 < 0.44 else pale,
                    1,
                )
                box(x - 140 + n * 35, 492, 34, 112, 5, ink, 1, 2)
                if n in [0, 1, 3, 4, 5]:
                    box(x - 116 + n * 35, 492, 20, 67, 2, ink)
        circle(x, 795, 12 + 17 * (1 - t % 0.6 / 0.6), sea, 1 - t % 0.6 / 0.6)
    for j in range(2):
        y = 525 + j * 68
        rule(687, y, 1233, y, white, 3, 0.24)
        p = ((t - 0.35 * j) / 1.2) % 1
        circle(687 + 546 * (1 - p if j else p), y, 13, sea if j else gold)
    text("時計差を測る", 960, 462, 41, sea)
    text("再生時刻を共有", 960, 697, 41, sea)
    text("それぞれの端末で音を生成", 960, 861, 39, white)


def together(t):
    if t < 119.1:
        c.clear(night)
        text("一人の気づきから、", 960, 357, 82, white, f="title")
        text("仲間との音楽づくりへ。", 960, 514, 82, white, a=out((t - 115.79) / 0.9), f="title")
        for j in range(3):
            a = out((t - 115.2 - 0.52 * j) / 1.35)
            x = 960 + (j - 1) * 417 * a
            circle(x, 738, 92, sea, a * 0.16)
            circle(x, 738, 92, sea, a, 3)
            text(["個人", "パート", "合奏"][j], x, 754, 42, white, a=a)
    elif t < 123.95:
        c.clear(cloud)
        label("ULTRA BASICS　／　同じ出だしをつくる")
        u = t - 119.1
        if u < 1.48:
            window(frame("basics", 0), 117, 148, 1686, 739, 683, 292, 1013)
            ripple(960, 379, u - 1.04)
        else:
            window(frame("basics", 0.68), 100, 153, 1720, 751, 683, 342, 943 - 13 * ease((u - 1.48) / 0.61))
    elif t < 136.2:
        score_view(t - SCORE)
    elif t < BALANCE:
        c.drawImage(wash, 0, 0)
        label("聴くバランスを変えてみる")
        window(frame("mix", 0), 103, 165, 1714, 723, 683, 342, 944)
    elif t < 144:
        c.clear(cloud)
        label("鍵盤の音を下げ、仲間の音に耳を澄ます")
        u = t - BALANCE
        window(frame("mix", 3.69 + u), 241, 148, 1438, 748, 903, 424, 491)
        if 1.8 < u < 3.8:
            ripple(676, 490, u - 1.86)
    else:
        network(t - 144)


def extend(t):
    if t < 158.55:
        c.clear(night)
        label("音楽を、カレーにたとえると。", True)
        times = [151.2, 153.6, 156]
        for j in range(3):
            im = load(ROOT / f"materials/curry-music/images/0{(1,2,5)[j]}.jpg")
            x = 341 + 619 * j
            u = out((t - times[j] + 0.15) / 0.73)
            w = 557 + 42 * u
            h = w * im.height() / im.width()
            y = 512 - h / 2 + 65 * (1 - u)
            clip(x - w / 2, y, w, h, 18)
            picture(im, x - w / 2, y, w, alpha=0.27 + 0.73 * u)
            c.restore()
    elif t < 160.95:
        c.clear(cloud)
        label("課題を共有する")
        u = t - 158.55
        window(frame("share", 1.75 if u >= 1.08 else 0.88), 373, 153, 1174, 748, 683, 405, 886)
        ripple(667, 707, u - 0.84)
    elif t < 162.98:
        c.clear(night)
        label("全員で同じ楽譜を見る　／　授業提示", True)
        window(frame("share", 2.4), 110, 148, 1700, 742, 683, 341, 1129)
    elif t < 165.88:
        c.clear(cloud)
        label("自分の練習を振り返る")
        window(load(P / "export0.jpg"), 210, 185, 1500, 686, 1366, 936, 1470)
    else:
        c.clear(night)
        w = 1114
        picture(art, 72, 76, w)
        text("次は、", 1286, 402, 69, sea, "left", f="title")
        text("どう表現する？", 1286, 539, 69, white, "left", a=out((t - 166.65) / 1.1), f="title")
        rule(1286, 620, 1286 + 493 * ease((t - 166.8) / 1.22), 620, sea, 4)


def ending(t):
    u = t - 170.4
    j = int((u + 1e-7) / BEAT)
    if j == 0:
        window(pic("staff0"), 0, 0, W, H, 510, 237, 1050, 0)
    elif j == 1:
        hands(1)
    elif j == 2:
        window(pic("graph1"), 0, 0, W, H, 670, 193, 778, 0)
    elif j == 3:
        window(pic("score"), 0, 0, W, H, 973, 4130, 1450, 0)
    else:
        hero(u - 2.4, end=True)


def render(t):
    if t < 6:
        opening(t)
    elif t < 13.4:
        hero(t - 6)
    elif t < 24:
        team(t - 13.4)
    elif t < 36:
        cycle(t - 24)
    elif t < 60:
        imagine(t)
    elif t < 84:
        prepare(t)
    elif t < 115.2:
        reflect(t)
    elif t < 151.2:
        together(t)
    elif t < 170.4:
        extend(t)
    else:
        ending(t)
    sub(t)


chapters = [round(t * FPS) for t, *_ in story] + [END * FPS]


def hold(t):
    # Avoid re-rasterising identical holds. Every PTS is still encoded.
    key = next((a for a, b, s in cues if a <= t < b), None)
    if t >= 151.2 and t < 158.55:
        for j in (151.2, 153.6, 156):
            if j + 0.61 <= t < j + 2.24:
                return j, key
    if COUNT <= t < SCORE:
        return "count", int((t - COUNT) / 0.75), key
    for a, b in [
        (99.2, 104.87),
        (111.5, 115.2),
        (121.2, 123.95),
        (123.95, 127.2),
        (136.2, BALANCE),
        (158.55, 159.39),
        (160.06, 160.93),
        (160.95, 162.98),
        (162.98, 165.88),
        (168.25, 170.4),
        (36, 37.55),
        (43.22, 46),
        (46, 46.4),
        (47.1, 48.4),
        (49.1, 49.92),
        (49.92, 53.6),
        (57.34, 60),
        (60, 62.45),
        (62.45, 63.98),
        (76.8, RHYTHM),
        (82.75, 84),
    ]:
        if a <= t < b:
            return a, key
    if BALANCE <= t < 144 and not 1.8 < t - BALANCE < 2.6:
        return "mix", bisect_right(reel("mix"), (3.69 + t - BALANCE, 10000)), key
    if 63.98 <= t < PULSE:
        return "tune", bisect_right(reel("tune"), (0.9 + t - 63.98, 10000)), key
    return t


def encode(i):
    # Re-encode one chapter without cascading compression to the other eight.
    target = D / f"scene-{i}.mp4"
    with av.open(str(target), "w") as container:
        stream = container.add_stream("libx264", rate=FPS)
        stream.width = W
        stream.height = H
        stream.pix_fmt = "yuv420p"
        stream.options = {
            "preset": "veryfast",
            "crf": "21",
            "g": "120",
            "threads": "2",
            "level": "4.2",
            "x264-params": "colorprim=bt709:transfer=bt709:colormatrix=bt709",
        }
        last = None
        converter = av.video.reformatter.VideoReformatter()
        for j in range(chapters[i], chapters[i + 1]):
            key = hold(j / FPS)
            if key != last:
                render(j / FPS)
                f = converter.reformat(
                    av.VideoFrame.from_numpy_buffer(pixels, format="bgra"),
                    format="yuv420p",
                    dst_colorspace="ITU709",
                )
                last = key
            f.pts = j - chapters[i]
            for packet in stream.encode(f):
                container.mux(packet)
            if j % 300 == 0:
                print(j / FPS, flush=True)
        for packet in stream.encode():
            container.mux(packet)
    print("encoded", i, target.stat().st_size, flush=True)


def movie():
    (D / "chapters.txt").write_text("".join(f"file 'scene-{i}.mp4'\n" for i in range(len(story))))
    with tempfile.TemporaryDirectory(dir=FILM) as tmp:
        target = Path(tmp) / "ultra-tune.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "concat",
                "-i",
                D / "chapters.txt",
                "-i",
                D / "mix.wav",
                "-c:v",
                "copy",
                "-movflags",
                "+faststart",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-metadata",
                "title=ULTRA TUNE｜音楽を学ぶ過程を支える。",
                "-metadata",
                "comment=音声合成 VOICEVOX Nemo",
                target,
            ],
            check=True,
        )
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", target, "-f", "null", "-"], check=True)
        os.replace(target, FILM / "ultra-tune.mp4")


def still():
    return Image.fromarray(pixels[:, :, 2::-1])


if __name__ == "__main__":
    if "--proof" in sys.argv:
        times = [float(t) for t in sys.argv[2:]] or [t + 0.5 for t in range(0, END, 3)]
        for i in range(0, len(times), 9):
            collage = Image.new("RGB", (1440, 810))
            for j, t in enumerate(times[i : i + 9]):
                render(t)
                collage.paste(
                    still().resize((480, 270), Image.Resampling.LANCZOS), (j % 3 * 480, j // 3 * 270)
                )
            collage.save(D / f"board{i//9}.jpg", quality=93)
    elif "--assemble" in sys.argv:
        movie()
    else:
        hero(4.5, poster=True)
        still().resize((1152, 648), Image.Resampling.LANCZOS).save(
            FILM / "poster.jpg", quality=91, optimize=True
        )
        for i in list(map(int, sys.argv[1:])) or range(len(story)):
            encode(i)
        if len(sys.argv) == 1:
            movie()
