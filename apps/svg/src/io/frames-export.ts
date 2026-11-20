// SPDX-License-Identifier: Apache-2.0
// Frame-sequence export of the SVG editor (docs/spec/svg-editor.md, Export): one PNG per
// planned frame, named frame-0001.png …, stored in a ZIP, and the same frames as a sprite
// sheet (an even grid, split into pages over 4096 px) with its atlas JSON. The frames stream
// into the ZIP writer one at a time, so only one frame's picture and one sheet page are held
// besides the archive itself.
import { strToU8, Zip, ZipPassThrough } from 'fflate'
import { rootTravel } from '../library/motion'
import type { Project } from '../model/types'
import type { SvgText } from './svg-serialization'
import { formatSvgNumber } from './svg-serialization'
import { frameSvg, withBackground, type Rasterizer } from './png-export'
import { browserRasterizer, canvasToPng } from './rasterize'
import { planFrames } from './video-export'

/** One sheet page: frame PNGs drawn in at their cell, then the page's PNG. */
export interface SheetPage {
  draw(png: Uint8Array, x: number, y: number): Promise<void>
  finish(): Promise<Uint8Array>
}

/** A new, transparent sheet page of `width` × `height` px (injectable for tests). */
export type SheetCanvas = (width: number, height: number) => SheetPage

export interface FrameSequenceOptions {
  scale: number
  /** the project's fps when absent */
  fps?: number
  /** null: transparent frames (PNG with alpha) */
  background: string | null
  /** the sheet's files and frame keys: the ZIP's file-name stem */
  name?: string
  signal?: AbortSignal
  onProgress?: (frame: number, total: number) => void
  rasterize?: Rasterizer
  sheet?: SheetCanvas
  /** the embedded fonts: a frame is an SVG image, which sees no page fonts */
  text?: SvgText
}

/** ms of work between two breaks for the page */
const YIELD_EVERY = 30
/** the longest sheet side, px: a texture size every GPU and Safari's canvas take */
const SHEET_MAX = 4096
/** px between two cells */
const SHEET_GAP = 2

export interface SheetLayout {
  columns: number
  /** rows of a full page */
  rows: number
  perPage: number
  pages: number
}

/**
 * The sheet's grid for `count` cells of `width` × `height` px: ceil(√count) columns while a
 * page fits SHEET_MAX a side, else as many columns and rows as fit, then more pages.
 * A cell larger than SHEET_MAX gets a page of its own.
 */
export function sheetLayout(count: number, width: number, height: number): SheetLayout {
  // a cell over the limit is a page of its own
  if (width > SHEET_MAX || height > SHEET_MAX)
    return { columns: 1, rows: 1, perPage: 1, pages: count }
  const fit = (cell: number) =>
    Math.max(1, Math.floor((SHEET_MAX + SHEET_GAP) / (cell + SHEET_GAP)))
  const most = { columns: fit(width), rows: fit(height) }
  let columns = Math.min(Math.ceil(Math.sqrt(count)), most.columns)
  let rows = Math.ceil(count / columns)
  if (rows > most.rows) {
    rows = most.rows
    columns = Math.min(most.columns, Math.ceil(count / rows))
  }
  const perPage = columns * rows
  return { columns, rows, perPage, pages: Math.ceil(count / perPage) }
}

/** The animation as a ZIP of PNG frames and their sprite sheet. Rejects with an AbortError when cancelled. */
export async function exportFrameSequence(
  project: Project,
  options: FrameSequenceOptions,
): Promise<Uint8Array> {
  const { signal, background } = options
  const rasterize = options.rasterize ?? browserRasterizer
  const sheetCanvas = options.sheet ?? browserSheet
  const plan = planFrames(project, {
    scale: options.scale,
    even: false,
    ...(options.fps ? { fps: options.fps } : {}),
  })
  const { width, height, count } = plan
  const digits = Math.max(4, String(count).length)
  const number = (n: number) => String(n + 1).padStart(digits, '0')
  const name = options.name || 'frames'
  const layout = sheetLayout(count, width, height)
  const pageName = (page: number, ext: string) =>
    layout.pages > 1 ? `${name}-${page + 1}.${ext}` : `${name}.${ext}`
  // a travelling motion is drawn in place on the sheet (svg-asset-library.md, 10)
  const travel = rootTravel(project)
  const ratio = width / project.width
  const speed =
    travel && project.duration > 0
      ? (travel(project.duration) / project.duration) * 1000 * ratio
      : 0
  const grounded = (svg: string) =>
    background === null ? svg : withBackground(svg, project, background)

  const chunks: Uint8Array[] = []
  let failed: Error | null = null
  const zip = new Zip((err, chunk) => {
    if (err) failed = err
    else chunks.push(chunk)
  })
  // PNG is compressed already: stored as it is
  const store = (path: string, bytes: Uint8Array) => {
    const file = new ZipPassThrough(path)
    zip.add(file)
    file.push(bytes, true)
    if (failed) throw failed
  }
  try {
    let since = performance.now()
    let page: SheetPage | null = null
    for (let n = 0; n < count; n++) {
      if (signal?.aborted) throw abortError()
      const drawn = frameSvg(project, plan.timeMs(n), null, false, options.text)
      const png = await rasterize(grounded(drawn), width, height)
      const shift = travel ? -travel(plan.timeMs(n)) : 0
      const cell = travel ? await rasterize(grounded(shifted(drawn, shift)), width, height) : png
      if (signal?.aborted) throw abortError()
      store(`frame-${number(n)}.png`, png)

      const index = Math.floor(n / layout.perPage)
      const first = index * layout.perPage
      const onPage = Math.min(layout.perPage, count - first)
      const at = n - first
      if (!page) page = sheetCanvas(...pageSize(layout, onPage, width, height))
      await page.draw(
        cell,
        (at % layout.columns) * (width + SHEET_GAP),
        Math.floor(at / layout.columns) * (height + SHEET_GAP),
      )
      if (at === onPage - 1) {
        const pagePng = await page.finish()
        page = null
        if (signal?.aborted) throw abortError()
        store(pageName(index, 'png'), pagePng)
        const atlas = atlasJson({
          name,
          keys: Array.from({ length: onPage }, (_, i) => `${name}-${number(first + i)}`),
          layout,
          width,
          height,
          image: pageName(index, 'png'),
          size: pageSize(layout, onPage, width, height),
          scale: options.scale,
          fps: plan.fps,
          speed,
          related:
            layout.pages > 1
              ? Array.from({ length: layout.pages }, (_, p) => p)
                  .filter((p) => p !== index)
                  .map((p) => pageName(p, 'json'))
              : null,
        })
        const json = new ZipPassThrough(pageName(index, 'json'))
        zip.add(json)
        json.push(strToU8(JSON.stringify(atlas, null, 1)), true)
        if (failed) throw failed
      }
      options.onProgress?.(n + 1, count)
      if (performance.now() - since > YIELD_EVERY) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        since = performance.now()
      }
    }
    zip.end()
    if (failed) throw failed
  } catch (err) {
    zip.terminate()
    throw err
  }
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** A page's px: every page has the layout's columns, the last only as many rows as it fills. */
function pageSize(
  layout: SheetLayout,
  cells: number,
  width: number,
  height: number,
): [number, number] {
  const rows = Math.ceil(cells / layout.columns)
  return [
    layout.columns * width + (layout.columns - 1) * SHEET_GAP,
    rows * height + (rows - 1) * SHEET_GAP,
  ]
}

/** The page's atlas in the common JSON-hash shape (docs/spec/svg-editor.md, Export). */
function atlasJson(page: {
  name: string
  keys: string[]
  layout: SheetLayout
  width: number
  height: number
  image: string
  size: [number, number]
  scale: number
  fps: number
  speed: number
  related: string[] | null
}) {
  const { width: w, height: h, layout } = page
  const duration = Math.round(1000 / page.fps)
  const frames = Object.fromEntries(
    page.keys.map((key, i) => [
      key,
      {
        frame: {
          x: (i % layout.columns) * (w + SHEET_GAP),
          y: Math.floor(i / layout.columns) * (h + SHEET_GAP),
          w,
          h,
        },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w, h },
        sourceSize: { w, h },
        duration,
      },
    ]),
  )
  return {
    frames,
    animations: { [page.name]: page.keys },
    meta: {
      app: 'GladOffice',
      version: '1',
      image: page.image,
      format: 'RGBA8888',
      size: { w: page.size[0], h: page.size[1] },
      scale: String(page.scale),
      fps: page.fps,
      frameTags: [{ name: page.name, from: 0, to: page.keys.length - 1, direction: 'forward' }],
      travel: { x: Math.round(page.speed * 100) / 100 },
      ...(page.related ? { related_multi_packs: page.related } : {}),
    },
  }
}

/** The drawing moved `dx` along x as a whole (inside the root, so the background stays). */
function shifted(svgText: string, dx: number): string {
  const open = svgText.indexOf('>')
  const close = svgText.lastIndexOf('</svg>')
  if (open === -1 || close < open) return svgText
  return `${svgText.slice(0, open + 1)}<g transform="translate(${formatSvgNumber(dx)} 0)">${svgText.slice(open + 1, close)}</g>${svgText.slice(close)}`
}

/** A sheet page on a canvas: each frame's PNG decoded and drawn at its cell. */
function browserSheet(width: number, height: number): SheetPage {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser has no 2D canvas context.')
  return {
    async draw(png, x, y) {
      const bitmap = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }))
      context.drawImage(bitmap, x, y)
      bitmap.close()
    },
    async finish() {
      const bytes = new Uint8Array(await (await canvasToPng(canvas)).arrayBuffer())
      canvas.width = 0
      return bytes
    },
  }
}

const abortError = () => new DOMException('Export cancelled', 'AbortError')
