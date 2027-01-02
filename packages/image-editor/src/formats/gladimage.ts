// SPDX-License-Identifier: Apache-2.0
// `.gladimage`, the git-friendly layered format (docs/spec/gladimage.md): one PNG per layer
// and mask, named by its hash, and image.json with the stack, top first, groups nested.
// Plain JavaScript, so the CLI reads and writes it in Node.
import { concat, PNG_SIGNATURE } from '@gladoffice/platform/png'
import { inflateWithin } from '@gladoffice/platform/unzip-capped'
import {
  dec,
  enc,
  isObj,
  MEDIA_ENTRY,
  mediaName,
  packForm,
  readInfoBlock,
  readVersion,
  readZip,
  sha256,
  stableJson,
  type Entries,
} from '@gladoffice/gladformat'
import { ID } from '@gladoffice/gladformat/ids'
import { AUTHOR_KEYS, METADATA_FIELDS } from '@gladoffice/gladformat/metadata'
import { checkedFormat } from '@gladoffice/platform/package-entries'
import { GLADIMAGE_MIMETYPE, isGladimagePackage } from '@gladoffice/platform/zip-head'
import type { ImageInfo } from '../agent/info'
import { isPaperId, type PaperId } from '../brush/ids'
import type { LayerData } from '../codec'
import { layerKeys } from '../layer-keys'
import { LARGEST, LARGEST_LAYER, splitWhole, type Fill, type Outside } from '../whole'
import { blank, BLEND_MODES, type Pixels } from '../pixels'
import { layerPng } from './layer-png'
import { textBoxOf } from '../text/extra'
import { onPathOf } from '../text/on-path'

const MANIFEST = 'image.json'
const VERSION = { format: 'gladimage', schema: 1, minor: 0 }
/** `color` of a picture without a profile; with one it is the profile's media path */
const SRGB = 'srgb'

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
const INFO_KEYS: ReadonlySet<string> = new Set(METADATA_FIELDS)
const ENVELOPE_KEYS = new Set('format schema minor info width height color paper layers'.split(' '))

/** `held` bytes of pixels and a `width` × `height` picture's more, within what opens together */
function withinHeld(held: number, width: number, height: number): number {
  const all = held + width * height * 4
  if (all > MAX_PIXEL_BYTES) bad('the layers are too large to open together')
  return all
}

/** a layer's pixels already written (in-parts.ts): their size and their PNG, and no `data` */
export type LayerPng = Pixels & { png: Uint8Array }

/** The entries of a `.gladimage` of the picture, whose pixels may be PNGs already. */
export function gladImageEntries({ width, height, layers, paper, info }: GladImage): Entries {
  // counted before anything is encoded, as the reader counts it
  let held = 0
  for (const { kind, pixels, outside, mask } of layers)
    for (const p of [
      kind ? undefined : pixels,
      kind ? undefined : outside?.pixels,
      mask?.pixels,
      mask?.outside?.pixels,
    ])
      if (p) held = withinHeld(held, p.width, p.height)
  const files: Entries = new Map([['mimetype', enc(GLADIMAGE_MIMETYPE)]])
  const media = (pixels: Pixels) => {
    const png = (pixels as Partial<LayerPng>).png ?? layerPng(pixels)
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
    color: SRGB,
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

/** the ICC profile image.json's `color` names; none for sRGB */
function profileIn(
  manifest: Record<string, unknown>,
  files: Entries,
  newer: boolean,
): Uint8Array | undefined {
  const { color } = manifest
  if (color === undefined || color === SRGB) return undefined
  if (typeof color !== 'string' || !MEDIA_ENTRY.test(color))
    return newer ? undefined : bad('color is not valid')
  const icc = files.get(color)
  if (!icc) throw new GladImageError('the colour profile is missing', color)
  return icc
}

/** the ICC profile of a `.gladimage` (formats/carry.ts) */
export function gladImageProfile(zip: Uint8Array): Uint8Array | undefined {
  const files = unpackGladImage(zip)
  const { manifest, newer } = envelopeOf(files)
  return profileIn(manifest, files, newer)
}

/** the media files `v`, a part of image.json, names at any depth */
const mediaIn = (v: unknown): string[] =>
  [...JSON.stringify(v).matchAll(/"(media\/[^"\\]*)"/g)]
    .map(([, path]) => path!)
    .filter((path) => MEDIA_ENTRY.test(path))

/** image.json's layers at any depth */
const layersIn = (list: unknown): Entry[] =>
  Array.isArray(list)
    ? list.filter(isObj).flatMap((layer) => [layer as Entry, ...layersIn(layer.layers)])
    : []

/**
 * `zip`, a `.gladimage` just written, with what the model does not hold of `source`, the file
 * the picture was opened from: the profile its samples are in (`icc`), and a `.gladimage`'s
 * fields this version does not know, on the picture, its Info and each layer still there, with
 * the media files they name. Of a newer version's file only what this one knows is kept.
 */
export function withKept(zip: Uint8Array, source: Uint8Array, icc?: Uint8Array): Uint8Array {
  const files = unpackGladImage(zip)
  const { manifest } = envelopeOf(files)
  const before = files.size + stableJson(manifest)
  if (icc) files.set((manifest.color = mediaName(icc, 'icc')) as string, icc)
  if (isGladimagePackage(source)) {
    const from = unpackGladImage(source)
    const opened = envelopeOf(from)
    const keep = (to: unknown, was: unknown, known: ReadonlySet<string>) => {
      if (opened.newer || !isObj(to) || !isObj(was)) return
      for (const [key, value] of Object.entries(was)) {
        if (known.has(key)) continue
        to[key] = value
        for (const path of mediaIn(value)) if (from.has(path)) files.set(path, from.get(path)!)
      }
    }
    keep(manifest, opened.manifest, ENVELOPE_KEYS)
    // an Info of unknown fields only is none in the model
    const info = isObj(manifest.info) ? manifest.info : {}
    keep(info, opened.manifest.info, INFO_KEYS)
    const authorsOf = (v: unknown) =>
      isObj(v) && Array.isArray(v.authors) ? v.authors.filter(isObj) : []
    // the reader leaves the role `author` out (gladformat, readMetadata)
    const roleIn = (author: Record<string, unknown>) => author.role ?? 'author'
    // by name and role, as one person may be there twice; by name alone where only the role changed
    const [then, left] = [authorsOf(opened.manifest.info), new Set(authorsOf(info))]
    for (const was of then) {
      const named = [...left].filter((author) => author.name === was.name)
      const alone = named.length === 1 && then.filter((a) => a.name === was.name).length === 1
      const to =
        named.find((author) => roleIn(author) === roleIn(was)) ?? (alone ? named[0] : undefined)
      if (to) left.delete(to)
      keep(to, was, AUTHOR_KEYS)
    }
    if (Object.keys(info).length) manifest.info = info
    const was = new Map(layersIn(opened.manifest.layers).map((layer) => [layer.id, layer]))
    for (const layer of layersIn(manifest.layers)) keep(layer, was.get(layer.id), LAYER_KEYS)
  }
  const json = stableJson(manifest)
  if (files.size + json === before) return zip
  return packGladImage(files.set(MANIFEST, enc(json + '\n')))
}

/**
 * The picture of a `.gladimage`'s entries; `newer` when a newer minor version wrote it, so what
 * this one does not know is left out of it. Without `decode` only the stack is checked: each
 * layer file must be there, none is read.
 */
export function readGladImage(files: Entries, decode = true): GladImage & { newer?: true } {
  const { manifest, newer } = envelopeOf(files)
  const [w, h] = [manifest.width as number, manifest.height as number]
  // one larger than this device's opens scaled down
  const side = (n: number) => Number.isInteger(n) && n >= 1 && n <= LARGEST.side
  if (!side(w) || !side(h) || w * h > LARGEST.area)
    bad(`the size must be 1 to ${LARGEST.side} px a side, ${LARGEST.area} px in all`)
  profileIn(manifest, files, newer)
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
    held = withinHeld(held, width, height)
    return decodeRows(data, width, height, channels, path)
  }
  const canvas = (width: number, height: number) => width === w && height === h
  const { side: most, area } = LARGEST_LAYER
  const near = (width: number, height: number) =>
    width <= most && height <= most && width * height <= area
  /** what lies past the canvas, cut to what a layer keeps (image-editor.md, Pixels outside the canvas) */
  const outsideOf = (v: unknown, fill: Fill): { outside?: Outside | undefined } => {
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
  const info = readInfoBlock(manifest.info, true, bad)
  return {
    width: w,
    height: h,
    layers,
    ...(isPaperId(manifest.paper) ? { paper: manifest.paper } : {}),
    ...(info ? { info } : {}),
    ...(newer ? { newer } : {}),
  }
}

/** the media image.json names: the layers' and masks' pixels and the colour profile */
function mediaNamed(files: Entries): string[] {
  const raw = files.get(MANIFEST)
  return raw ? mediaIn(JSON.parse(dec(raw))) : []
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
