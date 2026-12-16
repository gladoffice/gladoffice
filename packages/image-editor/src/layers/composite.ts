// SPDX-License-Identifier: Apache-2.0
// The layer model's compositing (docs/spec/image-editor.md, Layer model): blend modes by the
// W3C formulas (Compositing and Blending Level 1), layer masks, groups that pass through or
// are composited alone first, and adjustment layers over what is under them. One function for
// the canvas, Apply, export and the thumbnails; it loads when a document first needs it.
// Plain layers are drawn with the canvas's own blend modes where there is one (Off the page).
import { adjustmentDef, renderOf } from '../adjust/registry'
import { blank, clone, styled, type BlendMode, type Layer, type Pixels } from '../pixels'
import { nativeCanvas, type NativeCanvas } from './native-blend'
import { styledBox } from './style'

type Box = [number, number, number, number]
type Rgb = [number, number, number]

/** the separable modes: B(cb, cs) a channel, 0–1 */
const SEPARABLE: Partial<Record<BlendMode, (b: number, s: number) => number>> = {
  normal: (_, s) => s,
  multiply: (b, s) => b * s,
  screen: (b, s) => b + s - b * s,
  overlay: (b, s) => hardLight(s, b),
  darken: Math.min,
  lighten: Math.max,
  colorDodge: (b, s) => (b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s))),
  colorBurn: (b, s) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)),
  hardLight: (b, s) => hardLight(b, s),
  softLight: (b, s) => {
    if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b)
    const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)
    return b + (2 * s - 1) * (d - b)
  },
  difference: (b, s) => Math.abs(b - s),
  exclusion: (b, s) => b + s - 2 * b * s,
}

function hardLight(b: number, s: number): number {
  return s <= 0.5 ? b * 2 * s : b + (2 * s - 1) - b * (2 * s - 1)
}

const lum = (c: Rgb) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
function clipColor(c: Rgb): Rgb {
  const l = lum(c)
  const n = Math.min(c[0], c[1], c[2])
  const x = Math.max(c[0], c[1], c[2])
  if (n < 0) for (let i = 0; i < 3; i++) c[i] = l + ((c[i]! - l) * l) / (l - n || 1)
  if (x > 1) for (let i = 0; i < 3; i++) c[i] = l + ((c[i]! - l) * (1 - l)) / (x - l || 1)
  return c
}
function setLum(c: Rgb, l: number): Rgb {
  const d = l - lum(c)
  return clipColor([c[0] + d, c[1] + d, c[2] + d])
}
const sat = (c: Rgb) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])
function setSat(c: Rgb, s: number): Rgb {
  const x = Math.max(c[0], c[1], c[2])
  const n = Math.min(c[0], c[1], c[2])
  return c.map((v) => (x > n ? ((v - n) * s) / (x - n) : 0)) as Rgb
}

/** B(Cb, Cs): the blended colour of a backdrop and a source colour (channels 0–1) */
function blendColor(mode: BlendMode, cb: Rgb, cs: Rgb): Rgb {
  const f = SEPARABLE[mode]
  if (f) return [f(cb[0], cs[0]), f(cb[1], cs[1]), f(cb[2], cs[2])]
  switch (mode) {
    case 'hue':
      return setLum(setSat([...cs], sat(cb)), lum(cb))
    case 'saturation':
      return setLum(setSat([...cb], sat(cs)), lum(cb))
    case 'color':
      return setLum([...cs], lum(cb))
    default:
      return setLum([...cb], lum(cs))
  }
}

/** a mask's value (0–1) at picture pixel `p`: its grey (luma) times its alpha */
export function maskValue(mask: Uint8ClampedArray, p: number): number {
  const i = p * 4
  return (
    ((0.299 * mask[i]! + 0.587 * mask[i + 1]! + 0.114 * mask[i + 2]!) / 255) * (mask[i + 3]! / 255)
  )
}

/** the layer's mask, when it has one switched on */
const maskOf = (layer: Layer) => (layer.mask?.visible ? layer.mask.pixels.data : null)

interface Frame {
  /** the picture's width (the stride of layers and masks) */
  width: number
  box: Box
}

/**
 * Composites `src` (RGBA, `stride` wide, read from (sx, sy) on) into `acc` (the box) with the
 * blend mode, opacity and mask: Cs' = (1 − αb)·Cs + αb·B(Cb, Cs), then source-over.
 */
function blendInto(
  acc: Pixels,
  src: Uint8ClampedArray,
  stride: number,
  sx: number,
  sy: number,
  mode: BlendMode,
  opacity: number,
  mask: Uint8ClampedArray | null,
  { width, box }: Frame,
): void {
  const d = acc.data
  const bw = acc.width
  const cb: Rgb = [0, 0, 0]
  const cs: Rgb = [0, 0, 0]
  for (let y = 0; y < acc.height; y++)
    for (let x = 0; x < bw; x++) {
      const j = ((sy + y) * stride + sx + x) * 4
      let as = (src[j + 3]! / 255) * opacity
      if (mask && as > 0) as *= maskValue(mask, (box[1] + y) * width + box[0] + x)
      if (as <= 0) continue
      const i = (y * bw + x) * 4
      const ab = d[i + 3]! / 255
      for (let c = 0; c < 3; c++) {
        cb[c] = d[i + c]! / 255
        cs[c] = src[j + c]! / 255
      }
      const b = mode === 'normal' || ab === 0 ? cs : blendColor(mode, cb, cs)
      const ao = as + ab * (1 - as)
      for (let c = 0; c < 3; c++) {
        const mixed = (1 - ab) * cs[c]! + ab * b[c]!
        d[i + c] = ((as * mixed + ab * (1 - as) * cb[c]!) / ao) * 255
      }
      d[i + 3] = ao * 255
    }
}

/**
 * `acc` moved toward `to` by `k` (and the mask): a pass-through group's opacity. Colours mix
 * weighted by their alpha, or a layer over transparency would fade toward black.
 */
function mix(
  acc: Pixels,
  to: Pixels,
  k: number,
  mask: Uint8ClampedArray | null,
  { width, box }: Frame,
): void {
  const d = acc.data
  const t = to.data
  for (let y = 0; y < acc.height; y++)
    for (let x = 0; x < acc.width; x++) {
      const w = mask ? k * maskValue(mask, (box[1] + y) * width + box[0] + x) : k
      const i = (y * acc.width + x) * 4
      const ad = d[i + 3]! * (1 - w)
      const at = t[i + 3]! * w
      const ao = ad + at
      for (let c = 0; c < 3; c++) d[i + c] = ao ? (d[i + c]! * ad + t[i + c]! * at) / ao : 0
      d[i + 3] = ao
    }
}

/** an adjustment's result over `acc`: blended by the layer's mode, by its opacity and mask */
function adjustInto(
  acc: Pixels,
  adjusted: Pixels,
  mode: BlendMode,
  k: number,
  mask: Uint8ClampedArray | null,
  frame: Frame,
): void {
  const d = acc.data
  const a = adjusted.data
  const cb: Rgb = [0, 0, 0]
  const cs: Rgb = [0, 0, 0]
  for (let y = 0; y < acc.height; y++)
    for (let x = 0; x < acc.width; x++) {
      const i = (y * acc.width + x) * 4
      if (!d[i + 3]) continue
      const w = mask ? k * maskValue(mask, (frame.box[1] + y) * frame.width + frame.box[0] + x) : k
      if (w <= 0) continue
      for (let c = 0; c < 3; c++) {
        cb[c] = d[i + c]! / 255
        cs[c] = a[i + c]! / 255
      }
      const b = mode === 'normal' ? cs : blendColor(mode, cb, cs)
      for (let c = 0; c < 3; c++) d[i + c] = (cb[c]! + (b[c]! - cb[c]!) * w) * 255
    }
}

/** sees each adjustment layer with what is under it (box-sized), e.g. to save its result as pixels */
type Capture = (layer: Layer, under: Pixels) => void

/**
 * The visible picture inside `box`, as a picture the size of the box: the layers bottom
 * first, each group's layers inside it (`parent`), with their blend modes, masks and
 * adjustment layers.
 */
export function composite(
  layers: readonly Layer[],
  width: number,
  height: number,
  box: Box = [0, 0, width, height],
  capture?: Capture,
): Pixels {
  const frame: Frame = { width, box }
  const groups = new Set(layers.filter((l) => l.kind === 'group').map((l) => l.id))
  const children = new Map<number | undefined, Layer[]>()
  for (const layer of layers) {
    const at = layer.parent !== undefined && groups.has(layer.parent) ? layer.parent : undefined
    children.set(at, [...(children.get(at) ?? []), layer])
  }
  const [x0, y0, x1, y1] = box
  const out = blank(x1 - x0, y1 - y0)
  const stack = (list: readonly Layer[], acc: Pixels) => {
    // a run of plain layers is drawn on one canvas (Off the page): `acc` goes up once, comes back once
    let canvas: NativeCanvas | null | undefined
    const onCanvas = () =>
      canvas === undefined ? (canvas = nativeCanvas(acc.width, acc.height, acc.data)) : canvas
    const back = () => {
      canvas?.read(acc.data)
      canvas = undefined
    }
    for (const layer of list) {
      if (!layer.visible) {
        // a PSD save keeps a hidden adjustment PSD has none of as its result (./psd.ts): it
        // still sees what would be under it, a hidden group's on a throwaway copy
        if (capture && (layer.kind === 'adjustment' || layer.kind === 'group')) {
          back()
          if (layer.kind === 'group') {
            const own =
              layer.blend && layer.blend !== 'passThrough'
                ? blank(acc.width, acc.height)
                : clone(acc)
            stack(children.get(layer.id) ?? [], own)
          } else if (layer.adjustment) capture(layer, clone(acc))
        }
        continue
      }
      const mask = maskOf(layer)
      const mode = !layer.blend || layer.blend === 'passThrough' ? 'normal' : layer.blend
      if (layer.kind === 'group' && layer.blend && layer.blend !== 'passThrough') {
        // a group with its own mode: its layers alone first, then blended in
        const own = blank(acc.width, acc.height)
        stack(children.get(layer.id) ?? [], own)
        if (!mask && onCanvas()) canvas!.draw(own.data, acc.width, 0, 0, mode, layer.opacity)
        else {
          back()
          blendInto(acc, own.data, acc.width, 0, 0, mode, layer.opacity, mask, frame)
        }
        continue
      }
      // a plain pixel layer: on the canvas
      if (!layer.kind && layer.pixels.width && !mask && !styled(layer) && onCanvas()) {
        canvas!.draw(layer.pixels.data, width, x0, y0, mode, layer.opacity)
        continue
      }
      // the rest on the formulas
      back()
      if (layer.kind === 'group') {
        // a pass-through group
        const kids = children.get(layer.id) ?? []
        if (layer.opacity >= 1 && !mask) stack(kids, acc)
        else {
          const own = clone(acc)
          stack(kids, own)
          mix(acc, own, layer.opacity, mask, frame)
        }
      } else if (layer.kind === 'adjustment') {
        const def = layer.adjustment && adjustmentDef(layer.adjustment.id)
        if (!def) continue
        capture?.(layer, clone(acc))
        const adjusted = blank(acc.width, acc.height)
        renderOf(def, layer.adjustment!.values)(acc, adjusted)
        adjustInto(acc, adjusted, mode, layer.opacity, mask, frame)
      } else if (styled(layer)) {
        // a styled layer: its effects drawn for the box, its mask already in them
        blendInto(
          acc,
          styledBox(layer, width, height, box),
          x1 - x0,
          0,
          0,
          mode,
          layer.opacity,
          null,
          frame,
        )
      } else blendInto(acc, layer.pixels.data, width, x0, y0, mode, layer.opacity, mask, frame)
    }
    back()
  }
  stack(children.get(undefined) ?? [], out)
  return out
}

/**
 * `top` composited onto `below`'s own pixels with its mode, opacity, mask and style (Merge
 * down); `below` keeps its mode, opacity and mask.
 */
export function mergeInto(below: Pixels, top: Layer): void {
  const mode = !top.blend || top.blend === 'passThrough' ? 'normal' : top.blend
  const { width, height } = below
  const frame: Frame = { width, box: [0, 0, width, height] }
  if (styled(top))
    return blendInto(
      below,
      styledBox(top, width, height, frame.box),
      width,
      0,
      0,
      mode,
      top.opacity,
      null,
      frame,
    )
  const mask = maskOf(top)
  const canvas = mask ? null : nativeCanvas(width, height, below.data)
  if (!canvas) return blendInto(below, top.pixels.data, width, 0, 0, mode, top.opacity, mask, frame)
  canvas.draw(top.pixels.data, width, 0, 0, mode, top.opacity)
  canvas.read(below.data)
}
