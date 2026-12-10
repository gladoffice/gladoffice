// SPDX-License-Identifier: Apache-2.0
/**
 * `image_apply` (docs/spec/image-editor.md, AI → Apply): a batch of ops checked whole, then
 * applied as one undo step named after its first op ("AI: Levels"). A rejected op names its
 * index, reason and usage, and nothing of the batch stays. The same code runs in the app and
 * in the command line; what needs a browser or a model comes from `ApplyEnv`.
 */
import { adjustmentDef, renderOf } from '../adjust/registry'
import { bounds, masked, type Render } from '../adjust/maths'
import { MAX_SIDE, shapeMoves, withShape, type PictureDoc } from '../doc'
import { en, type Key } from '../i18n'
import {
  addAdjustmentLayer,
  addMask,
  applyMask,
  deleteMask,
  groupLayer,
  install,
  setAdjustment,
  setBlend,
  toggleMask,
} from '../layers/model'
import { blank, fitInto, type BlendMode, type Pixels } from '../pixels'
import { cutAlpha, masksAway } from './cut-out'
import blurBackground from '../filters/blur-background'
import { hasSubject } from '../photo/blur-background'
import {
  combine,
  fillSelected,
  invert,
  nearColor,
  rectMask,
  selectByColor,
  type SelectMode,
} from '../selection'
import { ellipseMask, feather } from '../selection-shapes'
import { canvasSize, type Anchor } from '../size/canvas'
import { imageSize, ofRatio, type Ratio } from '../size/resize'
import { turnImage } from '../size/turn'
import type { UpscaleScale } from '../size/upscale'
import { en as late } from '../late/locales/en'
import type { LateKey } from '../late/strings.svelte'
import { normal, rotateByAngle } from '../rotate/angle'
import type { TextSpec } from '../text/commit'
import { textBoxOf } from '../text/extra'
import { cropPixels } from '../tools/select/crop-frame'
import {
  boxQuad,
  contentBox,
  rotate as turnQuad,
  scale as scaleQuad,
  transformPixels,
  type Box,
  type Point,
  type Quad,
} from '../transform'
import {
  normalizeOps,
  opAliasIndex,
  OpError,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'
import {
  ANCHORS,
  FILTERS,
  imageOpCatalogBody,
  needText,
  usageOf,
  type Need,
  type OpDef,
} from './catalog'
import { validateOp } from './validate-op'
import { retouchOp } from './retouch'
import { AUTO_OP_NAMES, autoOp } from './auto'
import { STROKE_OP_NAMES, strokeOp } from './strokes'
import { pixelOp } from './pixel'
import { LAYER_EXTRA_OP_NAMES, layerExtraOp, shapeLabel } from './layer-extras'
import { LAYER_TOOL_OP_NAMES, layerToolOp } from './layer-tools'
import { frameOp } from './frames'
import { layerStyleOp } from './layer-style'
import { warpOf } from './fields'
import { INFO_OP, setPictureInfo } from './info'
import { NEW_IMAGE_OP, newImage } from './new-image'
import { RECOGNIZE_TEXT_OP, recognizeText, type OcrRead } from './ocr'
import type { Fill } from '../patch'
import type { FilterValues } from '../filters/def'

/** what the ops that need more than pixels get from where they run */
export interface ApplyEnv {
  /** the foreground and background colours (black and white without them) */
  colors?: { foreground: string; background: string }
  /** a dictionary string in the user's language (English without it): new layers' names */
  name?(key: Key): string
  /** a late string (src/late/) in the user's language (English without it): Rotate by angle's step name */
  late?(key: LateKey): string
  /** the model reads pictures (selectDescription) */
  readsPictures?: boolean
  /** the cut-out model: the subject of `picture` as a 0–255 mask of its size */
  subject?(picture: Pixels): Promise<Uint8Array>
  /** the upscale model: `picture` at `scale` times its size (1: enhanced at the same size), alpha 255 */
  upscale?(picture: Pixels, scale: UpscaleScale): Promise<Pixels>
  /** Smart Denoise's model: `picture` at its size with its own alpha */
  denoise?(picture: Pixels): Promise<Pixels>
  /** draws a text into a new layer named after it (one step) */
  text?(doc: PictureDoc, spec: TextSpec): Promise<void>
  /** the text recognizer (recognizeText) */
  ocr?: OcrRead
  /**
   * a library picture by its name from picture_search, or in the app a picture the user
   * attached ("attachment:<index>"), on the command line a picture file; null when there
   * is none, throws when it cannot be used (its message reaches the model)
   */
  library?(name: string): Promise<{ pixels: Pixels; title: string } | null>
  /** the content-aware fill in this thread (spot healing where there is no Worker: `inProcessFill`) */
  fill?: Fill
  /** the filter `src/filters/<name>.ts` on `src`, in the filter worker (the page runs it without one) */
  filter?(name: string, values: FilterValues, src: Pixels): Promise<Pixels>
  /** why an op of this need cannot run here (the catalogue's reason without it) */
  unavailable?(need: Need): string
}

/** what an op did that the caller may not expect */
interface ApplyWarning {
  code: string
  message: string
}

type ApplyResult =
  { summary: string[]; changed: boolean; warnings?: ApplyWarning[] } | { failure: OpFailure }

/** shown before a batch's name in the History panel: "AI: Levels" */
const AI_PREFIX = 'AI' // M: move to the dictionary

type Raw = Record<string, unknown>

const fail = (
  message: string,
  def: OpDef,
  reason: OpFailure['reason'] = 'op_rejected',
  extra: Partial<OpFailure> = {},
) => new OpError(message, reason, { usage: usageOf(def), ...extra })

function hasNeed(env: ApplyEnv, def: OpDef): boolean {
  const need = def.needs!
  if (need === 'model')
    return def.op === 'upscale'
      ? !!env.upscale
      : def.op === 'smartDenoise'
        ? !!env.denoise
        : !!env.subject
  if (need === 'vision') return !!env.readsPictures && !!env.subject
  if (need === 'ocr') return !!env.ocr
  return !!env.text
}

/** rotate's angle: `angle`, or ±90° for `direction` */
const rotateDegrees = (raw: Raw) =>
  raw.angle !== undefined ? (raw.angle as number) : raw.direction === 'left' ? -90 : 90
/**
 * rotate's step name: a multiple of 90° as the Image menu's row; any other angle as Rotate by
 * angle…, a late string in the user's language (not a main dictionary key: the history shows
 * it as given; English on the command line)
 */
function rotateLabel(raw: Raw, env: ApplyEnv): Key {
  const turns: Record<number, Key> = { 90: 'rotateRight', [-90]: 'rotateLeft', 180: 'rotate180' }
  return (
    turns[normal(rotateDegrees(raw))] ?? ((env.late?.('rotateAngle') ?? late.rotateAngle) as Key)
  )
}

/** the history step's name of an op */
function labelOf(def: OpDef, raw: Raw, env: ApplyEnv): Key {
  if (def.op === 'tone' || def.op === 'focusBrush') return raw.mode as Key
  if (def.op === 'flip' || def.op === 'flipLayer')
    return raw.direction === 'vertical' ? 'flipV' : 'flipH'
  if (def.op === 'shapeLayer') return shapeLabel(raw)
  if (def.op === 'rotate') return rotateLabel(raw, env)
  if (def.op === 'upscale') {
    const key = raw.scale === 1 ? 'enhance' : 'upscale'
    return (env.late?.(key) ?? late[key]) as Key
  }
  if (def.op === 'smartDenoise') return (env.late?.('smartDenoise') ?? late.smartDenoise) as Key
  if (def.op === 'editMask' && raw.fill === undefined && !raw.invert && raw.enabled !== undefined)
    return raw.enabled ? 'enableMask' : 'disableMask'
  if (def.op === 'deleteMask' && raw.apply) return 'applyMask'
  if (def.op === 'setLayer')
    return raw.blend !== undefined
      ? 'blendMode'
      : raw.opacity !== undefined
        ? 'stepLayerOpacity'
        : raw.visible === undefined && raw.locked !== undefined
          ? 'stepLayerLock'
          : 'stepLayerVisibility'
  return def.name
}

const hex = (color: string): [number, number, number] => [
  parseInt(color.slice(1, 3), 16),
  parseInt(color.slice(3, 5), 16),
  parseInt(color.slice(5, 7), 16),
]

/** a colour field's hex value, resolving foreground and background */
function colorOf(env: ApplyEnv, color: string): string {
  const colors = env.colors ?? { foreground: '#000000', background: '#ffffff' }
  return color === 'foreground' || color === 'background' ? colors[color] : color
}
const rgbOf = (env: ApplyEnv, color: string) => hex(colorOf(env, color))

/** the active layer itself: paint ops never paint its mask, whatever the paint target */
const pixelLayer = (doc: PictureDoc) => doc.layers[doc.active]!

/** makes `raw.layer` (when given) the active layer, its pixels the target */
function pick(doc: PictureDoc, def: OpDef, raw: Raw): number {
  if (raw.layer === undefined) return doc.active
  const i = raw.layer as number
  if (i >= doc.layers.length)
    throw fail(`layer #${i} does not exist`, def, 'target_not_found', {
      valid_range: [0, doc.layers.length - 1],
    })
  doc.active = i
  doc.target = 'pixels'
  return i
}

function needUnlocked(doc: PictureDoc, def: OpDef): void {
  if (doc.lockedLayer(pixelLayer(doc)))
    throw fail(`layer #${doc.active} is locked: unlock it first`, def)
}

function needPixels(doc: PictureDoc, def: OpDef, editing = true): void {
  const layer = doc.layers[doc.active]!
  if (layer.kind || !layer.pixels.width)
    throw fail(
      `layer #${doc.active} has no pixels (a ${layer.kind ?? 'empty'} layer): choose a pixel layer`,
      def,
    )
  if (editing) needUnlocked(doc, def)
}

/** `render` on the active layer (or its mask) inside the selection, one step named `label` */
function renderOn(doc: PictureDoc, label: Key, render: Render): void {
  const src = doc.layer.pixels
  const dst = blank(src.width, src.height)
  render(src, dst)
  if (doc.selection) masked(src, dst, doc.selection)
  const box = doc.selection
    ? bounds(doc.selection, doc.width, doc.height)
    : [0, 0, doc.width, doc.height]
  if (box) doc.edit(label, (p) => p.data.set(dst.data), doc.layer, [...box])
}

/** `given` over `base`: objects key by key, lists item by item (objects in them merged too) */
function merge(base: unknown, given: unknown): unknown {
  if (Array.isArray(given)) {
    const out = Array.isArray(base) ? [...base] : []
    given.forEach((v, i) => (out[i] = isObject(v) && isObject(out[i]) ? merge(out[i], v) : v))
    return out
  }
  if (isObject(given) && isObject(base)) {
    const out: Raw = { ...base }
    for (const [k, v] of Object.entries(given)) out[k] = merge(out[k], v)
    return out
  }
  return given === undefined ? base : given
}
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)

const fieldsOf = (raw: Raw, ...drop: string[]): Raw =>
  Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'op' && !drop.includes(k)))

/** the selection a select op makes, met with the current one */
function setSelection(doc: PictureDoc, mask: Uint8Array, mode: unknown): void {
  const next = combine(doc.selection, mask, (mode as SelectMode | undefined) ?? 'replace')
  doc.selection = bounds(next, doc.width, doc.height) ? next : null
}

/** a whole-picture box from an op's x, y, width and height, clipped to the picture */
function boxOf(doc: PictureDoc, def: OpDef, raw: Raw): [number, number, number, number] {
  const x0 = Math.max(0, Math.round(raw.x as number))
  const y0 = Math.max(0, Math.round(raw.y as number))
  const x1 = Math.min(doc.width, Math.round((raw.x as number) + (raw.width as number)))
  const y1 = Math.min(doc.height, Math.round((raw.y as number) + (raw.height as number)))
  if (x1 <= x0 || y1 <= y0)
    throw fail(`the box lies outside the ${doc.width} × ${doc.height} picture`, def, 'out_of_range')
  return [x0, y0, x1, y1]
}

/** the subject inside `box` of the visible picture, as a mask of the whole picture */
async function subjectIn(
  doc: PictureDoc,
  env: ApplyEnv,
  box: [number, number, number, number],
): Promise<Uint8Array> {
  const [x0, y0, x1, y1] = box
  const picture = doc.flattenBox(box)
  const found = await env.subject!(picture)
  const mask = new Uint8Array(doc.width * doc.height)
  for (let y = y0; y < y1; y++)
    mask.set(found.subarray((y - y0) * (x1 - x0), (y - y0 + 1) * (x1 - x0)), y * doc.width + x0)
  return mask
}

/** one op, applied; its line for the summary */
async function run(
  doc: PictureDoc,
  def: OpDef,
  raw: Raw,
  env: ApplyEnv,
  warn: (w: ApplyWarning) => void,
): Promise<string> {
  const name = (key: Key) => env.name?.(key) ?? en[key]
  const at = () => `#${doc.active}`
  if (def.op === INFO_OP) return setPictureInfo(doc, raw)
  if (AUTO_OP_NAMES.has(def.op))
    return autoOp(doc, def, raw, {
      pick: () => pick(doc, def, raw),
      needPixels: (editing) => needPixels(doc, def, editing),
      renderOn: (label, render) => renderOn(doc, label, render),
      ...(env.filter ? { filter: env.filter } : {}),
    })
  if (def.op === NEW_IMAGE_OP) return newImage(doc, raw)
  if (def.op === RECOGNIZE_TEXT_OP) return recognizeText(doc, raw, env, (m) => fail(m, def))
  const tool = LAYER_TOOL_OP_NAMES.has(def.op)
  if (tool || LAYER_EXTRA_OP_NAMES.has(def.op))
    return (tool ? layerToolOp : layerExtraOp)(doc, def, raw, {
      pick: () => pick(doc, def, raw),
      needPixels: (editing) => needPixels(doc, def, editing),
      needUnlocked: () => needUnlocked(doc, def),
      color: (color) => colorOf(env, color),
      rgb: (color) => rgbOf(env, color),
      name,
      late: (key) => env.late?.(key) ?? late[key],
      fail: (message, reason) => fail(message, def, reason),
    })
  if (def.group === 'pixel')
    return pixelOp(doc, def, raw, {
      pick: () => pick(doc, def, raw),
      needPixels: () => needPixels(doc, def),
      rgb: (color) => rgbOf(env, color),
      fail: (message, reason) => fail(message, def, reason),
    })
  if (STROKE_OP_NAMES.has(def.op))
    return strokeOp(doc, def, raw, {
      pick: () => pick(doc, def, raw),
      needPixels: () => needPixels(doc, def),
      rgb: (color) => rgbOf(env, color),
      fail: (message, reason) => fail(message, def, reason),
      ...(env.fill ? { fill: env.fill } : {}),
    })
  switch (def.group) {
    case 'adjust': {
      const adjust = adjustmentDef(def.op)!
      pick(doc, def, raw)
      const layer = pixelLayer(doc)
      const held = raw.asLayer ? undefined : layer.adjustment
      if (held && held.id !== adjust.id)
        throw fail(
          `layer #${doc.active} holds the ${held.id} adjustment: use ${held.id} to edit it, or set asLayer to add a new adjustment layer`,
          def,
        )
      const fake = { rgb: (which: 'foreground' | 'background') => rgbOf(env, which) }
      const values = merge(
        held?.values ?? adjust.defaults(fake as never),
        fieldsOf(raw, 'asLayer', 'layer'),
      ) as Raw
      if (raw.asLayer) {
        install(doc)
        addAdjustmentLayer(doc, adjust.id, values, name(adjust.name))
        return `${def.op} layer added as ${at()}`
      }
      if (held) {
        needUnlocked(doc, def)
        setAdjustment(doc, layer, values, adjust.name)
        return `adjustment layer ${at()} changed`
      }
      needPixels(doc, def)
      renderOn(doc, adjust.name, renderOf(adjust, values))
      return `${def.op} on ${at()}`
    }
    case 'filter': {
      const filter = FILTERS.find((f) => f.name === def.op)!
      pick(doc, def, raw)
      needPixels(doc, def)
      renderOn(
        doc,
        filter.name,
        filter.render({
          ...filter.defaults(),
          ...(fieldsOf(raw, 'layer') as Record<string, number>),
        }),
      )
      return `${def.op} on ${at()}`
    }
    case 'frames':
      return frameOp(doc, def, raw, name, (message, reason, extra) =>
        fail(message, def, reason, extra),
      )
    case 'retouch':
      return retouchOp(doc, def, raw, {
        pick: () => pick(doc, def, raw),
        needPixels: () => needPixels(doc, def),
        fail: (message, reason) => fail(message, def, reason),
        ...(env.fill ? { fill: env.fill } : {}),
      })
    case 'layer':
      if (def.op === 'layerStyle')
        return layerStyleOp(doc, raw, {
          pick: () => pick(doc, def, raw),
          fail: (message) => fail(message, def),
        })
      return other(doc, def, raw, env, name, warn)
    default:
      return other(doc, def, raw, env, name, warn)
  }
}

async function other(
  doc: PictureDoc,
  def: OpDef,
  raw: Raw,
  env: ApplyEnv,
  name: (key: Key) => string,
  warn: (w: ApplyWarning) => void,
): Promise<string> {
  const size = () => `${doc.width} × ${doc.height}`
  switch (def.op) {
    case 'crop': {
      const angle = (raw.angle as number | undefined) ?? 0
      const [x0, y0, x1, y1] = angle
        ? [
            Math.round(raw.x as number),
            Math.round(raw.y as number),
            Math.round((raw.x as number) + (raw.width as number)),
            Math.round((raw.y as number) + (raw.height as number)),
          ]
        : boxOf(doc, def, raw)
      const w = x1 - x0
      const h = y1 - y0
      if (w < 1 || h < 1) throw fail('the box is empty', def, 'out_of_range')
      if (w > MAX_SIDE || h > MAX_SIDE)
        throw fail(`at most ${MAX_SIDE} px a side`, def, 'out_of_range')
      doc.resize(w, h, (p) => cropPixels(p, x0, y0, w, h, angle), 'crop')
      return `cropped to ${size()}`
    }
    case 'imageSize': {
      const { width, height, percent } = raw as {
        width?: number
        height?: number
        percent?: number
      }
      // the side given (or the percent) is the master: the other one is rounded from it
      const ratio: Ratio | undefined =
        percent !== undefined
          ? [percent, 100]
          : width === undefined
            ? height === undefined
              ? undefined
              : [height, doc.height]
            : height === undefined
              ? [width, doc.width]
              : undefined
      const w = width ?? ofRatio(doc.width, ratio ?? [1, 1])
      const h = height ?? ofRatio(doc.height, ratio ?? [1, 1])
      if (width === undefined && height === undefined && percent === undefined)
        throw fail('give width, height or percent', def)
      if (w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE)
        throw fail(`${w} × ${h} is out of range (1 to ${MAX_SIDE} px a side)`, def, 'out_of_range')
      imageSize(doc, w, h, ratio, raw.resample as 'smooth' | 'nearest' | undefined)
      return `resized to ${size()}`
    }
    case 'canvasSize': {
      const w = (raw.width as number | undefined) ?? doc.width
      const h = (raw.height as number | undefined) ?? doc.height
      if (raw.width === undefined && raw.height === undefined)
        throw fail('give width, height or both', def)
      const anchor = ANCHORS.indexOf(
        (raw.anchor as (typeof ANCHORS)[number] | undefined) ?? 'center',
      ) as Anchor
      canvasSize(
        doc,
        w,
        h,
        anchor,
        raw.fill === undefined ? undefined : rgbOf(env, raw.fill as string),
      )
      return `canvas ${size()}${raw.fill === undefined ? '' : `, new area ${raw.fill as string}`}`
    }
    case 'flip': {
      turnImage(doc, raw.direction === 'vertical' ? 'flipV' : 'flipH')
      return `flipped ${raw.direction}`
    }
    case 'rotate': {
      if ((raw.direction === undefined) === (raw.angle === undefined))
        throw fail('give direction or angle (not both)', def)
      // Image › Rotate by angle…'s code: a multiple of 90° is the lossless turn
      rotateByAngle(doc, rotateDegrees(raw), rotateLabel(raw, env))
      return `rotated ${raw.angle !== undefined ? `${raw.angle as number}°` : raw.direction}, now ${size()}`
    }
    case 'selectAll':
      doc.selection = new Uint8Array(doc.width * doc.height).fill(255)
      return 'selected all'
    case 'selectNone':
      doc.selection = null
      return 'selection dropped'
    case 'selectInvert': {
      const next = invert(doc.selection, doc.width * doc.height)
      doc.selection = bounds(next, doc.width, doc.height) ? next : null
      return 'selection inverted'
    }
    case 'feather':
      if (!doc.selection) throw fail('there is no selection to feather', def)
      doc.selection = feather(doc.selection, doc.width, doc.height, raw.radius as number)
      return `feathered by ${raw.radius as number} px`
    case 'selectRect':
    case 'selectEllipse': {
      const [x0, y0, x1, y1] = boxOf(doc, def, raw)
      const shape = def.op === 'selectRect' ? rectMask : ellipseMask
      setSelection(doc, shape(doc.width, doc.height, x0, y0, x1, y1), raw.mode)
      return `${def.op === 'selectRect' ? 'rectangle' : 'ellipse'} selected`
    }
    case 'selectColor': {
      const tolerance = (raw.tolerance as number | undefined) ?? 32
      const point = raw.point as [number, number] | undefined
      if (!point && raw.color === undefined) throw fail('give a point or a colour', def)
      const pixels = doc.layer.pixels.width ? doc.layer.pixels : doc.flatten()
      if (
        point &&
        (point[0] < 0 || point[1] < 0 || point[0] >= doc.width || point[1] >= doc.height)
      )
        throw fail(`the point lies outside the ${size()} picture`, def, 'out_of_range')
      const mask = point
        ? selectByColor(pixels, point[0], point[1], tolerance, raw.contiguous !== false)
        : nearColor(pixels, hex(raw.color as string), tolerance)
      setSelection(doc, mask, raw.mode)
      return 'selected by colour'
    }
    case 'selectSubject':
      setSelection(doc, await subjectIn(doc, env, [0, 0, doc.width, doc.height]), raw.mode)
      return doc.selection ? 'subject selected' : 'no subject found'
    case 'selectDescription': {
      let box = raw.box as [number, number, number, number] | undefined
      const points = raw.points as [number, number][] | undefined
      if (!box && !points) throw fail('give the box or the points the model found', def)
      if (!box) {
        const pad = Math.round(Math.min(doc.width, doc.height) * 0.1)
        const xs = points!.map((p) => p[0])
        const ys = points!.map((p) => p[1])
        box = [
          Math.min(...xs) - pad,
          Math.min(...ys) - pad,
          Math.max(...xs) + pad,
          Math.max(...ys) + pad,
        ]
      }
      const clipped: [number, number, number, number] = [
        Math.max(0, Math.floor(box[0])),
        Math.max(0, Math.floor(box[1])),
        Math.min(doc.width, Math.ceil(box[2])),
        Math.min(doc.height, Math.ceil(box[3])),
      ]
      if (clipped[2] <= clipped[0] || clipped[3] <= clipped[1])
        throw fail(`the box lies outside the ${size()} picture`, def, 'out_of_range')
      setSelection(doc, await subjectIn(doc, env, clipped), raw.mode)
      return doc.selection ? 'selected what was described' : 'nothing found there'
    }
    case 'addLayer': {
      const pixels = blank(doc.width, doc.height)
      if (raw.fill !== undefined) fillSelected(pixels, null, rgbOf(env, raw.fill as string))
      const label =
        (raw.name as string | undefined) ??
        name('layerName').replace('{n}', String(doc.layers.length + 1))
      doc.addLayer(pixels, label)
      doc.target = 'pixels'
      return `layer ${JSON.stringify(label)} added as #${doc.active}`
    }
    case 'duplicateLayer':
      pick(doc, def, raw)
      doc.duplicateLayer(doc.active)
      return `duplicated as #${doc.active}`
    case 'deleteLayer': {
      const i = pick(doc, def, raw)
      if (doc.layers.length < 2) throw fail('the last layer stays', def)
      doc.removeLayer(i)
      return `deleted layer #${i}`
    }
    case 'renameLayer': {
      const i = pick(doc, def, raw)
      doc.setLayer(i, { name: raw.name as string })
      return `renamed #${i}`
    }
    case 'moveLayer': {
      pick(doc, def, raw)
      const layer = doc.layers[doc.active]!
      const by = raw.by as number
      for (let n = 0; n < Math.abs(by); n++) {
        const from = doc.layers.indexOf(layer)
        const version = doc.version
        doc.moveLayer(from, from + Math.sign(by))
        if (doc.version === version) break
      }
      return `moved to #${doc.layers.indexOf(layer)}`
    }
    case 'move':
    case 'transform': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const layer = pixelLayer(doc)
      const box: Box | null = doc.selection
        ? bounds(doc.selection, doc.width, doc.height)
        : def.op === 'move'
          ? [0, 0, doc.width, doc.height]
          : contentBox(layer.pixels)
      if (!box) throw fail(`layer #${doc.active} has no opaque pixels to ${def.op}`, def)
      let quad: Quad = boxQuad(box)
      if (def.op === 'move') {
        const dx = (raw.dx as number | undefined) ?? 0
        const dy = (raw.dy as number | undefined) ?? 0
        if (!dx && !dy) throw fail('give dx, dy or both (picture px)', def)
        quad = quad.map(([x, y]) => [x + dx, y + dy]) as Quad
      } else {
        const sx =
          ((raw.scaleX as number | undefined) ?? (raw.scaleY as number | undefined) ?? 100) / 100
        const sy =
          ((raw.scaleY as number | undefined) ?? (raw.scaleX as number | undefined) ?? 100) / 100
        const angle = (raw.angle as number | undefined) ?? 0
        if (sx === 1 && sy === 1 && !(angle % 360))
          throw fail('give scaleX, scaleY or angle: this transform changes nothing', def)
        const about = (raw.center as Point | undefined) ?? [
          (box[0] + box[2]) / 2,
          (box[1] + box[3]) / 2,
        ]
        quad = turnQuad(scaleQuad(quad, sx, sy, about), angle, about)
      }
      let moved: Uint8Array | null = null
      if (!doc.selection && layer.text && !doc.lockedLayer(layer)) {
        // a text layer moved, scaled or turned keeps its text, as the Move tool's (Tools › Text
        // stays editable: a text keeps a transform)
        await import('../text/commit')
        const e = doc.begin(def.name, layer, true)
        if (!e) return ''
        e.touchAll()
        transformPixels(layer.pixels, null, box, quad)
        if (def.op !== 'move' && !shapeMoves.text?.(doc, e, box, quad, layer)) withShape(e, layer)
        doc.commit(e)
      } else
        doc.edit(def.name, (p) => (moved = transformPixels(p, doc.selection, box, quad)), layer)
      const selected = !!doc.selection
      if (selected) doc.selection = moved && bounds(moved, doc.width, doc.height) ? moved : null
      const where = selected ? 'the selection' : `layer #${doc.active}`
      return def.op === 'move'
        ? `moved ${where} by ${(raw.dx as number | undefined) ?? 0}, ${(raw.dy as number | undefined) ?? 0} px`
        : `transformed ${where}`
    }
    case 'setLayer': {
      const i = pick(doc, def, raw)
      const layer = doc.layers[i]!
      // unlocked before the other changes, locked after them: one op may do both
      if (raw.locked === false) doc.setLayer(i, { locked: false })
      // the document ignores these on a locked layer: say so rather than report them set
      if ((raw.opacity !== undefined || raw.blend !== undefined) && doc.lockedLayer(layer))
        throw fail(`layer #${i} is locked: unlock it first (locked: false)`, def)
      if (raw.visible !== undefined) doc.setLayer(i, { visible: raw.visible as boolean })
      if (raw.opacity !== undefined) {
        const percent = raw.opacity as number
        // the other editors take opacity 0..1: 0.5 here is half a percent
        if (percent > 0 && percent < 1)
          warn({
            code: 'opacity_scale',
            message: `opacity is a percent (0-100): ${percent} is ${percent}%; for ${Math.round(percent * 100)}% give ${Math.round(percent * 100)}`,
          })
        doc.setLayer(i, { opacity: percent / 100 })
      }
      if (raw.blend !== undefined) {
        if (raw.blend === 'passThrough' && layer.kind !== 'group')
          throw fail('passThrough is for groups', def)
        install(doc)
        setBlend(doc, i, raw.blend as BlendMode | 'passThrough')
      }
      if (raw.locked === true) doc.setLayer(i, { locked: true })
      return `layer #${i} set`
    }
    case 'groupLayer': {
      pick(doc, def, raw)
      install(doc)
      const groups = doc.layers.filter((l) => l.kind === 'group').length
      groupLayer(
        doc,
        (raw.name as string | undefined) ?? name('groupName').replace('{n}', String(groups + 1)),
      )
      return `grouped into #${doc.active}`
    }
    case 'addMask': {
      const i = pick(doc, def, raw)
      if (doc.layers[i]!.mask) throw fail(`layer #${i} has a mask already`, def)
      install(doc)
      addMask(doc, i)
      // the next ops change the layer's pixels again
      doc.target = 'pixels'
      return `mask added to #${i}`
    }
    case 'editMask': {
      const i = pick(doc, def, raw)
      const layer = doc.layers[i]!
      if (!layer.mask) throw fail(`layer #${i} has no mask: addMask first`, def)
      if (raw.fill === undefined && raw.invert === undefined && raw.enabled === undefined)
        throw fail('give fill, invert or enabled', def)
      install(doc)
      const selection = doc.selection
      // the mask's greys, as the brush paints them with the mask as the target
      if (raw.fill !== undefined) {
        const g = Math.round(((raw.fill as number) / 100) * 255)
        doc.edit('editMask', (p) => fillSelected(p, selection, [g, g, g]), layer.mask)
      }
      if (raw.invert && selection) {
        // a selection that leaves part of the canvas out limits the invert: say so
        let sum = 0
        for (const v of selection) sum += v
        const share = sum / (selection.length * 255)
        if (share < 1)
          warn({
            code: 'mask_invert_in_selection',
            message: `editMask invert acted only inside the current selection (about ${Math.round(share * 100)} % of the canvas); run selectNone before editMask invert to invert the whole mask`,
          })
      }
      if (raw.invert)
        doc.edit(
          'editMask',
          (p) => {
            for (let q = 0; q < p.width * p.height; q++) {
              const a = (selection ? selection[q]! : 255) / 255
              for (let c = q * 4; c < q * 4 + 3; c++)
                p.data[c] = p.data[c]! + (255 - 2 * p.data[c]!) * a
            }
          },
          layer.mask,
        )
      if (raw.enabled !== undefined && layer.mask.visible !== raw.enabled) toggleMask(doc, i)
      doc.target = 'pixels'
      return `mask of #${i} changed`
    }
    case 'deleteMask': {
      const i = pick(doc, def, raw)
      if (!doc.layers[i]!.mask) throw fail(`layer #${i} has no mask`, def)
      install(doc)
      if (raw.apply) applyMask(doc, i)
      else deleteMask(doc, i)
      doc.target = 'pixels'
      return raw.apply ? `mask of #${i} applied` : `mask of #${i} deleted`
    }
    case 'mergeDown': {
      const i = pick(doc, def, raw)
      const count = doc.layers.length
      if (i > 0) doc.mergeDown(i)
      if (doc.layers.length === count)
        throw fail(
          `layer #${i} cannot merge into the layer below it (both must be pixel layers of one group)`,
          def,
        )
      return `merged into #${doc.active}`
    }
    case 'activeLayer':
      pick(doc, def, raw)
      return `#${doc.active} is active`
    case 'fill': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const rgb = rgbOf(env, raw.color as string)
      doc.edit('stepFill', (p) => fillSelected(p, doc.selection, rgb), pixelLayer(doc))
      return `filled #${doc.active}`
    }
    case 'gradient': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const [a, b] = ((raw.colors as string[] | undefined) ?? ['foreground', 'background']).map(
        (c) => rgbOf(env, c),
      )
      const [fx, fy] = raw.from as [number, number]
      const [tx, ty] = raw.to as [number, number]
      const dx = tx - fx
      const dy = ty - fy
      const len2 = dx * dx + dy * dy || 1
      const radial = raw.type === 'radial'
      const sel = doc.selection
      doc.edit(
        'gradient',
        (p) => {
          for (let y = 0; y < p.height; y++)
            for (let x = 0; x < p.width; x++) {
              const q = y * p.width + x
              const w = sel ? sel[q]! / 255 : 1
              if (!w) continue
              const px = x + 0.5 - fx
              const py = y + 0.5 - fy
              const t = Math.min(
                1,
                Math.max(
                  0,
                  radial ? Math.sqrt((px * px + py * py) / len2) : (px * dx + py * dy) / len2,
                ),
              )
              const i = q * 4
              for (let c = 0; c < 3; c++)
                p.data[i + c] =
                  p.data[i + c]! + (a![c]! + (b![c]! - a![c]!) * t - p.data[i + c]!) * w
              p.data[i + 3] = p.data[i + 3]! + (255 - p.data[i + 3]!) * w
            }
        },
        pixelLayer(doc),
      )
      return `gradient on #${doc.active}`
    }
    case 'shape': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const [x0, y0, x1, y1] = boxOf(doc, def, raw)
      const mask = (raw.shape === 'ellipse' ? ellipseMask : rectMask)(
        doc.width,
        doc.height,
        x0,
        y0,
        x1,
        y1,
      )
      const rgb = rgbOf(env, (raw.color as string | undefined) ?? 'foreground')
      doc.edit('shapes', (p) => fillSelected(p, mask, rgb), pixelLayer(doc), [x0, y0, x1, y1])
      return `${raw.shape as string} on #${doc.active}`
    }
    case 'text': {
      const color = (raw.color as string | undefined) ?? 'foreground'
      if ((raw.width === undefined) !== (raw.height === undefined))
        throw fail('paragraph text takes both width and height, or neither', def)
      const frame =
        raw.width === undefined
          ? undefined
          : { width: raw.width as number, height: raw.height as number }
      const warp = warpOf(raw.warp)
      const line = raw.path as [number, number][] | undefined
      const path = line && {
        path: {
          closed: false,
          anchors: line.map(([x, y]) => ({ x, y, in: null, out: null, smooth: false })),
        },
        offset: (raw.pathOffset as number | undefined) ?? 0,
      }
      await env.text!(doc, {
        ...(path ? { path } : {}),
        ...(frame ? { frame } : {}),
        ...(warp ? { warp } : {}),
        x: raw.x as number,
        y: raw.y as number,
        value: raw.text as string,
        font: (raw.font as string | undefined) ?? 'sans-serif',
        size: (raw.size as number | undefined) ?? 48,
        bold: raw.bold === true,
        italic: raw.italic === true,
        underline: raw.underline === true,
        color: colorOf(env, color),
        box: textBoxOf(
          fieldsOf(
            raw,
            'text',
            'x',
            'y',
            'size',
            'color',
            'font',
            'bold',
            'italic',
            'underline',
            'path',
            'pathOffset',
            'width',
            'height',
            'warp',
          ),
        ),
      })
      return `text layer #${doc.active}`
    }
    case 'removeBackground': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const layer = doc.layer
      const mask = await env.subject!(layer.pixels)
      if (!masksAway(layer.pixels, mask))
        throw fail(
          `the cut-out model found no background to remove in #${doc.active}: nothing changed`,
          def,
        )
      let clear = 0
      doc.edit('removeBackground', (p) => void (clear = cutAlpha(p, mask)), layer)
      return `background removed from #${doc.active}: ${Math.round((clear / mask.length) * 100)}% of it transparent`
    }
    case 'blurBackground': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const { pixels } = doc.layer
      const mask = await env.subject!(pixels)
      if (!hasSubject(mask))
        throw fail(`the cut-out model found no subject in #${doc.active}: nothing changed`, def)
      const values = { ...blurBackground.defaults(), ...(fieldsOf(raw, 'layer') as FilterValues) }
      const data = { width: pixels.width, height: pixels.height, data: mask }
      renderOn(doc, 'blurBackground', blurBackground.render(values, data))
      return `${raw.blurSubject ? 'subject' : 'background'} blurred in #${doc.active}`
    }
    case 'upscale': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const scale = raw.scale as UpscaleScale
      if (doc.width * scale > MAX_SIDE || doc.height * scale > MAX_SIDE)
        throw fail(
          `${doc.width * scale} × ${doc.height * scale} is too large: at most ${MAX_SIDE} px a side`,
          def,
          'out_of_range',
        )
      // the stack's layer, never its mask when the mask is the paint target
      const layer = doc.layers[doc.active]!
      const result = await env.upscale!(layer.pixels, scale)
      // with the menu command's chunk, loaded on use (apps/web/config/shared-helpers.ts, upscaleParts);
      // the batch's group makes its steps one
      const { upscaleSteps } = await import('../size/upscale')
      upscaleSteps(doc, layer, scale, result, labelOf(def, raw, env))
      return scale === 1
        ? `#${doc.active} enhanced`
        : `upscaled ${scale}×: now ${doc.width} × ${doc.height}`
    }
    case 'smartDenoise': {
      pick(doc, def, raw)
      needPixels(doc, def)
      const layer = doc.layers[doc.active]!
      const keepGrain = (raw.keepGrain as number | undefined) ?? 0
      const result = await env.denoise!(layer.pixels)
      // the same mix and step as the Filter menu's, from the menu command's chunk
      const { denoiseMix, upscaleSteps } = await import('../size/upscale')
      denoiseMix(layer.pixels, result, keepGrain, doc.selection)
      upscaleSteps(doc, layer, 1, result, labelOf(def, raw, env))
      return `#${doc.active} denoised${doc.selection ? ' inside the selection' : ''}${keepGrain ? `, ${keepGrain}% grain kept` : ''}`
    }
    case 'insertPicture': {
      // an attached picture that cannot be used says why (its reader's message)
      const found = await env.library!(raw.name as string).catch((err: unknown) => {
        throw fail(err instanceof Error ? err.message : String(err), def)
      })
      if (!found)
        throw fail(
          `no library picture "${raw.name as string}": use a name from picture_search`,
          def,
          'target_not_found',
        )
      doc.addLayer(fitInto(found.pixels, doc.width, doc.height), found.title, 'libraryInsert')
      doc.target = 'pixels'
      return `picture ${JSON.stringify(found.title)} added as #${doc.active}`
    }
  }
  throw fail(`op ${def.op} is not supported`, def)
}

/** checks the whole batch, then applies it as one undo step; nothing changes when an op is rejected */
export async function applyImageOps(
  doc: PictureDoc,
  given: unknown,
  env: ApplyEnv = {},
): Promise<ApplyResult> {
  // another casing or an alias is read as the canonical op (docs/spec/agent-editors.md, Op aliases)
  const ops = normalizeOps(opAliasIndex(imageOpCatalogBody().ops), given)
  if (!Array.isArray(ops) || !ops.length)
    return {
      failure: {
        index: 0,
        op: '?',
        error: 'ops must be a non-empty list of ops',
        reason: 'op_rejected',
      },
    }
  const defs: OpDef[] = []
  let index = 0
  const failure = (err: OpError): ApplyResult => ({
    failure: {
      index,
      op: String((ops[index] as Raw | null)?.op ?? '?'),
      error: err.message,
      reason: err.reason,
      ...err.extra,
    },
  })
  try {
    for (; index < ops.length; index++) {
      const def = validateOp(ops[index])
      if (def.op === NEW_IMAGE_OP && index) throw fail('newImage comes first in a batch', def)
      if (def.needs && !hasNeed(env, def))
        throw fail(`${def.op} ${env.unavailable?.(def.needs) ?? needText(def.needs)}`, def)
      defs.push(def)
    }
  } catch (err) {
    if (err instanceof OpError) return failure(err)
    throw err
  }
  const summary: string[] = []
  const warnings: ApplyWarning[] = []
  try {
    index = 0
    const step = await doc.group(
      labelOf(defs[0]!, ops[0] as Raw, env),
      async () => {
        for (; index < ops.length; index++)
          summary.push(
            await run(doc, defs[index]!, ops[index] as Raw, env, (w) => warnings.push(w)),
          )
      },
      AI_PREFIX,
    )
    return { summary, changed: !!step, ...(warnings.length ? { warnings } : {}) }
  } catch (err) {
    if (err instanceof OpError) return failure(err)
    throw err
  }
}
