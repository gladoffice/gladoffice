// SPDX-License-Identifier: Apache-2.0
/**
 * A picture file as the image editor's document, and back (docs/spec/image-editor.md, AI
 * → CLI and MCP): `gladoffice image read|apply` and the image routes of `convert`
 * (exports/image.ts). PNG (pngjs), PSD with its layers (ag-psd), TIFF (UTIF.js), TGA and
 * GIF are read in plain JavaScript; JPEG, WebP, BMP and AVIF by the browser's decoder in the
 * local browser (formats/image-browser.ts). Out: PNG (with a palette by our own indexed PNG
 * writer), WebP lossless (our own VP8L writer), GIF, TIFF, PSD, TGA, BMP and AVIF (the app's
 * WebAssembly encoder) here; JPEG and
 * lossy WebP by the app's canvas encoder in the local browser. The save options are the
 * app's (src/formats/save-options.ts).
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { PNG } from 'pngjs'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { extension, readInput, writeOutput } from '../fs'
import type { CommandContext } from '../registry'
import { readFolderInput, writePackage } from '../package-folder'
import { CliError, EXIT, newerFormatError } from '../result'
import { avifWasmPath } from '../resources'
import { packageForm } from '../sniff'
import { isGladimagePackage } from '@gladoffice/platform/zip-head'
import type { Decoded, LayerData } from '@gladoffice/image-editor/codec'
import { animated } from '@gladoffice/image-editor/formats/animated'
import {
  losslessWebp,
  lossesOf,
  type Loss,
  type LossKey,
} from '@gladoffice/image-editor/formats/losses'
import { en } from '@gladoffice/image-editor/late/en'
import { startOptions } from '@gladoffice/image-editor/formats/save-options'
import type { PictureDoc } from '@gladoffice/image-editor/doc'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import type { PictureBrowser } from './image-browser'

type PictureFormat =
  'png' | 'psd' | 'gladimage' | 'tiff' | 'tga' | 'gif' | 'jpeg' | 'webp' | 'bmp' | 'avif'
type Writable = PictureFormat

/** what each output extension is written as */
export const WRITES: Readonly<Record<string, Writable>> = {
  png: 'png',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  webp: 'webp',
  gif: 'gif',
  tif: 'tiff',
  tiff: 'tiff',
  psd: 'psd',
  gladimage: 'gladimage',
  tga: 'tga',
  bmp: 'bmp',
  avif: 'avif',
}
/** the formats read without a browser */
const PLAIN = new Set<PictureFormat>(['png', 'psd', 'gladimage', 'tiff', 'tga', 'gif'])
const NAMES: Record<PictureFormat, string> = {
  png: 'PNG',
  psd: 'PSD',
  gladimage: '.gladimage',
  tiff: 'TIFF',
  tga: 'TGA',
  gif: 'GIF',
  jpeg: 'JPEG',
  webp: 'WebP',
  bmp: 'BMP',
  avif: 'AVIF',
}
export const formatName = (format: PictureFormat): string => NAMES[format]

/** the formats with room for the opened file's EXIF, XMP and profile (image-editor formats/carry.ts) */
const CARRIES = new Set<PictureFormat>(['png', 'jpeg', 'webp', 'tiff', 'psd', 'gladimage'])

const text = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to))

const isFolder = (path: string) => !!statSync(path, { throwIfNoEntry: false })?.isDirectory()

/** a picture's bytes; none for a folder (a .gladimage folder is read entry by entry) */
export const pictureInput = (path: string): Uint8Array =>
  isFolder(path) ? new Uint8Array() : readInput(path)

/** the format of a file's bytes (TGA, which has no signature, by its extension); a name when it is none we read */
function sniffPicture(bytes: Uint8Array, path: string): PictureFormat | { unreadable: string } {
  if (bytes.length ? isGladimagePackage(bytes) : packageForm(path, 'gladimage') === 'folder')
    return 'gladimage'
  if (bytes[0] === 0x89 && text(bytes, 1, 4) === 'PNG') return 'png'
  if (text(bytes, 0, 4) === '8BPS') return 'psd'
  if (text(bytes, 0, 4) === 'II*\0' || text(bytes, 0, 4) === 'MM\0*') return 'tiff'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg'
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return 'webp'
  if (text(bytes, 0, 3) === 'GIF') return 'gif'
  if (text(bytes, 0, 2) === 'BM') return 'bmp'
  if (text(bytes, 4, 8) === 'ftyp')
    return /^avi[fs]$/.test(text(bytes, 8, 12)) ? 'avif' : { unreadable: 'HEIC' }
  if (extension(path) === 'tga') return 'tga'
  return { unreadable: extension(path).toUpperCase() || 'this file' }
}

interface LoadedPicture {
  doc: PictureDoc
  format: PictureFormat
  /** the file as read, once: an Info-only save and a PNG's kept text come from these bytes */
  bytes: Uint8Array
  /** opened scaled down to the editor's largest side */
  scaled?: true
  /** an animation, of which only the first frame was opened: what it is ("an animated PNG") */
  animation?: string
  /** what the file holds that a save drops or changes */
  loses: Loss[]
  /** what only a PSD written from it keeps, as it is not drawn */
  undrawn: readonly Loss[]
  /** a .gladimage of a newer minor version, never written back over */
  newer?: true
}

/**
 * What a save drops, in words ("other pages, guides"), or '' for nothing: a file never written
 * over unasked. An animation has its own refusal, and a gain map goes in place, as in the app
 */
export const notKept = (loses: readonly Loss[]): string =>
  loses
    .filter((loss) => !['colors', 'hdr', 'frames'].includes(loss))
    .map((loss) => en[`loss${loss[0]!.toUpperCase()}${loss.slice(1)}` as LossKey])
    .join(', ')

/** the picture at 16 bits a channel in `target`, where every step so far kept them (image-editor.md, 16 bits a channel) */
export async function deepPicture(
  doc: PictureDoc,
  target: Writable,
  flags: SaveFlags,
  source: Uint8Array,
): Promise<Uint8Array | undefined> {
  if (!doc.deep || !source.length || (target !== 'tiff' && (target !== 'png' || flags.colors)))
    return undefined
  const steps = (await import('@gladoffice/image-editor/formats/deep')).deepSteps(doc)
  if (!steps) return undefined
  const { deepFile } = await import('@gladoffice/image-editor/formats/deep-file')
  const type = target === 'png' ? 'image/png' : 'image/tiff'
  return deepFile({ source, pixels: doc.layers[0]!.pixels, steps: steps(), type })
}

/** what the picture's file loses in `target`: not the 16 bits a channel that `deep` keeps */
export const lossesTo = (loses: readonly Loss[], deep: Uint8Array | undefined): Loss[] =>
  loses.filter((loss) => !(loss === 'bits' && deep))

/** warns of what the file written from the picture at `path` does not hold of it */
export function warnLosses(ctx: CommandContext, path: string, loses: readonly Loss[]): void {
  const dropped = [notKept(loses), loses.includes('hdr') ? 'the HDR gain map' : '']
    .filter(Boolean)
    .join(', ')
  if (dropped)
    ctx.warn({
      code: 'content_not_kept',
      message: `${basename(path)}: a file written from it does not keep this: ${dropped}`,
      suggestion: 'write to another file (--out) and keep the original',
    })
  if (loses.includes('colors'))
    ctx.warn({
      code: 'colors_converted',
      message: `${basename(path)}: its colors outside sRGB were converted to sRGB`,
      suggestion: 'keep the original where the wider colors matter',
    })
}

/** the ops that leave 16 bits a channel */
export const DEEP_OPS =
  'every adjustment op but threshold and gradientMap keeps the 16 bits a channel with "asLayer": true, also under a mask'

/** says, as the app's notice does, which edits of a picture of 16 bits a channel keep them */
export const warnDeep = (ctx: CommandContext, path: string): void =>
  ctx.warn({
    code: 'content_not_kept',
    message: `${basename(path)}: ${en.lossDeep}`,
    suggestion: DEEP_OPS,
  })

/** says, as the app's notice does, what the file keeps in a PSD though no picture shows it */
export function warnUndrawn(ctx: CommandContext, path: string, undrawn: readonly Loss[]): void {
  if (undrawn.length)
    ctx.warn({
      code: 'content_not_shown',
      message: `${basename(path)}: ${en.lossUndrawn.replace('{items}', notKept(undrawn))}`,
      suggestion: 'write a PSD to keep it',
    })
}

/** the picture at `path` as the editor's document: its layers (PSD) or one layer */
export async function loadPicture(
  path: string,
  browser: PictureBrowser,
  ctx: CommandContext,
  /** the file already read: every attempt of a run opens the same bytes */
  bytes: Uint8Array = pictureInput(path),
  /** scaled down to the editor's largest side, as the app opens it; false keeps every pixel */
  fit = true,
): Promise<LoadedPicture> {
  const format = sniffPicture(bytes, path)
  if (typeof format !== 'string')
    throw new CliError(EXIT.usage, `cannot read ${format.unreadable} pictures here`, undefined, {
      reason: 'unsupported',
      suggestion:
        'open the picture in the GladOffice app (Image tab); the command line reads PNG, JPEG, WebP, GIF, TIFF, PSD, .gladimage, TGA, BMP and AVIF',
    })
  const [{ docFrom, MAX_SIDE }, { fitLayersToEditor, fitToEditor }, { blank }] = await Promise.all([
    import('@gladoffice/image-editor/doc'),
    import('@gladoffice/image-editor/size/fit-editor'),
    import('@gladoffice/image-editor/pixels'),
  ])
  let layers: LayerData[] | undefined
  let pixels: Pixels
  /** the paper a PSD was painted on (a PNG's is read with its Info below) */
  let paper: Decoded['paper']
  let info: Decoded['info']
  let newer: true | undefined
  // what is told by the bytes; a PNG's samples are used as stored here and keep its profile
  const loses: Loss[] = lossesOf(bytes)
  let undrawn: Loss[] = []
  const moving = animated(bytes)
  // an AVIF image sequence's brand is `avis`; the browser decodes its first frame
  let animation =
    format === 'avif' && (text(bytes, 8, 12) === 'avis' || loses.includes('frames'))
      ? 'an animated AVIF'
      : moving && `an animated ${moving === 'image/png' ? 'PNG' : 'WebP'}`
  if (!PLAIN.has(format))
    pixels = await browser.decode(bytes, `${basename(path)} (${NAMES[format]})`)
  else
    try {
      if (format === 'png') {
        const png = PNG.sync.read(Buffer.from(bytes))
        const [{ orient }, { pngOrientation }] = await Promise.all([
          import('@gladoffice/image-editor/formats/orient'),
          import('@gladoffice/ooxml-repair/png'),
        ])
        pixels = orient(
          {
            width: png.width,
            height: png.height,
            data: new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length),
          },
          pngOrientation(bytes),
        )
      } else if (format === 'tiff')
        pixels = (await import('@gladoffice/image-editor/formats/tiff')).decodeTiff(bytes)
      else if (format === 'tga')
        pixels = (await import('@gladoffice/image-editor/formats/tga')).decodeTga(bytes)
      else if (format === 'gif') {
        const gif = (await import('@gladoffice/image-editor/formats/gif-frames')).gifFrames(
          bytes,
          true,
        )
        if (!gif) throw new Error('no frame')
        if (gif.layers.length > 1) animation = `an animated GIF of ${gif.layers.length} frames`
        pixels = gif.layers[0]!.pixels
      } else if (format === 'gladimage') {
        const { gladimageFolderFormat, packGladImage, readGladImage, unpackGladImage } =
          await import('@gladoffice/image-editor/formats/gladimage')
        // a folder as its ZIP, so a save carries from it as from a file
        if (!bytes.length) bytes = packGladImage(await readFolderInput(path, gladimageFolderFormat))
        const picture = readGladImage(unpackGladImage(bytes))
        ;({ layers, paper, info, newer } = picture)
        pixels = blank(picture.width, picture.height)
      } else {
        const psd = (await import('@gladoffice/image-editor/formats/psd')).decodePsd(bytes)
        layers = psd.layers
        paper = psd.paper
        loses.push(...psd.loses)
        undrawn = psd.undrawn
        // PSD's adjustment layers as the editor's
        if (layers.some((l) => l.psd))
          layers = (await import('@gladoffice/image-editor/layers/psd')).fromPsd(layers)
        if (layers.length < psd.layers.length && !loses.includes('adjustments'))
          loses.push('adjustments')
        pixels = blank(psd.width, psd.height)
      }
    } catch (err) {
      const made = newerFormatError(err)
      if (made) throw made
      throw new CliError(
        EXIT.file,
        `${basename(path)}: not a readable ${NAMES[format]} picture (${(err as Error).message})`,
        undefined,
        {
          reason: 'invalid_file',
        },
      )
    }
  if (animation)
    ctx.warn({
      code: 'animation_not_opened',
      // an APNG's default image may be a cover outside its frames: that is the one opened
      message: `${basename(path)} is ${animation}: only one still picture of it was opened (its first frame, or an APNG's default image; the command line opens no animation)`,
      suggestion: 'open the animation in a GladOffice Image tab to edit its frames',
    })
  // larger than the editor's largest side: scaled down as the app opens it (src/doc.ts)
  const { width, height } = pixels
  if (fit && layers) {
    const fitted = fitLayersToEditor(width, height, layers)
    layers = fitted.layers
    pixels = blank(fitted.width, fitted.height)
  } else if (fit) pixels = fitToEditor(pixels)
  if (pixels.width !== width || pixels.height !== height)
    ctx.warn({
      code: 'scaled_down',
      message: `${basename(path)} is ${width} × ${height} px: opened scaled down to ${pixels.width} × ${pixels.height} px, as the app opens it (at most ${MAX_SIDE} px a side)`,
      suggestion: 'a file written from it has the smaller size',
    })
  // a PNG's Info and paper, from its text chunks (image-editor.md, Formats › Info)
  if (format === 'png') {
    const { readPngInfo, readPngPaper } = await import('@gladoffice/image-editor/formats/png-info')
    info = readPngInfo(bytes)
    paper = readPngPaper(bytes)
  }
  const doc = docFrom(
    {
      pixels,
      type: format,
      ...(layers ? { layers } : {}),
      ...(info ? { info } : {}),
      ...(paper ? { paper } : {}),
    },
    'Background',
  )
  // masks, blend modes, groups and adjustment layers composite (and merge) through the layer model, as in the app
  if (doc.advanced) (await import('@gladoffice/image-editor/layers/model')).install(doc)
  if (loses.includes('bits') && !layers && pixels.width === width && pixels.height === height) {
    const { deepPrint } = await import('@gladoffice/image-editor/formats/deep')
    const deep = deepPrint(bytes, pixels, true)
    if (deep) doc.deep = deep
  }
  return {
    doc,
    format,
    bytes,
    ...(pixels.width !== width ? { scaled: true as const } : {}),
    ...(animation ? { animation } : {}),
    ...(newer ? { newer } : {}),
    loses,
    undrawn,
  }
}

/** the app's save options as flags (src/formats/save-options.ts) */
interface SaveFlags {
  quality?: number
  lossless?: boolean
  colors?: number
  dither?: boolean
}

const refuse = (message: string) =>
  new CliError(EXIT.usage, message, undefined, { reason: 'invalid_argument' })

/**
 * the save option flags for `target`; a flag the format does not take is refused. A lossless
 * WebP `source` stays one unless --quality asks for a lossy one, as in the app
 */
export function saveFlags(args: ParsedArgs, target: Writable, source?: Uint8Array): SaveFlags {
  const number = (name: string, min: number, max: number) => {
    const raw = flagString(args, name)
    if (raw === undefined) return undefined
    const n = Number(raw)
    if (!Number.isInteger(n) || n < min || n > max)
      throw refuse(`--${name} must be a whole number from ${min} to ${max} (got ${raw})`)
    return n
  }
  const lossless = flagBool(args, 'lossless')
  const dither = flagBool(args, 'dither')
  const quality = number('quality', 1, 100)
  const colors = number('colors', 0, 256)
  const name = NAMES[target]
  if (lossless && target !== 'webp') throw refuse(`--lossless applies to WebP only, not ${name}`)
  if (quality !== undefined && target !== 'jpeg' && target !== 'webp' && target !== 'avif')
    throw refuse(`--quality applies to JPEG, WebP and AVIF only, not ${name}`)
  if (quality !== undefined && lossless)
    throw refuse('--quality applies to lossy WebP: leave it out with --lossless')
  if (colors !== undefined && target !== 'png' && target !== 'gif')
    throw refuse(`--colors applies to PNG and GIF only, not ${name}`)
  if (colors !== undefined && colors < 2 && !(target === 'png' && colors === 0))
    throw refuse(`--colors must be 2 to 256${target === 'png' ? ', or 0 for full colour' : ''}`)
  if (dither && target !== 'gif' && !(target === 'png' && colors))
    throw refuse('--dither applies to GIF and to PNG with --colors only')
  const kept = target === 'webp' && quality === undefined && !!source && losslessWebp(source)
  return {
    ...(quality !== undefined ? { quality } : {}),
    ...(lossless || kept ? { lossless: true } : {}),
    ...(colors !== undefined ? { colors } : {}),
    ...(dither ? { dither } : {}),
  }
}

/** what the output used, for the result's detail */
export function savedAs(
  target: Writable,
  flags: SaveFlags,
  quality: number,
): Record<string, unknown> {
  if (target === 'jpeg' || (target === 'webp' && !flags.lossless))
    return { format: NAMES[target], quality: flags.quality ?? quality }
  if (target === 'avif') return { format: 'AVIF', quality: flags.quality ?? AVIF_START }
  if (target === 'webp') return { format: 'WebP', lossless: true }
  if (target === 'png' && flags.colors)
    return { format: 'PNG', colors: flags.colors, dither: !!flags.dither }
  if (target === 'gif')
    return { format: 'GIF', colors: flags.colors ?? 256, dither: !!flags.dither }
  return { format: NAMES[target] }
}

/**
 * the picture's bytes in `target` (PSD keeps the layers; the others are flattened), with the
 * EXIF, XMP and colour profile of the file it was opened from (image-editor.md, What a file
 * holds beside the picture)
 */
export async function encodePicture(
  doc: PictureDoc,
  target: Writable,
  flags: SaveFlags,
  browser: PictureBrowser,
  /**
   * the file the picture was opened from (`loadPicture`'s bytes): a PNG's text chunks are
   * kept, byte for byte; required, so no caller writes a PNG without them
   */
  source: Uint8Array,
  /** `deepPicture`'s, when there is one */
  deep?: Uint8Array,
): Promise<Uint8Array> {
  const bytes = await encoded(doc, target, flags, browser, source, deep)
  if (!CARRIES.has(target)) return bytes
  const { carried } = await import('@gladoffice/image-editor/formats/carry')
  return carried(bytes, source, true, doc.moved)
}

async function encoded(
  doc: PictureDoc,
  target: Writable,
  flags: SaveFlags,
  browser: PictureBrowser,
  source: Uint8Array,
  deep?: Uint8Array,
): Promise<Uint8Array> {
  if (deep && target === 'tiff') return deep
  const flat = (await import('@gladoffice/cutout/colour')).withoutHiddenColour(doc.flatten())
  switch (target) {
    case 'png': {
      const png = flags.colors
        ? (await import('@gladoffice/image-editor/formats/png-indexed')).indexedPng(
            flat,
            flags.colors,
            flags.dither,
          )
        : (deep ?? pngBytes(flat))
      // the picture's Info as iTXt chunks, the source PNG's text kept (image-editor.md,
      // Formats › Info)
      const { withPngChunks, withPngInfo, withPngPaper, PngTextError } =
        await import('@gladoffice/image-editor/formats/png-info')
      // the samples are the source PNG's, so what says how they map to colour stays (its iCCP
      // goes with `carried`, which drops a grey profile: this PNG is RGB)
      const coloured = withPngChunks(png, source, new Set(['gAMA', 'cHRM', 'sRGB']))
      try {
        return withPngPaper(withPngInfo(coloured, doc.info, source, doc.moved), doc.paper)
      } catch (err) {
        // a damaged text chunk of the source is never carried into a new file
        if (!(err instanceof PngTextError)) throw err
        throw new CliError(EXIT.conversion, err.message, undefined, { reason: 'unsupported' })
      }
    }
    case 'jpeg':
      return browser.encode(flat, 'image/jpeg', flags.quality ?? (await qualityStart()))
    case 'webp':
      if (flags.lossless)
        return (await import('@gladoffice/image-editor/formats/webp-lossless')).webpLossless(flat)
      return browser.encode(flat, 'image/webp', flags.quality ?? (await qualityStart()))
    case 'gif':
      return (await import('@gladoffice/image-editor/formats/gif')).encodeGif(
        [{ name: '', visible: true, opacity: 1, pixels: flat }],
        flat.width,
        flat.height,
        { colors: flags.colors ?? 256, dither: !!flags.dither },
      )
    case 'tiff':
      return (await import('@gladoffice/image-editor/formats/tiff')).encodeTiff(flat)
    case 'tga':
      return (await import('@gladoffice/image-editor/formats/tga')).encodeTga(flat)
    case 'bmp':
      return (await import('@gladoffice/image-editor/formats/bmp')).encodeBmp(flat)
    case 'psd':
      return psdBytes(doc, flat)
    case 'avif':
      return avifFile(flat, flags.quality ?? AVIF_START)
    case 'gladimage': {
      const { gladImageEntries, packGladImage } =
        await import('@gladoffice/image-editor/formats/gladimage')
      const { width, height, paper, info } = doc
      return packGladImage(gladImageEntries({ width, height, layers: layerData(doc), paper, info }))
    }
  }
}

/** where the Save As card starts AVIF */
const AVIF_START = startOptions('image/avif').quality!

/**
 * AVIF by the native encoder when the platform package has one (native-compute.md, The
 * command line), else the app's own WebAssembly encoder (jSquash's libavif build)
 */
async function avifFile(p: Pixels, quality: number): Promise<Uint8Array> {
  const { encodeAvif } = await import('@gladoffice/image-editor/formats/avif-native')
  return encodeAvif(p, quality, async () => {
    const wasm = avifWasmPath()
    if (!wasm)
      throw new CliError(
        EXIT.conversion,
        'the AVIF encoder (avif_enc.wasm) is missing',
        undefined,
        {
          reason: 'conversion_failed',
          suggestion: 'reinstall the package, or write another format',
        },
      )
    const { avifBytes } = await import('@gladoffice/image-editor/formats/avif-encode')
    return avifBytes(p, quality, new Uint8Array(readFileSync(wasm)))
  })
}

/** where the Save As card starts JPEG and WebP (save-options.ts) */
export async function qualityStart(): Promise<number> {
  return (await import('@gladoffice/image-editor/formats/save-options')).startOptions('image/jpeg')
    .quality!
}

/**
 * A .gladimage's bytes written as its folder form (docs/spec/gladimage.md, Folder form): only
 * the entries that changed, and only the layer files the previous one named are removed.
 */
export async function writeGladImageFolder(
  output: string,
  zip: Uint8Array,
): Promise<Record<string, unknown>> {
  const { gladimageFolderFormat, packGladImage, unpackGladImage } =
    await import('@gladoffice/image-editor/formats/gladimage')
  return writePackage(output, unpackGladImage(zip), 'folder', packGladImage, gladimageFolderFormat)
}

export function pngBytes(p: Pixels): Uint8Array {
  const png = new PNG({ width: p.width, height: p.height })
  png.data = Buffer.from(p.data.buffer, p.data.byteOffset, p.data.length)
  return new Uint8Array(PNG.sync.write(png))
}

/** the doc's layers as a layered file holds them (PSD, .gladimage) */
function layerData(doc: PictureDoc): LayerData[] {
  return doc.layers.map((l, i) => ({
    id: l.id,
    name: l.name,
    visible: l.visible,
    opacity: l.opacity,
    pixels: l.pixels,
    ...(l.blend ? { blend: l.blend } : {}),
    ...(l.kind ? { kind: l.kind } : {}),
    ...(l.parent !== undefined ? { parent: l.parent } : {}),
    ...(l.folded ? { folded: l.folded } : {}),
    ...(l.locked ? { locked: true } : {}),
    ...(l.adjustment ? { adjustment: l.adjustment } : {}),
    ...(l.style ? { style: l.style } : {}),
    ...(l.shape ? { shape: l.shape } : {}),
    ...(l.text ? { text: l.text } : {}),
    ...(l.outside ? { outside: l.outside } : {}),
    ...(l.psdKept ? { psdKept: l.psdKept } : {}),
    ...(l.mask ? { mask: l.mask } : {}),
    ...(l.delay !== undefined ? { delay: l.delay } : {}),
    ...(l.anim ? { anim: l.anim } : {}),
    ...(l.key ? { key: l.key } : {}),
    ...(i === doc.active ? { active: true as const } : {}),
  }))
}

async function psdBytes(doc: PictureDoc, flat: Pixels): Promise<Uint8Array> {
  const [{ encodePsd }, { forPsd }] = await Promise.all([
    import('@gladoffice/image-editor/formats/psd'),
    import('@gladoffice/image-editor/layers/psd'),
  ])
  return encodePsd(forPsd(layerData(doc)), doc.width, doc.height, flat, doc.paper)
}

interface Preview {
  path: string
  width: number
  height: number
  /** preview px per picture px */
  scale: number
  text: string
}

/** the default place of a picture's preview: the system's temporary folder, named after the picture */
export function previewPath(source: string): string {
  const id = createHash('sha256').update(source).digest('hex').slice(0, 8)
  return join(tmpdir(), 'gladoffice-previews', `${basename(source, extname(source))}-${id}.png`)
}

/** the flattened picture over the light checkerboard (the app's `previewOf`), written as a PNG to `path` */
export async function writePreview(doc: PictureDoc, path: string): Promise<Preview> {
  const { previewOf } = await import('@gladoffice/image-editor/agent')
  const shown = previewOf(doc)
  mkdirSync(dirname(path), { recursive: true })
  writeOutput(path, pngBytes(shown.pixels))
  return {
    path,
    width: shown.pixels.width,
    height: shown.pixels.height,
    scale: shown.scale,
    text: shown.text,
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const IMAGE_FILE_WARNING_CODES = [
  'animation_not_opened',
  'colors_converted',
  'content_not_kept',
  'content_not_shown',
  'scaled_down',
] as const
