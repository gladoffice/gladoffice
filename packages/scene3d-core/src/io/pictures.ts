// SPDX-License-Identifier: Apache-2.0
/**
 * A model's pictures kept as the file has them (docs/spec/scene3d.md, Saving and opening,
 * Textures): read without decoding where nothing decodes pictures (Node: the CLI and the
 * unit tests), and written back byte for byte, with no canvas and no FileReader, wherever
 * the original bytes are known. Two plugins on three.js's own reader and writer:
 *
 * - `readPictures` (GLTFLoader): `data:` buffers are decoded here; in Node a picture is a
 *   texture whose `image` is only its size, read from the PNG, JPEG, WebP or KTX2 header,
 *   with the file's sampler settings; in a browser the decoded picture is kept with its
 *   bytes.
 * - `writePictures` (GLTFExporter): a picture whose bytes are known is written as those
 *   bytes; the GLB is put together here.
 */
import { Texture } from 'three'
import type { GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { inside } from './gltf'

interface Picture {
  /** the encoded picture, as in the file */
  bytes: Uint8Array
  mimeType: string
  /** the file's own entry of a picture outside it, which has no bytes here */
  outside?: ImageDef
}

/** the encoded picture behind a texture's `image`, by that image */
const pictures = new WeakMap<object, Picture>()

const u32be = (b: Uint8Array, at: number) =>
  ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0
const u24le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
const ascii = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n))

/** a picture's size from its header (PNG, JPEG, WebP, KTX2); 1 × 1 when unknown */
export function pictureSize(b: Uint8Array): { width: number; height: number } {
  const size = (width: number, height: number) => ({ width, height })
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG')
    return size(u32be(b, 16), u32be(b, 20))
  if (b[0] === 0xff && b[1] === 0xd8) {
    // the segments up to the first start of frame (SOF0-15, not DHT, JPG or DAC)
    for (let at = 2; at + 9 < b.length;) {
      if (b[at] !== 0xff) break
      const marker = b[at + 1]!
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return size((b[at + 7]! << 8) | b[at + 8]!, (b[at + 5]! << 8) | b[at + 6]!)
      at += 2 + ((b[at + 2]! << 8) | b[at + 3]!)
    }
  }
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const kind = ascii(b, 12, 4)
    if (kind === 'VP8 ')
      return size(((b[27]! << 8) | b[26]!) & 0x3fff, ((b[29]! << 8) | b[28]!) & 0x3fff)
    if (kind === 'VP8L') {
      const bits = (b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)) >>> 0
      return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
    }
    if (kind === 'VP8X') return size(u24le(b, 24) + 1, u24le(b, 27) + 1)
  }
  if (b.length >= 28 && b[0] === 0xab && ascii(b, 1, 6) === 'KTX 20') {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
    return size(view.getUint32(20, true), view.getUint32(24, true))
  }
  return size(1, 1)
}

/** the bytes of a base64 `data:` URI, or undefined for any other URI */
function dataBytes(uri: string): Picture | undefined {
  const m = /^data:([^;,]*)(?:;[^,]*)?;base64,/i.exec(uri)
  if (!m) return undefined
  const text = atob(uri.slice(m[0].length))
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return { bytes, mimeType: m[1] || 'application/octet-stream' }
}

interface ImageDef {
  uri?: string
  bufferView?: number
  mimeType?: string
}

/** the parts of three's GLTFParser this file replaces */
interface ParserParts {
  json: { buffers?: { uri?: string }[]; images?: ImageDef[] }
  /** three's own picture loader */
  textureLoader: { isKTX2Loader?: boolean }
  loadBuffer(index: number): Promise<ArrayBuffer>
  loadImageSource(index: number, loader: { isKTX2Loader?: boolean }): Promise<Texture>
}

/**
 * the encoded picture `index` of the file: from a buffer view or a `data:` URI; with
 * `keepOutside`, one outside the file too, as its address
 */
export async function filePicture(
  parser: GLTFParser,
  index: number,
  keepOutside: boolean,
): Promise<Picture | undefined> {
  const def = (parser.json as ParserParts['json']).images?.[index]
  if (def?.bufferView !== undefined) {
    const view = (await parser.getDependency('bufferView', def.bufferView)) as ArrayBuffer
    return { bytes: new Uint8Array(view), mimeType: def.mimeType ?? 'image/png' }
  }
  const data = def?.uri ? dataBytes(def.uri) : undefined
  if (data) return { bytes: data.bytes, mimeType: def?.mimeType ?? data.mimeType }
  if (!keepOutside || !def?.uri || inside(def.uri)) return undefined
  // the type decides which extension its texture needs (WebP, KTX2)
  const ext = /\.(webp|ktx2)$/i.exec(def.uri)?.[1]?.toLowerCase() ?? 'png'
  return { bytes: new Uint8Array(), mimeType: def.mimeType ?? `image/${ext}`, outside: def }
}

/** a texture of `picture` that is only its size: nothing decodes it */
export function pictureTexture(picture: Picture): Texture {
  const image = pictureSize(picture.bytes)
  pictures.set(image, picture)
  const texture = new Texture(image as unknown as HTMLImageElement)
  texture.userData.mimeType = picture.mimeType
  return texture
}

/**
 * GLTFLoader plugin: `data:` buffers read here; pictures kept as bytes (see the header),
 * those outside the file as their addresses with `keepOutside` (load.ts, LoadOptions)
 */
export const readPictures = (keepOutside: boolean) => (parser: GLTFParser) => {
  const p = parser as unknown as ParserParts
  const loadBuffer = p.loadBuffer.bind(p)
  const loadImageSource = p.loadImageSource.bind(p)
  p.loadBuffer = (index) => {
    const uri = p.json.buffers?.[index]?.uri
    const data = uri ? dataBytes(uri) : undefined
    return data ? Promise.resolve(data.bytes.buffer as ArrayBuffer) : loadBuffer(index)
  }
  // a browser decodes the picture (KTX2 transcoded) and keeps its bytes beside it
  if (typeof createImageBitmap === 'function') {
    p.loadImageSource = async (index, loader) => {
      const picture = await filePicture(parser, index, keepOutside)
      // the blank picture in its place is a PNG, whatever the file's own would be
      const texture = await loadImageSource(index, picture?.outside ? p.textureLoader : loader)
      if (picture && texture.image) pictures.set(texture.image as object, picture)
      return texture
    }
    return { name: 'gladoffice_pictures' }
  }
  // Node decodes nothing: an outside picture is left out (`missing` names it)
  const sources = new Map<number, Promise<Texture>>()
  p.loadImageSource = (index) => {
    const known = sources.get(index)
    if (known) return known.then((texture) => texture.clone())
    const source = filePicture(parser, index, keepOutside).then((picture) => {
      if (!picture) throw new Error(`picture ${index} is outside the file`)
      return pictureTexture(picture)
    })
    sources.set(index, source)
    return source
  }
  return { name: 'gladoffice_pictures' }
}

/** the parts of three's GLTFWriter this file replaces or uses */
interface WriterParts {
  options: { binary?: boolean; animations?: unknown[]; trs?: boolean; copyright?: string | null }
  json: {
    asset: { copyright?: string }
    images?: ImageDef[]
    bufferViews?: { buffer: number; byteOffset: number; byteLength: number }[]
    buffers?: { byteLength: number }[]
    extensionsUsed?: string[]
    extensionsRequired?: string[]
  }
  buffers: ArrayBuffer[]
  byteOffset: number
  pending: Promise<unknown>[]
  cache: { images: Map<unknown, Record<string, number>> }
  extensionsUsed: Record<string, boolean>
  extensionsRequired: Record<string, boolean>
  processBuffer(buffer: ArrayBuffer): number
  processInputAsync(input: unknown): Promise<void>
  processImage(image: unknown, format: number, flipY: boolean, mimeType?: string): number
  processBufferViewImage(blob: Blob): Promise<number>
  decompressTextureAsync(map: Texture, maxTextureSize?: number): Promise<Texture>
  writeAsync(input: unknown, onDone: (out: unknown) => void, options?: object): Promise<void>
}

const pad4 = (n: number) => 4 * Math.ceil(n / 4)

/** `bytes` as a new buffer view of the GLB's one buffer */
function addView(w: WriterParts, bytes: Uint8Array): number {
  const padded = new Uint8Array(pad4(bytes.length))
  padded.set(bytes)
  w.json.bufferViews ??= []
  const def = {
    buffer: w.processBuffer(padded.buffer),
    byteOffset: w.byteOffset,
    byteLength: bytes.length,
  }
  w.byteOffset += padded.length
  return w.json.bufferViews.push(def) - 1
}

/** the GLB of what the writer gathered, as three's writer lays it out, without FileReader */
function glb(w: WriterParts): ArrayBuffer {
  const json = w.json
  const used = Object.keys(w.extensionsUsed)
  const required = Object.keys(w.extensionsRequired)
  if (used.length) json.extensionsUsed = used
  if (required.length) json.extensionsRequired = required
  const binLength = w.buffers.reduce((n, b) => n + b.byteLength, 0)
  if (json.buffers?.length) json.buffers[0]!.byteLength = binLength
  if (w.options.copyright) json.asset.copyright = w.options.copyright
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = pad4(text.length)
  const binPadded = pad4(binLength)
  const out = new Uint8Array(28 + jsonLength + binPadded)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true) // 'glTF'
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, 0x4e4f534a, true) // 'JSON'
  out.set(text, 20)
  out.fill(0x20, 20 + text.length, 20 + jsonLength)
  view.setUint32(20 + jsonLength, binPadded, true)
  view.setUint32(24 + jsonLength, 0x004e4942, true) // 'BIN'
  let at = 28 + jsonLength
  for (const b of w.buffers) out.set(new Uint8Array(b), (at += b.byteLength) - b.byteLength)
  return out.buffer
}

/** GLTFExporter plugin: known pictures written as their bytes, the GLB put together here */
export function writePictures(writer: unknown) {
  const w = writer as WriterParts
  const processImage = w.processImage.bind(w)
  const writeAsync = w.writeAsync.bind(w)
  const decompress = w.decompressTextureAsync.bind(w)
  // a transcoded KTX2 texture cannot be read back (three asks for setTextureUtils); the
  // file's own bytes are written instead
  w.decompressTextureAsync = async (map, maxTextureSize) =>
    pictures.has(map.image as object) ? map : decompress(map, maxTextureSize)
  w.processImage = (image, format, flipY, mimeType) => {
    const picture = image && !flipY && w.options.binary ? pictures.get(image) : undefined
    if (!picture) return processImage(image, format, flipY, mimeType)
    const cached = w.cache.images.get(image) ?? {}
    w.cache.images.set(image, cached)
    if (cached.bytes === undefined) {
      w.json.images ??= []
      const def = picture.outside ?? {
        mimeType: picture.mimeType,
        bufferView: addView(w, picture.bytes),
      }
      cached.bytes = w.json.images.push(def) - 1
    }
    return cached.bytes
  }
  w.processBufferViewImage = async (blob) => addView(w, new Uint8Array(await blob.arrayBuffer()))
  w.writeAsync = async (input, onDone, options: WriterParts['options'] = {}) => {
    if (!options.binary) return writeAsync(input, onDone, options)
    // three's defaults, as its writeAsync sets them
    w.options = {
      trs: false,
      onlyVisible: true,
      maxTextureSize: Infinity,
      animations: [],
      includeCustomExtensions: false,
      copyright: null,
      ...options,
    } as WriterParts['options']
    if (w.options.animations?.length) w.options.trs = true
    await w.processInputAsync(input)
    await Promise.all(w.pending)
    onDone(glb(w))
  }
  return {
    // a KTX2 picture is only valid glTF through KHR_texture_basisu
    writeTexture(map: Texture, def: { source?: number; extensions?: Record<string, unknown> }) {
      if (pictures.get(map.image as object)?.mimeType !== 'image/ktx2') return
      def.extensions = { ...def.extensions, KHR_texture_basisu: { source: def.source } }
      delete def.source
      w.extensionsUsed.KHR_texture_basisu = true
      w.extensionsRequired.KHR_texture_basisu = true
    },
  }
}
