// SPDX-License-Identifier: Apache-2.0
// Opening and saving pictures (docs/spec/image-editor.md, Formats): the browser's own
// codecs; TIFF, PSD, animated GIF in and out and AVIF out in a worker started the first time
// such a file opens or saves; HEIC on the page (it needs the browser's video decoder).
import { MAX_SIDE } from './doc'
import type { SaveOptions } from './formats/save-options'
import { blank, fitInto, flatten, isAdvanced, type Layer, type Pixels } from './pixels'
// the save formats' small facts live with the format list, which the tab loads at once
export { canvasWrites, QUALITY_START, typeFor } from './save-formats'

export type SaveType =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/avif'
  | 'image/tiff'
  | 'image/vnd.adobe.photoshop'
  | 'image/gif'
  | 'image/x-tga'
  | 'image/bmp'
  | 'image/x-icon'

/**
 * A layer as a file holds it, the size of the picture, with the layer model's extras (PSD):
 * `id` names a group for its layers' `parent`; `psd` is an adjustment layer's adjustment as
 * ag-psd has it, turned into `adjustment` (and back) on the page by `src/adjust/registry.ts`;
 * `active` marks the active layer (a PSD keeps it as its selected layer).
 */
export type LayerData = Pick<Layer, 'name' | 'visible' | 'opacity' | 'pixels'> &
  Partial<Pick<Layer, 'id' | 'blend' | 'kind' | 'parent' | 'folded' | 'adjustment' | 'delay' | 'anim'>> & {
    mask?: Pick<Layer, 'visible' | 'pixels'>
    psd?: { type: string }
    active?: true
  }

export interface Decoded {
  /** the picture as it looks (the layers flattened) */
  pixels: Pixels
  type: string
  /** a layered file's layers, bottom first */
  layers?: LayerData[]
  /** a camera RAW opened as its preview picture: the editor says so once */
  rawPreview?: true
  /** the file's own size, when it was larger than MAX_SIDE and opened scaled down */
  scaled?: { width: number; height: number }
  /** a PNG or JPEG without its end marker: the file was cut short */
  truncated?: true
}

/** the file's own size, when `width` × `height` is larger than MAX_SIDE */
const scaledFrom = (width: number, height: number): Pick<Decoded, 'scaled'> =>
  Math.max(width, height) > MAX_SIDE ? { scaled: { width, height } } : {}

/** whether a PNG has no IEND chunk, or a JPEG no end-of-image marker, anywhere: it was cut short */
function truncated(bytes: Uint8Array): boolean {
  const has = (marker: number[]) => {
    for (let at = bytes.indexOf(marker[0]!); at >= 0; at = bytes.indexOf(marker[0]!, at + 1))
      if (marker.every((b, i) => bytes[at + i] === b)) return true
    return false
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return !has([0x49, 0x45, 0x4e, 0x44])
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return !has([0xff, 0xd9])
  return false
}

export interface DecodeOptions {
  /** a PDF with more than one page: the page to open (from 0), null to open none */
  choosePage?: ((pages: import('./formats/pdf-page').PdfPages) => Promise<number | null>) | undefined
}

/** an error with a name the Picture tab tells apart (its message comes from the dictionary) */
const named = (name: 'JxlUnsupported' | 'RawNoPreview' | 'WebpUnsupported') => Object.assign(new Error(name), { name })

/** the format the first bytes name, for those the browser does not open (wholly) itself */
export function sniff(head: Uint8Array): 'tiff' | 'psd' | 'heic' | 'gif' | null {
  const text = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to))
  if (text(0, 4) === 'II*\0' || text(0, 4) === 'MM\0*') return 'tiff'
  if (text(0, 4) === '8BPS') return 'psd'
  // the browser opens a GIF too, but only its first frame
  if (text(0, 4) === 'GIF8') return 'gif'
  if (text(4, 8) === 'ftyp') {
    const size = Math.min(head.length, (head[0]! << 24) | (head[1]! << 16) | (head[2]! << 8) | head[3]!)
    const brands = [text(8, 12)]
    for (let at = 16; at + 4 <= size; at += 4) brands.push(text(at, at + 4))
    if (brands.some((b) => b === 'avif' || b === 'avis')) return null
    if (brands.some((b) => /^(?:heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(b))) return 'heic'
  }
  return null
}

/** an animated PNG (an `acTL` chunk before the first `IDAT`) or WebP (`VP8X` with the animation flag) */
function animated(b: Uint8Array): 'image/png' | 'image/webp' | null {
  const text = (at: number) => String.fromCharCode(...b.subarray(at, at + 4))
  if (b[0] === 0x89 && text(1) === 'PNG\r')
    for (let at = 8; at + 8 <= b.length; at += 12 + (((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0)) {
      const type = text(at + 4)
      if (type === 'acTL') return 'image/png'
      if (type === 'IDAT') return null
    }
  return text(0) === 'RIFF' && text(8) === 'WEBP' && text(12) === 'VP8X' && b[20]! & 0x02 ? 'image/webp' : null
}

/** `p` scaled down to at most MAX_SIDE on the longer side */
function capSize(p: Pixels): Pixels {
  const k = Math.min(1, MAX_SIDE / Math.max(p.width, p.height, 1))
  if (k === 1) return p
  return fitInto(p, Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k)))
}

/**
 * The bytes of a picture source. A data: URL is decoded here: the app's
 * Content-Security-Policy lets the page fetch its own origin and blob: URLs, not data: URLs,
 * and hosts hand over pasted and template pictures as data: URLs.
 */
export async function readSource(src: string): Promise<Blob> {
  const data = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(src)
  if (data) {
    const type = data[1] || 'application/octet-stream'
    if (!/;base64/i.test(data[2]!)) return new Blob([decodeURIComponent(data[3]!)], { type })
    const text = atob(data[3]!.replace(/\s+/g, ''))
    const bytes = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
    return new Blob([bytes], { type })
  }
  const response = await fetch(src)
  if (!response.ok) throw new Error(`cannot read the picture (${response.status})`)
  return response.blob()
}

/** a layered file's layers, scaled down together to at most MAX_SIDE, and their picture */
async function layered(width: number, height: number, layers: LayerData[], type: string): Promise<Decoded> {
  const k = Math.min(1, MAX_SIDE / Math.max(width, height, 1))
  const w = Math.max(1, Math.round(width * k))
  const h = Math.max(1, Math.round(height * k))
  const fit = (p: Pixels) => (k < 1 && p.width ? fitInto(p, w, h) : p)
  let sized = layers.map((l) => ({
    ...l,
    pixels: fit(l.pixels),
    ...(l.mask ? { mask: { ...l.mask, pixels: fit(l.mask.pixels) } } : {}),
  }))
  // PSD's adjustment layers as ours (src/layers/psd.ts, loaded only for them)
  if (sized.some((l) => l.psd)) sized = (await import('./layers/psd')).fromPsd(sized)
  return { pixels: await flatLayers(sized, w, h), type, layers: sized, ...scaledFrom(width, height) }
}

/**
 * decodes a picture (URL or bytes) to pixels, at most MAX_SIDE on the longer side. TGA, a
 * PDF page, camera RAW and JPEG XL are told by the whole file (formats/sniff.ts) before the
 * others, as a camera RAW is a TIFF too.
 */
export async function decode(src: string | Blob, options: DecodeOptions = {}): Promise<Decoded> {
  let blob = typeof src === 'string' ? await readSource(src) : src
  const all = new Uint8Array(await blob.arrayBuffer())
  const extra = (await import('./formats/sniff')).sniffExtra(all, (blob as Partial<File>).name)
  if (extra === 'tga') {
    const pixels = (await import('./formats/tga')).decodeTga(all)
    return { pixels: capSize(pixels), type: 'image/x-tga', ...scaledFrom(pixels.width, pixels.height) }
  }
  if (extra === 'pdf') {
    const pages = await (await import('./formats/pdf-page')).openPdf(all)
    try {
      const index = pages.count > 1 && options.choosePage ? await options.choosePage(pages) : 0
      if (index === null) throw new DOMException('No page chosen', 'AbortError')
      return { pixels: pages.render(index), type: 'application/pdf' }
    } finally {
      pages.close()
    }
  }
  let turn = 1
  if (extra === 'raw') {
    const preview = (await import('./formats/raw-preview')).rawPreview(all)
    if (!preview) throw named('RawNoPreview')
    blob = new Blob([preview.jpeg.slice()], { type: 'image/jpeg' })
    turn = preview.orientation
  }
  const kind = extra === 'raw' ? null : sniff(all.subarray(0, 64))
  if (kind === 'tiff') {
    const { runFormat } = await import('./formats/run')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const { pixels } = await runFormat<{ pixels: Pixels }>({ op: 'decode-tiff', bytes })
    return { pixels: capSize(pixels), type: 'image/tiff', ...scaledFrom(pixels.width, pixels.height) }
  }
  if (kind === 'psd') {
    const { runFormat } = await import('./formats/run')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const { width, height, layers } = await runFormat<{ width: number; height: number; layers: LayerData[] }>(
      { op: 'decode-psd', bytes },
    )
    return layered(width, height, layers, 'image/vnd.adobe.photoshop')
  }
  // an animated GIF opens with a layer for each frame; a still one as the browser reads it
  if (kind === 'gif') {
    const { runFormat } = await import('./formats/run')
    const frames = await runFormat<{ width: number; height: number; layers: LayerData[]; plays: number } | { still: true }>({
      op: 'decode-gif',
      bytes: new Uint8Array(await blob.arrayBuffer()),
    })
    if ('layers' in frames) {
      const { asFramesGroup, clampDelay } = await import('./animation/frames')
      const layers = frames.layers.map((l) => ({ ...l, delay: clampDelay(l.delay ?? 0) }))
      return layered(frames.width, frames.height, asFramesGroup(layers, Math.min(100, frames.plays)), 'image/gif')
    }
  }
  // an animated PNG or WebP opens as a Frames group (src/animation/, loaded only for one)
  const moving = animated(all)
  if (moving) {
    const frames = await (await import('./animation/decode')).animatedLayers(all, moving)
    if (frames) return layered(frames.width, frames.height, frames.layers, moving)
  }
  let source: CanvasImageSource & { width: number; height: number }
  try {
    source = await createImageBitmap(blob)
  } catch {
    try {
      // SVG and a few others decode through an image element only (Safari opens HEIC so)
      const url = URL.createObjectURL(blob)
      try {
        const img = new Image()
        img.src = url
        await img.decode()
        source = Object.assign(img, { width: img.naturalWidth || 512, height: img.naturalHeight || 512 })
      } finally {
        URL.revokeObjectURL(url)
      }
    } catch (error) {
      if (extra === 'jxl') throw named('JxlUnsupported')
      if (kind !== 'heic') throw error
      const { decodeHeic } = await import('./formats/heic')
      const heic = await decodeHeic(new Uint8Array(await blob.arrayBuffer()))
      source = heic.canvas
      // our reader's irot and imir (the browser's own decoders return the picture upright)
      turn = heic.orientation
    }
  }
  const k = Math.min(1, MAX_SIDE / Math.max(source.width, source.height, 1))
  const width = Math.max(1, Math.round(source.width * k))
  const height = Math.max(1, Math.round(source.height * k))
  // read before close(): a closed ImageBitmap is 0 × 0
  // the file's own size upright: EXIF orientations 5–8 swap the sides
  const [fileW, fileH] = turn >= 5 ? [source.height, source.width] : [source.width, source.height]
  const notes = { ...scaledFrom(fileW, fileH), ...(truncated(all) ? { truncated: true as const } : {}) }
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, width, height)
  if ('close' in source && typeof source.close === 'function') source.close()
  const pixels = { width, height, data: ctx.getImageData(0, 0, width, height).data }
  if (extra === 'raw')
    return { pixels: (await import('./formats/orient')).orient(pixels, turn), type: 'image/x-raw', rawPreview: true, ...notes }
  if (turn !== 1) return { pixels: (await import('./formats/orient')).orient(pixels, turn), type: 'image/heic', ...notes }
  return { pixels, type: kind === 'heic' ? 'image/heic' : extra === 'jxl' ? 'image/jxl' : blob.type, ...notes }
}

/** layers as the doc holds them (with ids), for the compositing */
export const asLayers = (layers: readonly LayerData[]): Layer[] =>
  layers.map(({ mask, ...l }, i) => ({
    ...l,
    id: l.id ?? -1 - i,
    ...(mask ? { mask: { ...mask, id: 0, name: '', opacity: 1 } } : {}),
  }))

/** the layers flattened: Normal ones here, the layer model's (loaded on use) otherwise */
async function flatLayers(layers: readonly LayerData[], width: number, height: number): Promise<Pixels> {
  const list = asLayers(layers)
  if (!isAdvanced(list)) return flatten(list, width, height)
  const { composite } = await import('./layers/composite')
  return composite(list, width, height)
}

/** a quality (1–100) as save options, or the options themselves */
const optionsOf = (options: SaveOptions | number | undefined): SaveOptions =>
  typeof options === 'number' ? { quality: options } : (options ?? {})

/** whether the browser's canvas writes `type` with these options (a palette PNG and lossless WebP are ours) */
const byCanvas = (type: SaveType, o: SaveOptions) =>
  type === 'image/jpeg' || (type === 'image/png' && !o.colors) || (type === 'image/webp' && !o.lossless)

/**
 * encodes pixels; JPEG goes on white, as it has no transparency. `options` are the save
 * options (docs/spec/image-editor.md, Save options), or a quality 1–100 for JPEG, WebP and
 * AVIF (92, 92 and 80 when not given). Rejects (WebpUnsupported for WebP) when the browser
 * writes another type than the one asked for.
 */
export async function encode(p: Pixels, type: SaveType = 'image/png', options?: SaveOptions | number): Promise<Blob> {
  const o = optionsOf(options)
  if (!byCanvas(type, o)) return encodeLayers([{ name: '', visible: true, opacity: 1, pixels: p }], p.width, p.height, type, o)
  const quality = o.quality
  const canvas = new OffscreenCanvas(p.width, p.height)
  const ctx = canvas.getContext('2d')!
  const image = new ImageData(new Uint8ClampedArray(p.data), p.width, p.height)
  if (type === 'image/jpeg') {
    const layer = new OffscreenCanvas(p.width, p.height)
    layer.getContext('2d')!.putImageData(image, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, p.width, p.height)
    ctx.drawImage(layer, 0, 0)
  } else ctx.putImageData(image, 0, 0)
  const blob = await canvas.convertToBlob({ type, quality: (quality ?? 92) / 100 })
  if (blob.type !== type) {
    if (type === 'image/webp') throw named('WebpUnsupported')
    throw new Error(`the browser wrote ${blob.type || 'no picture'} for ${type}`)
  }
  return blob
}

/**
 * encodes a layered picture: PSD keeps the layers, an animation (a Frames group) saves as
 * APNG, animated WebP or GIF, a GIF of plain layers makes a frame of each visible layer, the
 * others save the layers flattened (`options` as for `encode`)
 */
export async function encodeLayers(
  layers: readonly LayerData[],
  width: number,
  height: number,
  type: SaveType,
  options?: SaveOptions | number,
  active?: number,
): Promise<Blob> {
  const o = optionsOf(options)
  const flat = () => flatLayers(layers, width, height)
  // an animation (a Frames group) as APNG, animated WebP or GIF (src/animation/, loaded only for one)
  if ((type === 'image/png' || type === 'image/webp' || type === 'image/gif') && layers.some((l) => l.kind === 'group' && l.anim))
    return (await import('./animation/encode')).encodeAnimation(asLayers(layers), width, height, type, o)
  if (byCanvas(type, o)) return encode(await flat(), type, o)
  // TGA, BMP and ICO: our own small writers, on the page
  if (type === 'image/x-tga') return new Blob([(await import('./formats/tga')).encodeTga(await flat()).slice()], { type })
  if (type === 'image/bmp') return new Blob([(await import('./formats/bmp')).encodeBmp(await flat()).slice()], { type })
  if (type === 'image/x-icon') return new Blob([(await icoBytes(await flat())).slice()], { type })
  const { runFormat } = await import('./formats/run')
  const plain = (list: readonly LayerData[]) =>
    list.map(({ mask, ...rest }) => {
      // what the worker needs: no adjustment values, the mask as its pixels and visibility
      const layer: LayerData = {
        ...rest,
        ...(mask ? { mask: { visible: mask.visible, pixels: mask.pixels } } : {}),
      }
      delete layer.adjustment
      return layer
    })
  const { bytes } = await runFormat<{ bytes: Uint8Array }>(
    type === 'image/png'
      ? { op: 'encode-png', pixels: await flat(), colors: o.colors!, dither: !!o.dither }
      : type === 'image/webp'
        ? { op: 'encode-webp-lossless', pixels: await flat() }
        : type === 'image/tiff'
          ? { op: 'encode-tiff', pixels: await flat(), compression: o.compression ?? 'none' }
          : type === 'image/avif'
            ? { op: 'encode-avif', pixels: await flat(), quality: o.quality ?? 80 }
            : type === 'image/gif'
              ? { op: 'encode-gif', layers: plain(layers.filter((l) => !l.kind)), width, height, options: o }
              : { op: 'encode-psd', layers: plain(await (await import('./layers/psd')).forPsd(withActive(layers, active), width, height)), width, height, pixels: await flat() },
  )
  return new Blob([bytes.slice()], { type })
}

/** the layers with the one at `active` marked as the active layer */
const withActive = (layers: readonly LayerData[], active?: number): readonly LayerData[] =>
  active === undefined ? layers : layers.map((l, i) => (i === active ? { ...l, active: true } : l))

/** the sizes of an ICO's pictures */
export const ICO_SIZES = [16, 32, 48, 256] as const

/** an ICO of PNGs at 16, 32, 48 and 256 px, each the picture resized to fit its square */
export async function icoBytes(p: Pixels): Promise<Uint8Array> {
  const [{ encodeIco }, { resizePixels }] = await Promise.all([import('./formats/ico'), import('./size/resize')])
  const pngs = []
  for (const size of ICO_SIZES) {
    const k = size / Math.max(p.width, p.height)
    const w = Math.max(1, Math.round(p.width * k))
    const h = Math.max(1, Math.round(p.height * k))
    const square = blank(size, size)
    const fitted = resizePixels(p, w, h)
    const [ox, oy] = [Math.floor((size - w) / 2), Math.floor((size - h) / 2)]
    for (let y = 0; y < h; y++)
      square.data.set(fitted.data.subarray(y * w * 4, (y + 1) * w * 4), ((y + oy) * size + ox) * 4)
    pngs.push({ size, png: new Uint8Array(await (await encode(square)).arrayBuffer()) })
  }
  return encodeIco(pngs)
}
