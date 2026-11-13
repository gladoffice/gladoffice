// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * TIFF → PNG transcoding. Chromium cannot decode image/tiff, so pictures
 * embedded as word/media/*.tif(f) would render as blank frames. Decode with
 * UTIF (pure JS) and re-encode as PNG via canvas for display; the original
 * TIFF bytes stay untouched in the package so saving preserves them.
 */
import UTIF from 'utif2'

const TIFF_MIMES = new Set(['image/tiff', 'image/tif', 'image/x-tiff'])

export function isTiffMime(mime: string | undefined): mime is string {
  return mime !== undefined && TIFF_MIMES.has(mime)
}

// the engine compiles without DOM libs (it also runs under node); the canvas
// re-encode is reached only in renderer environments, typed structurally here
interface CanvasLike {
  width: number
  height: number
  getContext(id: '2d'): { putImageData(data: unknown, x: number, y: number): void } | null
  toDataURL(type: string): string
}
interface OffscreenCanvasLike {
  getContext(id: '2d'): { putImageData(data: unknown, x: number, y: number): void } | null
  convertToBlob(options: { type: string }): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>
}
interface DomGlobals {
  document?: { createElement(tag: 'canvas'): CanvasLike }
  ImageData?: new (data: Uint8ClampedArray, w: number, h: number) => unknown
  OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvasLike
}

// Pixel budget against hostile IFD dims (w*h*4 on canvas); admits a 1200 dpi Letter
// or 600 dpi A3 scan (canvas edge limit, same pixel budget as the PDF app).
const MAX_TIFF_PIXELS = 150_000_000
const MAX_TIFF_DIM = 16384

export function tiffDimsOk(width: unknown, height: unknown): width is number {
  return (
    typeof width === 'number' &&
    typeof height === 'number' &&
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= MAX_TIFF_DIM &&
    height <= MAX_TIFF_DIM &&
    width * height <= MAX_TIFF_PIXELS
  )
}

// bytes per value of each TIFF type; the tags UTIF follows to more directories
const TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]
const SUB_IFD_TAGS = new Set([330, 34665, 34853, 61440])

/**
 * Whether UTIF may read a TIFF's directories: at most 64 reached once each (UTIF loops
 * on a cycle), at most 1,000 tags a directory, every tag's values inside the file (UTIF
 * reads as many as a tag claims). Pixel budgets are checked per page after.
 */
export function tiffStructureOk(bytes: Uint8Array): boolean {
  const order = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0)
  if (order !== 'II' && order !== 'MM') return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const le = order === 'II'
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, le) : 0)
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, le) : 0)
  const seen = new Set<number>()
  const queue = [u32(4)]
  while (queue.length) {
    const at = queue.shift()!
    if (seen.has(at) || seen.size >= 64) return false
    seen.add(at)
    const n = u16(at)
    if (at < 8 || n > 1000 || at + 6 + n * 12 > bytes.length) return false
    for (let i = 0, e = at + 2; i < n; i++, e += 12) {
      const type = u16(e + 2)
      const count = u32(e + 4)
      const size = (TYPE_SIZES[type] ?? 0) * count
      const where = size <= 4 ? e + 8 : u32(e + 8)
      if (size > bytes.length || where + size > bytes.length) return false
      if (SUB_IFD_TAGS.has(u16(e)) && (type === 4 || type === 13))
        for (let k = 0; k < Math.min(count, 64); k++) queue.push(u32(where + k * 4))
    }
    const next = u32(at + 2 + n * 12)
    if (next) queue.push(next)
  }
  return true
}

/** largest in-budget page of a TIFF as RGBA pixels, or null when UTIF cannot read it */
function decodeTiff(
  bytes: ArrayBuffer | Uint8Array,
): { width: number; height: number; pixels: Uint8ClampedArray } | null {
  // copy into a fresh ArrayBuffer (a Uint8Array view may sit on a
  // SharedArrayBuffer, which UTIF's signature rejects)
  const buf = bytes instanceof Uint8Array ? new Uint8Array(bytes).buffer : bytes
  if (!tiffStructureOk(new Uint8Array(buf))) return null
  // maker notes (camera data, a nested TIFF of their own) are never shown
  const decode = UTIF.decode as (
    buffer: ArrayBuffer,
    options: object,
  ) => ReturnType<typeof UTIF.decode>
  const ifds = decode(buf, { parseMN: false, debug: false })
  if (!ifds.length) return null
  // multi-page/multi-resolution TIFFs: pick the largest page within budget.
  // UTIF only fills .width/.height during decodeImage (which allocates the
  // pixels), so read the raw header tags (t256/t257) for the budget check
  // and decodeImage solely the chosen page.
  const headerDims = (ifd: Record<string, unknown>): { width: unknown; height: unknown } => ({
    width: Array.isArray(ifd.t256) ? ifd.t256[0] : (ifd as { width?: unknown }).width,
    height: Array.isArray(ifd.t257) ? ifd.t257[0] : (ifd as { height?: unknown }).height,
  })
  let page: (typeof ifds)[number] | undefined
  let pagePixels = 0
  for (const ifd of ifds) {
    const dims = headerDims(ifd)
    if (!tiffDimsOk(dims.width, dims.height)) continue
    const pixels = dims.width * (dims.height as number)
    if (!page || pixels > pagePixels) {
      page = ifd
      pagePixels = pixels
    }
  }
  if (!page) return null
  UTIF.decodeImage(buf, page)
  const width = page.width as number
  const height = page.height as number
  if (!tiffDimsOk(width, height)) return null
  const rgba = UTIF.toRGBA8(page)
  return {
    width,
    height,
    pixels: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4),
  }
}

/**
 * Render TIFF bytes to a PNG data URL. Returns null on parse failure or when
 * no canvas API exists (non-renderer environments), so callers keep their
 * existing empty-frame degrade.
 */
export function tiffToDataUrl(bytes: ArrayBuffer | Uint8Array): string | null {
  const dom = globalThis as DomGlobals
  if (!dom.document || !dom.ImageData) return null
  try {
    const decoded = decodeTiff(bytes)
    if (!decoded) return null
    const { width, height, pixels } = decoded
    const canvas = dom.document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx2d = canvas.getContext('2d')
    if (!ctx2d) return null
    ctx2d.putImageData(new dom.ImageData(pixels, width, height), 0, 0)
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

/**
 * The same re-encode where the parse runs off the document (a Worker): an
 * OffscreenCanvas produces the PNG. Falls back to the canvas path on the UI
 * thread, and to null without either API.
 */
export async function tiffToDataUrlAsync(bytes: ArrayBuffer | Uint8Array): Promise<string | null> {
  const dom = globalThis as DomGlobals
  if (dom.document) return tiffToDataUrl(bytes)
  if (!dom.OffscreenCanvas || !dom.ImageData) return null
  try {
    const decoded = decodeTiff(bytes)
    if (!decoded) return null
    const { width, height, pixels } = decoded
    const canvas = new dom.OffscreenCanvas(width, height)
    const ctx2d = canvas.getContext('2d')
    if (!ctx2d) return null
    ctx2d.putImageData(new dom.ImageData(pixels, width, height), 0, 0)
    const png = new Uint8Array(
      await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer(),
    )
    let binary = ''
    for (let i = 0; i < png.length; i += 0x8000) {
      binary += String.fromCharCode(...png.subarray(i, i + 0x8000))
    }
    return `data:image/png;base64,${btoa(binary)}`
  } catch {
    return null
  }
}
