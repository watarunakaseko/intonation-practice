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
FPS = 60
END = data["film"]["seconds"]
P = D / "perform"
PHRASE = (0, 1, 2, 1, 0)
BEAT = 0.6
PULSE = 67.2
COUNT = 127.2
BAR = 3.0
SCORE = COUNT + BAR
CHANGE = 55.4
RHYTHM = 78.3
BALANCE = 138.9


def take(n):
    return json.loads((P / f"take{n}.json").read_text())
