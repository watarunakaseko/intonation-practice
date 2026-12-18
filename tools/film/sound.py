"""Original score, mix, and timed text. All stems share a 48 kHz timeline."""

import json
import numpy as np
from scipy import signal
import soundfile as sf
from common import D, HERE, FILM, END, lines, cuts, takes

S = 48000
N = S * END
rng = np.random.default_rng(442)


def rms(x):
    return np.sqrt(np.mean(x * x))


def stereo(x):
    return np.column_stack((x, x))


def score():
    # "After the Breath", B flat major, 96 bpm. Rests leave the app its own tuning.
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

    # Varied inversions, broken chords and a five-note upper voice.
    for bar, h in enumerate(
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        + [None] * 8
        + [3, 4, 5, 7]
        + [None] * 3
        + [0, 1]
        + [None] * 3
        + [10]
        + [None] * 2
        + [3, 7]
        + [None] * 3
        + [8, 9, 4, 3, 5, 7, 10, 0, 0]
    ):
        if h is None:
            continue
        t = 2.5 * bar
        b, *voicing = chords[h]
        close = bar >= 46
        note(t, b, 1, 1.7, kind="bass")
        if not close:
            note(t + 1.565, b + 12, 0.46, 0.6, kind="bass")
        for i, n in enumerate(voicing):
            note(t + i * 0.023, n, 0.36 if not close else 0.5, 1.8, 0.22 + 0.18 * i)
            if bar != 47:
                note(t, n, 0.093, 2.04, i % 2 * 0.56 + 0.22, "pad")
        if not close:
            for j, index in enumerate(([1, 3, 2], [3, 2, 1])[bar % 2]):
                note(t + (0.94, 1.565, 2.187)[j], voicing[index], 0.265, 0.43, 0.58 - 0.1 * j)
        if 3 <= bar <= 9 or 19 <= bar <= 21 or 40 <= bar <= 44:
            for j in range(8):
                note(
                    t + 0.3125 * j + rng.uniform(0.001, 0.009),
                    35,
                    0.036 if j % 2 else 0.018,
                    0.14,
                    0.64,
                    "brush",
                )
            for j in (0, 1.25):
                note(t + j, 35, 0.34, 0.26, kind="kick")
    for bar, melody in [
        (0, [74, 77, 72]),
        (2, [70, 69, 65]),
        (6, [67, 70, 74]),
        (8, [77, 74, 70]),
        (20, [70, 72, 65]),
        (40, [67, 70, 74]),
        (42, [77, 74, 70]),
        (45, [72, 69, 65]),
        (46, [74, 77, 72]),
        (47, [70]),
    ]:
        for beat, p in zip((0.04, 0.94, 1.56), melody):
            note(bar * 2.5 + beat, p, 0.42, 0.86, 0.49)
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
        if i == 1:
            p = s.index("日々")
            q = s.index("課題")
            captions.extend([(t, 9.82, s[:p]), (9.82, 12.38, s[p:q]), (12.38, end, s[q:])])
        else:
            captions.append((t, end, s))
    change = 27.5 + json.loads((D / "shots/chord/meta.json").read_text())["touch"][-1][0] + 0.045
    captions += [
        (35.45, change, "［平均律の和音］"),
        (change, 38.98, "［純正律の和音］"),
        (64.63, 65.98, "［リズムの打鍵音とクリック］"),
        (83.04, 84.48, "［メトロノームの拍］"),
        (90.57, 93.64, "［音声カウントイン］いち、に、さん、し"),
        (97.68, 98.49, "［鍵盤とクリック］"),
    ]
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
    # Scale relative to the real take, preserving the app's rhythm and attacks.
    levels = {
        "chord": 0.068,
        "scale": 0.059,
        "keys": 0.042,
        "band": 0.038,
        "ear": 0.045,
        "rhythm": 0.054,
        "review": 0.031,
        "metro": 0.044,
        "score": 0.077,
    }
    for (a, k, t), (b, *_) in zip(cuts, cuts[1:]):
        if k not in levels:
            continue
        y, r = sf.read(D / "shots" / takes.get(k, k) / "output.wav")
        # Align capture latency against the first visible count, beat or note.
        # These are take-specific edits, never corrections to the app itself.
        if k in ("metro", "score"):
            frames = json.loads((D / "shots" / k / "meta.json").read_text())["times"]
            visual = frames[2] if k == "metro" else frames[3]
            t += np.argmax(np.abs(y) > 0.006) / S - visual
            assert 0 <= t < 0.6, (k, "review first beat and capture offset")
        n = round((b - a) * S)
        y = y[round(t * S) : round(t * S) + n]
        assert r == S and len(y) == n and rms(y) > 0.001, k
        y *= min(levels[k] / rms(y), 0.50 / max(abs(y)))
        y[:240] *= np.linspace(0, 1, 240)
        y[-9600:] *= np.linspace(1, 0, 9600)
        x[round(a * S) : round(b * S)] = stereo(y)
    automate(
        x,
        [
            (27.5, 0.49),
            (30.35, 0.49),
            (30.7, 0.55),
            (34.84, 0.55),
            (35.38, 1.67),
            (38.98, 1.67),
            (39, 1),
            (60.5, 0),
            (63.72, 0),
            (63.98, 0.57),
            (64.45, 1.24),
            (65.99, 1.24),
            (66, 1),
            (79.5, 0.75),
            (82.45, 0.75),
            (83, 1.2),
            (84.5, 1.2),
            (90, 1.42),
            (93.38, 1.42),
            (93.82, 0.52),
            (97.2, 0.52),
            (97.68, 1.22),
            (98.5, 1.22),
        ],
    )
    return x


def main():
    bg = score()
    bg *= 0.042 / rms(bg[: 20 * S])
    automate(
        bg,
        [
            (0, 1.6),
            (0.5, 1.6),
            (1.18, 0.75),
            (5.9, 0.75),
            (6.55, 1.35),
            (7.5, 0.68),
            (15, 0.68),
            (16, 1.05),
            (16.55, 0.81),
            (25.9, 0.81),
            (27.87, 0),
            (47.8, 0),
            (48.3, 0.8),
            (51, 0.8),
            (53.2, 0),
            (65.35, 0),
            (66, 0.76),
            (68.2, 0.76),
            (69.4, 0),
            (74.7, 0),
            (75.3, 0.78),
            (78.76, 0.78),
            (79.75, 0),
            (84.85, 0),
            (85.5, 0.65),
            (89, 0.8),
            (90, 0),
            (98.48, 0),
            (99.1, 0.82),
            (113.7, 0.82),
            (114.4, 1.34),
            (115.04, 0.68),
            (116, 0.7),
            (116.6, 1.24),
            (118.2, 1.24),
            (119.97, 0),
            (120, 0),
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
