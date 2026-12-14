// SPDX-License-Identifier: Apache-2.0
/**
 * The engine's drawings of a brush (docs/spec/image-editor.md, Brush options UI › Brush
 * settings): the live preview's S-curve and the Tip tiles' dabs, on paper (document content:
 * the same in both themes, never theme colours).
 */
import { Stroke } from '../paint'
import { blank, type Pixels } from '../pixels'
import { strokeLook, type BrushValues } from './fields'

const WHITE = [255, 255, 255, 255]
const GREY = [128, 128, 128, 255]

/** a stroke of `values` through `points` ([x, y, pressure]) on paper, as the canvas's pixels */
function paint(
  width: number,
  height: number,
  values: BrushValues,
  points: [number, number, number][],
  color: [number, number, number],
  paper: number[],
  size: number,
): Pixels {
  const pixels = blank(width, height)
  for (let i = 0; i < pixels.data.length; i += 4) pixels.data.set(paper, i)
  const before = pixels.data.slice()
  const edit = {
    touch() {},
    original(x: number, y: number, out: Uint8ClampedArray | number[]) {
      const i = (y * width + x) * 4
      for (let c = 0; c < 4; c++) out[c] = before[i + c]!
    },
  }
  const stroke = new Stroke(pixels, edit, {
    mode: 'brush',
    size,
    opacity: values.opacity / 100,
    hardness: values.hardness / 100,
    color,
    ...strokeLook(values),
  })
  for (const [x, y, p] of points) stroke.to(x, y, p)
  stroke.finish()
  return pixels
}

function show(canvas: HTMLCanvasElement, pixels: Pixels): void {
  const data = pixels.data as Uint8ClampedArray<ArrayBuffer>
  canvas.getContext('2d')?.putImageData(new ImageData(data, pixels.width, pixels.height), 0, 0)
}

/**
 * the live preview: an S-curve across the canvas, a pen's pressure rising and falling along
 * it, the size kept to what fits; the eraser's in black over mid grey
 */
export function drawPreview(
  canvas: HTMLCanvasElement,
  values: BrushValues,
  color: [number, number, number],
  eraser: boolean,
): void {
  const w = canvas.width
  const h = canvas.height
  const points: [number, number, number][] = []
  for (let k = 0; k <= 48; k++) {
    const t = k / 48
    points.push([12 + t * (w - 24), h / 2 - Math.sin(t * 2 * Math.PI) * (h / 4), Math.sin(t * Math.PI)])
  }
  const size = Math.min(values.size, h * 0.4)
  show(canvas, paint(w, h, values, points, eraser ? [0, 0, 0] : color, eraser ? GREY : WHITE, size))
}

/** a Tip tile: a short stroke of the tip `shape`, turned to show its width */
export function drawTip(canvas: HTMLCanvasElement, values: BrushValues, shape: string): void {
  const w = canvas.width
  const h = canvas.height
  const tip = {
    shape: shape as BrushValues['tip']['shape'],
    roundness: shape === 'round' ? 100 : 35,
    angle: 90,
    angleFollowsStroke: true,
  }
  const look = { ...values, opacity: 100, tip, dynamics: { taperStart: 0, taperEnd: 0 } }
  const points: [number, number, number][] = [
    [w * 0.3, h / 2, 1],
    [w * 0.7, h / 2, 1],
  ]
  show(canvas, paint(w, h, look, points, [0, 0, 0], WHITE, h * 0.7))
}
