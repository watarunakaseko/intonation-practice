# ULTRA TUNE 紹介動画「音楽を学ぶ過程を支える。」

[Web版の視聴ページ](https://watarunakaseko.github.io/intonation-practice/development-guide/#film)で、音のイメージをつくり、演奏を聴き直し、次の表現を考える過程を紹介する。基準は main の `48c11f0`、Ver.1.7.10（Build 199）。資料の改訂に限り、本体の版・練習処理は維持する。旧作の制作記録は同コミットに残し、配信先は一本に絞る。

[絵コンテと台本](story.json) ・ [ナレーション原稿](narration.md) ・ [字幕](../../development-guide/film/captions.vtt) ・ [編集用音源](stems/README.md) ・ [サムネイル](../../development-guide/film/poster.jpg) ・ [検証記録](verification.md)

## 構成と演出

| 開始 | 学習の流れ | 映像・音のつなぎ方 |
| --- | --- | --- |
| 0:00 | 音から始まる | 鍵盤と五線の音が交替し、拍、録音のグラフ、総譜からロゴへ。冒頭の5音を覚えてもらう。 |
| 0:07.2 | 音楽を学ぶ過程を支える | 理念を聞いた後、教員の課題発見、ChatGPTとの相談、Codexでの実装・検証、GitHubでの管理とGitHub Pagesでの公開を短く描く。 |
| 0:24 | 演奏のサイクル | 教材の原図と、楽譜の把握、音のイメージ、演奏の準備、演奏、聴いて確かめる、の順をたどる円。もう一周して実演へ。 |
| 0:36 | 音をイメージする | 変ロ・ハ・ニ・ハ・変ロを思い描き、五線と鍵盤で確認。単音に音を重ね、同じ長三和音の平均律と純正律を聴き比べる。どちらを選ぶかを問いかける。 |
| 1:00 | 表現に向けて準備する | フルートの基準音と低い音域の同じ音名。振り子の片道の途中に八分音符を足し、休符を含むリズムのお手本へ。 |
| 1:24 | 表現し、聴いて確かめる | 同じ5音の合成演奏を録音。中央の音を聴き返し、アプリの音程グラフと録音波形を見ながら音のつながりを変える。数値を表現の優劣にしない。 |
| 1:55.2 | 仲間と音楽をつくる | 個人からパート、合奏へ。ロングトーンの音声カウントから鍵盤の入りをそろえ、指揮者用スコアとミキサーで周囲の音を聴く。音源分担は試験運用の模式図。 |
| 2:31.2 | 学びを広げる | カレーの教材から音色の組み合わせを考え、同じ課題を共有・提示。結果の保存と「演奏のサイクル」から次の表現へ。 |
| 2:50.4 | 次の表現へ | 最初の5音が伴奏に戻り、譜面、鍵盤、グラフ、合奏、ロゴと理念で結ぶ。 |

## 更新の判断と管理

- 正本は [共通データ](../../docs/product.json)。理念は `guide.purpose.subtitle`、本体URLは `appUrl`、収録版・長さ・音声表記は `film` から参照する。アプリの更新だけで収録版を進めない。
- 教育理念・主要な学習場面、画面、開発体制、試験運用の範囲、個人情報・通信、権利条件の変更時は映像と説明書を照合。事実と異なる箇所は再編集するか掲載を取り下げる。関連しない細部の改訂時もPRに判断と理由を残す。
- 台本と場面は `story.json`、音画の基準は `common.py`、発音は `voice.py`。原稿、WebVTT、焼き込み字幕は同じ発話データに基づき、音だけの区間の説明を補う。映像では冒頭と末尾の理念を大きく表示し、同じ字幕を重ねない。
- H.264 High 4.2、4:2:0、1920×1080、60 fps、AAC 48 kHzステレオ。先頭に再生情報を置く。MP4は50 MB未満を目安にし、実際の容量を表示。自動再生や一括キャッシュは行わず、再生操作後に同一サイトから取得。素材の変更で動画URLの照合値と説明書リンクを更新する。編集用音源は視聴時に読み込まない。

## 素材と利用条件

- ロゴと全操作画面、カレー教材の挿絵（`materials/curry-music/images/` の01・02・05）、`materials/performance-cycle/standard.webp`、指揮者用スコアは、依頼された同教材に含まれる資産をその紹介の範囲で使用。歌詞・編曲譜・既存楽曲の音声を動画に使用しない。会社ロゴや外部サイトの画像は使わない。図形と演出は今回作成。Noto Sans CJK JP と Noto Serif CJK JP は描画のみで、フォントファイルの再配布はしない。
- 日本語音声は **VOICEVOX Nemo**。新規ナレーションは女声1（10005）、アプリ内の日本語カウントは男声1（10001、[制作記録](../../audio/DEVELOPMENT.md)）。Core と音声モデル 0.17.1 の許諾内容およびNemo利用規約を確認し、映像末尾・プレーヤー・音源に表示。[利用時の条件](stems/README.md)を引き継ぐ。素材の独立再配布を許諾しない。制作ツールの入手先と規約は[開発管理用の参照資料](../../.github/development-references.md)を参照。新たな契約や有料サービスは不要。
- BGM「Listen Again」は本作のためのオリジナル曲。変ロ長調を基に毎分100拍で、鍵盤、持続音、低音、打楽器、残響をプログラム合成。外部録音・既存曲・市販サンプルを使用しない。和音の聴き比べやカウントの区間はBGMを休ませる。
- 実演音はアプリのWeb Audio出力から収録。マイクはローカル生成した合成音をテストブラウザーで入力。実際の生徒・教員の録音や個人の結果を使わず、撮影で外部への共有操作は行わない。同期は時計差補正、発音予約、端末ごとの音源分担の模式図。実回線の実証映像ではない。

## 再生成

Linux x86_64、Python 3.12、Chromium、FFmpeg 7（libx264、AAC、ffprobe）、Cairo、Poppler（pdftoppm）、fonts-noto-cjkを使用。リポジトリ直下で実行する。仮想環境と素材置き場には十分な空き容量を確保する。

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
python tools/film/perform.py
pdftoppm -f 6 -l 6 -scale-to 4800 -singlefile -png basics/conductor.pdf "$MOV/perform/score"
kill "$server"
unset UT_TEST_URL
python tools/film/voice.py
python tools/film/sound.py
python tools/film/render.py --proof
# $MOV/board*.jpg、音声、読み、タイミングを確認してから書き出す
python tools/film/render.py
sh tools/film/stems.sh
python tools/film/check.py
python tools/film/audit.py
ffmpeg -i development-guide/film/ultra-tune.mp4 -vn -af ebur128=peak=true+sample -f null -
python tools/manual.py --write --base origin/main
python tools/manual.py --check --base origin/main
python tools/test-manual-browser.py
```

### 再収録時の注意

- `capture.py rhythm mix` のように対象を指定できる。操作時刻・CDPのフレーム時刻・Web AudioのPCMを別々に残す。リズムは拍表示の点から画面の切替時刻、音声から最初の発音を検出し、8拍の位置を合わせる。テンポ・問題・画面構成が変わる場合は必ず見直す。アプリが出題するため、再収録時に同一の楽譜になる保証はない。
- `perform.py take0 take1 notes metro` はローカル収録でのみアプリ内の関数を参照。録音、音程分析、カーソル座標、鍵盤、振り子のSVG、拍表示、フェーダー、音源を取得する。演奏波形は録音PCMから作った動画用図解。音程グラフは実際のアプリ表示。音声と画面の基準時刻を分けて確認する。
- `sound.py` は収録の先頭発音を検出し、安定している和音部分を選び、ナレーション・BGM・実演音の3本を48 kHzで合成する。手動の切り出し位置、発音の読み、音量、映像との対応は再収録ごとに再確認する。再圧縮は避ける。
- `render.py --proof 40.2 72 95 133` で任意の秒を確認できる。映像の1フレームは音声800サンプル。振り子は実時間の画面収録から補間せず、アプリの拍時計から60分の1秒ごとに再描画。総譜は原本6ページと `basics/conductor-guides.json` の小節・拍座標を使う。拍数・テンポ・譜面が変われば座標と音源を再点検する。
- `render.py 4 5` はゼロ始まりの場面番号で部分書き出し、`render.py --assemble` は全9場面と最終ミックスを結合する。共通の描画・時刻・字幕が変わったときは該当する全場面を再生成する。MP4の復号確認後に配信用ファイルを置換する。素材フォルダ、モデル、WAVや場面ファイルはGitの外に置く。

[検証と正式公開](../../TESTING.md)に従って、映像・原稿・字幕・編集用音源を一緒に確認する。映像を差し替えると説明書リンクのハッシュが変わる。古いURLでもQRから入るWeb版を開き直せることを確認する。
