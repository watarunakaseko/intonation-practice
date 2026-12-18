from pathlib import Path
import os
import json

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
D = Path(os.environ["MOV"]).resolve()
data = json.loads((ROOT / "docs/product.json").read_text())
purpose = data["guide"]["purpose"]["subtitle"]
story = json.loads((HERE / "story.json").read_text())
lines = [(t, purpose if s == "@purpose" else s) for _, _, _, group in story for t, s in group]
FILM = ROOT / "development-guide/film"
FPS = 30
END = data["film"]["seconds"]
# The audio edit and the camera must use the same in-points.
cuts = sorted(
    [(t, k, 0.0) for t, k, _, _ in story]
    + [(12.4, "material", 0.0), (76.45, "present", 0.0), (77.95, "result", 0.35), (85.8, "faders", 0.0)]
)
takes = {"mix": "basics", "faders": "mix"}
