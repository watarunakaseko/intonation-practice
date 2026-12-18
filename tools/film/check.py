"""Verify release media with ffprobe and decode to the last frame with FFmpeg."""

from common import FILM, HERE, FPS, END, data, lines
import subprocess
import json
import re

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
assert spoken == "".join(cue.splitlines()[1] for cue in captions.strip().split("\n\n")[1:] if "［" not in cue)
assert "試験運用" in spoken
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
