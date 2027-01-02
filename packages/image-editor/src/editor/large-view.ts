// SPDX-License-Identifier: Apache-2.0
// What the canvas draws of a large picture (docs/spec/image-editor.md, Beyond 8 bits and 50
// megapixels › The composite of the view): the whole picture reduced, and the part in view at
// the view's scale, instead of a canvas the size of the picture. Loaded with the first one.
import type { Pixels } from '../pixels'
import type { Box } from '../transform'
import type { View } from '../view'

/** the picture inside a box, as the canvas shows it */
export type Source = (box: Box) => Pixels

const TILE = 256
/** the rows composited at once: a whole-picture change never holds a second whole picture */
const STRIP = 1024
/** the reduced whole picture's most pixels */
const REDUCED = 2048 * 2048
/** how long a frame may composite tiles, ms */
const FRAME_MS = 10
/** the side of a slice of a large change, in the picture's pixels: a multiple of every cell */
const SLICE = 512
/** how long a frame may composite slices, ms */
const SLICES_MS = 30
/** … the first frame of a change: one that takes no longer shows at once, not in squares */
const FIRST_MS = 100

/** a canvas over [x, x + width) × [y, y + height) of the picture halved `level` times */
interface Part {
  level: number
  x: number
  y: number
  width: number
  height: number
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

const halved = (n: number, level: number) => Math.ceil(n / 2 ** level)

/**
 * The box [x0, y0, x1, y1) of `p` halved `level` times; its corner starts a cell. Colours are
 * averaged by their alpha, or a transparent pixel's hidden colour would show at an edge.
 */
export function reduce(p: Pixels, level: number, [x0, y0, x1, y1]: Box): Pixels {
  const cell = 2 ** level
  const width = halved(x1 - x0, level)
  const height = halved(y1 - y0, level)
  const data = new Uint8ClampedArray(width * height * 4)
  const from = p.data
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const left = x0 + x * cell
      const right = Math.min(x1, left + cell)
      const top = y0 + y * cell
      const bottom = Math.min(y1, top + cell)
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let v = top; v < bottom; v++)
        for (let i = (v * p.width + left) * 4, end = (v * p.width + right) * 4; i < end; i += 4) {
          const alpha = from[i + 3]!
          r += from[i]! * alpha
          g += from[i + 1]! * alpha
          b += from[i + 2]! * alpha
          a += alpha
        }
      if (!a) continue
      const o = (y * width + x) * 4
      data[o] = r / a
      data[o + 1] = g / a
      data[o + 2] = b / a
      data[o + 3] = a / ((right - left) * (bottom - top))
    }
  return { width, height, data }
}

function part(
  level: number,
  x: number,
  y: number,
  width: number,
  height: number,
  emptied = () => {},
): Part | null {
  const canvas = document.createElement('canvas')
  canvas.addEventListener('contextrestored', emptied)
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  return ctx && { level, x, y, width, height, canvas, ctx }
}

/** `p`, the picture's pixels from (px, py) on (the start of a cell of `to`), into `to` */
function write(to: Part, p: Pixels, px: number, py: number): void {
  const cell = 2 ** to.level
  const x0 = Math.max(px, to.x * cell)
  const y0 = Math.max(py, to.y * cell)
  const x1 = Math.min(px + p.width, (to.x + to.width) * cell)
  const y1 = Math.min(py + p.height, (to.y + to.height) * cell)
  if (x0 >= x1 || y0 >= y1) return
  const put = ({ data, width, height }: Pixels, x: number, y: number) =>
    to.ctx.putImageData(
      new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height),
      x - to.x,
      y - to.y,
    )
  // the canvas cuts off what lies outside it
  if (!to.level) put(p, px, py)
  else put(reduce(p, to.level, [x0 - px, y0 - py, x1 - px, y1 - py]), x0 / cell, y0 / cell)
}

/** `emptied`: the browser threw the contents of one of its canvases away */
export function largeView(width: number, height: number, emptied?: () => void) {
  let least = 1
  while (halved(width, least) * halved(height, least) > REDUCED) least++
  const whole = part(least, 0, 0, halved(width, least), halved(height, least), emptied)
  /** the part in view, while the view needs more than `whole` has */
  let near: Part | null = null
  /** the tiles of `near` (corners in its level's pixels) that still show `whole` enlarged */
  let waiting: [number, number][] = []
  let source: Source | undefined
  /** the slices of a large change that `whole` and `near` do not show yet */
  let slices: Box[] = []
  let first = false

  /** the picture inside `box` (corners on cells) onto both canvases */
  function fill(box: Box, from: Source): void {
    const p = from(box)
    if (whole) write(whole, p, box[0], box[1])
    if (near) write(near, p, box[0], box[1])
  }
  const release = () => {
    if (near) near.canvas.width = near.canvas.height = 0
    near = null
    waiting = []
  }
  /** a tile's box in the picture */
  const boxOf = (level: number, [x, y]: [number, number]): Box => [
    x << level,
    y << level,
    Math.min(width, (x + TILE) << level),
    Math.min(height, (y + TILE) << level),
  ]

  /** `near` over the tiles that hold [x0, y0, x1, y1) of the level; false without a canvas */
  function move(level: number, [x0, y0, x1, y1]: Box): boolean {
    const left = Math.floor(x0 / TILE) * TILE
    const top = Math.floor(y0 / TILE) * TILE
    const right = Math.min(halved(width, level), Math.ceil(x1 / TILE) * TILE)
    const bottom = Math.min(halved(height, level), Math.ceil(y1 / TILE) * TILE)
    const next = part(level, left, top, right - left, bottom - top, emptied)
    if (!next || !whole) return false
    const old = near
    const draw = (from: Part) => {
      const k = 2 ** (from.level - level)
      const at = [from.x * k - left, from.y * k - top, from.width * k, from.height * k] as const
      // over what is there already a half-transparent picture would show twice
      next.ctx.clearRect(...at)
      next.ctx.drawImage(from.canvas, ...at)
    }
    draw(whole)
    if (old) draw(old)
    const kept = new Set(waiting.map(String))
    const done = (x: number, y: number) =>
      old?.level === level &&
      x >= old.x &&
      y >= old.y &&
      x < old.x + old.width &&
      y < old.y + old.height &&
      !kept.has(`${x},${y}`)
    release()
    near = next
    for (let y = top; y < bottom; y += TILE)
      for (let x = left; x < right; x += TILE) if (!done(x, y)) waiting.push([x, y])
    return true
  }

  return {
    width,
    height,
    /**
     * the picture changed inside `box` (all of it at the first call): `from` gives it from now on.
     * `later`: the next frames composite it, a slice at a time, those in view first
     */
    put(box: Box, from: Source, later = false): void {
      source = from
      const cell = 2 ** least
      const down = (v: number) => Math.floor(v / cell) * cell
      const x0 = down(box[0])
      const x1 = Math.min(width, down(box[2] + cell - 1))
      const y1 = Math.min(height, down(box[3] + cell - 1))
      const y0 = down(box[1])
      const reachesOut = ([left, top, right, bottom]: Box) =>
        left < x0 || top < y0 || right > x1 || bottom > y1
      slices = slices.filter(reachesOut)
      if (later) {
        first = true
        for (let y = y0; y < y1; y += SLICE)
          for (let x = x0; x < x1; x += SLICE)
            slices.push([x, y, Math.min(x1, x + SLICE), Math.min(y1, y + SLICE)])
        return
      }
      for (let y = y0; y < y1; y += STRIP) fill([x0, y, x1, Math.min(y1, y + STRIP)], from)
      waiting = waiting.filter((tile) => reachesOut(boxOf(near!.level, tile)))
    },
    /**
     * draws the picture at `view` in a canvas of `vw` × `vh` with `dpr` device pixels a pixel;
     * true while tiles in view wait for a later frame
     */
    paint(
      ctx: CanvasRenderingContext2D,
      { zoom, x, y }: View,
      dpr: number,
      vw: number,
      vh: number,
    ) {
      // the last halving that still gives each device pixel a pixel of its own
      const level = Math.max(0, Math.floor(1e-9 - Math.log2(zoom * dpr)))
      const scale = zoom * 2 ** level
      const seen: Box = [
        Math.max(0, Math.floor(-x / scale)),
        Math.max(0, Math.floor(-y / scale)),
        Math.min(halved(width, level), Math.ceil((vw - x) / scale)),
        Math.min(halved(height, level), Math.ceil((vh - y) / scale)),
      ]
      if (seen[0] >= seen[2] || seen[1] >= seen[3]) return false
      if (level >= least) release()
      else if (
        near?.level !== level ||
        seen[0] < near.x ||
        seen[1] < near.y ||
        seen[2] > near.x + near.width ||
        seen[3] > near.y + near.height
      )
        // no canvas to be had: the reduced picture alone
        if (!move(level, seen)) release()
      const until = performance.now() + (!slices.length ? FRAME_MS : first ? FIRST_MS : SLICES_MS)
      first = false
      while (near && source && waiting.length) {
        const tile = boxOf(level, waiting.shift()!)
        write(near, source(tile), tile[0], tile[1])
        if (performance.now() > until) break
      }
      const [left, top, right, bottom] = seen.map((v) => v << level) as Box
      const inView = (b: Box) => b[0] < right && b[1] < bottom && b[2] > left && b[3] > top
      while (source && slices.length && !waiting.length) {
        fill(slices.splice(Math.max(0, slices.findIndex(inView)), 1)[0]!, source)
        if (performance.now() > until) break
      }
      const from = near ?? whole
      if (from) {
        const k = zoom * 2 ** from.level
        ctx.save()
        // the last cell of a row may reach past the picture's edge
        ctx.beginPath()
        ctx.rect(x, y, width * zoom, height * zoom)
        ctx.clip()
        ctx.drawImage(from.canvas, x + from.x * k, y + from.y * k, from.width * k, from.height * k)
        ctx.restore()
      }
      return waiting.length + slices.length > 0
    },
  }
}
export type LargeView = ReturnType<typeof largeView>
