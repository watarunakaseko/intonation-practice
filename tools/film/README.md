# ULTRA TUNE 紹介動画「毎日の練習を、もっと豊かに。」

[開発説明書から再生](https://watarunakaseko.github.io/intonation-practice/development-guide/#film) ・ [検証記録](verification.md) ・ [音の字幕](../../development-guide/film/captions.vtt)

Ver.1.10.0（Build 212、7490ba4）で収録。譜面を開く音から始まり、変ロ・ハ・変ロを練習する。自分の音を聴き直したあと、二つ目の音を少し長く吹き、仲間と合わせる。資料だけの改訂で、本体の版・履歴・練習処理を維持する。

## 素材と時間軸

- 人物と練習室は今回のために画像生成ツールで作った架空の静止画２点。実在する生徒や学校の画像、個人の録音、外部の写真や映像を使わない。肩越しと後ろ姿で場面を示し、演奏中の手や口、楽器の動作は描かない。冒頭・終盤と再生欄に生成AIの使用を明記。正式ロゴは本体の logo.svg。Noto Sans / Serif CJK JP は映像内の文字描画にのみ使用。
- 0〜10秒。紙、呼吸と室内音からロゴへ。10〜22秒。基準音 B ② は実音 B♭3、A4＝442 Hz。基準音が鳴っている間に単音画面を表示。22〜32秒は毎分100拍。swing.py が実際の振り子の１小節をブラウザーの描画時刻とともに記録し、同じDOMを再表示して切り出す。拍番号は別に同じテンポで収録したもの。32〜42秒は変ロ長調の音階の最初の２音を選択した画面を使い、３音を歌い、吹く。
- 42〜50秒。最初の演奏を合成マイク経由でアプリに録音し、再生中の実グラフをプレーヤー時刻とともに収録。映像の音は同一PCMを音量を下げて再使用。二つ目は0.31秒から0.51秒へ。44.95秒から50.10秒の「映像での比較」では、上段の「1回目」と下段の「吹き直し」を同じ時間尺度で示す。青と金の波形は動画用に描いた音の振幅。アプリの機能ではない。50〜55秒は合奏。55〜60秒は docs/product.json の appUrl を文字とQRで示す。
- practice.py は前作のために作った音型、呼吸、紙、打音、合成歌声、金管、終止和音を数式から生成する。音はすべて演出用の合成音。既存曲、音声モデル、外部サンプルを使わない。
- timeline.py が焼き込み文字と選択式の音の説明の正本。字幕は上部。再生操作までMP4と字幕トラックを取得しない。アプリ画面や利用条件が変わったら収録版と内容を見直し、判断をPRに記す。

## 再制作

Linux、Python、Chromium、Cairo、FFmpeg、Noto CJK。requirements.txt と ../requirements-manual.txt を参照。別端末でリポジトリ直下から python -m http.server 3103 --bind 127.0.0.1 を実行。MOV は公開ツリー外。制作時の静止画原本は同梱しない。原本のSHA-256は以下のとおり。

```
cf1a3a8002d74b2b7cb281d4e7294c48fe42bf2f24888d45cb99323de649d0e2  room.png
68c9790eb337605fff2c178cce8754ef738f26f22d2e7e86752c33f5bcbac5b0  trio.png
```

```sh
export MOV="$(mktemp -d)"
# 上記の静止画２点を MOV 内に配置
python -B tools/film/practice.py
python -B tools/film/swing.py
python -B tools/film/session.py 1 6 11 22.5 33 43 49 53 56
python -B tools/film/session.py
ffmpeg -ss 2 -i "$MOV/new.mp4" -frames:v 1 -vf scale=1152:648 -q:v 2 "$MOV/poster.jpg"
cp "$MOV/new.mp4" development-guide/film/ultra-tune.mp4
cp "$MOV/poster.jpg" development-guide/film/poster.jpg
python -B tools/film/timeline.py
python -B tools/film/verify_practice.py
python -B tools/film/check.py
```

[資料の生成・公開確認](../../TESTING.md)も実施する。animate.py などの旧作専用ファイルは[旧版一式](https://github.com/watarunakaseko/intonation-practice/tree/7490ba4eb79b5d5d0d5000322951567a343f37a3/tools/film)で使用する。
