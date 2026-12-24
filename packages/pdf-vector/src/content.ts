// SPDX-License-Identifier: Apache-2.0
// What PDFium's public API does not say about a page object: a pattern or shading fill, the
// blend mode, the miter limit, which clips are even-odd, whether its layer is hidden, and what
// cannot be imported (docs/spec/svg-editor.md, Import of .ai and PDF). The page's content
// streams are read with pdf-lib into one paint event per object PDFium makes, in the same
// order, so convert.ts pairs them by kind.
import {
  decodePDFRawStream,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  type PDFObject,
} from 'pdf-lib'
import { pagesByCode } from './codes'
import { apply, compose, IDENTITY, invert, type Matrix } from './matrix'

export interface GradientSpec {
  type: 'linear' | 'radial'
  /** axial x0 y0 x1 y1; radial x0 y0 r0 x1 y1 r1, in the gradient's space */
  coords: number[]
  /** gradient space → the space of the content stream (of the form) it paints in */
  matrix: Matrix
  stops: { offset: number; color: string }[]
  /** whether the first and the last colour go on past the ends */
  extend: [boolean, boolean]
  /** it has a `Background` or a `BBox`, which a gradient cannot say */
  simplified?: true
}

/** a pattern or shading paint: a gradient, or what it is when it cannot be one */
export type Paint = { gradient: GradientSpec } | { leftOut: 'pattern' | 'mesh' }

export interface PaintEvent {
  kind: 'path' | 'text' | 'image' | 'form' | 'shading'
  fill?: Paint
  stroke?: Paint
  /** a `sh` operator's shading */
  shading?: Paint
  /** an ExtGState blend mode as CSS names it (`multiply`), absent for Normal */
  blend?: string
  /** the fill opacity (`ca`): what a picture, a shading or a transparency group is drawn with */
  alpha?: number
  /** user space → the space of its content stream (of the form), as PDFium's matrices */
  ctm: Matrix
  miterLimit: number
  /** where the even-odd clips in force start, in the content stream's space */
  evenOddClips: readonly Point[]
  /** in a layer that is off, so not to be seen */
  hidden?: true
  /** the `SvgPage.warnings` codes of what is not drawn right */
  notes?: string[]
  /** a form's own events */
  children?: PaintEvent[]
  /** a form that is a transparency group; an isolated one's blend modes stop at it */
  group?: 'open' | 'isolated'
}

type Point = readonly [number, number]

// a DeviceN colour has a component per ink, 32 at most (PDF, Annex C)
const COMPONENTS_MAX = 32
// more stops than any drawn gradient has
const BOUNDS_MAX = 256
const NESTING_MAX = 8
/** what a paint event, a saved state or a function costs beside its text, in characters */
const ITEM_COST = 100

/** Past the import's paint work (convert.ts, DEFAULT_BUDGET). */
class PaintLimitError extends Error {}

/** One import's paint work in decoded characters, whatever a small file expands to. */
class PaintWork {
  constructor(public left: number) {}

  spend(cost: number): void {
    this.left -= cost
    if (this.left < 0) throw new PaintLimitError()
  }

  /** a stream decoded, each filter's output stopped at the work that is left */
  decode(stream: PDFRawStream): Uint8Array {
    const decoder = decodePDFRawStream(stream)
    const max = this.left
    // pdf-lib decodes without a limit, a whole Flate block at a time: its buffers are the
    // one place every filter grows through
    type Filter = { ensureBuffer?(size: number): Uint8Array; stream?: Filter }
    for (let filter = decoder as unknown as Filter | undefined; filter; filter = filter.stream) {
      const grow = filter.ensureBuffer?.bind(filter)
      if (grow)
        filter.ensureBuffer = (size) => {
          if (size > max) throw new PaintLimitError()
          return grow(size)
        }
    }
    const bytes = decoder.decode()
    this.spend(bytes.length)
    return bytes
  }

  text(stream: PDFRawStream): string {
    return new TextDecoder('latin1').decode(this.decode(stream))
  }
}
// a form drawing itself, or a crafted chain, stops here (convert.ts has the same depth)
const FORM_DEPTH_MAX = 32
const BLEND_MODES = new Set([
  'Multiply',
  'Screen',
  'Overlay',
  'Darken',
  'Lighten',
  'ColorDodge',
  'ColorBurn',
  'HardLight',
  'SoftLight',
  'Difference',
  'Exclusion',
  'Hue',
  'Saturation',
  'Color',
  'Luminosity',
])

export interface ContentReading {
  events: Map<number, PaintEvent[] | 'large'>
  /** the pages with text whose fonts name their codes (codes.ts), in `codedPages`' order */
  byCode?: Uint8Array
  codedPages: number[]
}

/**
 * Each page's paint events, `'large'` for a page past `characters` of paint work (all pages
 * together), and nothing for a page pdf-lib cannot read; null when it cannot read the file
 * (damaged, or encrypted: its streams are ciphertext here).
 */
export async function readPaintEvents(
  bytes: Uint8Array,
  pages: readonly number[] | undefined,
  characters: number,
): Promise<ContentReading | null> {
  const events = new Map<number, PaintEvent[] | 'large'>()
  const work = new PaintWork(characters)
  let doc: PDFDocument
  let all: ReturnType<PDFDocument['getPages']>
  let isHidden: LayerTest
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
    if (doc.isEncrypted) return null
    all = doc.getPages()
    isHidden = hiddenLayers(doc)
  } catch {
    return null
  }
  for (const index of pages ?? all.map((_, i) => i)) {
    const page = all[index]
    if (!page) continue
    try {
      const resources = page.node.normalizedEntries().Resources
      const contents = page.node.Contents()
      const streams =
        contents instanceof PDFArray
          ? contents.asArray().map((ref) => doc.context.lookup(ref))
          : [contents]
      const text = streams.map((s) => (s instanceof PDFRawStream ? work.text(s) : '')).join('\n')
      events.set(index, new Reader(doc, resources, work, isHidden).read(text, 0, START))
    } catch (error) {
      // a damaged stream: the page imports without these extras
      if (error instanceof PaintLimitError) events.set(index, 'large')
    }
  }
  const codedPages = [...events].filter(([, e]) => e !== 'large' && hasText(e)).map(([i]) => i)
  if (!codedPages.length) return { events, codedPages }
  try {
    const copying = new PaintWork(characters)
    const byCode = await pagesByCode(doc, codedPages, (stream) => copying.text(stream))
    return { events, codedPages, byCode }
  } catch {
    // its text is then left out with the note
    return { events, codedPages: [] }
  }
}

const hasText = (events: readonly PaintEvent[] = []): boolean =>
  events.some((e) => e.kind === 'text' || hasText(e.children))

type LayerTest = (layer: PDFObject | undefined) => boolean

/** Whether a layer (OCG) or a rule over layers (OCMD) is off as the file opens (PDF 8.11.4). */
function hiddenLayers(doc: PDFDocument): LayerTest {
  const get = (dict: PDFObject | undefined, key: string) =>
    dict instanceof PDFDict ? doc.context.lookup(dict.get(PDFName.of(key))) : undefined
  const list = (value: PDFObject | undefined) =>
    value instanceof PDFArray ? value.asArray().map((v) => doc.context.lookup(v)) : []
  const config = get(get(doc.catalog, 'OCProperties'), 'D')
  const on = new Set(list(get(config, 'ON')))
  const off = new Set(list(get(config, 'OFF')))
  const startsOff = get(config, 'BaseState') === PDFName.of('OFF')
  const isOff = (layer: PDFObject | undefined) => off.has(layer) || (startsOff && !on.has(layer))
  return (layer) => {
    if (!layer) return false
    if (get(layer, 'Type') !== PDFName.of('OCMD')) return isOff(layer)
    const groups = get(layer, 'OCGs')
    const states = (groups instanceof PDFArray ? list(groups) : groups ? [groups] : []).map(isOff)
    if (!states.length) return false
    const policy = get(layer, 'P')
    if (policy === PDFName.of('AllOn')) return states.includes(true)
    if (policy === PDFName.of('AnyOff')) return !states.includes(true)
    if (policy === PDFName.of('AllOff')) return states.includes(false)
    return !states.includes(false)
  }
}

/** the part of the graphics state (PDF 8.4) that PDFium's objects do not carry */
interface State {
  fill?: Paint
  stroke?: Paint
  blend?: string
  alpha?: number
  masked?: true
  ctm: Matrix
  miterLimit: number
  textMode: number
  evenOddClips: readonly Point[]
  /** text is part of the clip, which PDFium's clip paths do not hold */
  textClip?: true
}

const START: State = { ctm: IDENTITY, miterLimit: 10, textMode: 0, evenOddClips: [] }

const PAINT_OPS = new Set(['f', 'F', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*'])
const SEGMENT_OPS = new Set(['l', 'c', 'v', 'y', 're'])
const TEXT_OPS = new Set(['Tj', 'TJ', "'", '"'])
const FILL_OPS = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*'])
const STROKE_OPS = new Set(['S', 's', 'B', 'B*', 'b', 'b*'])

class Reader {
  constructor(
    private readonly doc: PDFDocument,
    private readonly resources: PDFDict | undefined,
    private readonly work: PaintWork,
    private readonly isHidden: LayerTest,
  ) {}

  private get(dict: PDFDict | undefined, key: string): PDFObject | undefined {
    const value = dict?.get(PDFName.of(key))
    return value === undefined ? undefined : this.doc.context.lookup(value)
  }

  private dictOf(value: PDFObject | undefined): PDFDict | undefined {
    if (value instanceof PDFRawStream) return value.dict
    return value instanceof PDFDict ? value : undefined
  }

  private resource(kind: string, name: string): PDFObject | undefined {
    return this.get(this.dictOf(this.get(this.resources, kind)), name)
  }

  read(content: string, depth: number, initial: State): PaintEvent[] {
    const events: PaintEvent[] = []
    const stack: State[] = []
    let state = initial
    // the last six operands, all any operator read here has
    let args: string[] = []
    const numbers = (count: number) => args.slice(-count).map((v) => Number(v) || 0)
    const name = () => (args.at(-1)?.startsWith('/') ? args.at(-1)!.slice(1) : undefined)
    // marked content, each entry with those around it
    const hidden: boolean[] = []
    // the path being built: where it starts, whether it has a segment, how it will clip
    let start: Point = [0, 0]
    let drawn = false
    let clip: 'W' | 'W*' | undefined
    let textClips = false
    const add = (kind: PaintEvent['kind'], more: Partial<PaintEvent> = {}, seen = state) => {
      this.work.spend(ITEM_COST)
      const notes = [
        ...(more.notes ?? []),
        ...(seen.masked ? ['mask'] : []),
        ...(seen.textClip ? ['simplified'] : []),
      ]
      events.push({
        kind,
        ctm: seen.ctm,
        miterLimit: seen.miterLimit,
        evenOddClips: seen.evenOddClips,
        ...(seen.blend ? { blend: seen.blend } : {}),
        ...(seen.alpha !== undefined && seen.alpha < 1 ? { alpha: seen.alpha } : {}),
        ...more,
        ...(hidden.at(-1) || more.hidden ? { hidden: true } : {}),
        ...(notes.length ? { notes } : {}),
      })
    }
    // a picture that is a stencil is painted with the fill, which a pattern cannot be here
    const stencil = () => (state.fill ? { notes: ['pattern'] } : {})
    for (const token of tokens(content)) {
      if (token.type !== 'op') {
        args.push(token.value)
        if (args.length > 6) args.shift()
        continue
      }
      const op = token.value
      if (op === 'q') {
        this.work.spend(ITEM_COST)
        stack.push(state)
      } else if (op === 'Q') state = stack.pop() ?? state
      else if (op === 'cm') {
        const matrix = numbers(6)
        if (matrix.length === 6)
          state = { ...state, ctm: compose(state.ctm, matrix as unknown as Matrix) }
      } else if (op === 'M') state = { ...state, miterLimit: numbers(1)[0] ?? 10 }
      else if (op === 'Tr') state = { ...state, textMode: numbers(1)[0] ?? 0 }
      else if (op === 'BDC' || op === 'BMC') {
        const layer = op === 'BDC' && args.at(-2) === '/OC' ? name() : undefined
        hidden.push(
          hidden.at(-1) ||
            (layer !== undefined && this.isHidden(this.resource('Properties', layer))),
        )
      } else if (op === 'EMC') hidden.pop()
      else if (op === 'cs') state = { ...state, fill: undefined }
      else if (op === 'CS') state = { ...state, stroke: undefined }
      else if (op === 'scn' || op === 'SCN') {
        const pattern = name()
        const paint = pattern === undefined ? undefined : this.pattern(pattern, initial.ctm)
        state = op === 'scn' ? { ...state, fill: paint } : { ...state, stroke: paint }
      } else if (['g', 'rg', 'k', 'sc'].includes(op)) state = { ...state, fill: undefined }
      else if (['G', 'RG', 'K', 'SC'].includes(op)) state = { ...state, stroke: undefined }
      else if (op === 'gs' && name() !== undefined) state = { ...state, ...this.extGState(name()!) }
      else if (op === 'm') {
        const [x, y] = numbers(2)
        if (!drawn) start = apply(state.ctm, x ?? 0, y ?? 0)
      } else if (SEGMENT_OPS.has(op)) {
        const [x, y] = numbers(4)
        if (!drawn && op === 're') start = apply(state.ctm, x ?? 0, y ?? 0)
        drawn = true
      } else if (op === 'W' || op === 'W*') clip = op
      else if (PAINT_OPS.has(op) || op === 'n') {
        // a path of only movetos makes no PDFium object
        if (op !== 'n' && drawn)
          add('path', {
            ...(FILL_OPS.has(op) && state.fill ? { fill: state.fill } : {}),
            ...(STROKE_OPS.has(op) && state.stroke ? { stroke: state.stroke } : {}),
          })
        if (clip === 'W*') {
          this.work.spend(ITEM_COST + state.evenOddClips.length)
          state = { ...state, evenOddClips: [...state.evenOddClips, start] }
        }
        clip = undefined
        drawn = false
      } else if (op === 'ET') {
        // the text of modes 4 to 7 joins the clip when its text object ends (PDF 9.3.6)
        if (textClips) state = { ...state, textClip: true }
        textClips = false
      } else if (TEXT_OPS.has(op)) {
        if (args.length && args.at(-1) !== '') {
          textClips ||= state.textMode >= 4
          add('text', {
            ...(state.fill ? { fill: state.fill } : {}),
            ...(state.stroke ? { stroke: state.stroke } : {}),
          })
        }
      } else if (op === 'BI') add('image', stencil())
      else if (op === 'sh' && name() !== undefined) {
        const value = this.resource('Shading', name()!)
        // PDFium makes no object for a shading it cannot load
        if (numberOf(this.get(this.dictOf(value), 'ShadingType')) !== undefined)
          add('shading', { shading: this.shadingPaint(value, state.ctm) })
      } else if (op === 'Do' && name() !== undefined) {
        const xobject = this.resource('XObject', name()!)
        const dict = this.dictOf(xobject)
        const subtype = this.get(dict, 'Subtype')
        const off = this.isHidden(this.get(dict, 'OC')) ? { hidden: true as const } : {}
        if (subtype === PDFName.of('Image')) {
          const isStencil = this.isTrue(dict, 'ImageMask')
          add('image', { ...(isStencil ? stencil() : {}), ...off })
        } else if (subtype === PDFName.of('Form') && xobject instanceof PDFRawStream) {
          const { event, seen } = this.form(xobject, depth, state)
          add('form', { ...event, ...off }, seen)
        }
      }
      args = []
    }
    return events
  }

  /**
   * A form draws in the graphics state at its Do (PDF 8.10.1), and only a transparency group
   * takes the opacity, blend mode and soft mask as a whole (11.6.6): in any other form each
   * object takes them, so the form itself does not.
   */
  private form(
    xobject: PDFRawStream,
    depth: number,
    state: State,
  ): { event: Partial<PaintEvent>; seen: State } {
    const plain = { alpha: undefined, blend: undefined, masked: undefined }
    const groupDict = this.dictOf(this.get(xobject.dict, 'Group'))
    const isGroup = this.get(groupDict, 'S') === PDFName.of('Transparency')
    const back = invert(state.ctm)
    // a pattern set outside the form stays where it is on the page
    const carried = (paint: Paint | undefined): Paint | undefined =>
      paint && 'gradient' in paint && back
        ? { gradient: { ...paint.gradient, matrix: compose(back, paint.gradient.matrix) } }
        : paint
    const own = this.dictOf(this.get(xobject.dict, 'Resources'))
    const children =
      depth < FORM_DEPTH_MAX
        ? new Reader(this.doc, own ?? this.resources, this.work, this.isHidden).read(
            this.work.text(xobject),
            depth + 1,
            {
              ...state,
              ...(isGroup ? plain : {}),
              fill: carried(state.fill),
              stroke: carried(state.stroke),
              ctm: matrixOf(this.get(xobject.dict, 'Matrix')),
              evenOddClips: [],
              textClip: undefined,
            },
          )
        : []
    const knocksOut = this.isTrue(groupDict, 'K') && children.length > 1
    return {
      event: {
        children,
        ...(isGroup ? { group: this.isTrue(groupDict, 'I') ? 'isolated' : 'open' } : {}),
        ...(knocksOut ? { notes: ['simplified'] } : {}),
      },
      seen: isGroup ? state : { ...state, ...plain },
    }
  }

  private isTrue(dict: PDFDict | undefined, key: string): boolean {
    const value = this.get(dict, key)
    return value instanceof PDFBool && value.asBoolean()
  }

  private extGState(name: string): Partial<State> {
    const dict = this.dictOf(this.resource('ExtGState', name))
    const out: Partial<State> = {}
    let bm = this.get(dict, 'BM')
    if (bm instanceof PDFArray) bm = this.doc.context.lookup(bm.get(0))
    if (bm instanceof PDFName) {
      const mode = bm.decodeText()
      out.blend = BLEND_MODES.has(mode)
        ? mode.replace(/(?<=[a-z])(?=[A-Z])/g, '-').toLowerCase()
        : undefined
    }
    const ca = this.get(dict, 'ca')
    if (ca instanceof PDFNumber) out.alpha = ca.asNumber()
    const miter = numberOf(this.get(dict, 'ML'))
    if (miter !== undefined) out.miterLimit = miter
    const mask = this.get(dict, 'SMask')
    // `/None` turns a mask off; a dictionary (luminosity or alpha) turns one on
    if (mask instanceof PDFName) out.masked = undefined
    else if (mask instanceof PDFDict) out.masked = true
    return out
  }

  /** `space`: the content stream's own, which a pattern's Matrix maps to (PDF 8.7.3.1) */
  private pattern(name: string, space: Matrix): Paint {
    const pattern = this.resource('Pattern', name)
    const dict = this.dictOf(pattern)
    if (numberOf(this.get(dict, 'PatternType')) !== 2) return { leftOut: 'pattern' }
    const matrix = compose(space, matrixOf(this.get(dict, 'Matrix')))
    const shading = this.dictOf(this.get(dict, 'Shading'))
    const paint = this.shadingPaint(shading, matrix)
    // `sh` paints no Background
    return 'gradient' in paint && this.get(shading, 'Background')
      ? { gradient: { ...paint.gradient, simplified: true } }
      : paint
  }

  private shadingPaint(value: PDFObject | undefined, matrix: Matrix): Paint {
    const dict = this.dictOf(value)
    const type = numberOf(this.get(dict, 'ShadingType'))
    if (type !== 2 && type !== 3) return { leftOut: type && type >= 4 ? 'mesh' : 'pattern' }
    const coords = this.numbers(this.get(dict, 'Coords'))
    const domain = this.numbers(this.get(dict, 'Domain'))
    const [t0, t1] = domain.length === 2 ? domain : [0, 1]
    const fn = this.functionOf(this.get(dict, 'Function'))
    const toRgb = this.colourSpace(this.get(dict, 'ColorSpace'))
    if (!fn || !toRgb || coords.length !== (type === 2 ? 4 : 6)) return { leftOut: 'pattern' }
    const stops: GradientSpec['stops'] = []
    const inner = fn.breaks.map((b) => (b - t0!) / (t1! - t0! || 1)).sort((a, b) => a - b)
    const breaks = [0, ...inner, 1]
    for (let i = 0; i < breaks.length - 1; i++)
      for (let j = 0; j < 4; j++) {
        const offset = breaks[i]! + ((breaks[i + 1]! - breaks[i]!) * j) / 4
        if (offset >= 0 && offset <= 1)
          stops.push({ offset, color: toRgb(fn.at(t0! + offset * (t1! - t0!))) })
      }
    stops.push({ offset: 1, color: toRgb(fn.at(t1!)) })
    const extend = this.get(dict, 'Extend')
    const goesOn = (end: number) => {
      const value = extend instanceof PDFArray ? this.doc.context.lookup(extend.get(end)) : null
      return value instanceof PDFBool && value.asBoolean()
    }
    return {
      gradient: {
        type: type === 2 ? 'linear' : 'radial',
        coords,
        matrix,
        stops,
        extend: [goesOn(0), goesOn(1)],
        ...(this.get(dict, 'BBox') ? { simplified: true } : {}),
      },
    }
  }

  private numbers(value: PDFObject | undefined): number[] {
    if (!(value instanceof PDFArray)) return []
    this.work.spend(value.size())
    return value.asArray().map((v) => numberOf(this.doc.context.lookup(v)) ?? 0)
  }

  /** a PDF function of one input: types 0 (sampled), 2 (exponential) and 3 (stitching) */
  private functionOf(
    value: PDFObject | undefined,
    depth = 0,
  ): { at(t: number): number[]; breaks: number[] } | null {
    if (depth > NESTING_MAX) return null
    this.work.spend(ITEM_COST)
    if (value instanceof PDFArray) {
      if (value.size() > COMPONENTS_MAX) return null
      // one function per colour component
      const parts = value
        .asArray()
        .map((v) => this.functionOf(this.doc.context.lookup(v), depth + 1))
      if (parts.some((p) => !p)) return null
      return {
        at: (t) => parts.flatMap((p) => p!.at(t)),
        breaks: [...new Set(parts.flatMap((p) => p!.breaks))].slice(0, BOUNDS_MAX),
      }
    }
    const dict = this.dictOf(value)
    const type = numberOf(this.get(dict, 'FunctionType'))
    const domain = this.numbers(this.get(dict, 'Domain'))
    const [d0, d1] = domain.length >= 2 ? domain : [0, 1]
    const clampT = (t: number) => Math.min(Math.max(t, Math.min(d0!, d1!)), Math.max(d0!, d1!))
    if (type === 2) {
      const c0 = this.numbers(this.get(dict, 'C0'))
      const c1 = this.numbers(this.get(dict, 'C1'))
      const from = c0.length ? c0 : [0]
      const to = c1.length ? c1 : [1]
      if (from.length > COMPONENTS_MAX) return null
      const n = numberOf(this.get(dict, 'N')) ?? 1
      return {
        at: (t) => {
          const x = Math.pow(clampT(t), n)
          return from.map((c, i) => c + x * ((to[i] ?? c) - c))
        },
        breaks: [],
      }
    }
    if (type === 3) {
      const fns = this.get(dict, 'Functions')
      if (!(fns instanceof PDFArray) || fns.size() > BOUNDS_MAX) return null
      const parts = fns.asArray().map((v) => this.functionOf(this.doc.context.lookup(v), depth + 1))
      if (parts.some((p) => !p)) return null
      const bounds = this.numbers(this.get(dict, 'Bounds')).slice(0, parts.length - 1)
      const encode = this.numbers(this.get(dict, 'Encode'))
      return {
        at: (raw) => {
          const t = clampT(raw)
          let i = bounds.findIndex((b) => t < b)
          if (i < 0) i = parts.length - 1
          const lo = i === 0 ? d0! : bounds[i - 1]!
          const hi = i === parts.length - 1 ? d1! : bounds[i]!
          const [e0, e1] = [encode[2 * i] ?? 0, encode[2 * i + 1] ?? 1]
          return parts[i]!.at(e0 + ((t - lo) / (hi - lo || 1)) * (e1 - e0))
        },
        breaks: bounds,
      }
    }
    if (type === 0 && value instanceof PDFRawStream) {
      const size = this.numbers(this.get(dict, 'Size'))[0] ?? 0
      const bits = numberOf(this.get(dict, 'BitsPerSample')) ?? 8
      const range = this.numbers(this.get(dict, 'Range'))
      const outputs = range.length / 2
      if (size < 1 || (bits !== 8 && bits !== 16) || outputs < 1) return null
      if (outputs > COMPONENTS_MAX) return null
      const data = this.work.decode(value)
      const max = 2 ** bits - 1
      const sample = (index: number, k: number) => {
        const at = (index * outputs + k) * (bits / 8)
        const raw = bits === 8 ? (data[at] ?? 0) : ((data[at] ?? 0) << 8) | (data[at + 1] ?? 0)
        return range[2 * k]! + (raw / max) * (range[2 * k + 1]! - range[2 * k]!)
      }
      return {
        at: (t) => {
          const x = ((clampT(t) - d0!) / (d1! - d0! || 1)) * (size - 1)
          const i = Math.min(Math.floor(x), size - 2)
          const f = size > 1 ? x - Math.max(i, 0) : 0
          return Array.from({ length: outputs }, (_, k) =>
            size > 1
              ? sample(Math.max(i, 0), k) * (1 - f) + sample(Math.max(i, 0) + 1, k) * f
              : sample(0, k),
          )
        },
        // a gradient of many colours in one table: enough stops to follow it
        breaks:
          size > 5 ? Array.from({ length: 15 }, (_, i) => d0! + ((d1! - d0!) * (i + 1)) / 16) : [],
      }
    }
    return null
  }

  /** a colour space's components as `#rrggbb`, or null for one not read here */
  private colourSpace(value: PDFObject | undefined, depth = 0): ((c: number[]) => string) | null {
    const name = value instanceof PDFName ? value.decodeText() : undefined
    if (name === 'DeviceRGB' || name === 'CalRGB') return rgb
    if (name === 'DeviceGray' || name === 'CalGray') return (c) => rgb([c[0]!, c[0]!, c[0]!])
    if (name === 'DeviceCMYK') return cmyk
    if (!(value instanceof PDFArray) || depth > NESTING_MAX) return null
    const family = this.doc.context.lookup(value.get(0))
    const kind = family instanceof PDFName ? family.decodeText() : ''
    if (kind === 'CalRGB') return rgb
    if (kind === 'CalGray') return (c) => rgb([c[0]!, c[0]!, c[0]!])
    if (kind === 'ICCBased') {
      const n = numberOf(this.get(this.dictOf(this.doc.context.lookup(value.get(1))), 'N'))
      return n === 3 ? rgb : n === 1 ? (c) => rgb([c[0]!, c[0]!, c[0]!]) : n === 4 ? cmyk : null
    }
    if (kind === 'Separation' || kind === 'DeviceN') {
      // a spot colour through its tint transform into the alternate space
      const alternate = this.colourSpace(this.doc.context.lookup(value.get(2)), depth + 1)
      const tint = this.functionOf(this.doc.context.lookup(value.get(3)))
      return alternate && tint ? (c) => alternate(tint.at(c[0] ?? 0)) : null
    }
    return null
  }
}

const byte = (v: number) =>
  Math.round(Math.min(Math.max(v, 0), 1) * 255)
    .toString(16)
    .padStart(2, '0')
const rgb = (c: number[]) => `#${byte(c[0] ?? 0)}${byte(c[1] ?? 0)}${byte(c[2] ?? 0)}`
// the plain device conversion (PDF 10.3.5); no colour management
const cmyk = (c: number[]) => {
  const [cy, m, y, k] = [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0, c[3] ?? 0]
  return rgb([(1 - cy) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)])
}

function numberOf(value: PDFObject | undefined): number | undefined {
  return value instanceof PDFNumber ? value.asNumber() : undefined
}

function matrixOf(value: PDFObject | undefined): Matrix {
  if (!(value instanceof PDFArray) || value.size() !== 6) return IDENTITY
  return value.asArray().map((v) => numberOf(v) ?? 0) as unknown as Matrix
}

type Token = { type: 'op' | 'operand'; value: string }

const WHITE = /[\0\t\n\f\r ]/
const DELIM = /[()<>[\]{}/%]/
const INLINE_END = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g

/**
 * A content stream's operators and operands. Names keep their `/` (`#xx` decoded), numbers
 * are as written; every other operand (strings, arrays, dictionaries) is a `0`, except that an empty string, or an array with no string in it that is not empty, is `''`:
 * PDFium shows no text for it.
 */
function* tokens(s: string): Generator<Token> {
  let i = 0
  let nest = 0
  let arrayText = false
  const operand = (value: string): Token => ({ type: 'operand', value })
  while (i < s.length) {
    const ch = s[i]!
    if (WHITE.test(ch)) i++
    else if (ch === '%') while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++
    else if (ch === '(') {
      const start = i
      let depth = 0
      for (; i < s.length; i++) {
        if (s[i] === '\\') i++
        else if (s[i] === '(') depth++
        else if (s[i] === ')' && --depth === 0) break
      }
      i++
      const empty = i - start <= 2
      if (!empty) arrayText = true
      if (!nest) yield operand(empty ? '' : '0')
    } else if (ch === '<' && s[i + 1] === '<') {
      nest++
      i += 2
    } else if (ch === '>' && s[i + 1] === '>') {
      nest = Math.max(0, nest - 1)
      i += 2
      if (!nest) yield operand('0')
    } else if (ch === '<') {
      const start = i
      i = s.indexOf('>', i) + 1 || s.length
      const empty = !/[0-9a-fA-F]/.test(s.slice(start + 1, i - 1))
      if (!empty) arrayText = true
      if (!nest) yield operand(empty ? '' : '0')
    } else if (ch === '[') {
      if (!nest) arrayText = false
      nest++
      i++
    } else if (ch === ']') {
      nest = Math.max(0, nest - 1)
      i++
      if (!nest) yield operand(arrayText ? '0' : '')
    } else if (ch === '/') {
      let j = i + 1
      while (j < s.length && !WHITE.test(s[j]!) && !DELIM.test(s[j]!)) j++
      const name = s
        .slice(i + 1, j)
        .replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
      i = j
      if (!nest) yield operand('/' + name)
    } else {
      let j = i
      while (j < s.length && !WHITE.test(s[j]!) && !DELIM.test(s[j]!)) j++
      if (j === i) j++
      const word = s.slice(i, j)
      i = j
      if (nest) continue
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) yield operand(word)
      else if (word === 'true' || word === 'false' || word === 'null') yield operand('0')
      else if (word === 'ID') {
        // inline image data runs to an EI between white space
        INLINE_END.lastIndex = i
        i = INLINE_END.test(s) ? INLINE_END.lastIndex : s.length
      } else yield { type: 'op', value: word }
    }
  }
}
