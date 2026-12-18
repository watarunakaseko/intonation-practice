#!/bin/sh
# Optional compact production tracks. Preserve the silent parts of the timeline.
set -eu
cd "$(dirname "$0")"
mkdir -p stems
for part in narration bgm app; do
  case "$part" in
    narration) rate=112k; channels=1 ;;
    app) rate=144k; channels=1 ;;
    bgm) rate=192k; channels=2 ;;
  esac
  ffmpeg -hide_banner -loglevel error -y -i "${MOV:?}/$part.wav" -c:a aac -b:a "$rate" -ac "$channels" \
    -metadata title="ULTRA TUNE / $part" -metadata comment="音声合成 VOICEVOX Nemo（ナレーション・日本語カウント）" "stems/$part.m4a"
done
