// SPDX-License-Identifier: Apache-2.0
// `.gladimage`, the git-friendly layered format (docs/spec/gladimage.md): one PNG per layer
// and mask, named by its hash, and image.json with the stack, top first, groups nested.
// Plain JavaScript, so the CLI reads and writes it in Node.
import { concat, encodePng, PNG_SIGNATURE } from '@gladoffice/platform/png'
import { inflateWithin } from '@gladoffice/platform/unzip-capped'
import {
  dec,
  enc,
  isObj,
  MEDIA_ENTRY,
  packForm,
  readInfoBlock,
  readVersion,
  readZip,
  sha256,
  stableJson,
  type Entries,
} from '@gladoffice/gladformat'
import { ID } from '@gladoffice/gladformat/ids'
import { checkedFormat } from '@gladoffice/platform/package-entries'
import { GLADIMAGE_MIMETYPE } from '@gladoffice/platform/zip-head'
import type { ImageInfo } from '../agent/info'
import { isPaperId, type PaperId } from '../brush/ids'
import type { LayerData } from '../codec'
import { layerKeys } from '../layer-keys'
import { OUTSIDE_REACH, splitWhole, type Fill, type Outside } from '../outside'
import { blank, BLEND_MODES, type Pixels } from '../pixels'
import { textBoxOf } from '../text/extra'
import { onPathOf } from '../text/on-path'

const MANIFEST = 'image.json'
const VERSION = { format: 'gladimage', schema: 1, minor: 0 }

/** the largest picture any engine edits (src/doc.ts, editorLimits): one larger than this device's opens scaled down */
export const LARGEST = { side: 8192, area: 50_000_000 }
/** the bytes of pixels a file's layers may hold in all once open */
const MAX_PIXEL_BYTES = 4 * 1024 ** 3

/** what a `.gladimage` holds: the picture's size, its layers bottom first, its paper and Info */
export interface GladImage {
  width: number
  height: number
  layers: LayerData[]
  paper?: PaperId | undefined
  info?: ImageInfo | undefined
}

class GladImageError extends Error {
  constructor(
    readonly detail: string,
    readonly path?: string,
  ) {
    super(path ? `${path}: ${detail}` : detail)
    this.name = 'GladImageError'
  }
}

/** a layer of image.json: the model's fields, pixels as media paths, children nested */
interface Entry extends Record<string, unknown> {
  layers?: Entry[]
}

const flag = (v: unknown) => typeof v === 'boolean'
/** the optional fields, in the order image.json writes them (gladimage.md, Entries), and what each may hold */
const OPTIONAL = {
  kind: (v: unknown) => v === 'group' || v === 'adjustment',
  blend: (v: unknown) => v === 'passThrough' || (BLEND_MODES as readonly unknown[]).includes(v),
  adjustment: (v: unknown) => isObj(v) && typeof v.id === 'string' && isObj(v.values),
  text: (v: unknown) =>
    isObj(v) &&
    isObj(v.spec) &&
    isObj(v.spec.box) &&
    Array.isArray(v.box) &&
    (v.spec.path === undefined || !!onPathOf(v.spec.path)),
  shape: (v: unknown) => isObj(v) && isObj(v.geometry),
  style: isObj,
  locked: flag,
  folded: flag,
  delay: Number.isFinite,
  anim: (v: unknown) => isObj(v) && Number.isFinite(v.loop),
  active: flag,
} satisfies Partial<Record<keyof LayerData, (v: unknown) => boolean>>
const OPTIONAL_KEYS = Object.keys(OPTIONAL) as (keyof typeof OPTIONAL)[]
const LAYER_KEYS = new Set([
  ...'id name visible opacity pixels outside mask layers'.split(' '),
  ...OPTIONAL_KEYS,
])
const ENVELOPE_KEYS = new Set('format schema minor info width height paper layers'.split(' '))

/** The entries of a `.gladimage` of the picture. */
export function gladImageEntries({ width, height, layers, paper, info }: GladImage): Entries {
  const files: Entries = new Map([['mimetype', enc(GLADIMAGE_MIMETYPE)]])
  const media = (pixels: Pixels) => {
    const png = encodePng(pixels.width, pixels.height, pixels.data)
    // the .glad rule: the first 16 hex digits of the SHA-256 (GLAD_MEDIA)
    const path = `media/${sha256(png).slice(0, 16)}.png`
    files.set(path, png)
    return path
  }
  const past = (outside: Outside | undefined) =>
    outside && { x: outside.x, y: outside.y, pixels: media(outside.pixels) }
  const keys = new Map(layerKeys(layers).map((key, i) => [layers[i]!, key]))
  const entryOf = (layer: LayerData): Entry => {
    const out: Entry = {
      id: keys.get(layer),
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
    }
    if (!layer.kind) {
      out.pixels = media(layer.pixels)
      out.outside = past(layer.outside)
    }
    if (layer.mask)
      out.mask = {
        pixels: media(layer.mask.pixels),
        outside: past(layer.mask.outside),
        visible: layer.mask.visible,
      }
    for (const key of OPTIONAL_KEYS)
      if (layer[key] !== undefined && layer[key] !== false) out[key] = layer[key]
    return out
  }
  // the model's flat stack, bottom first with a group above its layers, as a tree, top first
  const groups = new Set(layers.filter((l) => l.kind === 'group').map((l) => l.id))
  const parentOf = (l: LayerData) => (groups.has(l.parent) ? l.parent : undefined)
  const childrenOf = (parent: number | undefined): Entry[] =>
    layers
      .filter((l) => parentOf(l) === parent)
      .reverse()
      .map((l) => {
        const entry = entryOf(l)
        if (l.kind === 'group') entry.layers = l.id === undefined ? [] : childrenOf(l.id)
        return entry
      })
  const manifest = {
    format: VERSION.format,
    schema: VERSION.schema,
    info,
    width,
    height,
    paper: paper === 'smooth' ? undefined : paper,
    layers: childrenOf(undefined),
  }
  files.set(MANIFEST, enc(stableJson(manifest) + '\n'))
  return files
}

export const packGladImage = (files: Entries): Uint8Array =>
  packForm(files, GLADIMAGE_MIMETYPE, (message) => new GladImageError(message))

export const unpackGladImage = (zip: Uint8Array): Entries =>
  readZip(zip, (message) => new GladImageError(message))

const bad = (detail: string): never => {
  throw new GladImageError(detail, MANIFEST)
}

/** image.json's envelope, and whether a newer minor version wrote it; one of a newer major is refused */
function envelopeOf(files: Entries): { manifest: Record<string, unknown>; newer: boolean } {
  const mt = files.get('mimetype')
  if (!mt || dec(mt).trim() !== GLADIMAGE_MIMETYPE)
    throw new GladImageError(`the mimetype is not ${GLADIMAGE_MIMETYPE}`, 'mimetype')
  const raw = files.get(MANIFEST)
  if (!raw) return bad('the layer stack is missing')
  let manifest: unknown
  try {
    manifest = JSON.parse(dec(raw))
  } catch (error) {
    return bad((error as Error).message)
  }
  if (!isObj(manifest) || manifest.format !== VERSION.format)
    return bad('not a .gladimage layer stack')
  return { manifest, newer: readVersion(manifest, VERSION, (_, message) => bad(message)) }
}

/**
 * The picture of a `.gladimage`'s entries; `newer` when a newer minor version wrote it, so what
 * this one does not know is left out of it. Without `decode` only the stack is checked: each
 * layer file must be there, none is read.
 */
export function readGladImage(files: Entries, decode = true): GladImage & { newer?: true } {
  const { manifest, newer } = envelopeOf(files)
  const [w, h] = [manifest.width as number, manifest.height as number]
  const side = (n: number) => Number.isInteger(n) && n >= 1 && n <= LARGEST.side
  if (!side(w) || !side(h) || w * h > LARGEST.area)
    bad(`the size must be 1 to ${LARGEST.side} px a side, ${LARGEST.area} px in all`)
  // what this version does not know a save would drop: only a newer minor may hold it, as its
  // file is never saved back over (docs/format/README.md, Versions and extensions)
  const known = (keys: ReadonlySet<string>, v: object) => {
    const other = newer ? undefined : Object.keys(v).find((key) => !keys.has(key))
    if (other !== undefined) bad(`unknown field "${other}"`)
  }
  known(ENVELOPE_KEYS, manifest)
  let held = 0
  const pixelsAt = (path: unknown, fits: (width: number, height: number) => boolean): Pixels => {
    if (typeof path !== 'string' || !MEDIA_ENTRY.test(path))
      return bad(`a layer names no layer file (${String(path)})`)
    const png = files.get(path)
    if (!png) throw new GladImageError('the layer file is missing', path)
    if (!decode) return blank(0, 0)
    const { width, height, channels, data } = pngHead(png, path)
    if (!fits(width, height))
      throw new GladImageError(
        `the layer is ${width} × ${height} px, the picture ${w} × ${h}`,
        path,
      )
    held += width * height * 4
    if (held > MAX_PIXEL_BYTES) bad('the layers are too large to open together')
    return decodeRows(data, width, height, channels, path)
  }
  const canvas = (width: number, height: number) => width === w && height === h
  const reach = 2 * OUTSIDE_REACH
  const near = (width: number, height: number) => width <= w + reach && height <= h + reach
  /** what lies past the canvas, cut to the editor's reach (image-editor.md, Pixels outside the canvas) */
  const outsideOf = (v: unknown, fill: Fill): { outside?: Outside } => {
    if (v === undefined) return {}
    if (!isObj(v) || !Number.isInteger(v.x) || !Number.isInteger(v.y))
      return bad('a layer has an outside without a place')
    const pixels = pixelsAt(v.pixels, near)
    if (!decode) return {}
    const { outside } = splitWhole({ x: v.x as number, y: v.y as number, pixels }, w, h, fill)
    return outside ? { outside } : {}
  }
  const layers: LayerData[] = []
  let nextId = 1
  // children are listed top first: add them bottom first, then the group above them
  const add = (entries: unknown, parent: number | undefined) => {
    if (!Array.isArray(entries)) return bad('layers is not a list')
    for (const entry of [...(entries as unknown[])].reverse()) {
      if (!isObj(entry)) return bad('a layer is not an object')
      known(LAYER_KEYS, entry)
      const extras: Partial<Record<keyof LayerData, unknown>> = {}
      for (const key of OPTIONAL_KEYS) {
        if (entry[key] === undefined) continue
        if (OPTIONAL[key](entry[key])) extras[key] = entry[key]
        else if (!newer) bad(`a layer's ${key} is not valid`)
      }
      const layer: LayerData = {
        ...(typeof entry.id === 'string' && ID.test(entry.id) ? { key: entry.id } : {}),
        name: typeof entry.name === 'string' ? entry.name : '',
        visible: entry.visible !== false,
        opacity: typeof entry.opacity === 'number' ? Math.min(1, Math.max(0, entry.opacity)) : 1,
        pixels: extras.kind ? blank(0, 0) : pixelsAt(entry.pixels, canvas),
        ...(extras.kind ? {} : outsideOf(entry.outside, 0)),
        ...(extras as Partial<LayerData>),
      }
      // the live box's CSS goes into a style attribute: ours, never the file's
      if (layer.text) {
        const { spec } = layer.text
        const extra = isObj(spec.box.extra) ? spec.box.extra : {}
        layer.text = { ...layer.text, spec: { ...spec, box: textBoxOf(extra) } }
      }
      if (isObj(entry.mask))
        layer.mask = {
          pixels: pixelsAt(entry.mask.pixels, canvas),
          visible: entry.mask.visible !== false,
          ...outsideOf(entry.mask.outside, 255),
        }
      if (parent !== undefined) layer.parent = parent
      if (layer.kind === 'group') {
        const id = nextId++
        add(entry.layers ?? [], id)
        layer.id = id
      }
      layers.push(layer)
    }
  }
  add(manifest.layers, undefined)
  const info = readInfoBlock(manifest.info, newer, bad)
  return {
    width: w,
    height: h,
    layers,
    ...(isPaperId(manifest.paper) ? { paper: manifest.paper } : {}),
    ...(info ? { info } : {}),
    ...(newer ? { newer } : {}),
  }
}

/** the media image.json names (layer and mask pixels, at any depth) */
function mediaNamed(files: Entries): string[] {
  const raw = files.get(MANIFEST)
  const manifest: unknown = raw ? JSON.parse(dec(raw)) : {}
  const out: string[] = []
  const add = (v: unknown) => {
    if (!isObj(v)) return
    if (typeof v.pixels === 'string') out.push(v.pixels)
    add(v.outside)
    add(v.mask)
  }
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const layer of list) {
      if (!isObj(layer)) continue
      add(layer)
      walk(layer.layers)
    }
  }
  if (isObj(manifest)) walk(manifest.layers)
  return out
}

/**
 * What a folder save asks the `.gladimage` format (the shell's table, `setPackageFormats`):
 * the entries its reader reads, and the first error in the layer stack, from image.json only
 * (a layer's PNG is never read for it).
 */
export const gladimageFolderFormat = checkedFormat({
  mimetype: GLADIMAGE_MIMETYPE,
  manifest: MANIFEST,
  // nothing of a newer version's folder is ours to write over or remove
  listedEntries: (entries) => {
    try {
      return envelopeOf(entries).newer ? null : new Set(entries.keys())
    } catch {
      return null
    }
  },
  check: (entries) => {
    try {
      readGladImage(entries, false)
      return []
    } catch (error) {
      const { path, detail, message } = error as GladImageError
      return [{ severity: 'error', ...(path ? { path } : {}), message: detail ?? message }]
    }
  },
  isText: (path) => !path.startsWith('media/'),
  later: { test: /^media\//, named: mediaNamed },
})

/** the size, channels and pixel data of an 8-bit RGB or RGBA PNG, not interlaced (ours, or one another program saved) */
function pngHead(png: Uint8Array, path: string) {
  const fail = (detail: string) => new GladImageError(detail, path)
  if (!PNG_SIGNATURE.every((b, i) => png[i] === b)) throw fail('not a PNG')
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let width = 0
  let height = 0
  let channels = 0
  const idat: Uint8Array[] = []
  for (let at = 8; at + 8 <= png.length;) {
    const length = view.getUint32(at)
    const type = dec(png.subarray(at + 4, at + 8))
    const data = png.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR' && data.length >= 13) {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      const [depth, color, , , interlace] = data.subarray(8, 13)
      if (depth !== 8 || (color !== 6 && color !== 2) || interlace)
        throw fail('only 8-bit RGB or RGBA PNGs without interlacing are read')
      channels = color === 6 ? 4 : 3
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    at += 12 + length
  }
  if (!width || !height || !idat.length) throw fail('the PNG has no picture')
  return { width, height, channels, data: concat(idat) }
}

/** a PNG's zlib-compressed rows as RGBA pixels */
function decodeRows(
  data: Uint8Array,
  width: number,
  height: number,
  channels: number,
  path: string,
): Pixels {
  const fail = (detail: string) => new GladImageError(detail, path)
  let raw: Uint8Array
  try {
    // without zlib's two bytes in front and its checksum behind
    raw = inflateWithin(data.subarray(2, -4), (width * channels + 1) * height, path)
  } catch {
    throw fail('the PNG data is damaged')
  }
  const stride = width * channels
  const out = new Uint8ClampedArray(width * height * 4)
  let prev = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels]! : 0
      const b = prev[x]!
      const c = x >= channels ? prev[x - channels]! : 0
      const add =
        filter === 0
          ? 0
          : filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? (a + b) >> 1
                : filter === 4
                  ? paeth(a, b, c)
                  : -1
      if (add < 0) throw fail('the PNG data is damaged')
      row[x] = (row[x]! + add) & 0xff
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      out[o] = row[x * channels]!
      out[o + 1] = row[x * channels + 1]!
      out[o + 2] = row[x * channels + 2]!
      out[o + 3] = channels === 4 ? row[x * channels + 3]! : 255
    }
    prev = row
  }
  return { width, height, data: out }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}
