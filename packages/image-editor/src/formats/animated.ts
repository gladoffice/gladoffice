// SPDX-License-Identifier: Apache-2.0
// Kept apart from codec.ts so the command line can tell an animation without the browser's codecs.

/** an animated PNG (an `acTL` chunk before the first `IDAT`) or WebP (`VP8X` with the animation flag) */
export function animated(b: Uint8Array): 'image/png' | 'image/webp' | null {
  const text = (at: number) => String.fromCharCode(...b.subarray(at, at + 4))
  if (b[0] === 0x89 && text(1) === 'PNG\r')
    for (
      let at = 8;
      at + 8 <= b.length;
      at += 12 + (((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0)
    ) {
      const type = text(at + 4)
      if (type === 'acTL') return 'image/png'
      if (type === 'IDAT') return null
    }
  return text(0) === 'RIFF' && text(8) === 'WEBP' && text(12) === 'VP8X' && b[20]! & 0x02
    ? 'image/webp'
    : null
}
