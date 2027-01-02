// SPDX-License-Identifier: Apache-2.0
// PSD in and out with its layers, with ag-psd (MIT), loaded the first time a PSD opens or
// saves (docs/spec/image-editor.md, Formats and Full image editor → Layer model). Blend
// modes, masks, groups and adjustment layers are kept both ways; an adjustment layer goes
// as ag-psd has it (`LayerData.psd`), turned into ours on the page; of the layer effects, the
// four of our layer styles are kept (psd-effects.ts); a text layer is a type layer (psd-text.ts);
// shape layers are vector shape layers (psd-shape.ts).
import {
  initializeCanvas,
  readPsd,
  type BlendMode as PsdBlend,
  type Layer as PsdLayer,
  type LayerRawDataChannel,
  type PixelData,
  type Psd,
} from 'ag-psd'
import { writeDataRLE } from 'ag-psd/dist-es/helpers.js'
import {
  createWriter,
  getRLEChannelBound,
  getWriterBufferNoCopy,
  writePsd,
} from 'ag-psd/dist-es/psdWriter.js'
import { fromBase64 } from '@gladoffice/platform/base64'
import { unzlibSync } from 'fflate'
import type { LayerData } from '../codec'
import { hueRanges } from '../adjust/maps'
import { layersScale } from '../size/fit-editor'
import { maskValue } from '../layers/mask-value'
import { blank, resting, type BlendMode, type Pixels } from '../pixels'
import { atRest } from '../rest'
import { splitWhole, wholeLayer } from '../whole'
import { ownParts, type OwnParts } from './carry'
import type { Loss } from './losses'
import { effectsPatterned, effectsToPsd, effectsUndrawn, styleFromPsd } from './psd-effects'
import {
  paperFromXmp,
  textFromPsd,
  textOverPsd,
  textRecordToPsd,
  textsFromXmp,
  textsXmp,
  textToPsd,
  type TextRecord,
} from './psd-text'
import type { PaperId } from '../brush/ids'
import { shapeFromPsd, shapeToPsd } from './psd-shape'

// pixels as plain buffers, never a page canvas (premultiplied alpha would change them)
initializeCanvas(
  (width, height) => new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement,
  (width, height) =>
    ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData,
)

function bytes(data: PixelData['data']): Uint8ClampedArray {
  if (data instanceof Uint8ClampedArray || data instanceof Uint8Array)
    return new Uint8ClampedArray(data.buffer, data.byteOffset, data.length)
  const out = new Uint8ClampedArray(data.length)
  const k = data instanceof Uint16Array ? 255 / 65535 : 255
  for (let i = 0; i < data.length; i++) out[i] = data[i]! * k
  return out
}

/** a layer's pixels placed on a picture-sized buffer: their own where they fill the picture */
function place(image: PixelData, left: number, top: number, width: number, height: number): Pixels {
  const src = bytes(image.data)
  if (!left && !top && image.width === width && image.height === height)
    return { width, height, data: src }
  const out = blank(width, height)
  for (let y = 0; y < image.height; y++) {
    const ty = top + y
    if (ty < 0 || ty >= height) continue
    const x0 = Math.max(0, -left)
    const x1 = Math.min(image.width, width - left)
    if (x1 <= x0) continue
    out.data.set(
      src.subarray((y * image.width + x0) * 4, (y * image.width + x1) * 4),
      (ty * width + left + x0) * 4,
    )
  }
  return out
}

/** whether a layer's image shows anything outside the picture, which `place` cuts off */
function reachesOutside(image: PixelData, left: number, top: number, w: number, h: number) {
  if (left >= 0 && top >= 0 && left + image.width <= w && top + image.height <= h) return false
  for (let y = 0, a = 3; y < image.height; y++)
    for (let x = 0; x < image.width; x++, a += 4)
      if (image.data[a] && (x < -left || y < -top || x >= w - left || y >= h - top)) return true
  return false
}

/** Blend If set on a layer: a range that is not the whole 0 to 255 */
const blendsIf = (r: NonNullable<PsdLayer['blendingRanges']>) =>
  [
    r.compositeGrayBlendSource,
    r.compositeGraphBlendDestinationRange,
    ...r.ranges.flatMap((x) => [x.sourceRange, x.destRange]),
  ].some((range) => range.join() !== '0,0,255,255')

/** a mask's density under 100 % or a feather, which Photoshop applies as it draws */
const softens = (density = 1, feather = 0) => density < 1 || feather > 0

/** an adjustment with settings ours has no place for: drawn without them */
function drawnInPart(a: NonNullable<PsdLayer['adjustment']>): boolean {
  if (a.type === 'gradient map') return (a.colorStops?.length ?? 2) !== 2
  if (a.type === 'photo filter') return !!a.color && !('r' in a.color)
  return a.type === 'hue/saturation' && (!!a.colorize || hueRanges(a) === 'moved')
}

/** our blend modes as PSD names them */
const BLENDS: Record<BlendMode | 'passThrough', PsdBlend> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  colorDodge: 'color dodge',
  colorBurn: 'color burn',
  hardLight: 'hard light',
  softLight: 'soft light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
  passThrough: 'pass through',
}
const FROM_PSD = new Map(
  Object.entries(BLENDS).map(([ours, theirs]) => [theirs, ours as BlendMode | 'passThrough']),
)

/** a mask as grey pixels of the picture's size: its own pixels placed, its default colour round them */
function placeMask(mask: NonNullable<PsdLayer['mask']>, width: number, height: number): Pixels {
  const out = blank(width, height)
  const d = out.data
  const fill = mask.defaultColor ?? 0
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i + 1] = d[i + 2] = fill
    d[i + 3] = 255
  }
  const image = mask.imageData
  if (!image) return out
  const src = bytes(image.data)
  const left = mask.left ?? 0
  const top = mask.top ?? 0
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const tx = left + x
      const ty = top + y
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue
      const v = src[(y * image.width + x) * 4]!
      const i = (ty * width + tx) * 4
      d[i] = d[i + 1] = d[i + 2] = v
    }
  return out
}

/** a mask's grey pixels past the canvas, kept as our masks keep them (white where nothing is kept) */
function maskOutside(mask: NonNullable<PsdLayer['mask']>, width: number, height: number) {
  const image = mask.imageData
  const left = mask.left ?? 0
  const top = mask.top ?? 0
  if (
    !image ||
    (left >= 0 && top >= 0 && left + image.width <= width && top + image.height <= height)
  )
    return undefined
  const src = bytes(image.data)
  const grey = blank(image.width, image.height)
  for (let i = 0; i < grey.data.length; i += 4) {
    grey.data[i] = grey.data[i + 1] = grey.data[i + 2] = src[i]!
    grey.data[i + 3] = 255
  }
  return splitWhole({ x: left, y: top, pixels: grey }, width, height, 255).outside
}

export function decodePsd(file: Uint8Array): {
  width: number
  height: number
  layers: LayerData[]
  own: OwnParts | undefined
  paper?: PaperId
  /** what the file holds that encodePsd cannot write back */
  loses: Loss[]
  /** what a save writes back as it was (`Layer.psdKept`, the guides), but no picture shows */
  undrawn: Loss[]
} {
  const psd = readPsd(file, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true })
  const own = ownParts(file)
  const { width, height } = psd
  // the selected layer (Photoshop's layer selection ids) is the active one
  const selected = new Set(psd.imageResources?.layerSelectionIds?.slice(0, 1) ?? [])
  const textRecords = textsFromXmp(psd.imageResources?.xmpMetadata)
  const layers: LayerData[] = []
  const loses = new Set<Loss>()
  const undrawn = new Set<Loss>()
  if ((psd.bitsPerChannel ?? 8) > 8) loses.add('bits')
  // CMYK, the one colour mode ag-psd reads whose colours RGB cannot hold
  if (psd.colorMode === 4) loses.add('cmyk')
  const { gridAndGuidesInformation, alphaChannelNames, savedPaths, workPath, layerComps } =
    psd.imageResources ?? {}
  // Photoshop lists the merged picture's transparency among its alpha channels
  if (alphaChannelNames?.some((name) => name !== 'Transparency')) loses.add('channels')
  if (savedPaths?.length || workPath) loses.add('paths')
  if (layerComps?.list.length) loses.add('comps')
  let ids = 0
  let empty = 0
  const walk = (list: PsdLayer[], parent: number | undefined) => {
    let base: LayerData | undefined
    for (const layer of list) {
      if (layer.placedLayer) loses.add('smartObjects')
      if (layer.blendMode && !FROM_PSD.has(layer.blendMode)) loses.add('blends')
      const kept: Partial<PsdLayer> = {}
      const { effects, knockout, layerColor, artboard } = layer
      if (effects) {
        kept.effects = effects
        if (effectsPatterned(effects)) loses.add('effects')
        else if (effectsUndrawn(effects, !layer.children && !layer.adjustment))
          undrawn.add('effects')
      }
      if (knockout) {
        kept.knockout = true
        undrawn.add('knockout')
      }
      if (layerColor && layerColor !== 'none') kept.layerColor = layerColor
      if (artboard) {
        kept.artboard = artboard
        undrawn.add('artboards')
      }
      if ((layer.fillOpacity ?? 1) < 1) {
        kept.fillOpacity = layer.fillOpacity!
        undrawn.add('fill')
      }
      if (layer.blendingRanges && blendsIf(layer.blendingRanges)) {
        // a range for each channel of the file: only an RGB file's fit the RGB one we write
        if (psd.colorMode === 3) kept.blendingRanges = layer.blendingRanges
        ;(psd.colorMode === 3 ? undrawn : loses).add('blendIf')
      }
      const data: LayerData = {
        name: layer.name ?? '',
        visible: !layer.hidden,
        opacity: layer.opacity ?? 1,
        pixels: blank(0, 0),
      }
      if (!layer.clipping) base = data
      if (parent !== undefined) data.parent = parent
      const blend = layer.blendMode && FROM_PSD.get(layer.blendMode)
      if (layer.mask?.imageData || layer.mask?.defaultColor !== undefined) {
        data.mask = { visible: !layer.mask.disabled, pixels: placeMask(layer.mask, width, height) }
        const outside = maskOutside(layer.mask, width, height)
        if (outside) data.mask.outside = outside
      }
      const edges: NonNullable<PsdLayer['mask']> = layer.mask ?? {}
      const { userMaskDensity, userMaskFeather } = edges
      if (softens(edges.vectorMaskDensity, edges.vectorMaskFeather)) loses.add('maskEdges')
      if (softens(userMaskDensity, userMaskFeather)) {
        // drawn from a vector mask, the mask's pixels have them already
        if (data.mask && !edges.fromVectorData) {
          data.mask.psdKept = {
            ...(userMaskDensity !== undefined ? { userMaskDensity } : {}),
            ...(userMaskFeather !== undefined ? { userMaskFeather } : {}),
          }
          undrawn.add('maskEdges')
        } else loses.add('maskEdges')
      }
      if (layer.id !== undefined && selected.has(layer.id)) data.active = true
      // Photoshop's lock all (Layer model › Lock)
      const lock = layer.protected
      if (lock && (lock.all || (lock.transparency && lock.composite && lock.position)))
        data.locked = true
      else if (lock && Object.values(lock).some(Boolean)) kept.protected = lock
      if (own) Object.assign(data, own.timing[layer.id! - 1], { id: layer.id })
      else if (layer.children) data.id = ++ids
      if (layer.children) {
        data.kind = 'group'
        if (blend && blend !== 'passThrough') data.blend = blend
        if (!layer.opened) data.folded = true
        walk(layer.children, data.id)
      } else if (layer.adjustment) {
        data.kind = 'adjustment'
        data.psd = layer.adjustment
        if (drawnInPart(layer.adjustment)) undrawn.add('adjustmentParts')
        if (blend && blend !== 'normal' && blend !== 'passThrough') data.blend = blend
      } else if (layer.imageData || layer.vectorMask || !layer.vectorFill) {
        if (layer.imageData) {
          const left = layer.left ?? 0
          const top = layer.top ?? 0
          const image = layer.imageData
          if (left < 0 || top < 0 || left + image.width > width || top + image.height > height) {
            // pixels past the canvas stay outside it (Pixels outside the canvas)
            const split = splitWhole(
              {
                x: left,
                y: top,
                pixels: { width: image.width, height: image.height, data: bytes(image.data) },
              },
              width,
              height,
            )
            data.pixels = split.pixels
            if (split.outside) data.outside = split.outside
          } else if (image.width === width && image.height === height)
            data.pixels = place(image, left, top, width, height)
          // the layer keeps the file's own box, and none of the picture round it
          else
            data.pixels = atRest(width, height, left, top, {
              width: image.width,
              height: image.height,
              data: bytes(image.data),
            })
        } else if (!layer.vectorMask) {
          data.pixels = atRest(width, height, 0, 0, blank(0, 0))
          empty++
        }
        if (blend && blend !== 'normal' && blend !== 'passThrough') data.blend = blend
        const style = styleFromPsd(layer.effects)
        if (style) data.style = style
        // a type layer is a text layer: its pixels and its text (psd-text.ts)
        const record = layer.id !== undefined ? textRecords.get(layer.id) : undefined
        const text = layer.text && textFromPsd(layer.text, data, record)
        if (text) [data.text, kept.text] = [text, layer.text!]
        // a vector shape layer (Layer model › Shape layers); without pixels it is drawn
        shapeFromPsd(layer, data, width, height)
        if (layer.vectorMask && !data.shape) loses.add('masks')
        // a shape keeps its whole outline, so only its drawing is cut
        const { imageData: image, left = 0, top = 0 } = layer
        if (image && !data.shape && reachesOutside(image, left, top, width, height))
          loses.add('outside')
        // placed: a file of many layers would be held twice until the last one is read
        delete layer.imageData
        delete layer.mask?.imageData
        if (!data.pixels.width) continue
      } else {
        // a fill layer (a colour, gradient or pattern over the whole picture) has no pixels
        loses.add('adjustments')
        continue
      }
      if (layer.clipping) {
        const useMask = data.kind || data.text || data.shape
        if (!base?.pixels.width || (useMask && data.mask?.visible === false)) loses.add('masks')
        else {
          loses.add('clipping')
          if (!base.visible) data.visible = false
          if (useMask)
            data.mask ??= { visible: true, pixels: placeMask({ defaultColor: 255 }, width, height) }
          const target = (useMask ? data.mask!.pixels : data.pixels).data
          const mask = base.mask?.visible && base.mask.pixels.data
          for (let i = 3; i < target.length; i += 4) {
            const alpha = (base.pixels.data[i]! / 255) * base.opacity
            target[i] = target[i]! * alpha * (mask ? maskValue(mask, i >> 2) : 1)
          }
        }
      }
      if (Object.keys(kept).length) data.psdKept = kept
      layers.push(data)
    }
  }
  walk(psd.children ?? [], undefined)
  for (const { index, mask } of own?.adjustments ?? []) {
    const data = layers.find((layer) => layer.id === index + 1)?.mask?.pixels.data
    if (!mask || !data) continue
    unzlibSync(fromBase64(mask), {
      out: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    })
  }
  // nothing here draws the picture: its own one, not the fill layers' absence
  const drawn = layers.filter((l) => !l.kind).length > empty
  if (!drawn && psd.imageData && (layers.length === empty || loses.has('adjustments'))) {
    undrawn.clear()
    layers.splice(0, layers.length, {
      name: 'Background',
      visible: true,
      opacity: 1,
      pixels: place(psd.imageData, 0, 0, width, height),
    })
  }
  if (!layers.some((l) => !l.kind)) throw new Error('the PSD has no pictures')
  // a save carries them while the picture stays in its place (carry.ts)
  if (gridAndGuidesInformation?.guides?.length) undrawn.add('guides')
  // scaled down on opening, the content no longer lies in the boards' places or along the guides
  if (layersScale(width, height, layers) < 1) {
    for (const loss of ['artboards', 'guides'] as const) if (undrawn.delete(loss)) loses.add(loss)
    for (const layer of layers) {
      const { artboard, ...kept } = layer.psdKept ?? {}
      if (artboard) layer.psdKept = kept
    }
  }
  const paper = paperFromXmp(psd.imageResources?.xmpMetadata)
  return {
    width,
    height,
    layers,
    own,
    loses: [...loses],
    undrawn: [...undrawn].filter((loss) => !loses.has(loss)),
    ...(paper ? { paper } : {}),
  }
}

// ag-psd writes only a mask's red channel, while the editor reads grey times alpha (an eraser
// on a mask lowers its alpha): an opaque grey keeps erased parts hidden after reopening
function psdMask(mask: Pixels): Pixels {
  const out = blank(mask.width, mask.height)
  for (let p = 0; p < mask.width * mask.height; p++) {
    const v = Math.round(maskValue(mask.data, p) * 255)
    out.data.set([v, v, v, 255], p * 4)
  }
  return out
}

type Edges = { top: number; left: number; bottom: number; right: number }
/** what a PSD holds of a layer's pixels and its mask's, compressed as ag-psd compresses them */
export interface PsdPicture extends Partial<Edges> {
  channels: LayerRawDataChannel[]
  mask?: Edges & { defaultColor: number }
}

const edgesOf = ({ x, y, pixels }: { x: number; y: number; pixels: Pixels }): Edges => ({
  top: y,
  left: x,
  bottom: y + pixels.height,
  right: x + pixels.width,
})

/** one layer's part of a PSD, made by itself so that a save needs the pixels of one at a time */
export function psdPicture(
  layer: Pick<LayerData, 'kind' | 'pixels' | 'outside' | 'mask'>,
): PsdPicture {
  let room = new Uint8Array()
  const channel = (id: number, pixels: Pixels): LayerRawDataChannel => {
    const { width, height } = pixels
    if (!width || !height) return { id, compression: 0, data: undefined }
    const size = getRLEChannelBound(width, height, false)
    if (room.length < size) room = new Uint8Array(size)
    // alpha (-1) is the fourth byte of a pixel, a mask (-2) is drawn in the first
    const data = writeDataRLE(room, pixels, [id === -1 ? 3 : Math.max(0, id)], false).slice()
    return { id, compression: 1, data }
  }
  const ids = [-1, 0, 1, 2]
  const out: PsdPicture = { channels: [] }
  if (layer.kind) out.channels = ids.map((id) => ({ id, compression: 0, data: undefined }))
  else {
    // a layer's pixels outside the canvas go with it: its rectangle reaches past the canvas
    const rest = resting.get(layer.pixels)
    const whole = layer.outside
      ? wholeLayer({ pixels: layer.pixels, outside: layer.outside })
      : rest
        ? // a pixel at least: a layer with none reads as one that lost its pixels
          { ...rest, pixels: rest.pixels.width ? rest.pixels : blank(1, 1) }
        : { x: 0, y: 0, pixels: layer.pixels }
    Object.assign(out, edgesOf(whole))
    out.channels = ids.map((id) => channel(id, whole.pixels))
  }
  if (layer.mask) {
    // a mask with pixels outside the canvas goes with its whole rectangle, white round it:
    // where our masks keep nothing outside the canvas the layer shows, and a black default
    // would hide a layer's own pixels outside the canvas in Photoshop
    const { outside, pixels } = layer.mask
    const whole = outside ? wholeLayer({ pixels, outside }, 255) : { x: 0, y: 0, pixels }
    out.mask = { ...edgesOf(whole), defaultColor: outside || layer.outside ? 255 : 0 }
    out.channels.push(channel(-2, psdMask(whole.pixels)))
  }
  return out
}

/**
 * A PSD with each layer (name, visibility, opacity, blend mode, mask), its groups and the
 * adjustment layers given as ag-psd's (`psd`), with the flattened picture; `made` is what
 * `psdPicture` made of each layer, whose own pixels are then not read.
 */
export function encodePsd(
  layers: readonly LayerData[],
  width: number,
  height: number,
  flat: Pixels,
  paper?: PaperId,
  made: readonly PsdPicture[] = layers.map(psdPicture),
): Uint8Array {
  const root: PsdLayer[] = []
  const groups = new Map<number, PsdLayer>()
  const groupOf = (id: number) => {
    let group = groups.get(id)
    if (!group) groups.set(id, (group = { children: [] }))
    return group
  }
  const known = new Set(
    layers.filter((l) => l.kind === 'group' && l.id !== undefined).map((l) => l.id),
  )
  let selected: number | undefined
  const textRecords = new Map<number, TextRecord>()
  for (const [i, layer] of layers.entries()) {
    const {
      effects,
      text,
      artboard,
      moved,
      adjustment: _,
      ...kept
    } = (layer.psdKept ?? {}) as PsdLayer & { moved?: true }
    const out: PsdLayer =
      layer.kind === 'group' && layer.id !== undefined
        ? groupOf(layer.id)
        : layer.kind === 'group'
          ? { children: [] }
          : {}
    Object.assign(out, {
      name: layer.name,
      hidden: !layer.visible,
      opacity: layer.opacity,
      id: i + 1,
      ...kept,
    })
    const styled = layer.kind ? effects : effectsToPsd(layer.style, effects)
    if (styled && Object.keys(styled).length) out.effects = styled
    if (artboard && !moved) out.artboard = artboard
    if (layer.active) selected = i + 1
    if (layer.locked) out.protected = { transparency: true, composite: true, position: true }
    if (layer.kind === 'group') {
      out.opened = !layer.folded
      out.blendMode = BLENDS[layer.blend ?? 'passThrough']
    } else {
      out.blendMode = BLENDS[layer.blend && layer.blend !== 'passThrough' ? layer.blend : 'normal']
      if (layer.kind === 'adjustment') {
        if (layer.psd) out.adjustment = layer.psd as NonNullable<PsdLayer['adjustment']>
      } else {
        if (layer.text)
          out.text = text ? textOverPsd(layer.text, layer, text) : textToPsd(layer.text, layer)
        const record = layer.text && textRecordToPsd(layer.text, layer)
        if (record) textRecords.set(i + 1, record)
        if (layer.shape) Object.assign(out, shapeToPsd(layer.shape))
      }
    }
    const { channels, mask, ...edges } = made[i]!
    const rawData = { colorMode: 3, bitsPerChannel: 8, large: false, channels }
    Object.assign(out, edges, { rawData })
    if (layer.mask) out.mask = { ...mask, disabled: !layer.mask.visible, ...layer.mask.psdKept }
    const into =
      layer.parent !== undefined && known.has(layer.parent) ? groupOf(layer.parent).children! : root
    into.push(out)
  }
  // room for the whole file at once: a writer that grows copies what it holds
  const channels = made.flatMap((part) => part.channels)
  const size = channels.reduce((sum, { data }) => sum + 2 + (data?.length ?? 0), 1 << 20)
  const writer = createWriter(size + 4 * getRLEChannelBound(width, height, false))
  const psd: Psd = {
    width,
    height,
    imageData: flat,
    children: root,
    imageResources: {
      ...(selected !== undefined ? { layerSelectionIds: [selected] } : {}),
      ...(textRecords.size || (paper && paper !== 'smooth')
        ? { xmpMetadata: textsXmp(textRecords, paper) }
        : {}),
    },
  }
  // the same types, declared a second time beside the writer
  writePsd(writer, psd as unknown as Parameters<typeof writePsd>[1], { noBackground: true })
  return getWriterBufferNoCopy(writer)
}
