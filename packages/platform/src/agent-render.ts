// SPDX-License-Identifier: Apache-2.0
/**
 * The `render` tool every editor offers (docs/spec/agent-editors.md, Render): its
 * name, the shared `scale` input, the default picture size and the encoding of a
 * canvas into an `AgentImage` within the tool-image bounds. Imported as
 * `@gladoffice/platform/agent-render`.
 */
import { MAX_TOOL_IMAGE_BASE64, type AgentImage } from '@gladoffice/agent-core'
import type { AgentToolCapability } from './agent'
import { AgentSurfaceError } from './agent-surface'
import { markIssues, rulerBands, withRulers, type IssueMark } from './rulers'
import { fromBase64, toBase64 } from './base64'

export const RENDER_TOOL = 'render'
/** The default long side in pixels: the largest Anthropic keeps without downscaling. */
export const RENDER_LONG_SIDE = 1568
/** At most this many pictures per render call (agent-core MAX_TOOL_IMAGES). */
export const MAX_RENDER_PAGES = 4
const MIN_SCALE = 0.25
const MAX_SCALE = 2
/** A small page is enlarged at most this much to reach the default size. */
const MAX_ENLARGE = 3

export const RENDER_SCALE_SCHEMA = {
  type: 'number',
  minimum: MIN_SCALE,
  maximum: MAX_SCALE,
  description: `Picture size relative to the default (long side ${RENDER_LONG_SIDE} px). Default 1; use less for an overview, more only to read small detail.`,
} as const

/** The `render` catalog entry: a read tool, so it stays on read-only documents. */
export function renderTool(
  description: string,
  properties: Record<string, unknown>,
): AgentToolCapability {
  return {
    tool: {
      name: RENDER_TOOL,
      description: `${description} Returns pictures for you to look at; use it to check layout, overflow, overlap, colors and what the user sees.`,
      inputSchema: {
        type: 'object',
        properties: { ...properties, scale: RENDER_SCALE_SCHEMA },
        additionalProperties: false,
      },
    },
    effect: 'read',
  }
}

/** The validated `scale` input (default 1). */
export function renderScale(input: Record<string, unknown>): number {
  const scale = input.scale ?? 1
  if (
    typeof scale !== 'number' ||
    !Number.isFinite(scale) ||
    scale < MIN_SCALE ||
    scale > MAX_SCALE
  )
    throw new AgentSurfaceError(
      'invalid',
      `scale must be a number from ${MIN_SCALE} to ${MAX_SCALE}.`,
    )
  return scale
}

/**
 * Pixels per source unit for a `width` × `height` source (CSS px, PDF points) so that
 * its long side is `RENDER_LONG_SIDE × scale`; a small source is enlarged at most 3×.
 */
export function renderRatio(width: number, height: number, scale: number): number {
  const long = Math.max(1, width, height)
  return Math.min((RENDER_LONG_SIDE * scale) / long, MAX_ENLARGE)
}

/**
 * `renderRatio` for a picture that gets rulers: the page is drawn smaller by the ruler
 * bands (the left one across, the top one down), so the whole picture keeps within the
 * long side the ratio aims at, whichever side the bands make the longer.
 */
export function ruledRatio(width: number, height: number, scale: number): number {
  const ratio = renderRatio(width, height, scale)
  const { top, left } = rulerBands(width, height)
  const target = Math.max(1, width, height) * ratio
  // half a px to spare: the canvas rounds the page's drawn size
  const across = (target - left - 0.5) / Math.max(1, width)
  const down = (target - top - 0.5) / Math.max(1, height)
  return Math.min(ratio, Math.max(0.05, Math.min(across, down)))
}

export const RULERS_SCHEMA = {
  rulers: { type: 'boolean', description: 'page-unit rulers, default true' },
  grid: { type: 'boolean' },
} as const

/**
 * The page drawn on `canvas` (edge to edge) with coordinate rulers in page units and,
 * optionally, a faint grid and numbered finding boxes (docs/spec/agent-editors.md, Render,
 * Rulers; Design critic, Overlay).
 */
export function ruledCanvas(
  canvas: HTMLCanvasElement,
  pageWidth: number,
  pageHeight: number,
  opts: { grid?: boolean; marks?: readonly IssueMark[] } = {},
): HTMLCanvasElement {
  const context = canvas.getContext('2d')
  if (!context) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
  const page = context.getImageData(0, 0, canvas.width, canvas.height)
  const ruled = withRulers(page, { pageWidth, pageHeight, grid: opts.grid })
  if (opts.marks?.length) markIssues(ruled, opts.marks)
  const out = canvas.ownerDocument.createElement('canvas')
  out.width = ruled.width
  out.height = ruled.height
  const target = out.getContext('2d')
  if (!target) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
  target.putImageData(
    new ImageData(ruled.data as Uint8ClampedArray<ArrayBuffer>, ruled.width, ruled.height),
    0,
    0,
  )
  return out
}

/**
 * One contact sheet of many drawn pages (docs/spec/agent-editors.md, Design critic, the dock's
 * inputs): the tiles in the most compact grid, each numbered by its label in the top left
 * corner, the long side at most `RENDER_LONG_SIDE`.
 */
export function sheetCanvas(
  tiles: { canvas: HTMLCanvasElement; label: string }[],
): HTMLCanvasElement {
  const first = tiles[0]
  if (!first) throw new AgentSurfaceError('invalid', 'There are no pages to draw.')
  const w = Math.max(...tiles.map((t) => t.canvas.width))
  const h = Math.max(...tiles.map((t) => t.canvas.height))
  const gap = Math.round(Math.max(w, h) * 0.04)
  const size = (columns: number) => {
    const rows = Math.ceil(tiles.length / columns)
    return {
      columns,
      width: columns * w + (columns - 1) * gap,
      height: rows * h + (rows - 1) * gap,
    }
  }
  let grid = size(1)
  for (let columns = 2; columns <= tiles.length; columns++) {
    const next = size(columns)
    if (Math.max(next.width, next.height) < Math.max(grid.width, grid.height)) grid = next
  }
  const k = Math.min(1, RENDER_LONG_SIDE / Math.max(grid.width, grid.height))
  const out = first.canvas.ownerDocument.createElement('canvas')
  out.width = Math.max(1, Math.round(grid.width * k))
  out.height = Math.max(1, Math.round(grid.height * k))
  const context = out.getContext('2d')
  if (!context) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
  context.fillStyle = '#9a9a9a'
  context.fillRect(0, 0, out.width, out.height)
  const font = Math.max(12, Math.round(Math.min(w, h) * k * 0.08))
  context.font = `bold ${font}px sans-serif`
  context.textBaseline = 'top'
  tiles.forEach((tile, index) => {
    const x = Math.round((index % grid.columns) * (w + gap) * k)
    const y = Math.round(Math.floor(index / grid.columns) * (h + gap) * k)
    context.drawImage(tile.canvas, x, y, tile.canvas.width * k, tile.canvas.height * k)
    const pad = Math.round(font * 0.3)
    context.fillStyle = '#000000'
    context.fillRect(x, y, context.measureText(tile.label).width + 2 * pad, font + 2 * pad)
    context.fillStyle = '#ffffff'
    context.fillText(tile.label, x + pad, y + pad)
  })
  return out
}

/** One-based or zero-based page list from `pages`, else `fallback`; bounded and in range. */
export function renderPages(
  input: Record<string, unknown>,
  count: number,
  fallback: number,
  base: 0 | 1,
): number[] {
  const pages = input.pages ?? [fallback + base]
  if (
    !Array.isArray(pages) ||
    pages.length === 0 ||
    pages.length > MAX_RENDER_PAGES ||
    !pages.every((page) => Number.isInteger(page))
  )
    throw new AgentSurfaceError(
      'invalid',
      `pages must list 1 to ${MAX_RENDER_PAGES} page numbers; render more in several calls.`,
    )
  const indexes = [...new Set(pages as number[])].map((page) => page - base)
  const outside = indexes.find((index) => index < 0 || index >= count)
  if (outside !== undefined)
    throw new AgentSurfaceError(
      'invalid',
      `Page ${outside + base} does not exist; pages run from ${base} to ${count - 1 + base}.`,
    )
  return indexes
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))

async function base64(blob: Blob): Promise<string> {
  return toBase64(new Uint8Array(await blob.arrayBuffer()))
}

/** `canvas` redrawn at `ratio` of its size on white paper (JPEG has no alpha). */
function flattened(canvas: HTMLCanvasElement, ratio: number): HTMLCanvasElement {
  const out = canvas.ownerDocument.createElement('canvas')
  out.width = Math.max(1, Math.round(canvas.width * ratio))
  out.height = Math.max(1, Math.round(canvas.height * ratio))
  const context = out.getContext('2d')
  if (!context) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, out.width, out.height)
  context.drawImage(canvas, 0, 0, out.width, out.height)
  return out
}

/**
 * A canvas as a tool picture: PNG when it fits the per-image budget, else JPEG, made
 * smaller until it fits.
 */
export async function canvasImage(canvas: HTMLCanvasElement): Promise<AgentImage> {
  const budget = (MAX_TOOL_IMAGE_BASE64 / 4) * 3
  const png = await toBlob(canvas, 'image/png')
  if (png && png.size <= budget) return { base64: await base64(png), mime: 'image/png' }
  for (let ratio = 1; ratio > 0.1; ratio *= 0.7) {
    const jpeg = await toBlob(flattened(canvas, ratio), 'image/jpeg', 0.85)
    if (jpeg && jpeg.size <= budget) return { base64: await base64(jpeg), mime: 'image/jpeg' }
  }
  throw new AgentSurfaceError('unsupported', 'The picture could not be encoded.')
}

/** The long side of a compact picture for an outside harness (agent-rpc.md, Pictures for a bridge caller). */
export const COMPACT_LONG_SIDE = 1280
/** The JPEG quality of a compact picture. */
export const COMPACT_QUALITY = 0.8

/** `width` × `height` scaled so the long side is at most `longSide` (never enlarged). */
export function compactSize(
  width: number,
  height: number,
  longSide = COMPACT_LONG_SIDE,
): { width: number; height: number } {
  const ratio = Math.min(1, longSide / Math.max(1, width, height))
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  }
}

/**
 * A tool picture drawn again as a JPEG (quality 0.8, on white) whose long side is at
 * most 1,280 px: what an outside harness passes on to its model. A picture that is
 * already a JPEG of at most that size comes back as it is.
 */
export async function compactImage(image: AgentImage): Promise<AgentImage> {
  const bytes = fromBase64(image.base64)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: image.mime }))
  try {
    const size = compactSize(bitmap.width, bitmap.height)
    if (image.mime === 'image/jpeg' && size.width === bitmap.width) return image
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, size.width, size.height)
    context.drawImage(bitmap, 0, 0, size.width, size.height)
    const jpeg = await toBlob(canvas, 'image/jpeg', COMPACT_QUALITY)
    if (!jpeg) throw new AgentSurfaceError('unsupported', 'The picture could not be encoded.')
    return { base64: await base64(jpeg), mime: 'image/jpeg' }
  } finally {
    bitmap.close()
  }
}

/** An encoded picture (PNG or JPEG bytes) as a tool picture. */
export function bytesImage(bytes: Uint8Array, mime: 'image/png' | 'image/jpeg'): AgentImage {
  const base64 = toBase64(bytes)
  if (base64.length > MAX_TOOL_IMAGE_BASE64)
    throw new AgentSurfaceError(
      'unsupported',
      'The picture is too large; render with a smaller scale.',
    )
  return { base64, mime }
}

/** RGBA pixels (a PDFium bitmap) as a tool picture. */
export function pixelsImage(
  data: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): Promise<AgentImage> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
  context.putImageData(new ImageData(data, width, height), 0, 0)
  return canvasImage(canvas)
}

/** `canvas` scaled so its long side is the render size for `scale` (never enlarged). */
export function fitCanvas(canvas: HTMLCanvasElement, scale: number): HTMLCanvasElement {
  const ratio = Math.min(1, (RENDER_LONG_SIDE * scale) / Math.max(1, canvas.width, canvas.height))
  if (ratio >= 1) return canvas
  return flattened(canvas, ratio)
}

/**
 * A foreignObject SVG of a `width` × `height` CSS px area (modern-screenshot's
 * `domToForeignObjectSvg`) drawn on a canvas at `ratio`, on white paper. The SVG is
 * decoded in this document: a frame without scripts never fires `load` for it in WebKit.
 */
export async function svgCanvas(
  svg: SVGElement,
  width: number,
  height: number,
  ratio: number,
): Promise<HTMLCanvasElement> {
  const markup = new XMLSerializer()
    .serializeToString(svg)
    // eslint-disable-next-line no-control-regex -- characters XML does not allow
    .replace(/[\u0000-\u0008\v\f\u000E-\u001F\uD800-\uDFFF￾￿]/gu, '')
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  const context = canvas.getContext('2d')
  if (!context) throw new AgentSurfaceError('unsupported', 'The picture could not be drawn.')
  const draw = () => {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  }
  // web fonts in the picture load on its first drawing: draw again once they are in
  draw()
  await new Promise((resolve) => setTimeout(resolve, 100))
  draw()
  return canvas
}
