# ULTRA TUNE 紹介動画「毎日の練習を、もっと豊かに。」

[開発説明書から再生](https://watarunakaseko.github.io/intonation-practice/development-guide/#film) ・ [検証記録](verification.md) ・ [音の字幕](../../development-guide/film/captions.vtt)

Ver.1.10.0（Build 212、5aa8db7）で収録。譜面を開く音から始まり、一人の奏者が変ロ・ハ・変ロを練習する。自分の音を聴き直したあと、二つ目の音を少し長く吹き、仲間に合図する。ナレーションはない。資料だけの改訂で、本体の版・履歴・練習処理は維持する。

## 素材と時間軸

- 0〜10秒。架空の生徒と練習室は animate.py の描画。頭部、呼吸、まばたき、視線、腕、スライドを時間で制御する。表紙を開く手、指で刻む拍も別描画。実写、外部素材、実在の学校・人物・個人録音を使わない。タイトルと終幕は本体の logo.svg。Noto Sans CJK JP は描画だけに用いる。
- 10〜22秒。基準音 B ② は実音 B♭3、A4＝442 Hz。22〜32秒は毎分100拍。32〜42秒は変ロ長調の音階画面で最初の２音を交互に選び、同じ３音を歌い、吹く。ヘ音記号の譜面はこの練習用に描いた４拍。主旋律のトロンボーンは第１・第３・第１ポジション。
- 42〜50秒。最初の演奏のPCMを合成マイクに渡し、本体で録音した再生欄を収録。編集時は同一PCMを音量を下げて再使用。二つ目は0.31秒から0.51秒へ。50〜55秒は仲間と合奏。55〜60秒は docs/product.json の appUrl を文字とQRで示す。
- practice.py は本作専用の音型、呼吸、紙、打音、合成歌声、金管、終止和音を数式から生成する。アプリの画面は同スクリプトが実際のブラウザーから切り出した選択・再生状態。動画の音はすべて演出用の合成音。実機録音、既存曲、音声モデル、外部サンプル、旧作の音声は使わない。
- timeline.py が焼き込み文字と選択式の音の説明の正本。字幕をオンにすると上部に音の説明を表示する。再生操作までMP4と字幕トラックを取得しない。アプリ画面や利用条件が変わったら収録版と内容を見直し、判断をPRに記す。

## 再制作

Linux、Python 3.12、Chromium、Cairo、FFmpeg、Noto CJK。既存の requirements.txt と ../requirements-manual.txt にあるパッケージを使う。リポジトリ直下で、別端末から python -m http.server 3103 --bind 127.0.0.1 を実行しておく。MOV は公開ツリー外の作業用ディレクトリとする。

```sh
export MOV="$(mktemp -d)"
python -B tools/film/practice.py
python -B tools/film/animate.py 1 6 11 22.5 33 43 53 56
# 拍番号、基準音、音域、再生時刻、手や口の位置を画像で確認してから全編を書き出す。
python -B tools/film/animate.py
ffmpeg -ss 6.6 -i "$MOV/new.mp4" -frames:v 1 -vf scale=1152:648 -q:v 2 "$MOV/poster.jpg"
# 試写後に両ファイルを配信用に置き、音の字幕を生成する。
cp "$MOV/new.mp4" development-guide/film/ultra-tune.mp4
cp "$MOV/poster.jpg" development-guide/film/poster.jpg
python -B tools/film/timeline.py
python -B tools/film/verify_practice.py
python -B tools/film/check.py
```

[資料の生成・公開確認](../../TESTING.md)も実施する。旧作の台本、stems、capture.py、perform.py、render.py、sound.py、voice.py、audit.py は旧作専用。再制作は[旧版一式](https://github.com/watarunakaseko/intonation-practice/tree/5aa8db7adf37bac0c4bd2e799328ae5c04a5d584/tools/film)で行う。
