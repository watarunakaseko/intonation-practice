"""Verify release media with ffprobe and decode to the last frame with FFmpeg."""

from common import FILM, HERE, FPS, END, data, lines
import subprocess
import json
import re
from fractions import Fraction

movie = FILM / "ultra-tune.mp4"
probe = json.loads(
    subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(movie)]
    )
)
video, audio = probe["streams"]
assert (video["codec_name"], video["pix_fmt"], video["width"], video["height"]) == (
    "h264",
    "yuv420p",
    1920,
    1080,
)
assert video["r_frame_rate"] == video["avg_frame_rate"] == f"{FPS}/1"
assert int(video["nb_frames"]) == END * FPS
# A container average alone cannot catch a missing or duplicated presentation timestamp.
ticks = sorted(
    map(
        int,
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "packet=pts",
                "-of",
                "csv=p=0",
                str(movie),
            ]
        ).split(),
    )
)
step = 1 / (Fraction(video["time_base"]) * FPS)
assert len(ticks) == END * FPS and all(t == j * step for j, t in enumerate(ticks))
assert video["level"] == 42 and video["profile"] == "High"

assert (audio["codec_name"], audio["sample_rate"], audio["channels"]) == ("aac", "48000", 2)
assert all(abs(float(track["duration"]) - END) < 0.04 for track in [audio, video])
assert data["film"]["credit"] in probe["format"]["tags"]["comment"]
assert movie.stat().st_size < 50_000_000, "Review delivery size for the school network"
with movie.open("rb") as f:
    header = f.read(256)
    assert b"moov" in header and b"mdat" not in header
script = (HERE / "narration.md").read_text()
captions = (FILM / "captions.vtt").read_text()
spoken = "".join(text for _, text in lines)
assert spoken == "".join(re.findall(r"^\*\*.*?\*\*　(.+)$", script, re.M))
assert spoken == "".join(
    cue.splitlines()[1] for cue in captions.strip().split("\n\n")[1:] if "［" not in cue
)
assert "試験運用" in spoken


def milliseconds(stamp):
    h, m, s = re.split(":", stamp)
    return int(h) * 3600000 + int(m) * 60000 + round(float(s) * 1000)


last = 0
for block in captions.strip().split("\n\n")[1:]:
    interval, words = block.splitlines()
    a, b = map(milliseconds, interval.split(" --> "))
    assert words and last <= a < b <= END * 1000 and b - a >= 950
    last = b


assert data["film"]["credit"] in script
subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(movie), "-f", "null", "-"], check=True)
print(
    "PASS",
    movie.name,
    movie.stat().st_size,
    "bytes",
    END,
    "seconds",
    video["nb_frames"],
    "frames, text, codecs, fast start",
)
