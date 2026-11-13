#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# The viewers section's media and picture fixtures, then the text-made ones and the book:
#   sh make/viewers.sh   (from e2e/fixtures/conversion-matrix; needs ffmpeg, ImageMagick, python3, bun)
set -e
cd viewers
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=440:duration=1:sample_rate=8000" -ac 1 tone.wav
ffmpeg -loglevel error -y -i tone.wav -c:a libmp3lame -b:a 32k tone.mp3
ffmpeg -loglevel error -y -i tone.wav -c:a flac tone.flac
ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=440:duration=1:sample_rate=48000" -c:a libopus -b:a 24k tone.ogg
ffmpeg -loglevel error -y -f lavfi -i testsrc=size=160x120:rate=15:duration=1 -f lavfi -i "sine=frequency=330:duration=1" \
  -c:v libx264 -pix_fmt yuv420p -crf 35 -c:a aac -b:a 32k -shortest clip.mp4
ffmpeg -loglevel error -y -f lavfi -i testsrc=size=160x120:rate=15:duration=1 -f lavfi -i "sine=frequency=330:duration=1" \
  -c:v libvpx-vp9 -pix_fmt yuv420p -b:v 60k -c:a libopus -b:a 24k -shortest clip.webm
magick -size 16x12 gradient:red-blue -alpha off -depth 8 PNG24:photo.png
magick photo.png photo.jpg
magick photo.png photo.webp
magick photo.png -depth 8 photo.bmp
magick -delay 20 -size 16x12 xc:red xc:green -loop 0 anim.gif
cd ..
python3 -I make/viewers.py viewers
python3 make/viewers-font.py viewers/matrix.otf
bun make/viewers-book.ts viewers/book.azw3
