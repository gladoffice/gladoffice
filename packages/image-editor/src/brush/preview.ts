// SPDX-License-Identifier: Apache-2.0
/**
 * The engine's drawings of a brush (docs/spec/image-editor.md, Brush options UI › Brush
 * settings, The preset picker): the live preview's and the picker rows' S-curve and the Tip
 * tiles' dabs, on paper (document content: the same in both themes, never theme colours).
 * `strokeCoverage` is the same stroke as numbers, for the contact sheet and the tests.
 */
import { Stroke } from '../stroke'
import { blank, type Pixels } from '../pixels'
import { bitmapTip, fieldValue, strokeLook, strokeMediaIds } from './fields'
import type { GrayMap } from './grain'
import type { PaperId } from './ids'
import { loadBrushMedia } from './media'

const WHITE = [255, 255, 255, 255]
const GREY = [128, 128, 128, 255]

/** what a stroke paints with beyond its values */
export interface StrokeMaps {
  tipMaps?: readonly GrayMap[] | null
  paper?: GrayMap | null
  /** the picture's paper `paper` is the grain of (Smooth when left out) */
  paperId?: PaperId
  seed?: number
}

/**
 * a brush stroke of `values` (the op's units; a missing field takes its default) through
 * `points` ([x, y, pressure]) on `pixels`, `size` in place of its own when given
 */
function strokeOn(
  pixels: Pixels,
  values: object,
  points: readonly (readonly [number, number, number])[],
  color: [number, number, number],
  maps: StrokeMaps = {},
  size?: number,
): void {
  const { width } = pixels
  const before = pixels.data.slice()
  const edit = {
    touch() {},
    original(x: number, y: number, out: Uint8ClampedArray | number[]) {
      const i = (y * width + x) * 4
      for (let c = 0; c < 4; c++) out[c] = before[i + c]!
    },
  }
  const n = (path: string) => fieldValue(values, path) as number
  // the real stroke's look (begin.ts), so a wash on Smooth paper does not granulate here either
  const paperId = maps.paperId ?? 'smooth'
  const look = strokeLook(values, paperId, (id) =>
    id === paperId ? maps.paper && [maps.paper] : maps.tipMaps,
  )
  const stroke = new Stroke(pixels, edit, {
    mode: 'brush',
    size: size ?? n('size'),
    opacity: n('opacity') / 100,
    hardness: n('hardness') / 100,
    color,
    ...look,
    seed: maps.seed ?? 1,
  })
  for (const [x, y, p] of points) stroke.to(x, y, p)
  stroke.finish()
}

/** a stroke's coverage (0–1 a pixel, the opacity in it) over a `w` × `h` canvas, the most of it and `into`'s */
export function strokeCoverage(
  w: number,
  h: number,
  values: object,
  points: readonly (readonly [number, number, number])[],
  maps: StrokeMaps = {},
  into = new Float32Array(w * h),
): Float32Array {
  const pixels = blank(w, h)
  strokeOn(pixels, values, points, [0, 0, 0], maps)
  for (let p = 0; p < into.length; p++) into[p] = Math.max(into[p]!, pixels.data[p * 4 + 3]! / 255)
  return into
}

/** an S-curve across a w × h box, `margin` in from its ends, a pen's pressure rising and falling along it */
function sCurve(w: number, h: number, margin: number, count = 48): [number, number, number][] {
  return Array.from({ length: count + 1 }, (_, k) => {
    const t = k / count
    return [
      margin + t * (w - 2 * margin),
      h / 2 - Math.sin(t * 2 * Math.PI) * (h / 4),
      0.3 + 0.7 * Math.sin(t * Math.PI),
    ]
  })
}

/** the tip and paper maps a drawing of `values` on `paper` needs, loaded; a file that cannot load draws without it */
export async function mapsFor(values: object, paper: PaperId): Promise<StrokeMaps> {
  const tip = bitmapTip(values)
  const grain = strokeMediaIds(values, paper).includes(paper)
  const [tipMaps, papers] = await Promise.all([
    tip ? loadBrushMedia(tip).catch(() => null) : null,
    grain ? loadBrushMedia(paper).catch(() => null) : null,
  ])
  return { tipMaps, paper: papers?.[0] ?? null, paperId: paper }
}

function show(canvas: HTMLCanvasElement, pixels: Pixels): void {
  const data = pixels.data as Uint8ClampedArray<ArrayBuffer>
  canvas.getContext('2d')?.putImageData(new ImageData(data, pixels.width, pixels.height), 0, 0)
}

/**
 * the live preview and a picker row: the S-curve on paper, the size kept to what fits; the
 * eraser's in black over mid grey
 */
export function drawPreview(
  canvas: HTMLCanvasElement,
  values: object,
  color: [number, number, number],
  eraser: boolean,
  maps: StrokeMaps = {},
): void {
  const w = canvas.width
  const h = canvas.height
  const pixels = blank(w, h)
  const ground = eraser ? GREY : WHITE
  for (let i = 0; i < pixels.data.length; i += 4) pixels.data.set(ground, i)
  const size = Math.min(fieldValue(values, 'size') as number, h * 0.4)
  strokeOn(pixels, values, sCurve(w, h, 12), eraser ? [0, 0, 0] : color, maps, size)
  show(canvas, pixels)
}

/** a Tip tile: a short stroke of the tip `shape`, turned to show its width */
export function drawTip(
  canvas: HTMLCanvasElement,
  values: object,
  shape: string,
  tipMaps: readonly GrayMap[] | null,
): void {
  const w = canvas.width
  const h = canvas.height
  const pixels = blank(w, h)
  for (let i = 0; i < pixels.data.length; i += 4) pixels.data.set(WHITE, i)
  const look = {
    ...values,
    opacity: 100,
    flow: 100,
    tip: {
      shape,
      roundness: shape === 'flat' || shape === 'bristle' ? 35 : 100,
      angle: 90,
      angleFollowsStroke: true,
    },
    dynamics: {},
    texture: {},
    ink: {},
  }
  const points: [number, number, number][] = [
    [w * 0.3, h / 2, 1],
    [w * 0.7, h / 2, 1],
  ]
  strokeOn(pixels, look, points, [0, 0, 0], { tipMaps }, h * 0.7)
  show(canvas, pixels)
}
