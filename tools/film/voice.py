"""Render a local spoken take for each caption. No remote synthesis."""

import hashlib
import soundfile as sf
from voicevox_core import blocking
from common import D, lines, END

root = D / "vox"
out = D / "voice"
out.mkdir(exist_ok=True)
s = blocking.Synthesizer(
    blocking.Onnxruntime.load_once(
        filename=str(next(root.glob("voicevox_onnxruntime-linux-*/lib/libvoicevox_onnxruntime.so")))
    ),
    blocking.OpenJtalk(str(root / "open_jtalk_dic_utf_8-1.11")),
    acceleration_mode="CPU",
    cpu_num_threads=2,
)
style = 10005
with blocking.VoiceModelFile.open(root / "n0.vvm") as m:
    s.load_voice_model(m)
for i, (t, caption) in enumerate(lines):
    text = caption
    for original, reading in [
        ("ULTRA TUNE", "ウルトラチューン"),
        ("ULTRA BASICS", "ウルトラベーシックス"),
        ("ChatGPT", "チャットジーピーティー"),
        ("Codex", "コーデックス"),
        ("GitHub Pages", "ギットハブページズ"),
        ("GitHub", "ギットハブ"),
        ("平均律", "ヘイキンリツ"),
        ("純正律", "ジュンセイリツ"),
        ("聴こえ", "聞こえ"),
        ("音程", "おんてい"),
        ("音階", "おんかい"),
        ("五線譜", "ごせんふ"),
        ("鍵盤", "けんばん"),
        ("合奏", "がっそう"),
        ("基準音", "きじゅんおん"),
        ("拍", "はく"),
        ("AI", "エーアイ"),
        ("一人", "ひとり"),
        ("ひと息", "ひといき"),
        ("音色", "ねいろ"),
        ("一度", "いちど"),
    ]:
        text = text.replace(original, reading)
    q = s.create_audio_query(text, style)
    q.pre_phoneme_length = 0.064
    q.post_phoneme_length = 0.105
    q.intonation_scale = 1.025
    q.speed_scale = (
        0.985 if t in (7.6, 173.68) else (1.095 if t in (13.4, 17.88, 21.9, 64, 119.19) else 1.035)
    )
    key = hashlib.sha256((str(style) + str(q)).encode()).hexdigest()[:16]
    path = out / (key + ".wav")
    if not path.exists():
        path.write_bytes(s.synthesis(q, style, enable_interrogative_upspeak="？" in text))
    path2 = out / f"{i:02}.wav"
    path2.write_bytes(path.read_bytes())
    duration = sf.info(path2).duration
    available = lines[i + 1][0] - t if i + 1 < len(lines) else END - t
    print(i, t, round(duration, 2), "space", round(available - duration, 2), q.kana, flush=True)
