// SPDX-License-Identifier: Apache-2.0
// Opening and saving pictures (docs/spec/picture-editor.md, Formats): the browser's own
// codecs; TIFF, PSD, AVIF out and animated GIF out in a worker started the first time such a
// file opens or saves; HEIC on the page (it needs the browser's video decoder).
import { MAX_SIDE } from './doc'
import { blank, fitInto, flatten, isAdvanced, type Layer, type Pixels } from './pixels'

export type SaveType =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/avif'
  | 'image/tiff'
  | 'image/vnd.adobe.photoshop'
  | 'image/gif'

/**
 * A layer as a file holds it, the size of the picture, with the layer model's extras (PSD):
 * `id` names a group for its layers' `parent`; `psd` is an adjustment layer's adjustment as
 * ag-psd has it, turned into `adjustment` (and back) on the page by `src/adjust/registry.ts`.
 */
export type LayerData = Pick<Layer, 'name' | 'visible' | 'opacity' | 'pixels'> &
  Partial<Pick<Layer, 'id' | 'blend' | 'kind' | 'parent' | 'folded' | 'adjustment'>> & {
    mask?: Pick<Layer, 'visible' | 'pixels'>
    psd?: { type: string }
  }

export interface Decoded {
  /** the picture as it looks (the layers flattened) */
  pixels: Pixels
  type: string
  /** a layered file's layers, bottom first */
  layers?: LayerData[]
}

/** the format the first bytes name, for those the browser does not open itself */
export function sniff(head: Uint8Array): 'tiff' | 'psd' | 'heic' | null {
  const text = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to))
  if (text(0, 4) === 'II*\0' || text(0, 4) === 'MM\0*') return 'tiff'
  if (text(0, 4) === '8BPS') return 'psd'
  if (text(4, 8) === 'ftyp') {
    const size = Math.min(head.length, (head[0]! << 24) | (head[1]! << 16) | (head[2]! << 8) | head[3]!)
    const brands = [text(8, 12)]
    for (let at = 16; at + 4 <= size; at += 4) brands.push(text(at, at + 4))
    if (brands.some((b) => b === 'avif' || b === 'avis')) return null
    if (brands.some((b) => /^(?:heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(b))) return 'heic'
  }
  return null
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

/** decodes a picture (URL or bytes) to pixels, at most MAX_SIDE on the longer side */
export async function decode(src: string | Blob): Promise<Decoded> {
  const blob = typeof src === 'string' ? await readSource(src) : src
  const kind = sniff(new Uint8Array(await blob.slice(0, 64).arrayBuffer()))
  if (kind === 'tiff') {
    const { runFormat } = await import('./formats/run')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const { pixels } = await runFormat<{ pixels: Pixels }>({ op: 'decode-tiff', bytes })
    return { pixels: capSize(pixels), type: 'image/tiff' }
  }
  if (kind === 'psd') {
    const { runFormat } = await import('./formats/run')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const { width, height, layers } = await runFormat<{ width: number; height: number; layers: LayerData[] }>(
      { op: 'decode-psd', bytes },
    )
    const k = Math.min(1, MAX_SIDE / Math.max(width, height, 1))
    const w = Math.max(1, Math.round(width * k))
    const h = Math.max(1, Math.round(height * k))
    const fit = (p: Pixels) => (k < 1 && p.width ? fitInto(p, w, h) : p)
    let sized = layers.map((l) => ({
      ...l,
      pixels: fit(l.pixels),
      ...(l.mask ? { mask: { ...l.mask, pixels: fit(l.mask.pixels) } } : {}),
    }))
    if (sized.some((l) => l.psd)) {
      // PSD's adjustment layers as ours; the ones we have none for are dropped
      const { ADJUSTMENTS } = await import('./adjust/registry')
      sized = sized.flatMap(({ psd, ...l }) => {
        if (!psd) return [l]
        const def = ADJUSTMENTS.find((d) => d.psd?.type === psd.type)
        if (!def?.psd) return []
        return [{ ...l, adjustment: { id: def.id, values: def.psd.read(psd as Record<string, unknown>) } }]
      })
    }
    return { pixels: await flatLayers(sized, w, h), type: 'image/vnd.adobe.photoshop', layers: sized }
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
      if (kind !== 'heic') throw error
      const { decodeHeic } = await import('./formats/heic')
      source = await decodeHeic(new Uint8Array(await blob.arrayBuffer()))
    }
  }
  const k = Math.min(1, MAX_SIDE / Math.max(source.width, source.height, 1))
  const width = Math.max(1, Math.round(source.width * k))
  const height = Math.max(1, Math.round(source.height * k))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, width, height)
  if ('close' in source && typeof source.close === 'function') source.close()
  return {
    pixels: { width, height, data: ctx.getImageData(0, 0, width, height).data },
    type: kind === 'heic' ? 'image/heic' : blob.type,
  }
}

/** layers as the doc holds them (with ids), for the compositing */
const asLayers = (layers: readonly LayerData[]): Layer[] =>
  layers.map((l, i) => ({ ...l, id: l.id ?? -1 - i, mask: l.mask && { ...l.mask, id: 0, name: '', opacity: 1 } }))

/** the layers flattened: Normal ones here, the layer model's (loaded on use) otherwise */
async function flatLayers(layers: readonly LayerData[], width: number, height: number): Promise<Pixels> {
  const list = asLayers(layers)
  if (!isAdvanced(list)) return flatten(list, width, height)
  const { composite } = await import('./layers/composite')
  return composite(list, width, height)
}

/** encodes pixels in the browser's own formats; JPEG goes on white, as it has no transparency */
export async function encode(p: Pixels, type: SaveType = 'image/png', quality = 0.92): Promise<Blob> {
  if (type !== 'image/png' && type !== 'image/jpeg' && type !== 'image/webp')
    return encodeLayers([{ name: '', visible: true, opacity: 1, pixels: p }], p.width, p.height, type)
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
  return canvas.convertToBlob({ type, quality })
}

/**
 * encodes a layered picture: PSD keeps the layers, an animated GIF makes a frame of each
 * visible layer, the others save the layers flattened
 */
export async function encodeLayers(
  layers: readonly LayerData[],
  width: number,
  height: number,
  type: SaveType,
): Promise<Blob> {
  const flat = () => flatLayers(layers, width, height)
  if (type === 'image/png' || type === 'image/jpeg' || type === 'image/webp') return encode(await flat(), type)
  const { runFormat } = await import('./formats/run')
  const plain = (list: readonly LayerData[]) =>
    list.map(({ id, name, visible, opacity, pixels, blend, kind, parent, folded, mask, psd }) => ({
      ...{ id, name, visible, opacity, pixels, blend, kind, parent, folded, psd },
      ...(mask ? { mask: { visible: mask.visible, pixels: mask.pixels } } : {}),
    }))
  const { bytes } = await runFormat<{ bytes: Uint8Array }>(
    type === 'image/tiff'
      ? { op: 'encode-tiff', pixels: await flat() }
      : type === 'image/avif'
        ? { op: 'encode-avif', pixels: await flat() }
        : type === 'image/gif'
          ? { op: 'encode-gif', layers: plain(layers.filter((l) => !l.kind)), width, height }
          : { op: 'encode-psd', layers: plain(await forPsd(layers, width, height)), width, height, pixels: await flat() },
  )
  return new Blob([bytes.slice()], { type })
}

/**
 * The layers for a PSD: adjustment layers as ag-psd has them, and those PSD has none of as
 * their result on a pixel layer (what is under them, adjusted; their mask and opacity kept).
 */
async function forPsd(layers: readonly LayerData[], width: number, height: number): Promise<LayerData[]> {
  if (!layers.some((l) => l.kind === 'adjustment')) return [...layers]
  const [{ adjustmentDef, renderOf }, { composite }] = await Promise.all([
    import('./adjust/registry'),
    import('./layers/composite'),
  ])
  const results = new Map<number, Pixels>()
  const list = asLayers(layers)
  composite(list, width, height, undefined, (layer, under) => {
    const def = adjustmentDef(layer.adjustment!.id)
    if (!def || def.psd) return
    const out = blank(width, height)
    renderOf(def, layer.adjustment!.values)(under, out)
    results.set(list.indexOf(layer), out)
  })
  return layers.flatMap((l, i) => {
    if (l.kind !== 'adjustment') return [l]
    const pixels = results.get(i)
    if (pixels) return [{ ...l, kind: undefined, adjustment: undefined, pixels }]
    const def = adjustmentDef(l.adjustment?.id ?? '')
    return def?.psd ? [{ ...l, psd: def.psd.write(l.adjustment!.values) }] : []
  })
}

/** the save type for a file name's extension */
export function typeFor(name: string): SaveType {
  const ext = name.toLowerCase().split('.').pop()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'avif':
      return 'image/avif'
    case 'tif':
    case 'tiff':
      return 'image/tiff'
    case 'psd':
      return 'image/vnd.adobe.photoshop'
    case 'gif':
      return 'image/gif'
    default:
      return 'image/png'
  }
}
