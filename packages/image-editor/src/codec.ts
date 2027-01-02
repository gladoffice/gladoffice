// SPDX-License-Identifier: Apache-2.0
// Opening and saving pictures (docs/spec/image-editor.md, Formats): the browser's own
// codecs; TIFF, PSD, animated GIF in and out and AVIF out in a worker started the first time
// such a file opens or saves; HEIC on the page (it needs the browser's video decoder).
import { sniffMagic } from '@gladoffice/platform/magic'
import type { NewerFormat } from '@gladoffice/platform/newer-format'
import { GLADIMAGE_MIMETYPE, isGladimagePackage } from '@gladoffice/platform/zip-head'
import { fitScale, isChromium, type PictureDoc } from './doc'
import { animated } from './formats/animated'
import { canvasEncode, drawnPixels } from './formats/canvas-codec'
import type { SaveOptions } from './formats/save-options'
import type { finish } from './formats/finish'
import type { LayeredReply, PngReply, RawReply } from './formats/formats.worker'
import type { Loss } from './formats/losses'
import type { ImageInfo } from './agent/info'
import type { PaperId } from './brush/ids'
import { withoutHiddenColour } from '@gladoffice/cutout/colour'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { blank, flatten, flattenBox, isAdvanced, type Layer, type Pixels } from './pixels'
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
  | typeof GLADIMAGE_MIMETYPE

/**
 * A layer as a file holds it, the size of the picture, with the layer model's extras (PSD):
 * `id` names a group for its layers' `parent`; `psd` is an adjustment layer's adjustment as
 * ag-psd has it, turned into `adjustment` (and back) on the page by `src/adjust/registry.ts`;
 * `active` marks the active layer (a PSD keeps it as its selected layer).
 */
export type LayerData = Pick<Layer, 'name' | 'visible' | 'opacity' | 'pixels'> &
  Partial<
    Pick<
      Layer,
      | 'id'
      | 'blend'
      | 'kind'
      | 'parent'
      | 'folded'
      | 'adjustment'
      | 'delay'
      | 'anim'
      | 'style'
      | 'locked'
      | 'text'
      | 'shape'
      | 'outside'
      | 'key'
      | 'psdKept'
    >
  > & {
    mask?: Pick<Layer, 'visible' | 'pixels' | 'outside' | 'psdKept'>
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
  /** a PNG's Info, from its text chunks (formats/png-info.ts), or a .gladimage's */
  info?: ImageInfo
  /** a .gladimage of a newer minor version: a Save never goes back over it unasked */
  newer?: true
  /** the paper a PNG or PSD was painted on (Brush options UI › Paper is the picture's) */
  paper?: PaperId
  /** the save options its file was written with, by type (formats/losses.ts, writtenWith) */
  chosen?: [SaveType, SaveOptions][]
  /** what the file holds that a save in its format drops (formats/losses.ts) */
  loses?: Loss[]
  /** a file of 16 bits a channel that a save can keep: `PictureDoc.deep` */
  deep?: string
  /** what a PSD keeps though the picture shows without it (formats/psd.ts) */
  undrawn?: Loss[]
  /** a recovery copy in PSD: the parts of its picture's own file (`recoveryBytes`) */
  own?: Uint8Array
}

/** the file's own size, when it opened as the smaller `to` */
const scaledFrom = (
  { width, height }: { width: number; height: number },
  to: { width: number; height: number },
): Pick<Decoded, 'scaled'> =>
  to.width < width || to.height < height ? { scaled: { width, height } } : {}

/** whether a PNG has no IEND chunk, or a JPEG no end-of-image marker, anywhere: it was cut short */
function truncated(bytes: Uint8Array): boolean {
  const has = (marker: number[]) => {
    for (let at = bytes.indexOf(marker[0]!); at >= 0; at = bytes.indexOf(marker[0]!, at + 1))
      if (marker.every((b, i) => bytes[at + i] === b)) return true
    return false
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return !has([0x49, 0x45, 0x4e, 0x44])
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return !has([0xff, 0xd9])
  return false
}

export interface DecodeOptions {
  bytes?: Uint8Array

  /** a PDF with more than one page: the page to open (from 0), null to open none */
  choosePage?:
    ((pages: import('./formats/pdf-page').PdfPages) => Promise<number | null>) | undefined
}

/** an error with a name the Image tab tells apart (its message comes from the dictionary) */
const named = (name: 'JxlUnsupported' | 'RawNoPreview' | 'WebpUnsupported') =>
  Object.assign(new Error(name), { name })

/** the format the first bytes name, for those the browser does not open (wholly) itself */
export function sniff(head: Uint8Array): 'tiff' | 'psd' | 'heic' | 'gif' | null {
  const id = sniffMagic(head)?.id
  // the browser opens a GIF too, but only its first frame
  return id === 'tiff' || id === 'psd' || id === 'heic' || id === 'gif' ? id : null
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

/**
 * An animated PNG, GIF or WebP's whole frames and its plays (0: forever), for another
 * editor's video export (docs/spec/editors/design-styles.md, Pixel-art pictures); null for
 * a still picture, told by its first bytes before anything is decoded.
 */
export async function pictureFrames(src: string) {
  const blob = await readSource(src)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (!animated(bytes) && sniff(bytes) !== 'gif') return null
  const { layers = [] } = await decode(blob, { bytes })
  const { delayOf, framesGroup, framesOf } = await import('./animation/frames')
  const group = framesGroup(layers)
  if (!group) return null
  const frames = framesOf(layers).map((f) => ({ pixels: f.pixels, delay: delayOf(f) }))
  return { plays: group.anim?.loop ?? 0, frames }
}

/** how long opening a layered file waits for its type layers' fonts */
const FONT_WAIT_MS = 1500

/**
 * a layered file's layers, scaled down together to at most MAX_SIDE, and their picture; the
 * format worker's answer (`from`: the file's own size) is scaled already, and may bring the
 * picture (Off the page)
 */
async function layered(
  file: Omit<LayeredReply, 'from'> & Partial<Pick<LayeredReply, 'from'>>,
  type: string,
): Promise<Decoded> {
  const { width, height } = file.from ?? file
  const fitted = file.from
    ? file
    : (await import('./size/fit-editor')).fitLayersToEditor(width, height, file.layers)
  const [w, h] = [fitted.width, fitted.height]
  let sized = fitted.layers
  // a text layer's side of Move and the free transform loads with it (src/text/commit.ts)
  // and in a page its fonts start loading now, so a transform redraws the text in its own
  // face; the open waits for them at most FONT_WAIT_MS (a slow font site never holds it)
  if (sized.some((l) => l.text)) {
    const { loadTextFonts } = await import('./text/commit')
    if (typeof document !== 'undefined')
      await Promise.race([
        Promise.all(sized.flatMap((l) => (l.text ? [loadTextFonts(l.text.spec)] : []))),
        new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
      ])
  }
  // the document's side of pixels outside the canvas comes with the first file that has some
  if (sized.some((l) => l.outside || l.mask?.outside)) await import('./outside')
  const loses = [...(file.loses ?? [])]
  const { own } = file
  if (own?.adjustments?.length) {
    const { adjustmentDef } = await import('./adjust/registry')
    for (const { index, adjustment } of own.adjustments) {
      // encodePsd numbers the layers in the editor's order, before groups move them
      const layer = sized.find(({ id }) => id === index + 1)!
      // one of a newer version stays the adjustment the PSD has for it
      if (adjustmentDef(adjustment.id))
        Object.assign(layer, { kind: 'adjustment', adjustment, pixels: blank(0, 0) })
    }
  }
  // PSD's adjustment layers as ours (src/layers/psd.ts, loaded only for them)
  if (sized.some((l) => l.psd)) {
    const ours = (await import('./layers/psd')).fromPsd(sized)
    if (ours.length < sized.length && !loses.includes('adjustments')) loses.push('adjustments')
    sized = ours
  }
  return {
    ...(loses.length ? { loses } : {}),
    ...(file.undrawn?.length ? { undrawn: file.undrawn } : {}),
    pixels: file.pixels ?? (await flatLayers(sized, w, h)),
    type,
    layers: sized,
    ...scaledFrom({ width, height }, fitted),
    ...(file.paper ? { paper: file.paper } : {}),
    ...(file.info ? { info: file.info } : {}),
    ...(file.newer ? { newer: file.newer } : {}),
    ...(own ? { own: own.file } : {}),
    ...(own?.chosen.length ? { chosen: own.chosen } : {}),
  }
}

/** a decoded picture larger than this many pixels is drawn at the editor's size in the format worker */
export const DRAW_IN_WORKER = 4_000_000

/**
 * the decoded `source` drawn at `width` × `height` and read back, and closed: a large bitmap
 * in the format worker (transferred there, the pixels transferred back), a small one here,
 * as a worker's start costs more than it does (Off the page)
 */
async function drawn(
  source: CanvasImageSource & { width: number; height: number },
  width: number,
  height: number,
): Promise<Pixels> {
  const big = source.width * source.height > DRAW_IN_WORKER
  if (
    big &&
    typeof Worker !== 'undefined' &&
    typeof ImageBitmap !== 'undefined' &&
    source instanceof ImageBitmap
  ) {
    const { runFormat } = await import('./formats/run')
    return (
      await runFormat<{ pixels: Pixels }>({ op: 'draw-bitmap', bitmap: source, width, height }, [
        source,
      ])
    ).pixels
  }
  const pixels = drawnPixels(source, width, height)
  if ('close' in source && typeof source.close === 'function') source.close()
  return pixels
}

/**
 * decodes a picture (URL or bytes) to pixels, at most MAX_SIDE on the longer side. TGA, a
 * PDF page, camera RAW and JPEG XL are told by the whole file (formats/sniff.ts) before the
 * others, as a camera RAW is a TIFF too.
 */
export async function decode(src: string | Blob, options: DecodeOptions = {}): Promise<Decoded> {
  const blob = typeof src === 'string' ? await readSource(src) : src
  const all = options.bytes ?? new Uint8Array(await blob.arrayBuffer())
  const decoded = await decodeFile(blob, all, options)
  // a camera RAW is a TIFF that is never saved over
  if (decoded.rawPreview) return decoded
  // a recovery copy tells what its picture's own file does
  const file = decoded.own ?? all
  // a PNG's Info (docs/spec/image-editor.md, Formats › Info), paper and colour profile
  const { loses, ...told } = pngParts(file)
    ? await (await import('./formats/run')).runFormat<PngReply>({ op: 'read-png', bytes: file })
    : (await import('./formats/sniff')).toldBy(file)
  // a layered file's own losses stay, and the options a recovery copy kept
  const { chosen } = decoded
  // a recovery copy's file holds one pixel, and a picture scaled down is no longer the file's
  const deep =
    loses.includes('bits') && !decoded.own && !decoded.layers && !decoded.scaled
      ? (await import('./formats/deep')).deepPrint(file, decoded.pixels)
      : undefined
  return Object.assign(
    decoded,
    told,
    (decoded.own || loses.length) && { loses },
    chosen && { chosen },
    deep && { deep },
  )
}

/**
 * an SVG's image element as a bitmap, which a Chromium engine renders off the page's thread
 * with the pixels the page would draw; WebKit's differ, and Firefox renders it on the page
 * either way. None for a picture that opens scaled down: it is rendered at that size (Off the page)
 */
async function bitmapOffPage(img: HTMLImageElement): Promise<ImageBitmap | undefined> {
  const { naturalWidth: width, naturalHeight: height } = img
  if (!isChromium() || !width || !height || fitScale(width, height) < 1) return undefined
  return createImageBitmap(img).catch(() => undefined)
}

/** whether a PNG has a text chunk or a colour profile (the chunks' heads only) */
function pngParts(b: Uint8Array): boolean {
  if (b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return false
  for (
    let at = 8;
    at + 8 <= b.length;
    at += 12 + (((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0)
  ) {
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8))
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt' || type === 'iCCP') return true
    if (type === 'IEND') return false
  }
  return false
}

async function decodeFile(src: Blob, all: Uint8Array, options: DecodeOptions): Promise<Decoded> {
  let blob = src
  const extra = (await import('./formats/sniff')).sniffExtra(all, (blob as Partial<File>).name)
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
    const { runFormat } = await import('./formats/run')
    const preview = await runFormat<RawReply>({ op: 'raw-preview', bytes: all })
    if (!preview.bytes) throw named('RawNoPreview')
    blob = new Blob([preview.bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })
    turn = preview.orientation
  }
  // the git-friendly layered format, a ZIP (docs/spec/gladimage.md); its folder opens as one
  if (isGladimagePackage(all)) {
    const { runFormat } = await import('./formats/run')
    const bytes = all.slice()
    const file = await runFormat<LayeredReply | { newerFormat: NewerFormat }>(
      { op: 'decode-gladimage', bytes },
      [bytes.buffer],
    )
    if ('newerFormat' in file) {
      const { NewerFormatError } = await import('@gladoffice/platform/newer-format')
      throw new NewerFormatError(file.newerFormat)
    }
    return layered(file, GLADIMAGE_MIMETYPE)
  }
  const kind = extra === 'raw' ? null : sniff(all.subarray(0, 64))
  if (extra === 'tga' || kind === 'tiff') {
    const { runFormat } = await import('./formats/run')
    // a copy of the bytes goes in and the pixels come back transferred; the worker scales them
    const bytes = all.slice()
    const { pixels, from } = await runFormat<{
      pixels: Pixels
      from: { width: number; height: number }
    }>({ op: extra === 'tga' ? 'decode-tga' : 'decode-tiff', bytes }, [bytes.buffer])
    const type = extra === 'tga' ? 'image/x-tga' : 'image/tiff'
    return { pixels, type, ...scaledFrom(from, pixels) }
  }
  if (kind === 'psd') {
    const { runFormat } = await import('./formats/run')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    return layered(
      await runFormat<LayeredReply>({ op: 'decode-psd', bytes }, [bytes.buffer]),
      'image/vnd.adobe.photoshop',
    )
  }
  // an animated GIF opens with a layer for each frame; a still one as the browser reads it
  if (kind === 'gif') {
    const { runFormat } = await import('./formats/run')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const frames = await runFormat<LayeredReply | { still: true }>({ op: 'decode-gif', bytes }, [
      bytes.buffer,
    ])
    if ('layers' in frames) {
      const { asFramesGroup, clampDelay } = await import('./animation/frames')
      const layers = frames.layers.map((l) => ({ ...l, delay: clampDelay(l.delay ?? 0) }))
      // the frames go into a Frames group: the page composites them (no flattened picture)
      const { width, height, from, plays = 0 } = frames
      return layered(
        { width, height, from, layers: asFramesGroup(layers, Math.min(100, plays)) },
        'image/gif',
      )
    }
  }
  // an animated PNG or WebP opens as a Frames group (src/animation/, loaded only for one)
  const moving = animated(all)
  if (moving) {
    const frames = await (await import('./animation/decode')).animatedLayers(all, moving)
    if (frames) return layered(frames, moving)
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
        source =
          (await bitmapOffPage(img)) ??
          Object.assign(img, {
            width: img.naturalWidth || 512,
            height: img.naturalHeight || 512,
          })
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
  const k = fitScale(source.width, source.height)
  const width = Math.max(1, Math.round(source.width * k))
  const height = Math.max(1, Math.round(source.height * k))
  // read before close(): a closed ImageBitmap is 0 × 0
  // the file's own size upright: EXIF orientations 5–8 swap the sides
  const [fileW, fileH] = turn >= 5 ? [source.height, source.width] : [source.width, source.height]
  const pixels = await drawn(source, width, height).catch(async (error: unknown) => {
    // a canvas this browser cannot give at a Chromium engine's larger size: the size every
    // engine holds (image-editor.md, Document)
    if (Math.max(width, height) <= 4096) throw error
    const again = await createImageBitmap(blob)
    const s = 4096 / Math.max(again.width, again.height)
    return drawn(again, Math.round(again.width * s), Math.round(again.height * s))
  })
  const notes = {
    ...(Math.max(pixels.width, pixels.height) < Math.max(fileW, fileH)
      ? { scaled: { width: fileW, height: fileH } }
      : {}),
    ...(truncated(all) ? { truncated: true as const } : {}),
  }
  if (extra === 'raw')
    return {
      pixels: (await import('./formats/orient')).orient(pixels, turn),
      type: 'image/x-raw',
      rawPreview: true,
      ...notes,
    }
  if (turn !== 1)
    return {
      pixels: (await import('./formats/orient')).orient(pixels, turn),
      type: 'image/heic',
      ...notes,
    }
  return {
    pixels,
    type: kind === 'heic' ? 'image/heic' : extra === 'jxl' ? 'image/jxl' : blob.type,
    ...notes,
  }
}

/** layers as the doc holds them (with ids), for the compositing */
export const asLayers = (layers: readonly LayerData[]): Layer[] =>
  layers.map(({ mask, ...l }, i) => ({
    ...l,
    id: l.id ?? -1 - i,
    ...(mask ? { mask: { ...mask, id: 0, name: '', opacity: 1 } } : {}),
  }))

/** the layers flattened: Normal ones here, the layer model's (loaded on use) otherwise */
async function flatLayers(
  layers: readonly LayerData[],
  width: number,
  height: number,
): Promise<Pixels> {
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
  type === 'image/jpeg' ||
  (type === 'image/png' && !o.colors) ||
  (type === 'image/webp' && !o.lossless)

/**
 * encodes pixels; JPEG goes on white, as it has no transparency. `options` are the save
 * options (docs/spec/image-editor.md, Save options), or a quality 1–100 for JPEG, WebP and
 * AVIF (92, 92 and 80 when not given). Rejects (WebpUnsupported for WebP) when the browser
 * writes another type than the one asked for.
 */
export async function encode(
  p: Pixels,
  type: SaveType = 'image/png',
  options?: SaveOptions | number,
): Promise<Blob> {
  const o = optionsOf(options)
  if (!byCanvas(type, o))
    return encodeLayers(
      [{ name: '', visible: true, opacity: 1, pixels: p }],
      p.width,
      p.height,
      type,
      o,
    )
  const blob = await canvasEncode(
    withoutHiddenColour(p),
    type as 'image/png' | 'image/jpeg' | 'image/webp',
    o.quality,
  )
  if (blob.type !== type) {
    if (type === 'image/webp') throw named('WebpUnsupported')
    throw new Error(`the browser wrote ${blob.type || 'no picture'} for ${type}`)
  }
  return blob
}

/**
 * encodes a layered picture: PSD and .gladimage keep the layers, an animation (a Frames group) saves as
 * APNG, animated WebP or GIF, a GIF of plain layers makes a frame of each visible layer when
 * they carry a GIF's delays or `options` has a delay, the others save the layers flattened
 * (`options` as for `encode`)
 */
export async function encodeLayers(...picture: Parameters<typeof layeredFile>): Promise<Blob> {
  const file = await layeredFile(...picture)
  return file instanceof Blob ? file : new Blob([file], { type: picture[3] })
}

/** `encodeLayers`, a PSD and a .gladimage as the bytes they are made as: a Blob is a copy more */
async function layeredFile(
  layers: readonly LayerData[],
  width: number,
  height: number,
  type: SaveType,
  options?: SaveOptions | number,
  active?: number,
  paper?: PaperId,
  info?: ImageInfo,
): Promise<Blob | Uint8Array<ArrayBuffer>> {
  const o = optionsOf(options)
  const flat = async () => withoutHiddenColour(await flatLayers(layers, width, height))
  // an animation (a Frames group) as APNG, animated WebP or GIF (src/animation/, loaded only for one)
  if (
    (type === 'image/png' || type === 'image/webp' || type === 'image/gif') &&
    layers.some((l) => l.kind === 'group' && l.anim)
  )
    return (await import('./animation/encode')).encodeAnimation(
      asLayers(layers),
      width,
      height,
      type,
      o,
    )
  // .gladimage keeps every layer as the model has it (docs/spec/gladimage.md)
  if (type === GLADIMAGE_MIMETYPE) {
    return (await import('./formats/in-parts')).gladimageInParts({
      width,
      height,
      layers: withActive(layers, active).map(({ pixels, outside, mask, ...rest }) => ({
        // image.json's part goes as JSON: a dialog's values may be a proxy no worker takes
        ...(JSON.parse(JSON.stringify(rest)) as typeof rest),
        pixels,
        outside,
        ...(mask
          ? { mask: { visible: mask.visible, pixels: mask.pixels, outside: mask.outside } }
          : {}),
      })),
      paper,
      info,
    })
  }
  if (
    byCanvas(type, o) ||
    // a GIF is one picture until frames are asked for (save-options.ts, keepsLayers)
    (type === 'image/gif' && layers[1] && !o.delay && !layers.some((l) => l.delay !== undefined))
  )
    return encode(await flat(), type, o)
  // BMP and ICO: our own small writers, on the page
  if (type === 'image/bmp')
    return new Blob([(await import('./formats/bmp')).encodeBmp(await flat()).slice()], { type })
  if (type === 'image/x-icon')
    return new Blob([(await icoBytes(await flat(), o.sizes)).slice()], { type })
  const { runFormat } = await import('./formats/run')
  if (type === 'image/avif') {
    const pixels = await flat()
    const quality = o.quality ?? 80
    const bytes = await (
      await import('./formats/avif-native')
    ).encodeAvif(
      pixels,
      quality,
      async () =>
        (await runFormat<{ bytes: Uint8Array }>({ op: 'encode-avif', pixels, quality })).bytes,
    )
    return new Blob([bytes.slice()], { type })
  }
  const plain = (list: readonly LayerData[]) =>
    list.map((l) => {
      // what the worker needs: no adjustment values
      const layer: LayerData = { ...l }
      delete layer.adjustment
      return layer
    })
  if (type === 'image/vnd.adobe.photoshop') {
    const list = plain((await import('./layers/psd')).forPsd(withActive(layers, active)))
    const all = asLayers(layers)
    return (await import('./formats/in-parts')).psdInParts({
      layers: list,
      width,
      height,
      pixels: isAdvanced(all)
        ? await flat()
        : (await oneLayer({ layers: all, width, height })).pixels,
      ...(paper ? { paper } : {}),
    })
  }
  const { bytes } = await runFormat<{ bytes: Uint8Array }>(
    type === 'image/png'
      ? { op: 'encode-png', pixels: await flat(), colors: o.colors!, dither: !!o.dither }
      : type === 'image/webp'
        ? { op: 'encode-webp-lossless', pixels: await flat() }
        : type === 'image/x-tga'
          ? { op: 'encode-tga', pixels: await flat() }
          : type === 'image/tiff'
            ? { op: 'encode-tiff', pixels: await flat(), compression: o.compression ?? 'none' }
            : {
                op: 'encode-gif',
                layers: plain(layers.filter((l) => !l.kind)),
                width,
                height,
                options: o,
              },
  )
  return new Blob([bytes.slice()], { type })
}

/** the formats with room for the opened file's EXIF, XMP or profile (formats/carry.ts) */
const CARRIES: ReadonlySet<SaveType> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/tiff',
  'image/vnd.adobe.photoshop',
  GLADIMAGE_MIMETYPE,
])

type Saved = Pick<
  PictureDoc,
  'layers' | 'width' | 'height' | 'active' | 'paper' | 'info' | 'moved' | 'deep'
>

/**
 * the picture at 16 bits a channel (docs/spec/image-editor.md, 16 bits a channel), where it is
 * still the opened file `source` under adjustment layers and `type` holds 16 bits
 */
async function deepBytes(
  doc: Saved,
  type: SaveType,
  options: SaveOptions | undefined,
  source: Uint8Array | undefined,
): Promise<Uint8Array | undefined> {
  if (!doc.deep || !source || (type !== 'image/tiff' && (type !== 'image/png' || options?.colors)))
    return undefined
  const make = (await import('./formats/deep')).deepSteps(doc)
  if (!make) return undefined
  const { runFormat } = await import('./formats/run')
  const steps = make()
  const { pixels } = doc.layers[0]!
  const { compression } = options ?? {}
  // a worker that fails or runs out of memory: 8 bits, and the tab asks where first
  return (
    await runFormat<{ bytes: Uint8Array | undefined }>(
      { op: 'encode-deep', source, pixels, steps, type, compression },
      steps.flatMap(({ weights }) => (weights ? [weights.buffer] : [])),
    ).catch(() => ({ bytes: undefined }))
  ).bytes
}

/**
 * A Save's bytes (docs/spec/image-editor.md, Formats › Info): the opened file's EXIF, XMP and
 * profile go with the picture where the format has room for them, and a PNG takes the picture's Info,
 * the text chunks of the file it was opened from (`source`, a PNG by its bytes, whatever its
 * type says) and its paper. A damaged text chunk in `source` refuses the save, said with
 * `damaged`'s words when given. Here rather than in the tab, so its first open does not carry it.
 */
export async function saveBytes(
  doc: Saved,
  type: SaveType,
  options?: SaveOptions | undefined,
  source?: Uint8Array | undefined,
  damaged?: (chunk: string) => string,
): Promise<Uint8Array> {
  // the layers keep their .gladimage ids on the document, for the next save's diff
  if (type === GLADIMAGE_MIMETYPE) (await import('./layer-keys')).keyLayers(doc.layers)
  const { layers, width, height, active } = doc
  const made =
    (await deepBytes(doc, type, options, source)) ??
    (await layeredFile(layers, width, height, type, options, active, doc.paper, doc.info))
  const bytes = made instanceof Blob ? new Uint8Array(await made.arrayBuffer()) : made
  if (!CARRIES.has(type)) return bytes
  if (!source && (type !== 'image/png' || (!doc.info && doc.paper === 'smooth'))) return bytes
  const { runFormat } = await import('./formats/run')
  const { info, paper, moved } = doc
  // a worker that cannot load or fails rejects here: the save fails rather than drop the parts
  const done = await runFormat<ReturnType<typeof finish>>(
    { op: 'finish', bytes, source, info, paper, moved },
    [bytes.buffer],
  )
  if ('damaged' in done) throw new Error(damaged ? damaged(done.damaged) : done.message)
  return done.bytes
}

/**
 * the adjustments a PSD opens as another one that looks the same, or HSL by colour, which may:
 * PSD holds its shifts in whole numbers (`AdjustmentDef.psd`)
 */
async function othersInPsd(layers: readonly LayerData[]) {
  if (!layers.some((l) => l.adjustment)) return []
  const { adjustmentDef } = await import('./adjust/registry')
  return layers.flatMap(({ adjustment }, index) => {
    const psd = adjustment && adjustmentDef(adjustment.id)!.psd
    return psd && (!psd.read || psd.takes) ? [{ index, adjustment }] : []
  })
}

/** a recovery copy of more layer pixels than this is flat: making the PSD takes some 10 bytes for each, and time */
const LAYERED_COPY_PIXELS = 64_000_000
/** how many pixels of layers a flat one composites before the page may answer: some 40 ms */
const PART_PIXELS = 2_000_000

/** Normal layers as one, flattened in parts: nobody else writes into them meanwhile (Busy) */
async function oneLayer({
  layers,
  width,
  height,
}: Pick<Saved, 'layers' | 'width' | 'height'>): Promise<Layer> {
  const pixels = blank(width, height)
  const rows = Math.ceil(PART_PIXELS / width / layers.length)
  for (let y = 0; y < height; y += rows) {
    await yieldToMain()
    const part = flattenBox(layers, width, [0, y, width, Math.min(height, y + rows)])
    pixels.data.set(part.data, y * width * 4)
  }
  return { id: 0, name: '', visible: true, opacity: 1, pixels }
}

/**
 * A recovery copy's bytes (docs/spec/image-editor.md, Recovery copies): as `saveBytes` where the
 * picture's own format `type` holds the picture (one plain layer, a .gladimage, a PSD with exact
 * opacities and adjustments) or its layers are too large, else a PSD of the layers. That takes along what PSD has
 * no place for, and what else a Save writes, as one pixel saved in `type`: a restored tab reads it,
 * and carries from it, as from the opened file.
 * Where the PSD cannot be made (its layers' memory), the flat picture is still a copy.
 */
export async function recoveryBytes(
  doc: Saved,
  type: SaveType,
  options: SaveOptions | undefined,
  source: Uint8Array | undefined,
  damaged?: (chunk: string) => string,
): Promise<Uint8Array> {
  const [first] = doc.layers
  const area = (p: Pixels | undefined) => (p ? p.width * p.height : 0)
  const pixels = doc.layers.reduce((sum, l) => sum + area(l.pixels) + area(l.mask?.pixels), 0)
  const plain =
    doc.layers.length === 1 &&
    !isAdvanced(doc.layers) &&
    !first!.text &&
    !first!.outside &&
    first!.visible &&
    first!.opacity === 1 &&
    first!.delay === undefined &&
    (type !== 'image/jpeg' || !hasTransparency(first!.pixels))
  const adjustments = await othersInPsd(doc.layers)
  const own =
    type === GLADIMAGE_MIMETYPE ||
    (type === 'image/vnd.adobe.photoshop' &&
      !adjustments.length &&
      doc.layers.every((l) => Number.isInteger(l.opacity * 255)))
  if (plain || own || pixels > LAYERED_COPY_PIXELS) {
    // (a PSD and a GIF of frames keep layers, and a picture of 16 bits is known by its own)
    const keeps = type === 'image/vnd.adobe.photoshop' || type === 'image/gif' || doc.deep
    const flat = !plain && !own && !keeps && !isAdvanced(doc.layers)
    const copy = flat ? { ...doc, layers: [await oneLayer(doc)], active: 0 } : doc
    return saveBytes(copy, type, options, source, damaged)
  }
  try {
    const pixel = { id: 0, name: '', visible: true, opacity: 1, pixels: blank(1, 1) }
    const file = CARRIES.has(type)
      ? await saveBytes(
          { ...doc, layers: [pixel], width: 1, height: 1, active: 0 },
          type,
          options,
          source,
          damaged,
        )
      : new Uint8Array()
    const bytes = await saveBytes(doc, 'image/vnd.adobe.photoshop', undefined, undefined)
    const { runFormat } = await import('./formats/run')
    const done = await runFormat<{ bytes: Uint8Array }>(
      {
        op: 'finish',
        bytes,
        own: {
          file,
          chosen: options ? [[type, options]] : [],
          adjustments: adjustments.map(({ index, adjustment }) => ({
            index,
            adjustment,
            mask: doc.layers[index]!.mask?.pixels.data,
          })),
          timing: doc.layers.map(({ delay, anim, opacity }) => ({ delay, anim, opacity })),
        },
        paper: doc.paper,
      },
      [bytes.buffer as ArrayBuffer],
    )
    return done.bytes
  } catch {
    return saveBytes(doc, type, options, source, damaged)
  }
}

/** the layers with the one at `active` marked as the active layer */
const withActive = (layers: readonly LayerData[], active?: number): readonly LayerData[] =>
  active === undefined ? layers : layers.map((l, i) => (i === active ? { ...l, active: true } : l))

/** the sizes of an ICO's pictures */
export const ICO_SIZES = [16, 32, 48, 256] as const

/** an ICO of PNGs at `sizes` (and larger ones for a larger picture), each the picture resized to fit its square */
export async function icoBytes(
  p: Pixels,
  sizes: readonly number[] = ICO_SIZES,
): Promise<Uint8Array> {
  const [{ encodeIco, grownSizes }, { resizePixels }] = await Promise.all([
    import('./formats/ico'),
    import('./size/resize'),
  ])
  const pngs = []
  for (const size of grownSizes(sizes, Math.max(p.width, p.height))) {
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

/** whether any pixel is not fully opaque */
export function hasTransparency(p: Pixels): boolean {
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i]! < 255) return true
  return false
}
