// SPDX-License-Identifier: Apache-2.0
// Smart Upscale & Enhance (docs/spec/image-editor.md, Smart Upscale & Enhance): the model's result
// put into the picture, shared by the Image menu, the Crop flyout and the AI's `upscale` op.
// The result carries the layer's own alpha (the worker samples it at the new size). With 2× or
// 4× the canvas grows: every other pixel layer and mask is resized as Image size resizes it and
// the layer becomes the result, its buffer taken as it is (no copy). Keep size: the layer takes
// the result's pixels. A shape or text layer is rasterized in the same undo step. Smart Denoise
// (docs/spec/image-editor.md, Smart Denoise) puts its result in the same way at Keep size, once
// mixed by Keep grain and the selection (`denoiseMix`).
import { masked } from '../adjust/maths'
import type { PictureDoc } from '../doc'
import { group } from '../doc-steps'
import type { Key } from '../i18n'
import { fitInto } from '../fit-into'
import type { Layer, Pixels } from '../pixels'
import { dropSource } from '../shape/drop-source'
import { resizeUniform, scaling } from './resize'

/**
 * The denoiser's `result` (in place, returned) moved back toward `before` by Keep grain
 * (`keepGrain` %) and kept to `selection` (weighted by its mask; null: everywhere), alpha
 * included, as a filter keeps to the selection
 */
export function denoiseMix(
  before: Pixels,
  result: Pixels,
  keepGrain: number,
  selection: Uint8Array | null,
): Pixels {
  const share = 1 - Math.min(100, Math.max(0, keepGrain)) / 100
  if (share === 1 && !selection) return result
  const count = before.width * before.height
  const weight = new Uint8Array(count)
  for (let p = 0; p < count; p++) weight[p] = Math.round((selection ? selection[p]! : 255) * share)
  masked(before, result, weight)
  return result
}

export type UpscaleScale = 1 | 2 | 4

/** the layer when the job started: the canvas's size, its pixels and its text or shape source */
export interface UpscaleBefore extends Pixels {
  source?: unknown
}

/**
 * `layer` (a pixel layer of `doc`) replaced by `result`, the model's output at `scale`, as
 * steps named `label` (a late string, "Smart Upscale" or "Smart Enhance", in the user's
 * language): one step, or two (rasterize, then the result) for a shape or text layer, which
 * the caller groups (`applyUpscale`; the AI's batch is a group already)
 */
export function upscaleSteps(
  doc: PictureDoc,
  layer: Layer,
  scale: UpscaleScale,
  result: Pixels,
  label: string,
): void {
  const width = doc.width * scale
  const height = doc.height * scale
  if (result.width !== width || result.height !== height)
    throw new Error(`the upscaled layer must be ${width} × ${height}`)
  if (scale === 1) {
    // the edit drops a shape or text source in its own step (doc.begin)
    doc.edit(label as Key, (p) => p.data.set(result.data), layer)
    return
  }
  if (layer.shape || layer.text) dropSource(doc, layer)
  // the other text and shape layers keep their sources, scaled, and their pixels outside the
  // canvas; the upscaled one's are dropped (the model sees the canvas only)
  const others = scaling(doc, width, height)
  resizeUniform(
    doc,
    width,
    height,
    (p, l) => (p === layer.pixels ? result : others(p, l)),
    label as Key,
  )
}

/** `upscaleSteps` as one undo step */
function applyUpscale(
  doc: PictureDoc,
  layer: Layer,
  scale: UpscaleScale,
  result: Pixels,
  label: string,
): Promise<unknown> {
  return group(doc, label as Key, () => upscaleSteps(doc, layer, scale, result, label))
}

/** whether two pixel buffers hold the same bytes, four at a time (an RGBA buffer's length is a multiple of 4) */
function same(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length >> 2)
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length >> 2)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

/**
 * A finished background job's result put into the picture as it is now (Running in the
 * background, What it changes): `layer` and `before` (its bytes, its text or shape source and
 * the canvas's size when the job started) unchanged and the layer not locked, the layer takes it
 * (`applyUpscale`); else the result never overwrites anything: it is a new layer named `label`
 * above the layer, in its group (at the top when the layer is gone), the canvas grown for 2× or
 * 4× when it kept its size, the result fitted into it when it changed size. One undo step either
 * way; `'added'` says it is a new layer.
 */
export function placeUpscale(
  doc: PictureDoc,
  layer: Layer,
  before: UpscaleBefore,
  scale: UpscaleScale,
  result: Pixels,
  label: string,
): Promise<'replaced' | 'added'> {
  const at = doc.layers.indexOf(layer)
  const sameCanvas = doc.width === before.width && doc.height === before.height
  if (
    sameCanvas &&
    at >= 0 &&
    !layer.kind &&
    !doc.lockedLayer(layer) &&
    (layer.text ?? layer.shape) === before.source &&
    same(layer.pixels.data, before.data)
  )
    return applyUpscale(doc, layer, scale, result, label).then(() => 'replaced' as const)
  const added = group(doc, label as Key, () => {
    let pixels = result
    if (!sameCanvas) pixels = fitInto(result, doc.width, doc.height)
    else if (scale > 1) {
      const width = doc.width * scale
      const height = doc.height * scale
      resizeUniform(doc, width, height, scaling(doc, width, height), label as Key)
    }
    const fresh = doc.addLayer(pixels, label, label as Key, at >= 0 ? at + 1 : doc.layers.length)
    // right above the layer is inside its group (a group's layers lie below its header)
    if (at >= 0 && layer.parent !== undefined) fresh.parent = layer.parent
  })
  return added.then(() => 'added' as const)
}
