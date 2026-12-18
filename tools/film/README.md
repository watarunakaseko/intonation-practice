# ULTRA TUNE 紹介動画

[開発説明書のプレーヤー](../../development-guide/index.html#film)で視聴する、教員と学習者のための2分間の教材紹介。練習アプリの仕様変更を伴わない資料改訂。収録対象は main の `17ef72a`（Ver.1.7.10、Build 199）。[原稿](narration.md)・[字幕](../../development-guide/film/captions.vtt)・[編集用の音源](stems/README.md)・[サムネイル](../../development-guide/film/poster.jpg)も保管する。

| 時間 | 伝える内容 | 収録・図解 |
| --- | --- | --- |
| 0:00〜 | 学習者が音をイメージして表現し、聴き直す過程 | ロゴ、練習メニュー、音楽教材、教材「演奏のサイクル」と5段階の図 |
| 0:27〜 | 一つの音から和音へ、同じ和音の響きを比較 | 単音・和音、平均律と純正律、鍵盤、五線譜・音階 |
| 0:48〜 | 聴く、表す、振り返る | チューナー、吹奏楽、聴音、リズム打鍵、授業・楽曲、録音と分析、課題共有、授業提示、結果保存 |
| 1:19〜 | 次の拍を予測し、演奏を合わせる | 振り子、ULTRA BASICS のPA型ミキサー、音声カウント、演奏位置と連動する指揮者用スコア、端末間同期の模式図 |
| 1:45〜 | 授業から開発・検証・公開、再び授業へ | 通常開発での教員と各サービスの役割、理念、アプリのURL、音声クレジット |

## 管理と更新

- 正本は [製品データ](../../docs/product.json)。冒頭と結びの理念は `guide.purpose.subtitle`、本体URLは `appUrl`、収録時の版・長さ・音声表記は `film` を使う。アプリの次版で `film` を自動的に繰り上げない。
- 主要な学習内容、提供状況、画面、開発体制や権利条件が変わったときは、該当区間と説明書を照合する。試験運用の表示やプライバシーの説明が事実と合わなくなれば、再編集するか掲載を止める。表示していない細部の修正だけなら、再制作の要否をPRで記録する。
- 台本と開始時刻は [story.json](story.json) に集約。映像と音のカットは [common.py](common.py) にそろえる。音声の読みは [voice.py](voice.py)、口調・字幕分割・音量・比較用の無言区間は [sound.py](sound.py)、構図と演出は [render.py](render.py)。原稿・字幕は生成物。再収録ではUI、問題の出題、描画時刻が変わり得るため、同一バイト列の再生成は想定しない。
- 公開は同一サイトのMP4一本。H.264 / AAC、4:2:0、30 fps、1920×1080、先頭に再生情報を配置。字幕は焼き込み、再編集用WebVTTを別途用意。ファイルは50 MB未満を本動画の目安とし、実際の容量をプレーヤーに表示。Git LFSや動画配信サービス、広告、分析タグは使わない。クリック前にMP4のURLをvideoにセットしない。サムネイルは遅延読み込み。サービスワーカーの一括保存には入れない。編集用の3音源は合計約4 MBの圧縮音声で、説明書から読み込まない。撮影フレーム、モデル、非圧縮音声はGitの外へ置く。

## 素材と利用条件

- ロゴと全操作画面、音楽教材一覧、`materials/performance-cycle/standard.webp`、指揮者用スコアは、依頼された同教材に含まれる資産をその紹介の範囲で使用。楽曲画面はアプリの選択・録音操作部を使用し、歌詞・編曲譜・既存楽曲の音声を動画に使用しない。会社ロゴや外部サイトの画像は使わない。図形と演出は今回作成。Noto Sans CJK JP と Noto Serif CJK JP は描画のみで、フォントファイルの再配布はしない。
- 日本語音声は **VOICEVOX Nemo**。新規ナレーションは女声1（10005）、アプリ内の日本語カウントは男声1（10001、[制作記録](../../audio/DEVELOPMENT.md)）。Core と音声モデル 0.17.1 の許諾内容およびNemo利用規約を確認し、映像末尾・プレーヤー・音源に表示。[利用時の条件](stems/README.md)を引き継ぐ。素材の独立再配布を許諾しない。制作ツールの入手先と規約は[開発管理用の参照資料](../../.github/development-references.md)を参照。新たな契約や有料サービスは不要。
- BGM「After the Breath」は本作のためのオリジナル曲。変ロ長調を基に毎分96拍で、鍵盤、持続音、低音、打楽器、残響をプログラム合成。外部録音・既存曲・市販サンプルを使用しない。和音の聴き比べやカウントの区間はBGMを休ませる。
- 実演音はアプリのWeb Audio出力から収録。マイクはローカル生成した合成音をテストブラウザーで入力。実際の生徒・教員の録音や個人の結果を使わず、撮影で外部への共有操作は行わない。同期は時計差補正、発音予約、端末ごとの音源分担の模式図。実回線の実証映像ではない。

## 再生成

Linux x86_64、Python 3.12、Chromium、FFmpeg 7（libx264、AAC、ffprobe）、Cairo、fonts-noto-cjkを使用。リポジトリ直下で実行する。仮想環境と素材置き場には十分な空き容量を確保する。

```sh
export MOV="$(mktemp -d)"
export CHROMIUM=/usr/bin/chromium
python -m venv "$MOV/venv"
. "$MOV/venv/bin/activate"
python -m pip install -r tools/film/requirements.txt -r tools/requirements-manual.txt
mkdir "$MOV/vox"
```

参照資料の配布元から `$MOV/vox` に Core 0.17.1 のLinux用wheel、モデル `n0.vvm`、VOICEVOX ONNX Runtime 1.23.2、Open JTalk辞書1.11を用意する。利用規約を再確認する。展開後のライブラリは `voicevox_onnxruntime-linux-x64-1.23.2/lib/`、辞書は `open_jtalk_dic_utf_8-1.11/`。使用したモデルのSHA-256は `f9793559a0ecad1622c15e68674860d7d00ce2736cf02b3f46b083e989c74ec7`。

```sh
python -m pip install "$MOV"/vox/voicevox_core-0.17.1-*.whl
python -m http.server 3000 --bind 127.0.0.1 >"$MOV/server.log" 2>&1 &
server=$!
export UT_TEST_URL=http://127.0.0.1:3000/
python tools/film/capture.py
kill "$server"
unset UT_TEST_URL
python tools/film/voice.py
python tools/film/sound.py
python tools/film/render.py --proof
# $MOV/board*.jpg、音声、読み、タイミングを確認してから書き出す
python tools/film/render.py
sh tools/film/stems.sh
python tools/film/check.py
python tools/manual.py --write --base origin/main
python tools/manual.py --check --base origin/main
python tools/test-manual-browser.py
```

`capture.py metro score` のように指定すれば部分収録できる。CDPのフレーム時刻、実際の押下と出力バスの音を同じ収録起点に合わせる。再収録ごとに最初のカウント・折り返しと音の位置を確認し、`application()` の対応フレーム番号とカットを見直す。振り子は毎分100拍・4拍子の同一位相のフレームで欠落を補う。設定を変えた場合は周期も見直す。撮影用処理は練習アプリに組み込まない。書き出し中のファイルを公開用に使わない。

[検証と正式公開](../../TESTING.md)に従って、映像・原稿・字幕・編集用音源を一緒に確認する。映像を差し替えると説明書リンクのハッシュが変わる。古いURLでもQRから入るWeb版を開き直せることを確認する。
