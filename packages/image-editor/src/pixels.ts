// SPDX-License-Identifier: Apache-2.0
// RGBA buffers and compositing (docs/spec/image-editor.md, Document). Plain data, so
// every tool is tested without a browser.
import type { Pixels } from '@gladoffice/cutout/colour'
import type { ShapeSource } from './shape/model'
import type { TextSource } from './text/commit'
import type { Outside } from './outside'

export type { Pixels }

export function blank(width: number, height: number): Pixels {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

/** the part of a layer at rest that holds something, at (x, y): transparent black lies round it */
export interface Rest {
  readonly x: number
  readonly y: number
  /** never written: copies share it */
  readonly pixels: Pixels
  /** another layer at rest with the same part */
  again(): Pixels
}
/** the layers at rest (./rest, loaded with the first): reading one's `data` makes it whole */
export const resting = new WeakMap<Pixels, Rest>()

/**
 * where `p` may hold something inside `box`, and what to read it from without waking it: the
 * part's corner `at` is (x, y) of `from`; null where all is transparent
 */
export function partIn(p: Pixels, box: readonly [number, number, number, number]) {
  const r = resting.get(p)
  const from = r?.pixels ?? p
  const { x: left, y: top } = r ?? { x: 0, y: 0 }
  const at: [number, number, number, number] = [
    Math.max(box[0], left),
    Math.max(box[1], top),
    Math.min(box[2], left + from.width),
    Math.min(box[3], top + from.height),
  ]
  if (at[0] >= at[2] || at[1] >= at[3]) return null
  return { from, at, x: at[0] - left, y: at[1] - top }
}

export function clone(p: Pixels): Pixels {
  const r = resting.get(p)
  if (r) return r.again()
  return { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) }
}

/** the blend modes (docs/spec/image-editor.md, Layer model; the W3C compositing formulas) */
export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'colorDodge',
  'colorBurn',
  'hardLight',
  'softLight',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const
export type BlendMode = (typeof BLEND_MODES)[number]

/**
 * A layer of the stack. The layer model's extras (blend mode, mask, groups, adjustment
 * layers) are optional, so a picture of Normal pixel layers stays as it was. The stack is
 * flat, bottom first: a group comes right after (above) its layers, which name it as
 * `parent`; a group and an adjustment layer have no pixels (0 × 0).
 */
export interface Layer {
  id: number
  name: string
  visible: boolean
  /** 0–1 */
  opacity: number
  pixels: Pixels
  /** Normal when absent; a group passes through when absent or 'passThrough' */
  blend?: BlendMode | 'passThrough'
  /** the layer mask: grey pixels of the picture's size (white shows); `visible` false disables it */
  mask?: Layer
  /** a group or an adjustment layer; a pixel layer when absent */
  kind?: 'group' | 'adjustment'
  /** the id of the group the layer is in */
  parent?: number
  /** a group folded in the Layers panel */
  folded?: boolean
  /** an adjustment layer's adjustment (`src/adjust/registry.ts`) and its values */
  adjustment?: { id: string; values: Record<string, unknown> }
  /** a text layer's source, kept while the picture is open (Text stays editable) */
  text?: TextSource
  /** a shape layer's source: its pixels are drawn from it (Layer model › Shape layers) */
  shape?: ShapeSource | undefined
  /** a frame's delay in ms (an animation's frame, or a GIF opened with its frames), written back by GIF out */
  delay?: number
  /**
   * on a group: it is the animation's Frames group, its direct children the frames
   * (docs/spec/image-editor.md, Animation); `loop` is how many times it plays, 0 forever
   */
  anim?: { loop: number }
  /** a pixel layer's effects, drawn from its pixels when it is composited (src/layers/style.ts) */
  style?: LayerStyle
  /** Photoshop's Lock all: no pixel or position edit, no delete (docs/spec/image-editor.md, Layer model › Lock) */
  locked?: boolean
  /** its pixels past the canvas edges, never changed in place (src/outside.ts; Pixels outside the canvas) */
  outside?: Outside | undefined
  /** its id in a .gladimage, kept from open to save (src/layer-keys.ts) */
  key?: string
  /**
   * what a PSD says of the layer (or, on a mask, of the mask) that is not drawn here: Fill
   * opacity, Blend If, a mask's density and feather, as ag-psd has them, written back unchanged.
   * `moved` once the picture was cropped, turned or resized: what holds places is no longer true
   */
  psdKept?: Readonly<Record<string, unknown>> | undefined
}

/**
 * What the first open needs of src/outside.ts, which sets it as it loads (after the first open:
 * Budgets). It is there whenever a layer has an `outside`, as only that module makes one and
 * the codec loads it for a file's; a move that lands waits for it (editor/transform.ts, outsideCode).
 */
export const beyond: {
  code?: Pick<
    typeof import('./outside'),
    'contentBounds' | 'mergeOutside' | 'movedOut' | 'withOutside'
  >
} = {}

/**
 * a layer to read while the picture is edited on: its own pixels and mask. The rest is shared,
 * as an edit replaces a layer's source, style or adjustment and never writes into it
 */
export function cloneLayer(layer: Layer): Layer {
  const { mask } = layer
  return {
    ...layer,
    pixels: clone(layer.pixels),
    ...(mask ? { mask: { ...mask, pixels: clone(mask.pixels) } } : {}),
  }
}

/** the layer style's effects (docs/spec/image-editor.md, Layer styles): opacity in %, sizes in px, colours #rrggbb */
export interface LayerStyle {
  dropShadow?: { color: string; opacity: number; angle: number; distance: number; size: number }
  stroke?: {
    color: string
    size: number
    position: 'outside' | 'inside' | 'center'
    opacity: number
  }
  outerGlow?: { color: string; opacity: number; size: number }
  colorOverlay?: { color: string; opacity: number }
}

/** whether a layer draws effects */
export const styled = (layer: Pick<Layer, 'kind' | 'style'>): boolean =>
  !layer.kind && !!layer.style && Object.values(layer.style).some(Boolean)

/** whether the layers use the layer model (a blend mode, a mask, a group, an adjustment layer or a shape layer) */
export function isAdvanced(layers: readonly Layer[]): boolean {
  return layers.some(
    (l) => l.kind || l.mask || (l.blend && l.blend !== 'normal') || styled(l) || l.shape,
  )
}

/**
 * Draws `src` over `dst` (both premultiplied-free RGBA of the same size) with `opacity`,
 * the source-over rule, inside the box [x0, y0, x1, y1) (the whole picture by default).
 */
export function over(
  dst: Pixels,
  src: Pixels,
  opacity = 1,
  box: [number, number, number, number] = [0, 0, dst.width, dst.height],
): void {
  const d = dst.data
  const s = src.data
  const w = dst.width
  for (let y = box[1]; y < box[3]; y++)
    for (let x = box[0]; x < box[2]; x++) {
      const i = (y * w + x) * 4
      const sa = (s[i + 3]! / 255) * opacity
      if (sa <= 0) continue
      const da = d[i + 3]! / 255
      const oa = sa + da * (1 - sa)
      for (let c = 0; c < 3; c++) d[i + c] = (s[i + c]! * sa + d[i + c]! * da * (1 - sa)) / oa
      d[i + 3] = oa * 255
    }
}

/** the visible layers flattened, bottom first */
export function flatten(
  layers: readonly Layer[],
  width: number,
  height: number,
  box?: [number, number, number, number],
): Pixels {
  // layers at rest are drawn without waking them
  if (!box && layers.some((l) => resting.has(l.pixels)))
    return flattenBox(layers, width, [0, 0, width, height])
  const out = blank(width, height)
  let first = true
  for (const layer of layers) {
    if (!layer.visible || layer.kind) continue
    // the bottom layer at full opacity over nothing is itself: copied, not blended (Off the page)
    if (first && !box && layer.opacity >= 1) out.data.set(layer.pixels.data)
    else over(out, layer.pixels, layer.opacity, box)
    first = false
  }
  return out
}

const tmp = new Float64Array(4)
/** bilinear sample at (x, y) in pixel-centre coordinates; transparent outside */
export function sample(p: Pixels, x: number, y: number): Float64Array {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  let r = 0
  let g = 0
  let b = 0
  let alpha = 0
  let wsum = 0
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      const xx = x0 + i
      const yy = y0 + j
      const w = (i ? fx : 1 - fx) * (j ? fy : 1 - fy)
      if (w === 0) continue
      wsum += w
      if (xx < 0 || yy < 0 || xx >= p.width || yy >= p.height) continue
      const k = (yy * p.width + xx) * 4
      const a = p.data[k + 3]! * w
      r += p.data[k]! * a
      g += p.data[k + 1]! * a
      b += p.data[k + 2]! * a
      alpha += a
    }
  if (alpha > 0) {
    r /= alpha
    g /= alpha
    b /= alpha
  }
  tmp[0] = r
  tmp[1] = g
  tmp[2] = b
  tmp[3] = wsum > 0 ? alpha / wsum : 0
  return tmp
}

/** the visible layers flattened inside `box` only, as a picture the size of the box */
export function flattenBox(
  layers: readonly Layer[],
  width: number,
  box: [number, number, number, number],
): Pixels {
  const [x0, y0, x1, y1] = box
  const w = x1 - x0
  const h = y1 - y0
  const out = blank(w, h)
  let first = true
  for (const layer of layers) {
    if (!layer.visible || layer.kind) continue
    // the bottom layer at full opacity is copied straight into the picture, not blended
    const copy = first && layer.opacity >= 1
    first = false
    const held = partIn(layer.pixels, box)
    if (!held) continue
    const [left, top, right, bottom] = held.at
    const part: Pixels = copy
      ? out
      : { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
    const { data, width: stride } = held.from
    for (let y = 0; y < bottom - top; y++) {
      const from = ((held.y + y) * stride + held.x) * 4
      part.data.set(
        data.subarray(from, from + (right - left) * 4),
        ((top - y0 + y) * w + left - x0) * 4,
      )
    }
    if (!copy) over(out, part, layer.opacity, [left - x0, top - y0, right - x0, bottom - y0])
  }
  return out
}
