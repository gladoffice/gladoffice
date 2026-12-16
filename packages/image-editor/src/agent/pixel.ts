// SPDX-License-Identifier: Apache-2.0
/**
 * The pixel art ops of `image_apply` (docs/spec/image-editor.md, AI → Pixel art ops): the
 * picture's Pixel art mode, the Pencil's stroke, exact pixels from a list or from rows with a
 * palette, and the paint bucket; each paints the layer's pixels (never its mask) exactly, keeps
 * to the selection hard, and is a step of its own inside the batch. No browser needed.
 */
import type { PictureDoc } from '../doc'
import { PixelStroke, type Rgba } from '../pixel/stroke'
import { TILE, type TileEdit } from '../history'
import { fillSelected, selectByColor } from '../selection'
import type { OpError } from '@gladoffice/platform/op-catalog'
import type { Field, OpDef } from './catalog'
import { int, LAYER, num, POINT, req } from './fields'

/** `#rrggbb`, `#rrggbbaa` or "transparent" */
const RGBA: Field = {
  type: 'string',
  maxLength: 11,
  description: '#rrggbb, #rrggbbaa or transparent',
}

/** imageSize's resampling (Image size's Resampling) */
export const RESAMPLE: Field = {
  type: 'enum',
  values: ['smooth', 'nearest'],
  description:
    'nearest: nearest neighbour, no new colours (pixel art); default nearest in pixel art mode, else smooth',
}

/** why `value` does not fit a `map` field at `path` (its values checked by `check`), or null */
export function checkMap(
  field: Extract<Field, { type: 'map' }>,
  value: unknown,
  path: string,
  check: (field: Field, value: unknown, path: string) => string | null,
): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return `${path}: expected an object`
  for (const [key, item] of Object.entries(value)) {
    if (field.keyLength && [...key].length !== field.keyLength)
      return `${path}: the key "${key}" is not ${field.keyLength} character(s)`
    const why = check(field.values as Field, item, `${path}.${key}`)
    if (why) return why
  }
  return null
}

export const PIXEL_OPS: OpDef[] = [
  {
    op: 'pixelArt',
    group: 'pixel',
    name: 'pixelArt',
    note: "the picture's Pixel art mode (no step): on, imageSize resamples nearest and bucket is exact and hard by default; in the app the editor's tools follow it",
    fields: { on: req({ type: 'boolean' }) },
    examples: ['{"op":"pixelArt","on":true}'],
  },
  {
    op: 'pencil',
    group: 'pixel',
    name: 'pencil',
    note: 'the Pencil: each point is the pixel it falls in, joined by straight pixel lines; a square tip of size whole pixels in the exact colour, or erase to transparent',
    fields: {
      points: req({
        type: 'array',
        items: POINT,
        minItems: 1,
        maxItems: 2000,
        description: 'the stroke, [x, y] picture pixels in order',
      }),
      color: { type: 'color', named: true, description: 'default foreground' },
      size: int(1, 64, 'whole pixels; default 1'),
      erase: { type: 'boolean', description: 'clear the pixels to transparent instead' },
      layer: LAYER,
    },
    examples: ['{"op":"pencil","points":[[2,2],[9,2],[9,7]],"color":"#3a2e5c"}'],
  },
  {
    op: 'setPixels',
    group: 'pixel',
    name: 'setPixels',
    note: 'exact pixels: pixels as {x, y, color}, or rows of characters from (x, y) to the right and down, each a key of palette; "." or a space leaves a pixel',
    fields: {
      pixels: {
        type: 'array',
        maxItems: 65536,
        items: {
          type: 'object',
          fields: {
            x: req(int(0, undefined, 'picture px, ≥ 0')),
            y: req(int(0, undefined, 'picture px, ≥ 0')),
            color: req(RGBA),
          },
        },
        description: 'the pixels to set',
      },
      rows: {
        type: 'array',
        maxItems: 4096,
        items: { type: 'string', maxLength: 4096 },
        description: 'one string a row, one character a pixel',
      },
      palette: {
        type: 'map',
        keyLength: 1,
        values: RGBA,
        description: "the rows' characters: one character → a colour",
      },
      x: int(0, undefined, "the rows' left column; default 0"),
      y: int(0, undefined, "the rows' top row; default 0"),
      layer: LAYER,
    },
    examples: [
      '{"op":"setPixels","rows":["..k..",".kyk.","..k.."],"palette":{"k":"#1b1b2f","y":"#ffd23f"},"x":4,"y":4}',
    ],
  },
  {
    op: 'bucket',
    group: 'pixel',
    name: 'bucket',
    note: 'the Paint bucket at the pixel (x, y): the pixels within tolerance of its colour, connected (contiguous) or everywhere, inside the selection',
    fields: {
      x: req(num(0, undefined, 'picture px, inside the picture')),
      y: req(num(0, undefined, 'picture px, inside the picture')),
      color: { type: 'color', named: true, description: 'default foreground' },
      tolerance: int(0, 100, 'percent; default 0 in pixel art mode, else 15'),
      contiguous: { type: 'boolean', description: 'default true' },
      antiAlias: {
        type: 'boolean',
        description: 'soft selection edges blend; default false in pixel art mode, else true',
      },
      layer: LAYER,
    },
    examples: ['{"op":"bucket","x":3,"y":3,"color":"#62a83f"}'],
  },
]

interface PixelHelpers {
  /** the layer the op names becomes the active one */
  pick(): void
  needPixels(): void
  rgb(color: string): [number, number, number]
  fail(message: string, reason?: 'out_of_range'): OpError
}

type Raw = Record<string, unknown>

/** a `#rrggbb`, `#rrggbbaa` or "transparent" colour, or null */
function rgbaOf(text: string): Rgba | null {
  if (text === 'transparent') return [0, 0, 0, 0]
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(text)
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  return [n >> 16, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) : 255]
}

/** the places of a mask's pixels that are not 0 */
function* nonZero(mask: Uint8Array): Generator<number> {
  for (let i = 0; i < mask.length; i++) if (mask[i]) yield i
}

/** touches the tile of each pixel `p` (y · width + x), once a tile */
function touchPixels(edit: TileEdit, width: number, pixels: Iterable<number>): void {
  const seen = new Set<number>()
  for (const p of pixels) {
    const x = p % width
    const y = (p - x) / width
    const tile = Math.floor(y / TILE) * Math.ceil(width / TILE) + Math.floor(x / TILE)
    if (seen.has(tile)) continue
    seen.add(tile)
    edit.touch(x, y, x + 1, y + 1)
  }
}

/** one op of PIXEL_OPS, applied as its own named step inside the batch; its summary line */
export function pixelOp(doc: PictureDoc, def: OpDef, raw: Raw, h: PixelHelpers): string {
  if (def.op === 'pixelArt') {
    const on = raw.on as boolean
    // a step of the batch (no pixels): the editor hears of it, and a rejected batch or its
    // undo brings the mode back
    if (doc.pixelArt !== on) {
      doc.pixelArt = on
      doc.record({
        label: 'pixelArt',
        bytes: 0,
        // the saved file does not change: the picture stays saved
        noPixels: true,
        undo: () => void (doc.pixelArt = !on),
        redo: () => void (doc.pixelArt = on),
      })
    }
    return `pixel art ${on ? 'on' : 'off'}`
  }
  h.pick()
  h.needPixels()
  const layer = doc.layers[doc.active]!
  const { width: W, height: H } = layer.pixels
  if (def.op === 'bucket') {
    const [x, y] = [Math.floor(raw.x as number), Math.floor(raw.y as number)]
    if (x < 0 || y < 0 || x >= W || y >= H)
      throw h.fail(`(${x}, ${y}) is outside the ${W} × ${H} picture`, 'out_of_range')
    const exact = doc.pixelArt
    const area = selectByColor(
      layer.pixels,
      x,
      y,
      (raw.tolerance as number | undefined) ?? (exact ? 0 : 15),
      (raw.contiguous as boolean | undefined) ?? true,
    )
    const soft = (raw.antiAlias as boolean | undefined) ?? !exact
    for (let i = 0; i < area.length; i++) {
      if (!area[i] || !doc.selection) continue
      const s = doc.selection[i]!
      area[i] = soft ? s : s < 128 ? 0 : 255
    }
    if (!area.some((v) => v)) return `bucket on #${doc.active} at ${x}, ${y}: nothing to fill`
    const edit = doc.begin('bucket', layer)
    if (!edit) return ''
    // only the tiles with a filled pixel are kept for undo (a sparse fill stays small)
    touchPixels(edit, W, nonZero(area))
    fillSelected(layer.pixels, area, h.rgb((raw.color as string | undefined) ?? 'foreground'))
    doc.commit(edit)
    return `bucket on #${doc.active} at ${x}, ${y}`
  }
  if (def.op === 'pencil') {
    const color: Rgba = raw.erase
      ? [0, 0, 0, 0]
      : [...h.rgb((raw.color as string | undefined) ?? 'foreground'), 255]
    const points = raw.points as [number, number][]
    // past 10^15 a whole pixel step is lost in floating point
    const far = points.findIndex(([x, y]) => Math.abs(x) > 1e15 || Math.abs(y) > 1e15)
    if (far >= 0)
      throw h.fail(
        `points[${far}]: out of range (at most 10^15 px from the picture)`,
        'out_of_range',
      )
    const edit = doc.begin('pencil', layer)
    if (!edit) return ''
    const stroke = new PixelStroke(
      layer.pixels,
      edit,
      (raw.size as number | undefined) ?? 1,
      color,
      doc.selection,
    )
    for (const [x, y] of points) stroke.to(x, y)
    doc.commit(edit)
    return Number.isFinite(stroke.box[0])
      ? `pencil on #${doc.active}, box ${stroke.box.join(', ')}`
      : `pencil on #${doc.active}: no pixel under the path`
  }
  // setPixels: every pixel checked before any changes
  const sets: [number, Rgba][] = []
  const put = (x: number, y: number, color: Rgba, where: string) => {
    if (x < 0 || y < 0 || x >= W || y >= H)
      throw h.fail(`${where}: (${x}, ${y}) is outside the ${W} × ${H} picture`, 'out_of_range')
    sets.push([y * W + x, color])
  }
  const list = raw.pixels as { x: number; y: number; color: string }[] | undefined
  const rows = raw.rows as string[] | undefined
  if (!list && !rows) throw h.fail('give pixels, or rows with a palette')
  list?.forEach(({ x, y, color }, i) => {
    const rgba = rgbaOf(color)
    if (!rgba) throw h.fail(`pixels[${i}].color: expected #rrggbb, #rrggbbaa or transparent`)
    put(x, y, rgba, `pixels[${i}]`)
  })
  if (rows) {
    const palette = new Map<string, Rgba>()
    for (const [key, color] of Object.entries(
      (raw.palette as Record<string, string> | undefined) ?? {},
    )) {
      const rgba = rgbaOf(color)
      if (!rgba) throw h.fail(`palette.${key}: expected #rrggbb, #rrggbbaa or transparent`)
      palette.set(key, rgba)
    }
    const x0 = (raw.x as number | undefined) ?? 0
    const y0 = (raw.y as number | undefined) ?? 0
    rows.forEach((row, r) =>
      [...row].forEach((ch, c) => {
        if (ch === '.' || ch === ' ') return
        const rgba = palette.get(ch)
        if (!rgba)
          throw h.fail(`rows: row ${r + 1}, column ${c + 1}: "${ch}" is not in the palette`)
        put(x0 + c, y0 + r, rgba, `rows: row ${r + 1}, column ${c + 1}`)
      }),
    )
  }
  // a pixel outside the selection, or already that colour, is left (no step for no change)
  const { data } = layer.pixels
  const kept = sets.filter(
    ([p, rgba]) =>
      (!doc.selection || doc.selection[p]! >= 128) && rgba.some((v, c) => data[p * 4 + c] !== v),
  )
  if (!kept.length) return `setPixels on #${doc.active}: no pixel changes`
  // only the tiles of the pixels set are kept for undo
  const edit = doc.begin('setPixels', layer)
  if (!edit) return ''
  touchPixels(
    edit,
    W,
    kept.map(([p]) => p),
  )
  for (const [p, rgba] of kept) layer.pixels.data.set(rgba, p * 4)
  doc.commit(edit)
  return `set ${kept.length} pixel(s) on #${doc.active}`
}
