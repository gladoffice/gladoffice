#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Rebuilds the 7z test archives from text written here (p7zip 16.02 `7z`). Run from this folder.
set -eu
src=$(mktemp -d)
mkdir -p "$src/docs/notes" "$src/empty-dir"
printf 'Hello from GladOffice\n' > "$src/docs/readme.txt"
: > "$src/docs/empty.txt"
i=0
while [ $i -lt 500 ]; do
  printf 'Line %d: the quick brown fox jumps over the lazy dog %d times.\n' $i $((i % 7)) >> "$src/docs/notes/long.txt"
  i=$((i + 1))
done
# bytes with x86 call opcodes (E8) for the BCJ filter
python3 -c 'import sys; sys.stdout.buffer.write(bytes(b for i in range(2048) for b in (232, i % 256, (i * 7) % 256, 0, 0)))' > "$src/docs/code.bin"
for spec in lzma2:-m0=LZMA2 lzma:-m0=LZMA copy:-m0=Copy deflate:-m0=Deflate bcj:-m0=BCJ:-m1=LZMA2 delta:-m0=Delta:4:-m1=LZMA2; do
  name=${spec%%:*}
  args=$(echo "${spec#*:}" | sed 's/:-/ -/g')
  rm -f "$name.7z"
  (cd "$src" && 7z a -bd -mtm=on $args "$OLDPWD/$name.7z" docs empty-dir > /dev/null)
done
rm -f encrypted.7z encrypted-names.7z
(cd "$src" && 7z a -bd -pGladOffice "$OLDPWD/encrypted.7z" docs/readme.txt > /dev/null)
(cd "$src" && 7z a -bd -pGladOffice -mhe=on "$OLDPWD/encrypted-names.7z" docs/readme.txt > /dev/null)
# one entry GladOffice unpacks (LZMA2) and one it cannot (PPMd), in two folders
printf 'Packed with PPMd\n' > "$src/docs/ppmd.txt"
rm -f mixed.7z
(cd "$src" && 7z a -bd -m0=LZMA2 "$OLDPWD/mixed.7z" docs/readme.txt > /dev/null)
(cd "$src" && 7z u -bd -m0=PPMd "$OLDPWD/mixed.7z" docs/ppmd.txt > /dev/null)
# 2 MB that take many steps to unpack
head -c 2097152 /dev/zero | tr '\0' 'a' > "$src/large.txt"
for method in LZMA LZMA2; do
  rm -f "large-$method.7z"
  (cd "$src" && 7z a -bd -mtm=off -m0=$method "$OLDPWD/large-$method.7z" large.txt > /dev/null)
done
rm -r "$src"
