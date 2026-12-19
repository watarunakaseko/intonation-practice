"""Editorial checks against decoded pixels, AAC and local session data (not device latency)."""

import json
import math
import subprocess

import av
import numpy as np
import soundfile as sf
from scipy import signal

from common import BEAT, COUNT, D, FILM, FPS, P, PHRASE, PULSE, RHYTHM, ROOT, SCORE, take

movie = FILM / "ultra-tune.mp4"
S = 48000


def excerpt(x, t, d):
    return x[round(t * S) : round((t + d) * S)]


def peak(x, lo, hi):
    # 0.125 Hz bins; these estimate spectral peaks, not absolute accuracy.
    fft = np.abs(np.fft.rfft(x * np.hanning(len(x)), n=8 * S))
    return lo + np.argmax(fft[8 * lo : 8 * hi]) / 8


def sound():
    x, r = sf.read(D / "app.wav")
    assert r == S
    x = x[:, 0]
    keys = []
    for i, k in enumerate(PHRASE):
        note = excerpt(x, 39.6 + BEAT * i, 0.55)
        f = peak(note, 420, 610)
        assert abs(f - 442 * 2 ** ((1 + 2 * k) / 12)) < 1.2
        assert np.max(abs(note[:800])) > 0.02
        keys.append(f)
    print("keys Hz", np.round(keys, 2))
    for t, ratio in [(53.8, 2 ** (4 / 12)), (55.6, 5 / 4)]:
        chord = excerpt(x, t, 1.3)
        root = peak(chord, 500, 540)
        third = peak(chord, 650, 675)
        assert abs(root - 442 * 2**0.25) < 1 and abs(third / root - ratio) < 0.002
        print("root / third Hz", root, third)
    for n in [0, 1]:
        z = take(n)
        fr = np.array(z["frames"])
        t = fr[:, 0] - z["start"]
        cents = [np.median(fr[(t > i * BEAT + 0.10) & (t < i * BEAT + 0.48), 2]) for i in range(5)]
        assert 24 < cents[2] < 40 if n == 0 else abs(cents[2]) < 8
        print("take", n, "detected cents", np.round(cents, 1))
    ticks = json.loads((P / "ticks.json").read_text())
    times = [t for t, *_ in ticks]
    assert np.allclose(times, sorted([0.6 * i for i in range(16)] + [3.9 + 0.6 * i for i in range(10)]))
    assert [beat for t, role, _, beat in ticks if role == "accent"] == [0, 0, 0, 0]
    assert np.allclose([t for t, role, *_ in ticks if role == "accent"], [0, 2.4, 4.8, 7.2])
    for t, role, *_ in ticks:
        y = excerpt(x, PULSE + t, 0.025)
        assert abs(peak(y, 600, 1300) - {"accent": 1200, "beat": 880, "subdivision": 700}[role]) < 12
    # Compare the encoded mix against its own PCM reference including speech.
    # Normalise correlation for changes in signal energy within the window.
    refmix = sf.read(D / "mix.wav", dtype="float32")[0].mean(axis=1)
    mono = np.frombuffer(
        subprocess.check_output(
            ["ffmpeg", "-v", "error", "-i", movie, "-vn", "-ac", "1", "-ar", str(S), "-f", "f32le", "-"]
        ),
        dtype="<f4",
    )
    mono = mono.astype("float64")
    for k, times in [
        ("metro", [PULSE + t for t, *_ in ticks]),
        ("score", [COUNT + i * 0.75 for i in range(12)]),
        ("rhythm", [RHYTHM + i * 60 / 108 for i in range(8)]),
    ]:
        lags = []
        relative = []
        for t in times:
            ref = excerpt(refmix, t - 0.01, 0.065)
            out = excerpt(mono, t - 0.05, 0.145)
            norm = np.sqrt(
                np.maximum(signal.fftconvolve(out * out, np.ones(len(ref)), mode="valid"), 1e-12)
            )
            similarity = signal.correlate(out, ref, mode="valid") / norm / np.linalg.norm(ref)
            assert np.max(similarity) > 0.90
            lag = np.argmax(similarity) - 0.04 * S
            lags.append(lag * 1000 / S)
            # Isolate high, short tick attacks in the application bus.
            audio = excerpt(x, t - 0.016, 0.032)
            relative.append(np.argmax(abs(np.diff(audio))) / S * 1000 - 16)
        print(k, "AAC correlation lag (ms)", np.round(lags, 2))
        print(k, "strongest slope relative to grid (ms)", np.round(relative, 2))
        assert np.max(np.abs(lags)) < 1000 / FPS
    print("audio verified", flush=True)


def frames(start, n):
    with av.open(str(movie)) as f:
        stream = f.streams.video[0]
        f.seek(int(start / stream.time_base), stream=stream)
        i = 0
        for frame in f.decode(stream):
            j = round(frame.time * FPS) - round(start * FPS)
            if j < 0:
                continue
            assert j == i
            # Decode native 4:2:0 Cb. Blue pixels are above neutral.
            p = frame.planes[1]
            yield np.frombuffer(p, dtype=np.uint8).reshape(p.height, p.line_size)[:, : p.width]
            i += 1
            if i == n:
                break
        assert i == n


def motion():
    # Measure the tip, not its scheduled SVG angle. Median of the blue disk
    # within the outer arc excludes the central weight and the static hub.
    yy, xx = np.indices((405, 575))
    cx, cy = (xx * 2 + 1 - 30) * 360 / 1130 - 180, (yy * 2 + 1 - 206) * 360 / 1130 - 173
    ring = abs(np.hypot(cx, cy) - 155) < 8
    angles = []
    for f in frames(PULSE, 576):
        region = (f[:405, :575] > 186) & ring
        assert region.sum() > 65
        angles.append(math.degrees(math.atan2(np.mean(cx[region]), -np.mean(cy[region]))))
    diff = np.array(angles) + 56 * np.cos(np.arange(576) * np.pi / 36)
    print("arm max deviation (deg)", np.max(abs(diff)))
    edges = signal.find_peaks(abs(np.array(angles)), distance=30)[0]
    assert max(abs(diff)) < 0.5 and np.array_equal(edges, np.arange(36, 576, 36))
    assert np.all(np.sign(np.diff(angles)) == np.sign(np.diff(-np.cos(np.arange(576) * np.pi / 36))))
    coords = json.loads((ROOT / "basics/conductor-guides.json").read_text())["measures"]
    errors = []
    for i, f in enumerate(frames(SCORE, 360)):
        bar = coords[str(1 + i // 180)]
        at = np.interp(i % 180 / 45, *zip(*bar["points"]))
        expected = 960 + (at * 3395 - 1050) * 1820 / 1664
        xs = np.where((f[82:434, :] > 156).sum(axis=0) > 218)[0]
        assert len(xs)
        errors.append(abs(xs.mean() * 2 + 1 - expected))
    print("score guide max deviation (px)", max(errors))
    assert max(errors) < 3


if __name__ == "__main__":
    sound()
    motion()
