"""Composite the screencasts on a 30 fps clock, with vector typography and diagrams."""

from bisect import bisect_right
from functools import lru_cache
from math import pi, sin, cos
import json
import sys
import subprocess
import tempfile
import os
import numpy as np
import skia as sk
from PIL import Image
import cairosvg
from common import ROOT, D, FILM, story, cuts, takes, END, FPS, purpose, data

W, H = 1920, 1080
surface = sk.Surface(W, H)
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
    c.drawString(s, x - (w / 2 if align == "center" else w if align == "right" else 0), y, ft, paint(col, a))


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
art = sk.Image.open(str(ROOT / "materials/performance-cycle/standard.webp"))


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
    return surface.makeImageSnapshot()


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
        text("音楽学習支援Web教材", 960, 214, 44, teal)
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


def heading(tag, title, t):
    u = out((t + 0.02) / 0.42)
    box(88, 52, 8, 68, 4, teal, u)
    text(tag, 124, 103, 32, teal, "left", u, limit=392)
    text(title, 561 + 32 * (1 - u), 107, 51, ink, "left", u, limit=942)
    picture(logo, 1540, 56, 285)


def panel(x, y, w, h, r=24):
    for i in range(1, 6):
        box(x - i * 2, y + 2, w + 4 * i, h + 6 * i, r + 2 * i, navy, 0.022)
    box(x - 4, y - 4, w + 8, h + 8, r + 4, white)


def cycle(t):
    heading("音楽教材", "演奏のサイクル", t)
    x, y, w, h = 74, 170, 1040, 735
    panel(x, y, w, h)
    clip(x, y, w, h, 24)
    picture(art, x, y, w, h)
    c.restore()
    steps = ["楽譜の把握", "音のイメージ", "演奏の準備", "演奏", "聴いて確かめる"]
    paths = [0.12, 1.17, 3.49, 4.63, 5.55, 8.02]
    colors = [blue, 0xFFBC520C, 0xFF14764D, 0xFFB83955, 0xFF644798]
    for i, (label, col, start) in enumerate(zip(steps, colors, paths)):
        v = out((t - i * 0.09) / 0.45)
        y = 241 + 125 * i
        x = 1255 + 24 * (1 - v)
        u = out((t - start) / 0.38)
        if i < 4:
            rule(1255, y, 1255, y + 125, line, 6, v)
            rule(1255, y, 1255, y + 125 * ease((t - paths[i + 1] + 0.36) / 0.45), col, 6, v)
        if u:
            pulse = clamp((t - start) / 1.04)
            circle(x, y, 42 + 28 * pulse, col, (1 - pulse) * 0.55, 4)
        circle(x, y, 39, white, v)
        circle(x, y, 39, col, v, 3)
        circle(x, y, 39, col, u)
        text("0" + str(i + 1), x, y + 11, 30, white if u > 0.5 else col, a=v)
        text(label, x + 78, y + 16, 48, ink if u else muted, "left", v)
    # Close the cycle from listening back to the next reading.
    u = ease((t - 7.75) / 1.36)
    path = sk.Path()
    path.moveTo(1255, 785)
    path.cubicTo(1255, 885, 1800, 916, 1800, 725)
    path.lineTo(1800, 265)
    path.cubicTo(1800, 189, 1736, 190, 1648, 214)
    pm = sk.PathMeasure(path, False)
    if u:
        segment = sk.Path()
        pm.getSegment(0, pm.getLength() * u, segment, True)
        c.drawPath(segment, paint(teal, 0.73, 5))
        dot = pm.getPosTan(pm.getLength() * u)[0]
        circle(dot.x(), dot.y(), 10, teal)
        if u > 0.99:
            rule(1648, 214, 1673, 185, teal, 6)
            rule(1648, 214, 1685, 226, teal, 6)


def sync(t):
    heading("ULTRA BASICS", "端末間同期　｜　試験運用の模式図", t)
    y = 485
    for i, xc in enumerate([400, 1520]):
        u = out((t - 0.1 - i * 0.14) / 0.54)
        X = xc + (1 - u) * (110 if i else -110)
        box(X - 230, 215, 460, 557, 43, navy, u)
        box(X - 214, 231, 428, 520, 31, white, u)
        text(["ホスト", "参加端末"][i], X, 310, 40, blue, a=u)
        circle(X, y, 116, pale, u)
        circle(X, y, 116, teal, u, 4)
        for j in range(12):
            a = pi * j / 6
            rule(X + sin(a) * 94, y - cos(a) * 94, X + sin(a) * 103, y - cos(a) * 103, teal, 4, u)
        angle = pi * t * 0.95 + (1 - ease((t - 1.3) / 1.8)) * i * 1.6
        rule(X, y, X + sin(angle) * 81, y - cos(angle) * 81, blue, 8, u)
        rule(X, y, X - 42, y - 25, blue, 10, u)
        circle(X, y, 10, teal, u)
        text(["鍵盤", "クリック"][i], X, 700, 47, navy, a=u)
        if t > 4:
            z = ((t - 4) / 0.625) % 1
            circle(X, y, 117 + z * 37, teal, (1 - z) * 0.55, 5)
    for i in range(2):
        y = 440 + 78 * i
        x, b = (667, 1253) if not i else (1253, 667)
        u = out((t - 0.6 - i * 0.28) / 0.5)
        rule(x, y, lerp(x, b, u), y, blue, 4, 0.55)
        for s in (-1, 1):
            rule(b, y, b + (1 if i else -1) * 22, y + s * 13, blue, 4, u)
        circle(lerp(x, b, ((t - 0.65) / 1.58 + i * 0.3) % 1), y, 13, teal, u)
    text("時計差を補正", 960, 380, 49, teal, a=out((t - 0.75) / 0.52))
    text("発音時刻を予約", 960, 633, 49, blue, a=out((t - 2.7) / 0.58))
    text("各端末で音をつくり、同じ拍を目指す", 960, 888, 47, ink, a=out((t - 3.85) / 0.63))


def team(t):
    heading("開発と公開", "授業から、次の改善へ", t)

    def tile(x, y, a, b, v, w=334):
        panel(x - w / 2, y - 98, w, 196)
        text(a, x, y - 5, 45, navy, a=v, limit=w - 32)
        text(b, x, y + 56, 32, teal, a=v)

    items = [
        (298, 403, "音楽科教員", "課題を見つける", 0.15),
        (736, 403, "ChatGPT", "仕様を相談", 0.93),
        (1300, 403, "Codex", "開発・検証・修正", 3.05),
        (1300, 752, "GitHub", "変更を管理・統合", 4.92),
        (736, 752, "GitHub Pages", "正式公開", 6.52),
        (298, 752, "音楽科教員", "公開・実機を確認", 7.78),
    ]
    for i, (x, y, a, b, start) in enumerate(items):
        v = out((t - start) / 0.54)
        if i:
            X, Y = items[i - 1][:2]
            u = ease((t - start + 0.52) / 0.65)
            dx, dy = np.sign(x - X), np.sign(y - Y)
            X += dx * 183
            Y += dy * 112
            tx = x - dx * 183
            ty = y - dy * 112
            rule(X, Y, lerp(X, tx, u), lerp(Y, ty, u), teal, 6)
            if u > 0.9:
                for s in [-1, 1]:
                    rule(tx, ty, tx - 16 * dx + s * dy * 13, ty - 16 * dy + s * dx * 13, teal, 6)
        if v:
            tile(x, y + 32 * (1 - v), a, b, v)
    text("教員が指示文を渡す", 1018, 291, 31, teal, a=out((t - 2.1) / 0.46))
    text("PR・マージ", 1018, 650, 28, muted, a=out((t - 7.21) / 0.5))
    # Teacher-led iteration, distinct from automated delivery.
    v = out((t - 4.64) / 0.6)
    for j, s in enumerate(["通常開発", "の流れ"]):
        text(s, 1655, 525 + 65 * j, 46, teal, a=v)
    u = ease((t - 8.25) / 0.7)
    rule(298, 632, 298, 632 - 108 * u, blue, 5, u)
    for dx in (-13, 13):
        rule(298, 524, 298 + dx, 541, blue, 5, u)


@lru_cache(24)
def meta(name):
    return json.loads((D / "shots" / name / "meta.json").read_text())


@lru_cache(4)
def frame(name, j):
    pic = sk.Image.open(str(D / "shots" / name / f"{j:04}.jpg"))
    assert pic.width() == 1366 and pic.height() == (
        1250 if name == "song" else 1020 if name == "ear" else 810
    )
    return pic


def screen(k, t, dest, src, mark=True):
    name = takes.get(k, k)
    info = meta(name)
    ts = info["times"]
    j = max(0, bisect_right(ts, t) - 1)
    # The metronome repeats after four beats. Use the identical phase in
    # another bar to bridge dropped screencast frames, including beat number.
    if k == "metro" and t > 0.71:
        choices = [
            (abs(z - t - shift), i) for i, z in enumerate(ts) if z > 0.61 for shift in (-2.4, 0, 2.4, 4.8)
        ]
        j = min(choices)[1]
    x, y, w, h = dest
    cx, cy, sw = src
    sh = sw * h / w
    assert sh <= 810.01 and sw <= 1366.01, (k, src, sh)
    sx = max(0, min(1366 - sw, cx - sw / 2))
    sy = max(0, min(frame(name, j).height() - sh, cy - sh / 2))
    panel(x, y, w, h)
    clip(x, y, w, h, 23)
    img = frame(name, j)
    picture(img, x, y, w, h, 1, rect(sx, sy, sw, sh))
    if mark:
        for when, tx, ty in info["touch"]:
            u = (t - when) / 0.5
            if 0 <= u < 1:
                X, Y = x + w * (tx - sx) / sw, y + h * (ty - sy) / sh
                circle(X, Y, 23 + 32 * out(u), 0xFFE5791C, 1 - u, 6)
                circle(X, Y, 17, 0xFFF39B30, 0.65 * (1 - u))
    c.restore()


# Portrait crops pair one real instrument with a short editorial title.
portrait = {
    "home": (
        "音楽学習支援Web教材",
        ["授業と演奏指導", "から生まれた教材"],
        "練習メニュー",
        (683, 422, 1099),
        (683, 398, 1030),
    ),
    "material": (
        "音楽教材",
        ["音楽の仕組みを", "絵で捉える"],
        "教材ライブラリー",
        (683, 385, 1324),
        (690, 430, 1185),
    ),
    "tune": (
        "チューナー・音程判定",
        ["音の高さを", "目で確かめる"],
        "合成音での実演",
        (1034, 486, 680),
        (1034, 486, 620),
    ),
    "ear": ("ソルフェージュ", ["聴いた音を", "楽譜へ"], "単音聴音", (683, 494, 792), (683, 620, 758)),
    "rhythm": (
        "リズムトレーニング",
        ["音の長さと", "休符を感じる"],
        "押す時間でリズムを表現",
        (683, 560, 912),
        (683, 575, 868),
    ),
    "review": (
        "録音・振り返り",
        ["もう一度、", "自分の音を聴く"],
        "合成音での実演",
        (683, 440, 741),
        (685, 469, 696),
    ),
    "share": ("課題共有", ["同じ課題で", "学ぶ"], "共有リンクの作成", (684, 305, 658), (684, 370, 624)),
    "result": ("結果出力", ["学びの記録を", "手元に残す"], "画像・PDF", (684, 418, 768), (684, 422, 688)),
    "metro": (
        "メトロノーム",
        ["振り子で", "次の拍を予測"],
        "基本拍と細分拍",
        (683, 376, 503),
        (683, 325, 466),
    ),
    "mix": ("基礎合奏教材", ["ULTRA", "BASICS"], "全通し練習", (680, 325, 954), (680, 327, 932)),
}
wide = {
    "chord": ("単音・和音", (681, 577, 1115), (637, 477, 970)),
    "keys": ("鍵盤", (762, 706, 925), (815, 706, 810)),
    "scale": ("五線譜・音階", (683, 212, 1300), (699, 210, 1188)),
    "band": ("吹奏楽チューニング", (649, 436, 1170), (582, 595, 1100)),
    "song": ("授業・楽曲", (683, 338, 1342), (458, 343, 894)),
    "present": ("授業提示", (684, 402, 1132), (684, 460, 1082)),
    "faders": ("ULTRA BASICS", (881, 395, 682), (891, 451, 592)),
    "score": ("ULTRA BASICS", (570, 535, 1216), (361, 545, 677)),
}


def demo(k, t, dur, offset, title):
    s = t + offset
    a = ease(t / dur)
    reveal = out((t + 0.08) / 0.54)
    if k in portrait:
        label, rows, note, p, q = portrait[k]
        picture(logo, 104, 98, 365)
        text(label, 115, 337, 41, teal, "left", reveal)
        for j, row in enumerate(rows):
            v = out((t + 0.035 - j * 0.1) / 0.53)
            text(
                row,
                113,
                481 + j * 109 + 24 * (1 - v),
                82,
                navy,
                "left",
                v,
                "bold" if k == "mix" else "title",
                703,
            )
        rule(117, 666, 117 + 170 * reveal, 666, teal, 6)
        text(note, 117, 743, 37, blue, "left", reveal)
        dest = (912 + 25 * (1 - reveal), 69, 907, 802)
        if k == "metro":
            dest = (1052, 51, 599, 845)
        if k == "material":
            dest = (790, 157, 1068, 644)
        if k == "home":
            dest = (818, 116, 1022, 694)
        if k == "result":
            dest = (869, 186, 960, 568)
        if k == "ear":
            dest = (907, 66, 926, 827)
        if k == "share":
            dest = (941, 79, 820, 790)
        if k == "mix":
            dest = (817, 174, 1010, 599)
        screen(k, s, dest, tuple(lerp(i, j, a) for i, j in zip(p, q)))
    else:
        tag, p, q = wide[k]
        if k == "chord":
            title = "一つの音から、和音へ" if t < 3 else "平均律と純正律を聴き比べる"
            a = ease((t - 2.86) / 2.95)
        if k == "present":
            title = "みんなでリズムを読む"
        if k == "faders":
            title = "PA型ミキサーで音のバランスを調整"
        if k == "score":
            title = "指揮者用スコアで演奏の進み方を示す"
        heading(tag, title, t)
        dest = (128, 166, 1664, 730)
        if k == "faders":
            dest = (470, 160, 980, 745)
            a = ease((t - 1.71) / 1.46)
        if k == "score":
            a = ease((t - 1.2) / 3.95)
        if k == "band":
            a = ease((t - 1.5) / 0.91)
        if k == "song":
            a = ease((t - 0.3) / 2.5)
            dest = (105, 251, 1710, 514)
        if k == "keys":
            dest = (106, 291, 1708, 448)
        if k == "scale":
            dest = (115, 201, 1690, 639)
        if k == "present":
            dest = (155, 164, 1610, 729)
        screen(k, s, dest, tuple(lerp(i, j, a) for i, j in zip(p, q)))


cues = json.loads((D / "cues.json").read_text())


def subtitles(t):
    box(0, 946, W, 134, 0, navy)
    rule(0, 946, W * t / END, 946, sea, 6)
    for a, b, s in cues:
        if a <= t < b:
            text(s, 960, 1029, 48, white, limit=1745)
            break


def render(t):
    i = bisect_right([z[0] for z in cuts], t) - 1
    start, k, offset = cuts[i]
    u = t - start
    if k in ("open", "end"):
        hero(u, k == "end")
    else:
        bg(t)
        if k == "cycle":
            cycle(u)
        elif k == "sync":
            sync(u)
        elif k == "team":
            team(u)
        else:
            demo(
                k,
                u,
                cuts[i + 1][0] - start,
                offset,
                next(scene[2] for scene in reversed(story) if scene[0] <= t),
            )
    return u, k


def poster():
    hero(4.5, poster=True)
    still().resize((1152, 648), Image.Resampling.LANCZOS).save(FILM / "poster.jpg", quality=90, optimize=True)


def still():
    return Image.fromarray(surface.toarray()[:, :, 2::-1])


def proof():
    shots = [
        3,
        8.9,
        13.8,
        18,
        25.7,
        29,
        36.25,
        37.88,
        42,
        45.9,
        49.9,
        53.3,
        55.4,
        60.2,
        64.8,
        68,
        73.1,
        76.1,
        77,
        78.8,
        81.7,
        85.3,
        86.9,
        89.25,
        91.2,
        95.34,
        103.78,
        113.86,
        118,
    ]
    for i, t in enumerate(shots):
        if i % 12 == 0:
            board = Image.new("RGB", (1440, 1080), "white")
        u, k = render(t)
        if k not in ("open", "end"):
            subtitles(t)
        panel = still().resize((480, 270), Image.Resampling.LANCZOS)
        board.paste(panel, ((i % 3) * 480, (i % 12) // 3 * 270))
        if i % 12 == 11 or i == len(shots) - 1:
            board.save(D / f"board{i // 12}.jpg", quality=94)


def movie(target):
    args = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgra",
        "-s",
        "1920x1080",
        "-framerate",
        str(FPS),
        "-i",
        "-",
        "-i",
        str(D / "mix.wav"),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "21",
        "-threads",
        "2",
        "-g",
        "60",
        "-vf",
        "scale=out_color_matrix=bt709,format=yuv420p",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-movflags",
        "+faststart",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-metadata",
        "title=ULTRA TUNE｜音楽学習支援Web教材",
        "-metadata",
        "comment=音声合成 VOICEVOX Nemo",
        str(target),
    ]
    with subprocess.Popen(args, stdin=subprocess.PIPE) as process:
        for i in range(FPS * END):
            t = i / FPS
            if i and any((i - 1) / FPS < x <= t for x, *_ in cuts):
                last = surface.makeImageSnapshot()
            u, k = render(t)
            if i and t >= 7 and u < 0.22:
                c.drawImage(last, 0, 0, sample, paint(white, 1 - ease((u + 0.035) / 0.25)))
            if k not in ("open", "end"):
                subtitles(t)
            if i % 150 == 0:
                print(t, k, flush=True)
            process.stdin.write(memoryview(surface.toarray()))
        process.stdin.close()
        if process.wait() != 0:
            raise RuntimeError("Encoding failed")

    subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(target), "-f", "null", "-"], check=True)
    os.replace(target, FILM / "ultra-tune.mp4")


if __name__ == "__main__":
    poster()
    if "--proof" in sys.argv:
        proof()
    else:
        # Each encoder needs a private filename while moving its MP4 index.
        with tempfile.TemporaryDirectory(dir=FILM) as staging:
            from pathlib import Path

            movie(Path(staging) / "ultra-tune.mp4")
