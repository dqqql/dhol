#!/bin/sh
# Run in an environment with dependencies from ../README.md.
set -eu
cd "$(dirname "$0")"
out="${1:-../rendered}"
mkdir -p "$out"
here="$(pwd)"
cd "$out"
python "$here/film.py"
python "$here/score.py"
ffmpeg -hide_banner -loglevel error -y -i visuals.mp4 -i signal.wav \
    -map 0:v -map 1:a -c:v copy -c:a aac -b:a 160k -movflags +faststart \
    -metadata title="匕首港｜今晚，开团。" \
    -metadata comment="DHOL · Original motion graphics / 灯语" dhol-promo.mp4
ffmpeg -loglevel error -y -ss 2.25 -i dhol-promo.mp4 -frames:v 1 \
    -vf scale=1280:720 -q:v 2 -update 1 cover.jpg
ffmpeg -v error -xerror -i dhol-promo.mp4 -map 0 -f null -
