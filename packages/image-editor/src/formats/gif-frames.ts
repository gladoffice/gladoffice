// SPDX-License-Identifier: Apache-2.0
// GIF in as frames (docs/spec/image-editor.md, Full image editor → Formats): an animated
// GIF's frames, each composed over the ones before as a player shows it, become layers,
// bottom first, each with its frame's delay, and the loop count of its NETSCAPE2.0 extension
// as plays (none: once; 0: forever; n: n + 1); the page puts them into a Frames group
// (src/animation/decode.ts). Read with gifuct-js (MIT) in the format worker, loaded on the
// first GIF.
import { decompressFrame, decompressFrames, parseGIF, type ParsedFrame } from 'gifuct-js'
import type { LayerData } from '../codec'
import { blank, clone, type Pixels } from '../pixels'

/**
 * the frames of an animated GIF as whole pictures, or null for a still GIF; with `still`, a
 * still GIF's one frame too (the command line, which has no browser decoder for it)
 */
export function gifFrames(
  bytes: Uint8Array,
  still = false,
): { width: number; height: number; layers: LayerData[]; plays: number } | null {
  const gif = parseGIF(new Uint8Array(bytes).buffer)
  const frames = decompressFrames(gif, true)
  if (frames.length < (still ? 1 : 2)) return null
  const { width, height } = gif.lsd
  const canvas = blank(width, height)
  const layers: LayerData[] = []
  for (const [n, frame] of frames.entries()) {
    const { left, top, width: w, height: h } = frame.dims
    // disposal 3 puts back what was there before this frame
    const before = frame.disposalType === 3 ? clone(canvas) : null
    draw(canvas, frame)
    // the frame's own delay (gifuct-js gives ms), written back by GIF out (Save options)
    layers.push({
      name: `${n + 1}`,
      visible: true,
      opacity: 1,
      pixels: clone(canvas),
      delay: frame.delay,
    })
    // disposal 2 clears the frame's area to transparent
    if (frame.disposalType === 2)
      for (let y = Math.max(0, top); y < Math.min(height, top + h); y++)
        canvas.data.fill(
          0,
          (y * width + Math.max(0, left)) * 4,
          (y * width + Math.min(width, left + w)) * 4,
        )
    else if (before) canvas.data.set(before.data)
  }
  return { width, height, layers, plays: plays(gif.frames) }
}

/** the first frame alone, as a player first shows it, without decoding the others (a still from an animation) */
export function firstGifFrame(bytes: Uint8Array): Pixels | null {
  const gif = parseGIF(new Uint8Array(bytes).buffer)
  const first = gif.frames.find((block) => 'image' in block)
  if (!first) return null
  const canvas = blank(gif.lsd.width, gif.lsd.height)
  draw(canvas, decompressFrame(first as Parameters<typeof decompressFrame>[0], gif.gct, true))
  return canvas
}

/** a frame's patch over the canvas, its transparent pixels leaving what is there */
function draw(canvas: Pixels, frame: ParsedFrame): void {
  const { left, top, width: w, height: h } = frame.dims
  for (let y = 0; y < h; y++) {
    const cy = top + y
    if (cy < 0 || cy >= canvas.height) continue
    for (let x = 0; x < w; x++) {
      const cx = left + x
      const i = (y * w + x) * 4
      if (cx < 0 || cx >= canvas.width || frame.patch[i + 3] === 0) continue
      canvas.data.set(frame.patch.subarray(i, i + 4), (cy * canvas.width + cx) * 4)
    }
  }
}

/** how many times the GIF plays, from its NETSCAPE2.0 (or ANIMEXTS1.0) loop count */
function plays(blocks: readonly object[]): number {
  for (const block of blocks) {
    const app = (block as { application?: { id?: string; blocks?: ArrayLike<number> } }).application
    if (
      !app ||
      !/^(?:NETSCAPE2\.0|ANIMEXTS1\.0)$/.test(app.id ?? '') ||
      !app.blocks ||
      app.blocks[0] !== 1
    )
      continue
    const repeat = app.blocks[1]! | (app.blocks[2]! << 8)
    return repeat === 0 ? 0 : repeat + 1
  }
  return 1
}
