// SPDX-License-Identifier: Apache-2.0
/**
 * Batch images (docs/spec/conversions.md, 4): several picture files converted, resized
 * and compressed, several at once, then packed into one ZIP. The codecs are passed in (the
 * editor's own, from `../convert`, in the app), so this runs without a canvas in tests.
 */
import { isAnimation } from '../animation/frames'
import type { Decoded } from '../codec'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { batchLimit, mapLimited } from '@gladoffice/platform/map-limited'
import {
  decode,
  encodeAs,
  PICTURE_FORMATS,
  QUALITY_START,
  resizePixels,
  type PictureFormat,
  type Pixels,
} from '../convert'
import type { Key } from '../i18n'

/**
 * what the file picker accepts: what the Image editor opens (its `ACCEPT` in
 * shell.svelte.ts, which this module must not load; a test keeps the two equal)
 */
export const BATCH_ACCEPT =
  'image/*,.heic,.heif,.tif,.tiff,.psd,.gladimage,.tga,.jxl,.pdf,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,.raf'

/** the target formats the dialog offers; "keep" writes each file in its own format */
export const BATCH_TARGETS = ['keep', 'png', 'jpeg', 'webp', 'avif', 'tiff', 'bmp', 'ico'] as const
export type BatchTarget = (typeof BATCH_TARGETS)[number]

export type Resize =
  | { mode: 'none' }
  | { mode: 'percent'; percent: number }
  /** fit within width × height: never enlarges, keeps proportions */
  | { mode: 'fit'; width: number; height: number }

/** each format's file extensions, the one written first */
const EXTENSIONS: Record<PictureFormat, readonly string[]> = {
  png: ['png'],
  jpeg: ['jpg', 'jpeg'],
  webp: ['webp'],
  avif: ['avif'],
  tiff: ['tif', 'tiff'],
  gif: ['gif'],
  psd: ['psd'],
  tga: ['tga'],
  bmp: ['bmp'],
  ico: ['ico'],
}

/** whether `format` has a quality (JPEG, WebP, AVIF) */
export const hasQuality = (format: PictureFormat | BatchTarget): boolean =>
  format !== 'keep' && QUALITY_START[PICTURE_FORMATS[format]] !== undefined

/** the size a `width` × `height` picture is written at */
export function plannedSize(
  width: number,
  height: number,
  resize: Resize,
): { width: number; height: number } {
  const k =
    resize.mode === 'percent'
      ? resize.percent / 100
      : resize.mode === 'fit'
        ? Math.min(1, resize.width / width, resize.height / height)
        : 1
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

const extension = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
const base = (name: string) => name.replace(/\.[^./\\]+$/, '') || 'picture'

/** the file's own format, by its decoded type or else its extension; null when none is written */
function ownFormat(name: string, type: string): PictureFormat | null {
  const formats = Object.keys(PICTURE_FORMATS) as PictureFormat[]
  return (
    formats.find((f) => PICTURE_FORMATS[f] === type) ??
    formats.find((f) => EXTENSIONS[f].includes(extension(name))) ??
    null
  )
}

/** `stem.ext`, or `stem-2.ext`, `stem-3.ext`… when `taken` has it (any case); then taken */
export function uniqueName(stem: string, ext: string, taken: Set<string>): string {
  let candidate = `${stem}.${ext}`
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem}-${n}.${ext}`
  taken.add(candidate.toLowerCase())
  return candidate
}

/** `name` written as `format`: its own extension when that is one of the format's, else the format's; unique in `taken` */
function outputName(name: string, format: PictureFormat, taken: Set<string>): string {
  const ext = EXTENSIONS[format].includes(extension(name))
    ? name.slice(name.lastIndexOf('.') + 1)
    : EXTENSIONS[format][0]!
  return uniqueName(base(name), ext, taken)
}

/** the messages of formats the browser cannot open, as the editor says them */
const REASONS: Record<string, Key> = {
  HeicUnsupported: 'heicUnsupported',
  JxlUnsupported: 'jxlUnsupported',
  RawNoPreview: 'rawNoPreview',
}

/** why a picture was skipped: the editor's own message, else "cannot be read as an image" */
export const pictureReasonKey = (error: unknown): Key =>
  REASONS[(error as Error | undefined)?.name ?? ''] ?? 'batchUnreadable'

/** whether an opened picture is an animation; an animated AVIF opens as its first picture */
export const isAnimated = ({ layers = [], loses = [] }: Decoded): boolean =>
  isAnimation(layers) || loses.includes('frames')

/** `pictureReasonKey` worded in `lang`, the editor's dictionaries loaded on use */
export async function pictureReasons(lang: string): Promise<(error: unknown) => string> {
  const { stringsFor, text, uiLang } = await import('../i18n')
  const strings = await stringsFor(lang)
  return (error) => text(strings, uiLang(lang), pictureReasonKey(error))
}

/** the codecs a batch runs through */
export interface BatchCodec {
  /** `animated`: `pixels` are one picture of an animation */
  decode(file: File): Promise<{ pixels: Pixels; type: string; animated?: boolean }>
  resize(p: Pixels, width: number, height: number): Pixels
  encode(p: Pixels, format: PictureFormat, quality?: number): Promise<Blob>
}

interface BatchOptions {
  target: BatchTarget
  /** 1–100, for JPEG, WebP and AVIF */
  quality?: number | undefined
  resize: Resize
  /** whether this browser writes a format ("keep" falls back to PNG); all by default */
  writes?: ((format: PictureFormat) => boolean) | undefined
  /** Cancel: no file starts after it; the running ones finish */
  signal?: AbortSignal | undefined
  /** the files started (from 1) of how many */
  progress?: ((current: number, total: number) => void) | undefined
  /** how many files at once; `batchLimit()` by default */
  concurrency?: number | undefined
  /** why a file was skipped, for the list; the error's message by default */
  reason?: ((error: unknown) => string) | undefined
}

export interface BatchFile {
  name: string
  bytes: Uint8Array
  mimeType: string
  /** one picture of an animation, the others left out */
  animated?: boolean
}

interface BatchResult {
  files: BatchFile[]
  skipped: { name: string; reason: string }[]
  canceled: boolean
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * converts `files`, up to `concurrency` at once (docs/spec/native-compute.md, Multi-core
 * batch); a file that cannot be read or written is skipped with its reason
 */
export async function convertPictures(
  files: readonly File[],
  options: BatchOptions,
  codec: BatchCodec,
): Promise<BatchResult> {
  const writes = options.writes ?? (() => true)
  let started = 0
  const outcomes = await mapLimited(
    files,
    options.concurrency ?? batchLimit(),
    async (
      file,
    ): Promise<
      { format: PictureFormat; bytes: Uint8Array; animated: boolean } | { reason: string }
    > => {
      // the file's progress paints before it is decoded (docs/spec/conversions.md, 4)
      if (options.progress) {
        options.progress(++started, files.length)
        await nextPaint()
      }
      try {
        const { pixels, type, animated = false } = await codec.decode(file)
        const own = ownFormat(file.name, type)
        const format = options.target !== 'keep' ? options.target : own && writes(own) ? own : 'png'
        const size = plannedSize(pixels.width, pixels.height, options.resize)
        const sized =
          size.width === pixels.width && size.height === pixels.height
            ? pixels
            : codec.resize(pixels, size.width, size.height)
        const blob = await codec.encode(
          sized,
          format,
          hasQuality(format) ? options.quality : undefined,
        )
        return { format, bytes: new Uint8Array(await blob.arrayBuffer()), animated }
      } catch (error) {
        return { reason: (options.reason ?? message)(error) }
      }
    },
    // within the batch's bytes in flight: a large file (a layered PSD) runs alone
    { signal: options.signal, weigh: (file) => file.size },
  )
  const result: BatchResult = { files: [], skipped: [], canceled: !!options.signal?.aborted }
  // names in the files' order, so a parallel run names them as a serial one would
  const taken = new Set<string>()
  files.forEach((file, i) => {
    const outcome = outcomes[i]
    if (!outcome) return
    if ('reason' in outcome) result.skipped.push({ name: file.name, reason: outcome.reason })
    else
      result.files.push({
        name: outputName(file.name, outcome.format, taken),
        bytes: outcome.bytes,
        mimeType: PICTURE_FORMATS[outcome.format],
        ...(outcome.animated && { animated: true }),
      })
  })
  return result
}

/**
 * what is exported: one ZIP (`images.zip` by default), one file as itself, or nothing.
 * An entry `stored(file)` says is compressed already is stored, the others deflated;
 * all are stored by default (pictures are compressed already).
 */
export async function batchOutput(
  files: readonly BatchFile[],
  zip: { name?: string; stored?: (file: BatchFile) => boolean } = {},
): Promise<BatchFile | null> {
  if (files.length === 0) return null
  if (files.length === 1) return files[0]!
  const { zipSync } = await import('fflate')
  const stored = zip.stored ?? (() => true)
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {}
  for (const f of files) entries[f.name] = [f.bytes, { level: stored(f) ? 0 : 6 }]
  return {
    name: zip.name ?? 'images.zip',
    bytes: zipSync(entries),
    mimeType: 'application/zip',
  }
}

/** the image editor's own codecs: decode, Image size's resize and the format writers */
export const pictureCodec: BatchCodec = {
  decode: async (file) => {
    const opened = await decode(file)
    return { ...opened, animated: isAnimated(opened) }
  },
  resize: resizePixels,
  encode: encodeAs,
}
