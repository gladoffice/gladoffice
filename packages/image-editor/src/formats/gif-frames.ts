// SPDX-License-Identifier: Apache-2.0
// GIF in as frames (docs/spec/image-editor.md, Full picture editor → Formats): an animated
// GIF's frames, each composed over the ones before as a player shows it, become layers,
// bottom first, each with its frame's delay. Read with gifuct-js (MIT) in the format worker,
// loaded on the first GIF.
import { decompressFrames, parseGIF } from 'gifuct-js'
import type { LayerData } from '../codec'
import { blank, clone } from '../pixels'

/** the frames of an animated GIF as whole pictures, or null for a still GIF */
export function gifFrames(bytes: Uint8Array): { width: number; height: number; layers: LayerData[] } | null {
  const gif = parseGIF(new Uint8Array(bytes).buffer)
  const frames = decompressFrames(gif, true)
  if (frames.length < 2) return null
  const { width, height } = gif.lsd
  const canvas = blank(width, height)
  const layers: LayerData[] = []
  for (const [n, frame] of frames.entries()) {
    const { left, top, width: w, height: h } = frame.dims
    // disposal 3 puts back what was there before this frame
    const before = frame.disposalType === 3 ? clone(canvas) : null
    for (let y = 0; y < h; y++) {
      const cy = top + y
      if (cy < 0 || cy >= height) continue
      for (let x = 0; x < w; x++) {
        const cx = left + x
        const i = (y * w + x) * 4
        if (cx < 0 || cx >= width || frame.patch[i + 3] === 0) continue
        canvas.data.set(frame.patch.subarray(i, i + 4), (cy * width + cx) * 4)
      }
    }
    // the frame's own delay (gifuct-js gives ms), written back by GIF out (Save options)
    layers.push({ name: `${n + 1}`, visible: true, opacity: 1, pixels: clone(canvas), delay: frame.delay })
    // disposal 2 clears the frame's area to transparent
    if (frame.disposalType === 2)
      for (let y = Math.max(0, top); y < Math.min(height, top + h); y++)
        canvas.data.fill(0, (y * width + Math.max(0, left)) * 4, (y * width + Math.min(width, left + w)) * 4)
    else if (before) canvas.data.set(before.data)
  }
  return { width, height, layers }
}
