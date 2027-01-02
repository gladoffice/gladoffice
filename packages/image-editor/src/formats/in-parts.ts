// SPDX-License-Identifier: Apache-2.0
// The page's side of a layered save (docs/spec/image-editor.md, A save in parts): each layer goes
// to the format worker by itself and comes back compressed, and only then is the file put
// together, so the layers are never all there twice. Loaded with the first such save.
import type { LayerData } from '../codec'
import type { Pixels } from '../pixels'
import type { LayerPng } from './gladimage'
import type { FormatRequest } from './formats.worker'
import type { PsdPicture } from './psd'
import { runFormat } from './run'

type Of<T extends FormatRequest['op']> = Omit<Extract<FormatRequest, { op: T }>, 'op'>
type Bytes = Uint8Array<ArrayBuffer>
const buffers = (parts: Iterable<Uint8Array | undefined>) =>
  [...new Set([...parts].flatMap((part) => part?.buffer ?? []))] as ArrayBuffer[]

/** a `.gladimage`, each layer's pixels replaced by their PNG first; the same pixels twice make one */
export async function gladimageInParts(picture: Of<'encode-gladimage'>): Promise<Bytes> {
  const made = new Map<Pixels, LayerPng>()
  const data = new Uint8ClampedArray()
  const png = async (pixels: Pixels): Promise<LayerPng> => {
    let part = made.get(pixels)
    if (!part) {
      const { width, height } = pixels
      const { bytes } = await runFormat<{ bytes: Uint8Array }>({
        op: 'encode-layer-png',
        layers: [{ pixels }],
      })
      made.set(pixels, (part = { width, height, data, png: bytes }))
    }
    return part
  }
  const layers: LayerData[] = []
  for (const layer of picture.layers) {
    const out = { ...layer }
    if (!layer.kind) {
      out.pixels = await png(layer.pixels)
      if (layer.outside) out.outside = { ...layer.outside, pixels: await png(layer.outside.pixels) }
    }
    if (layer.mask) {
      const { pixels, outside } = layer.mask
      out.mask = { ...layer.mask, pixels: await png(pixels) }
      if (outside) out.mask.outside = { ...outside, pixels: await png(outside.pixels) }
    }
    layers.push(out)
  }
  const { bytes } = await runFormat<{ bytes: Bytes }>(
    { op: 'encode-gladimage', ...picture, layers },
    buffers([...made.values()].map((part) => part.png)),
  )
  return bytes
}

/** a PSD, each layer's channels compressed first; `pixels`, the picture flattened, is handed over */
export async function psdInParts(picture: Omit<Of<'encode-psd'>, 'made'>): Promise<Bytes> {
  const made: PsdPicture[] = []
  const none: Pixels = { width: 0, height: 0, data: new Uint8ClampedArray() }
  const layers: LayerData[] = []
  for (const layer of picture.layers) {
    const { pixels, outside, mask, kind, ...rest } = layer
    const { picture: part } = await runFormat<{ picture: PsdPicture }>({
      op: 'encode-psd-layer',
      layers: [{ kind, pixels, outside, mask }],
    })
    made.push(part)
    layers.push({
      ...rest,
      kind,
      pixels: none,
      ...(mask ? { mask: { visible: mask.visible, psdKept: mask.psdKept, pixels: none } } : {}),
    })
  }
  const { bytes } = await runFormat<{ bytes: Uint8Array }>(
    { op: 'encode-psd', ...picture, layers, made },
    buffers([
      ...made.flatMap(({ channels }) => channels.map(({ data }) => data)),
      picture.pixels.data as unknown as Uint8Array,
    ]),
  )
  // the file alone, without the room its writer left behind it
  return bytes.slice()
}
