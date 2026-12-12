// SPDX-License-Identifier: Apache-2.0
// Writes orientation-1.jpg … orientation-8.jpg next to this file: a picture of our own (red
// top left, green top right, blue bottom left, yellow bottom right), 32 px tall and
// 48 + 8 × orientation px wide, so each file is told apart by its width, stored turned or
// mirrored so that it shows upright once its Exif orientation is applied.
// Headless Chromium encodes the pixels; the orientation goes into a minimal Exif segment.
//   node e2e/web/fixtures/exif/make.mjs
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const HEIGHT = 32
const here = dirname(fileURLToPath(import.meta.url))

/** A big-endian Exif APP1 segment holding only the orientation. */
function exifSegment(orientation) {
  // prettier-ignore
  return Buffer.from([
    0xff, 0xe1, 0, 34,
    0x45, 0x78, 0x69, 0x66, 0, 0,
    0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8,
    0, 1,
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0,
    0, 0, 0, 0,
  ])
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (let orientation = 1; orientation <= 8; orientation++) {
    const base64 = await page.evaluate(
      ({ orientation, W, H }) => {
        const swapped = orientation >= 5
        const sw = swapped ? H : W
        const sh = swapped ? W : H
        // where the stored pixel (x, y) shows once the orientation is applied
        const shown = [
          (x, y) => [x, y],
          (x, y) => [sw - 1 - x, y],
          (x, y) => [sw - 1 - x, sh - 1 - y],
          (x, y) => [x, sh - 1 - y],
          (x, y) => [y, x],
          (x, y) => [sh - 1 - y, x],
          (x, y) => [sh - 1 - y, sw - 1 - x],
          (x, y) => [y, sw - 1 - x],
        ][orientation - 1]
        const colours = [
          [220, 30, 30],
          [30, 170, 60],
          [30, 60, 220],
          [240, 210, 30],
        ]
        const canvas = globalThis.document.createElement('canvas')
        canvas.width = sw
        canvas.height = sh
        const context = canvas.getContext('2d')
        const image = context.createImageData(sw, sh)
        for (let y = 0; y < sh; y++)
          for (let x = 0; x < sw; x++) {
            const [dx, dy] = shown(x, y)
            const colour = colours[(dy < H / 2 ? 0 : 2) + (dx < W / 2 ? 0 : 1)]
            image.data.set([...colour, 255], (y * sw + x) * 4)
          }
        context.putImageData(image, 0, 0)
        return canvas.toDataURL('image/jpeg', 0.95).split(',')[1]
      },
      { orientation, W: 48 + 8 * orientation, H: HEIGHT },
    )
    const jpeg = Buffer.from(base64, 'base64')
    // the Exif segment right after the start of image, before Chromium's JFIF segment
    const out = Buffer.concat([jpeg.subarray(0, 2), exifSegment(orientation), jpeg.subarray(2)])
    writeFileSync(resolve(here, `orientation-${orientation}.jpg`), out)
  }
} finally {
  await browser.close()
}
