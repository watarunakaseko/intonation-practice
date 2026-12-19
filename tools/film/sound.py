"""Original score, mix, and timed text. All stems share a 48 kHz timeline."""

import json
import numpy as np
from scipy import signal
import soundfile as sf
from common import (
    D,
    HERE,
    FILM,
    END,
    lines,
    PHRASE,
    P,
    take,
    BEAT,
    COUNT,
    SCORE,
    CHANGE,
    PULSE,
    RHYTHM,
    BALANCE,
)

S = 48000
N = S * END
rng = np.random.default_rng(442)


def rms(x):
    return np.sqrt(np.mean(x * x))


def stereo(x):
    return np.column_stack((x, x))


def score():
    # "Listen Again", B flat major, 100 bpm. Rests leave the app its own tuning.
    chords = [
        (34, 53, 57, 60, 62),
        (33, 53, 55, 60, 65),
        (31, 53, 58, 62, 69),
        (39, 55, 58, 62, 65),
        (38, 53, 58, 60, 65),
        (36, 51, 55, 58, 62),
        (39, 55, 58, 62, 65),
        (41, 55, 58, 60, 63),
        (31, 53, 58, 62, 65),
        (36, 51, 55, 58, 62),
        (41, 53, 57, 60, 67),
    ]
    keys = np.zeros((N, 2), np.float32)
    bed = keys.copy()

    def note(t, n, v, d, pan=0.5, kind="piano"):
        start = round(t * S)
        u = np.arange(min(N - start, round((d + 0.65) * S))) / S
        f = 442 * 2 ** ((n - 69) / 12)
        ph = 2 * np.pi * f * u
        if kind == "piano":
            y = (
                np.sin(ph)
                + 0.28 * np.sin(2.002 * ph) * np.exp(-u * 2)
                + 0.095 * np.sin(3.006 * ph) * np.exp(-u * 4)
                + 0.15 * np.sin(5.018 * ph) * np.exp(-u * 12)
                + 0.013 * rng.normal(size=u.size) * np.exp(-u * 220)
            )
            y *= np.exp(-u * (0.94 + f / 1600)) * (1 - np.exp(-u * 600))
        elif kind == "pad":
            y = (np.sin(ph - 0.5 * np.sin(9 * u)) + np.sin(ph * 1.002) + 0.2 * np.sin(2 * ph)) / 2
            y *= np.minimum(1, u / 0.42)
        elif kind == "bass":
            y = (
                (np.sin(ph) + 0.38 * np.sin(2 * ph) + 0.15 * np.cos(3 * ph))
                * np.exp(-u * 1.6)
                * (1 - np.exp(-u * 118))
            )
        elif kind == "brush":
            y = np.diff(rng.normal(size=u.size), prepend=0) * np.exp(-u * 33) * np.minimum(1, u * 400)
        else:
            y = np.sin(ph + 7 * (1 - np.exp(-u * 43))) * np.exp(-u * 19) * np.minimum(1, u * 530)
        y *= v * np.exp(-np.maximum(u - d, 0) * (14 if kind != "pad" else 10))
        a = keys if kind == "piano" else bed
        a[start : start + len(y)] += y[:, None] * np.sqrt([1 - pan, pan])

    # The same rising and returning figure grows from solo into ensemble.
    sections = [
        (0, [0, 3, 7, 0, 4, 5, 7, 2, 4, 3, 7, 0, 1, 3, 7]),
        (15, [0]),
        (24, [10]),
        (34, [5, 7]),
        (41, [3, 4, 5, 7]),
        (46, [2, 3, 0, 5, 7, 0, 10]),
        (57, [3]),
        (60, [0, 4, 3, 7, 2, 8, 9, 10, 0, 4, 5, 3, 7, 0, 0]),
    ]
    for first, changes in sections:
        for j, h in enumerate(changes):
            bar = first + j
            t = 2.4 * bar
            b, *voicing = chords[h]
            pulse = bar < 11 or 48 <= bar < 52 or 60 <= bar <= 70
            for i, n in enumerate(voicing):
                if j % 2 == 0 or i != 3:
                    note(t + 0.012 * i, n, 0.21, 1.85, 0.28 + 0.14 * i)
                if bar not in (0, 1, 2, 74):
                    note(t, n, 0.093, 1.96, 0.72 - 0.15 * i, "pad")
            note(t, b, 0.78, 1.64, kind="bass")
            if pulse:
                note(t + 1.51, b + 12, 0.32, 0.58, kind="bass")
                for i in range(8):
                    note(t + 0.3 * i + 0.006 * (i % 2), 35, 0.031 if i % 2 else 0.011, 0.15, 0.6, "brush")
                for off in (0, 1.2):
                    note(t + off, 35, 0.28, 0.22, kind="kick")
            if j and bar not in (2, 74):
                for i, ix in enumerate(([1, 3, 2], [3, 2, 0])[bar % 2]):
                    note(t + [0.89, 1.49, 2.08][i], voicing[ix], 0.23, 0.63, 0.36 + 0.14 * i)
    for bar, line in [
        (2, [65, 67, 69, 72]),
        (4, [70, 72, 74, 72, 70]),
        (10, [69, 72, 77]),
        (12, [74, 72, 70]),
        (46, [70, 72, 74, 72, 70]),
        (50, [67, 70, 72]),
        (63, [72, 70, 69, 65]),
        (67, [65, 67, 69, 72]),
        (71, [70, 72, 74, 72, 70]),
        (73, [65, 69, 72, 74]),
        (74, [70]),
    ]:
        for j, n in enumerate(line):
            note(2.4 * bar + BEAT * j, n, 0.395, 1.1 if j == len(line) - 1 else 0.57, 0.54)
    # Short stereo room, deterministic early reflections and a diffuse tail.
    for c in range(2):
        u = np.arange(S * 2) / S
        ir = rng.normal(size=len(u)) * np.exp(-4.1 * u)
        ir[:800] = 0
        ir = signal.sosfilt(signal.butter(2, 4800, fs=S, output="sos"), ir)
        ir *= 0.24 / np.linalg.norm(ir)
        ir[2050 + c * 1300] += 0.12
        wet = signal.oaconvolve(keys[:, c], ir.astype(np.float32))[:N]
        bed[:, c] += keys[:, c] + wet
    return bed


def automate(x, points):
    for (a, g), (b, h) in zip(points, points[1:]):
        i, j = round(a * S), round(b * S)
        x[i:j] *= np.linspace(g, h, j - i)[:, None]


def stamp(t):
    ms = round(t * 1000)
    return f"00:{ms // 60000:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"


def narration():
    track = np.zeros((N, 2), np.float32)
    captions = []
    for i, (t, s) in enumerate(lines):
        y, r = sf.read(D / f"voice/{i:02}.wav")
        y = signal.resample_poly(y, S, r)
        y = signal.sosfilt(signal.butter(2, 76, fs=S, btype="highpass", output="sos"), y)
        y *= 0.119 / rms(y)
        a = round(t * S)
        track[a : a + len(y)] = stereo(y)
        until = lines[i + 1][0] if i + 1 < len(lines) else END
        assert t + len(y) / S < until, s
        end = min(until - 0.05, t + len(y) / S + 0.47)
        captions.append((t, end, s))
    sounds = [
        (39.6, 42.9, "［鍵盤で聴く五つの音］"),
        (53.6, CHANGE, "［平均律の和音］"),
        (CHANGE, 57.35, "［純正律の和音］"),
        (62.45, 63.95, "［フルートの基準音］"),
        (74.15, 76.75, "［拍と、その間のクリック］"),
        (87.6, 91.2, "［１回目の演奏・合成音］"),
        (95, 98.6, "［録音を再生］"),
        (107.8, 111.4, "［２回目の演奏・合成音］"),
        (COUNT, SCORE, "［音声カウントイン］いち、に、さん、し"),
        (SCORE, 134.68, "［基礎合奏の鍵盤とクリック］"),
    ]
    captions = [(a, min([b] + [t for t, _, _ in sounds if a < t]), s) for a, b, s in captions] + sounds
    captions.sort()
    assert all(a < b and (not i or captions[i - 1][1] <= a) for i, (a, b, s) in enumerate(captions))
    (D / "cues.json").write_text(json.dumps(captions, ensure_ascii=False))
    vtt = "WEBVTT\n\n" + "\n\n".join(f"{stamp(a)} --> {stamp(b)}\n{s}" for a, b, s in captions) + "\n"
    (FILM / "captions.vtt").write_text(vtt)
    (HERE / "narration.md").write_text(
        "# ULTRA TUNE 紹介動画｜ナレーション原稿\n\n音声合成　VOICEVOX Nemo（女声1）\n\n"
        + "\n\n".join(f"**{stamp(t)[3:8]}**　{s}" for t, s in lines)
        + "\n"
    )
    return track


def application():
    x = np.zeros((N, 2), np.float32)

    def add(t, key, duration, level, start=0, fade=0.065, attack=0.002):
        file = D / "shots" / key / "output.wav" if not key.endswith(".wav") else P / key
        y, r = sf.read(file)
        i = round(t * S)
        j = round(start * r)
        n = round(S * duration)
        y = signal.resample_poly(y[j : j + round(r * duration) + 1], S, r)[:n]
        assert len(y) == n and rms(y) > 0.001, (key, len(y), n)
        y *= min(level / rms(y), 0.53 / abs(y).max())
        for a, ramp in ((y, attack), (y[::-1], fade)):
            size = round(ramp * S)
            a[:size] *= np.sin(np.linspace(0, np.pi / 2, size)) ** 2
        x[i : i + n] += stereo(y)

    def onset(key):
        # Measure the first attack of this take; the CDP frames can arrive
        # late even while audio samples stay evenly spaced.
        y, r = sf.read(D / "shots" / key / "output.wav")
        assert r == S and np.max(abs(y)) > 0.006
        return int(np.argmax(abs(y) > 0.006) * 10000 / r) / 10000

    def phrase(at, level):
        for i, k in enumerate(PHRASE):
            add(at + i * BEAT, f"piano{k}.wav", 0.6 if i < 4 else 1.2, level, fade=0.035 if i < 4 else 0.17)

    phrase(0, 0.078)
    add(3.6, "pulse.wav", 1.2, 0.043, attack=0)
    phrase(39.6, 0.092)
    # Keep a continuous reference across both temperaments, use two stable
    # regions in the recorded take to avoid a transport slew at the edit.
    add(46.4, "chord", 2, 0.045, onset("chord"))
    add(48.4, "chord", 1.52, 0.05, 3.26, fade=0.26, attack=0.027)
    add(53.6, "chord", 1.8, 0.092, 6.52, fade=0.014, attack=0.022)
    add(CHANGE, "chord", 1.93, 0.092, 9.86, fade=0.13, attack=0.014)
    add(62.45, "band", 1.48, 0.074, round(onset("band"), 3), fade=0.18)
    add(PULSE, "pulse.wav", 9.6, 0.036, attack=0)
    add(RHYTHM, "rhythm", 4.45, 0.043, onset("rhythm"), fade=0.065, attack=0)
    add(87.6, "demo0.wav", 3.6, 0.101)
    for n, at in [(0, 95), (1, 107.8)]:
        add(at, f"take{n}.wav", 3.6, 0.101, take(n)["start"])
    add(COUNT, "score", 9, 0.082, onset("score"), fade=0.155, attack=0)
    add(BALANCE, "mix", 5.15, 0.05, onset("mix") + 3, fade=0.17, attack=0)
    automate(
        x,
        [
            (67.2, 1.15),
            (67.9, 0.65),
            (73.65, 0.65),
            (74.05, 1.3),
            (76.8, 1.3),
            (77.2, 1),
            (134.3, 1),
            (134.72, 0.5),
            (136.2, 0.5),
            (137, 1),
        ],
    )
    return x


def main():
    bg = score()
    bg *= 0.042 / rms(bg[: 20 * S])
    automate(
        bg,
        [
            (0, 1.08),
            (4.8, 1.12),
            (6.95, 1.45),
            (7.6, 0.73),
            (35.5, 0.73),
            (36, 0.56),
            (38.88, 0),
            (57.6, 0),
            (58, 0.66),
            (59.5, 0.66),
            (60.1, 0),
            (81.6, 0),
            (82.6, 0.7),
            (86.4, 0.7),
            (87.52, 0),
            (98.6, 0),
            (99.4, 0.68),
            (106.3, 0.68),
            (107.66, 0),
            (111.41, 0),
            (112.1, 0.67),
            (124.6, 0.75),
            (127.1, 0),
            (136.7, 0),
            (137.2, 0.71),
            (138.75, 0),
            (144, 0),
            (144.42, 0.77),
            (168.7, 0.77),
            (170.4, 1.34),
            (173, 1.34),
            (173.68, 0.72),
            (178.9, 0.72),
            (179.98, 0),
            (180, 0),
        ],
    )
    tracks = {"narration": narration(), "bgm": bg, "app": application()}
    x = sum(tracks.values())
    # Smooth peak protection only on peaks above -4.7 dBFS.
    hot = np.abs(x) > 0.58
    x[hot] = np.sign(x[hot]) * (0.58 + 0.255 * np.tanh((np.abs(x[hot]) - 0.58) / 0.255))
    print("peak protection", round(hot.mean() * 100, 3), "%")
    for name, stem in dict(tracks, mix=x).items():
        print(name, rms(stem), abs(stem).max())
        sf.write(D / (name + ".wav"), stem, S, subtype="PCM_24")


if __name__ == "__main__":
    main()
