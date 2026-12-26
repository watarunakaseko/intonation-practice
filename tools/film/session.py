"""A rehearsal from the player's seat. Photos stay still. Motion follows the audio and actual UI."""

import io, subprocess, sys
from functools import lru_cache
import cairosvg
import qrcode
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from common import D, ROOT, FPS, data, json
from practice import wavfile, np, S
from timeline import titles, closing

url = data["appUrl"]
size = (1920, 1080)
paper = Image.new("RGB", size, "#fffdf8")
ink = "#172b40"
gold = "#ffce75"
room, trio = [
    Image.open(D / (name + ".png")).convert("RGB").resize(size)
    for name in ("room", "trio")
]


def shade(photo, amount):
    return Image.blend(photo, Image.new("RGB", size, "#071727"), amount)


dark = shade(room.filter(ImageFilter.GaussianBlur(14)), 0.68)
group = shade(trio, 0.5)
logo = Image.open(
    io.BytesIO(cairosvg.svg2png(url=str(ROOT / "logo.svg"), output_width=1400))
)
intro = paper.copy()
intro.paste(logo, (260, 400), logo)
end = paper.copy()
small = logo.resize((1040, 209))
end.paste(small, (94, 284), small)
qr = qrcode.make(url, box_size=15, border=4).convert("RGB")
end.paste(qr, (1510 - qr.width // 2, 540 - qr.height // 2))


@lru_cache(None)
def font(px, style):
    return ImageFont.truetype(
        "/usr/share/fonts/opentype/noto/Noto" + style + "CJK-Bold.ttc", px, index=0
    )


def write(im, s, y, x=960, px=72, color="white", style="Serif"):
    ImageDraw.Draw(im).text((x, y), s, font=font(px, style), anchor="mm", fill=color)


write(end, closing, 575, 620, 61, ink)
write(end, url, 726, 620, 37, ink, "Sans")
write(group, "人物・背景は生成AIによる架空のイメージです", 943, px=44, style="Sans")
opening = shade(room, 0.18)
write(opening, "人物・背景は生成AIによる架空のイメージです", 930, px=46, style="Sans")
swing, replay = [
    np.array(json.loads((D / (s + ".json")).read_text())) for s in ("swing", "times")
]
pcm = wavfile.read(D / "mix.wav")[1].mean(axis=1) / 32768
# Peak envelope in 1/200 second bins. Strokes are editorial, never inside the app.
peaks = np.abs(pcm.reshape(-1, S // 200)).max(axis=1)


@lru_cache(180)
def ui(name, w):
    pic = Image.open(D / (name + ".png")).convert("RGB")
    return pic.resize((w, round(w * pic.height / pic.width)), Image.Resampling.LANCZOS)


def screen(im, name, y, w):
    pic = ui(name, w)
    im.paste(pic, (960 - w // 2, y - pic.height // 2))


def wave(im, start, duration, elapsed, y, h=126, color=gold):
    draw = ImageDraw.Draw(im)
    n = round(duration * 200)
    data = peaks[round(start * 200) : round(start * 200) + n]
    draw.line((240, y, 1680, y), fill="#849198", width=3)
    count = min(n, max(0, round(elapsed * 200)))
    for i in range(0, count, 3):
        x = 240 + round(i * 1440 / n)
        height = round(h * min(1, data[i : i + 3].max() * 1.7))
        draw.line((x, y - height, x, y + height), fill=color, width=6)
    if 0 < count < n:
        x = 240 + round(count * 1440 / n)
        draw.line((x, y - h - 18, x, y + h + 18), fill="white", width=4)


def frame(t):
    t = round(t, 6)
    if t >= 55:
        return end
    if t < 5:

        im = opening.copy()
        wave(im, 0, 4.5, t, 755, 94)
        if t > 4.5:
            return Image.blend(im, intro, (t - 4.5) * 2)
        return im
    if t < 9.5:
        return intro
    im = dark.copy()
    if t < 22.2:
        if 10.2 <= t < 11.87 or 16.2 <= t < 17.87:
            screen(im, "pitch", 338, 1120)
        elif 11.87 <= t < 16.2 or 17.87 <= t:
            write(im, "シ♭", 332, px=128)
        wave(im, 10.2, 10.8, t - 10.2, 648, 138)
    elif t < 32.4:
        u = round(min(t, 31.983333) - 22.2, 5) % 2.4
        if u > 2.39999:
            u = 0
        idx = np.abs(swing - u).argmin()
        screen(im, "swing" + str(idx), 365, 1032)
        screen(im, "beat" + str(int((u + 0.00001) / 0.6) % 4), 636, 1032)
        wave(im, round(t - u, 4), 2.4, u, 786, 64)
    elif t < 37.8:
        u = t - (32.4 if t < 34.8 else 34.8)
        screen(im, "staff" + str(int(0.59999 <= u < 1.19999)), 396, 1240)
        wave(im, 32.4 if t < 34.8 else 34.8, 2.4, u, 756, 76)
    elif t < 42:
        for x, note in [(393, "シ♭"), (693, "ド"), (1299, "シ♭")]:
            write(im, note, 323, x, px=78)
        wave(im, 39, 2.4, t - 39, 555)
    elif t < 44.95:
        idx = np.abs(replay - (t - 42.6 + 0.39)).argmin()
        screen(im, "replay" + str(idx), 486, 1280)
    elif t < 50.1:
        write(im, "映像での比較", 165, px=76, style="Sans")
        write(im, "1回目", 273, 334, px=64, color="#b5dbf0", style="Sans")
        wave(im, 39, 2.4, 2.4, 408, 97, "#b5dbf0")
        if t >= 47.15:
            write(im, "吹き直し", 578, 370, px=64, color=gold, style="Sans")
            wave(im, 47.4, 2.4, t - 47.4, 718, 97)
        ImageDraw.Draw(im).line((600, 530, 906, 530), fill=gold, width=7)
    else:
        im = group.copy()
        if t >= 52.2:
            wave(im, 52.2, 2.4, t - 52.2, 523, 112)
    for a, b, s in titles:
        if a <= t < b:
            write(im, s, 767 if t >= 50.1 else 916)
    return im


if __name__ == "__main__":
    if sys.argv[1:]:
        for t in sys.argv[1:]:
            frame(float(t)).resize((512, 288)).save(D / (t + ".jpg"), quality=92)
    else:
        proc = subprocess.Popen(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-s",
                "1920x1080",
                "-r",
                str(FPS),
                "-i",
                "-",
                "-i",
                str(D / "mix.wav"),
                "-c:v",
                "libx264",
                "-profile:v",
                "high",
                "-level",
                "4.2",
                "-threads",
                "4",
                "-preset",
                "veryfast",
                "-crf",
                "18",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                "-metadata",
                "comment=生成AIによる架空の人物・背景／オリジナル合成音",
                str(D / "new.mp4"),
            ],
            stdin=subprocess.PIPE,
        )
        for i in range(60 * FPS):
            if i % 300 == 0:
                print(i / FPS, flush=True)
            proc.stdin.write(frame(i / FPS).tobytes())
        proc.stdin.close()
        assert proc.wait() == 0
