# ULTRA TUNE 開発管理用の参照資料

開発・仕様確認時の参照先。アプリ、開発説明書、公開仕様書の生成元には含めない。

## 開発・配信サービスの出典

- [ULTRA TUNE｜仕様書](https://github.com/watarunakaseko/intonation-practice/blob/main/SPECIFICATION.md)
- [OpenAI｜企業情報](https://openai.com/)
- [ChatGPT｜サービス](https://chatgpt.com/)
- [Codex｜サービス](https://openai.com/codex/)
- [Microsoft｜企業情報](https://www.microsoft.com/ja-jp/about)
- [GitHub｜企業情報・法務窓口](https://github.com/procurement-legal/)
- [GitHub｜サービス](https://github.com/)
- [GitHub Pages｜公開・IPアドレスの取扱い](https://docs.github.com/ja/pages/getting-started-with-github-pages/what-is-github-pages)

## 音程と対象音抽出

- [指定音判定](https://github.com/watarunakaseko/intonation-practice/blob/eb8a187/index.html#L2183-L2207)
- [対象音抽出と同期処理](https://github.com/watarunakaseko/intonation-practice/blob/eb8a187/index.html#L4620-L4676)

## リズムトレーニング

- [設定と操作画面](https://github.com/watarunakaseko/intonation-practice/blob/eb8a187/index.html#L1335-L1369)
- [出題・採点・再生処理](https://github.com/watarunakaseko/intonation-practice/blob/eb8a187/index.html#L4693-L4943)
- [Ver.1.4.2 との差分](https://github.com/watarunakaseko/intonation-practice/compare/25ba3fa...eb8a187)

## 音声カウントインの生成原本

- [VOICEVOX Core 0.17.1](https://github.com/VOICEVOX/voicevox_core/releases/tag/0.17.1)
- [VOICEVOX 音声モデル 0.17.1 の規約](https://github.com/VOICEVOX/voicevox_vvm/releases/download/0.17.1/TERMS.txt)
- [VOICEVOX Nemo 利用規約](https://voicevox.hiroshiba.jp/nemo/term/)
- [Kokoro モデルとライセンス](https://github.com/hexgrad/kokoro)
- [kokoro-onnx v1.0 の変換済みモデル](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0)

## 端末間同期のローカルQR読み取り

- [jsQR 1.4.0](https://www.npmjs.com/package/jsqr/v/1.4.0) の配布ファイルとApache 2.0ライセンスを同梱。実行時はアプリと同じ配信元から読み込む。

## 端末間同期のネットワーク選択

- [WebRTC 仕様](https://www.w3.org/TR/webrtc/) と [ICE](https://www.rfc-editor.org/rfc/rfc8445) を参照。候補収集、接続経路、データチャンネルの確立を分けて扱う。
- [Cloudflare Realtime TURN 仕様](https://developers.cloudflare.com/realtime/turn/) と [FAQ](https://developers.cloudflare.com/realtime/turn/faq/) でSTUNのUDP 3478、無料・無制限の記載を確認。STUNは中継を提供しない。Cloudflareの管理型TURNは未採用。検討時点では月間の無料枠に関する条件と超過時の課金（送出1 GB当たり0.05米ドル）を要確認。契約や認証情報発行の仕組みは別途判断する。
- [プライバシーポリシー](https://www.cloudflare.com/privacypolicy/) と [セルフサービス契約](https://www.cloudflare.com/terms/) を参照。外部通信にはIP等の処理を伴う。無料サービスの提供継続や匿名STUNのログ保持期間は保証しない。運用変更時に再確認する。

## 時計差と実音の補正

- [Web Audio API](https://www.w3.org/TR/webaudio/) の AudioContext、getOutputTimestamp、baseLatency、outputLatency、AudioWorklet。出力時刻を利用できるときに遅延を再加算しない。
- [Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/) の getUserMedia、入力処理の設定、機器の変更通知、MediaStreamTrackの終了。通知だけでは音響経路の変更をすべて識別できない。

## 紹介動画の制作環境

音声合成には上記のカウントインと同じ VOICEVOX Core、音声モデル、Nemo の各条件を適用。これらは制作時のみ使用する。

- [音声モデル n0.vvm の配布元](https://github.com/VOICEVOX/voicevox_vvm/releases/tag/0.17.1)
- [推論ライブラリ Linux x64](https://github.com/VOICEVOX/onnxruntime-builder/releases/download/voicevox_onnxruntime-1.23.2/voicevox_onnxruntime-linux-x64-1.23.2.tgz)
- [Open JTalk 辞書](https://github.com/r9y9/open_jtalk/releases/download/v1.11.1/open_jtalk_dic_utf_8-1.11.tar.gz)
- [Noto CJK のライセンス](https://github.com/notofonts/noto-cjk/blob/main/Sans/LICENSE)
- [GitHub Pages の配信上限](https://docs.github.com/ja/pages/getting-started-with-github-pages/github-pages-limits)

## 練習中の画面の自動ロック

- [W3C｜Screen Wake Lock API 草案](https://www.w3.org/TR/screen-wake-lock/) の表示状態、取得と解除、電池残量・省電力による制約。要求の成功だけでは実機での抑制を保証できない。

## メトロノームの出力とiPhoneでの比較

- [Apple｜AVAudioSession](https://developer.apple.com/documentation/avfaudio/avaudiosession) と [defaultToSpeaker](https://developer.apple.com/documentation/avfaudio/avaudiosession/categoryoptions-swift.struct/defaulttospeaker)。ネイティブのカテゴリ・モードと、playAndRecordでのスピーカー経路の指定。
- [Apple｜outputVolume](https://developer.apple.com/documentation/avfaudio/avaudiosession/outputvolume) と [iPhoneの音量を調整する](https://support.apple.com/ja-jp/guide/iphone/iphb71f9b54d/ios)。利用者が操作するシステム音量とスピーカー・ヘッドフォンの制限。
- [Apple｜Safari 16.4 Release Notes](https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes) のMedia欄はAudioSession Web APIの一部への対応を記載。個々のiOSでの経路・レベルは別途実機で確認する。
- [W3C｜Audio Session 草案](https://www.w3.org/TR/audio-session/) の再生・収録種別、AudioContext、マイクと音量に関する例、および [Web Audio API](https://www.w3.org/TR/webaudio/) のAudioDestinationNode、GainNode、ChannelSplitterNode、OfflineAudioContext。
- [WebKit｜Safari 16.4の機能](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/) の「Images, Video, and Audio」欄はAudioSession Web APIの一部対応を明記。上記W3C草案の3.1、6.1節では、種別の初期値は `auto`、AudioContext単体の既定種別は `ambient`、`playback` は排他型とする。
- Appleのネイティブ向け [ambient](https://developer.apple.com/documentation/AVFAudio/AVAudioSession/Category-swift.struct/ambient) と [playback](https://developer.apple.com/documentation/AVFAudio/AVAudioSession/Category-swift.struct/playback) は消音スイッチの扱いが異なる。Web APIとの対応や実際の出音は、対象のOSとブラウザで検証する。

## ULTRA LABの固定端点

- [W3C｜WCAG 2.2 達成基準 2.3.1 の解説](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) の点滅回数と視野内の面積の考え方を参照。

## フレーズ練習

- [Automatic alignment of a musical score to performed music](https://www.jstage.jst.go.jp/article/ast/22/3/22_3_189/_article/-char/en)　演奏と登録音列の動的計画法による対応付けと手動修正を比較。今回の実装は単旋律の推定音イベントに対する編集距離で、論文の精度を本アプリの実績とはしない。
- [Energy-Based Novelty](https://www.audiolabs-erlangen.de/resources/MIR/FMP/C6/C6S1_NoveltyEnergy.html)　音量変化による発音手掛かり。音色や強弱による誤分割を避けるため、単なる増音では区切らない。

### フレーズの登録方式（Build 214）

- [W3C MusicXML 4.0・圧縮ファイル](https://www.w3.org/2021/06/musicxml40/tutorial/compressed-mxl-files/) のコンテナと先頭の rootfile、[pitch](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/pitch/)、[transpose](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/transpose/)、[backup](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/backup/)、[tie](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/tie/)、[sound](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/sound/)。音高と臨時記号、発音と記譜、声部の時間、演奏順を区別。対応は仕様の一部。
- [DecompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream/DecompressionStream) の deflate-raw。[W3C HTML Media Capture](https://www.w3.org/TR/html-media-capture/) の capture は選択機器の指定。カメラの起動方法や撮影ファイルの保存先は端末・ブラウザにも依存。
- [Audiveris](https://github.com/Audiveris/audiveris) は AGPL-3.0、Java とデスクトップ用配布、MusicXMLへの書き出し。[oemer](https://github.com/BreezeWhite/oemer) は MIT のコード、学習済みモデル取得とONNX Runtimeを使う画像認識。モデル再配布条件や学習元を本アプリ向けに確認しておらず、同梱しない。
- [OpenCV.js](https://docs.opencv.org/4.x/d5/d10/tutorial_js_root.html)・[OpenCV](https://github.com/opencv/opencv) は画像処理の基盤（現行本体 Apache-2.0）。[ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/)・[ライセンス](https://github.com/microsoft/onnxruntime) は MIT。WASM と GPU で対応する演算が異なる。実行基盤だけでは音符や声部を解釈できない。
- [PDF.js](https://github.com/mozilla/pdf.js) は Apache-2.0。[セキュリティ告知1](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq)・[告知2](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j) の修正版は4.2.67と6.2.108。[既存配布物](../materials/vendor/pdfjs/README.md) は6.5.438。注釈・操作用のビューアーを作らず、ファイルのバイト列から描画。任意PDFの安全性・再現性は保証しない。
- [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) の静的配信。処理サーバーへの楽譜アップロードを設けない。方式別の実測・不採用の根拠は[実験記録](../lab/phrase-import.md)。
- [homr](https://github.com/liebharc/homr/blob/main/pyproject.toml) と[ライブラリの例外・重みの条件](https://github.com/liebharc/homr/blob/main/LICENSE_EXCEPTION.md)。PythonコードはAGPL-3.0、一部に条件付き例外、重みはCC BY-SA 4.0。[Partsong](https://github.com/pzfreo/partsong) はAGPL-3.0。Web Worker内のWASM移植とONNX Runtime Webを組み合わせる例。モデル約157 MBは同リポジトリの記載。同じブラウザ実行でもモデル取得・保存の負担を分けて判断した。
