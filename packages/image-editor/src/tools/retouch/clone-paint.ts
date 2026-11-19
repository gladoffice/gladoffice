// SPDX-License-Identifier: Apache-2.0
// The clone stamp's and healing brush's pixel code (docs/spec/image-editor.md, Retouch
// tools): plain TypeScript, shared by the tools (clone-brush.svelte.ts) and the agent's
// retouch ops (src/agent/retouch.ts), which run in the command line too.
import { cloneFrom } from '../../clone'
import type { TileEdit } from '../../history'
import type { Pixels } from '../../pixels'
import type { Dabs } from './dabs'

/**
 * The clone stamp's paint for `Dabs`: pixel (x, y) of `layer` takes the pixel (dx, dy) away,
 * from `src` (the visible picture, Sample: All layers) or from the layer as it was before
 * the stroke, over what was under it by the coverage and `opacity` (0–1). Pixels whose
 * source lies off the picture stay.
 */
export function clonePaint(
  layer: Pixels,
  edit: TileEdit,
  src: Pixels | null,
  dx: number,
  dy: number,
  opacity: number,
): (x: number, y: number, c: number) => void {
  const { width: W, height: H } = layer
  const from = [0, 0, 0, 0]
  const under = [0, 0, 0, 0]
  return (x, y, c) => {
    const sx = x + dx
    const sy = y + dy
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return
    if (src) for (let k = 0; k < 4; k++) from[k] = src.data[(sy * W + sx) * 4 + k]!
    else edit.original(sx, sy, from)
    edit.original(x, y, under)
    const a = (from[3]! / 255) * (c / 255) * opacity
    const da = under[3]! / 255
    const oa = a + da * (1 - a)
    const i = (y * W + x) * 4
    for (let k = 0; k < 3; k++) layer.data[i + k] = oa ? (from[k]! * a + under[k]! * da * (1 - a)) / oa : 0
    layer.data[i + 3] = oa * 255
  }
}

/** the pixels the dabs covered back as they were before the stroke */
export function restoreCovered(dabs: Dabs, edit: TileEdit, layer: Pixels): void {
  const [x0, y0, x1, y1] = dabs.box
  const { width, data } = layer
  const under = [0, 0, 0, 0]
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (dabs.coverage[y * width + x]) {
        edit.original(x, y, under)
        data.set(under, (y * width + x) * 4)
      }
}

/**
 * The healing brush's release: the painted area keeps the texture (dx, dy) away (from `src`,
 * or the layer) and is blended into its surroundings as Patch does.
 */
export function healStroke(dabs: Dabs, edit: TileEdit, layer: Pixels, src: Pixels | null, dx: number, dy: number): void {
  if (!dabs.trail.length) return
  restoreCovered(dabs, edit, layer)
  cloneFrom(layer, dabs.coverage, src ?? layer, dx, dy)
}
