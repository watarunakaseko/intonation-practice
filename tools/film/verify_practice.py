"""Compare release output with original mix and poses; run with MOV set."""
import io
import subprocess
from pathlib import Path

from PIL import Image
from scipy.io import wavfile
from scipy.signal import correlate
import numpy as np
import zxingcpp

from animate import D, frame, url
from practice import S, beats, listen, takes

mp4 = Path(__file__).resolve().parents[2] / 'development-guide/film/ultra-tune.mp4'


def decode(*args):
    return subprocess.check_output(['ffmpeg', '-loglevel', 'error', *args, '-'])


def still(t):
    return Image.open(io.BytesIO(decode('-ss', str(t), '-i', str(mp4), '-frames:v', '1',
                                        '-f', 'image2pipe', '-vcodec', 'png'))).convert('RGB')


for t in (1, 4.3, 6, 11, 14, 22.2, 22.5, 22.8, 27.7, 33, 35, 39.7, 43, 45.5, 47.99, 50.5, 53, 56):
    buffer = io.BytesIO()
    frame(t).write_to_png(buffer)
    expected = Image.open(buffer).convert('RGB')
    actual = still(t)
    err = np.abs(np.asarray(actual, dtype=float) - np.asarray(expected)).mean()
    assert err < 5, (t, err)
    print(t, 'mean pixel error', round(err, 2))
for t in (55.2, 57, 59.3):
    im = still(t)
    for width in (1920, 768, 390, 320, 288):
        qr = zxingcpp.read_barcode(im.resize((width, round(width*9/16)), Image.Resampling.LANCZOS))
        assert qr and qr.text == url, (width, t)
print('QR PASS', url)
rate, pcm = wavfile.read(D / 'mix.wav')
assert rate == S
mix = pcm.astype(float).mean(axis=1) / 32768
aac = np.frombuffer(decode('-i', str(mp4), '-vn', '-f', 'f32le'), '<f4').reshape((-1, 2))
assert np.max(np.abs(aac)) < 1
peak = np.max(np.abs(aac))
aac = aac.mean(axis=1)
lags = []
for t in [1, 10.2, 13.8, *beats, 32.4, 34.8, *takes, listen, 55]:
    i = round(t*S)
    window = mix[i:i+S//2]
    # Normalize each candidate to avoid favoring a louder period during attack.
    segment = aac[i-800:i+len(window)+800].astype(float)
    power = np.cumsum(np.r_[0, segment**2])
    norm = np.sqrt(power[len(window):] - power[:-len(window)])
    lags.append(np.argmax(correlate(segment, window, mode='valid') / norm) - 800)
assert max(map(abs, lags)) < 80, lags
print('AAC peak', peak, 'maximum lag in samples', max(map(abs, lags)))
for t in (39, listen, 47.4):
    # Compare the second note before and after the player changes its duration.
    start = round((t+.985)*S)
    rms = np.mean(aac[start:start+3000]**2)**.5
    print(t, 'second note tail RMS', rms)
    assert (rms > .06) == (t == 47.4)
