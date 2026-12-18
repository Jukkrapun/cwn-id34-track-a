#!/usr/bin/env bash
# Timelapse videos from the captured frames (README ขั้นที่ 4 ข้อ 5). Run ON the rented machine before `teardown`.
# 1 frame per second, H.264, width 1280; a file over 10 MB is re-encoded with -crf 32 (then width 960).
set -euo pipefail
cd ~/evidence/evidence/live/timelapse
for phase in train eval; do
    ls frames/${phase}_*.jpg >/dev/null 2>&1 || { echo "no ${phase} frames"; continue; }
    ffmpeg -y -loglevel error -framerate 1 -i "frames/${phase}_%04d.jpg" -vf scale=1280:-2 -c:v libx264 \
        -crf 28 -preset slow -pix_fmt yuv420p "${phase}.mp4"
    if (( $(stat -c %s "${phase}.mp4") > 10 * 1024 * 1024 )); then
        ffmpeg -y -loglevel error -framerate 1 -i "frames/${phase}_%04d.jpg" -vf scale=1280:-2 -c:v libx264 \
            -crf 32 -preset slow -pix_fmt yuv420p "${phase}.mp4"
    fi
    if (( $(stat -c %s "${phase}.mp4") > 10 * 1024 * 1024 )); then
        ffmpeg -y -loglevel error -framerate 1 -i "frames/${phase}_%04d.jpg" -vf scale=960:-2 -c:v libx264 \
            -crf 32 -preset slow -pix_fmt yuv420p "${phase}.mp4"
    fi
    echo "${phase}.mp4 $(ls frames/${phase}_*.jpg | wc -l) frames $(( $(stat -c %s "${phase}.mp4") / 1024 )) KB"
done
