// SPDX-License-Identifier: Apache-2.0
// What PDFium's public API does not say about a page object: a pattern or shading fill and
// the blend mode and opacity of its graphics state (docs/spec/svg-editor.md, Import of .ai
// and PDF). The page's content streams are read with pdf-lib into one paint event per object
// PDFium makes, in the same order, so convert.ts pairs them by kind.
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  type PDFObject,
} from 'pdf-lib'

export type Matrix = readonly [number, number, number, number, number, number]

export interface GradientSpec {
  type: 'linear' | 'radial'
  /** axial x0 y0 x1 y1; radial x0 y0 r0 x1 y1 r1, in the gradient's space */
  coords: number[]
  /** gradient space → the content stream's space (a pattern's Matrix; identity for `sh`) */
  matrix: Matrix
  stops: { offset: number; color: string }[]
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
  /** the fill opacity (`ca`): what a picture is drawn with */
  alpha?: number
  /** drawn through a soft mask (ExtGState `SMask`), which this import does not read yet */
  masked?: true
  /** a form's own events */
  children?: PaintEvent[]
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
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

/**
 * Each page's paint events, `'large'` for a page past `characters` of paint work (all pages
 * together), and nothing for a page (or a whole file) pdf-lib cannot read.
 */
export async function readPaintEvents(
  bytes: Uint8Array,
  pages: readonly number[] | undefined,
  characters: number,
): Promise<Map<number, PaintEvent[] | 'large'>> {
  const events = new Map<number, PaintEvent[] | 'large'>()
  const work = new PaintWork(characters)
  let doc: PDFDocument
  let all: ReturnType<PDFDocument['getPages']>
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
    // an encrypted file's streams are ciphertext here: PDFium alone reads it
    if (doc.isEncrypted) return events
    all = doc.getPages()
  } catch {
    return events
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
      events.set(index, new Reader(doc, resources, work).read(text, 0))
    } catch (error) {
      // a damaged stream: the page imports without these extras
      if (error instanceof PaintLimitError) events.set(index, 'large')
    }
  }
  return events
}

const shared = (state: State): Pick<PaintEvent, 'blend' | 'masked'> => ({
  ...(state.blend ? { blend: state.blend } : {}),
  ...(state.masked ? { masked: true } : {}),
})

interface State {
  fill?: Paint
  stroke?: Paint
  blend?: string
  alpha?: number
  masked?: true
}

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

  read(content: string, depth: number, initial: State = {}): PaintEvent[] {
    const events: PaintEvent[] = []
    const add = (event: PaintEvent) => {
      this.work.spend(ITEM_COST)
      events.push(event)
    }
    const stack: State[] = []
    let state: State = { ...initial }
    let last: string | undefined
    let drawn = false
    for (const token of tokens(content)) {
      if (token.type !== 'op') {
        last = token.value
        continue
      }
      const op = token.value
      if (op === 'q') {
        this.work.spend(ITEM_COST)
        stack.push({ ...state })
      } else if (op === 'Q') state = stack.pop() ?? { ...initial }
      else if (op === 'cs') state = { ...state, fill: undefined }
      else if (op === 'CS') state = { ...state, stroke: undefined }
      else if (op === 'scn' || op === 'SCN') {
        const paint = last?.startsWith('/') ? this.pattern(last.slice(1)) : undefined
        state = op === 'scn' ? { ...state, fill: paint } : { ...state, stroke: paint }
      } else if (['g', 'rg', 'k', 'sc'].includes(op)) state = { ...state, fill: undefined }
      else if (['G', 'RG', 'K', 'SC'].includes(op)) state = { ...state, stroke: undefined }
      else if (op === 'gs' && last?.startsWith('/')) state = { ...state, ...this.extGState(last) }
      else if (SEGMENT_OPS.has(op)) drawn = true
      else if (PAINT_OPS.has(op) || op === 'n') {
        // a path of only movetos makes no PDFium object
        if (op !== 'n' && drawn)
          add({
            kind: 'path',
            ...(FILL_OPS.has(op) && state.fill ? { fill: state.fill } : {}),
            ...(STROKE_OPS.has(op) && state.stroke ? { stroke: state.stroke } : {}),
            ...shared(state),
          })
        drawn = false
      } else if (TEXT_OPS.has(op)) {
        if (last !== '')
          add({
            kind: 'text',
            ...(state.fill ? { fill: state.fill } : {}),
            ...shared(state),
          })
      } else if (op === 'BI') add({ kind: 'image', ...this.look(state) })
      else if (op === 'sh' && last?.startsWith('/')) {
        const value = this.resource('Shading', last.slice(1))
        // PDFium makes no object for a shading it cannot load
        if (numberOf(this.get(this.dictOf(value), 'ShadingType')) !== undefined) {
          const shading = this.shadingPaint(value, IDENTITY)
          add({ kind: 'shading', shading, ...shared(state) })
        }
      } else if (op === 'Do' && last?.startsWith('/')) {
        const xobject = this.resource('XObject', last.slice(1))
        const subtype = this.get(this.dictOf(xobject), 'Subtype')
        if (subtype === PDFName.of('Image')) add({ kind: 'image', ...this.look(state) })
        else if (subtype === PDFName.of('Form') && xobject instanceof PDFRawStream) {
          const own = this.dictOf(this.get(xobject.dict, 'Resources'))
          // a form draws in the graphics state at its Do (PDF 8.10.1): Illustrator puts an
          // object's opacity outside it (`/GS0 gs /Fm0 Do`). The blend and the soft mask go on
          // the form itself, so its children do not take them again.
          const inherited: State = { fill: state.fill, stroke: state.stroke, alpha: state.alpha }
          const children =
            depth < FORM_DEPTH_MAX
              ? new Reader(this.doc, own ?? this.resources, this.work).read(
                  this.work.text(xobject),
                  depth + 1,
                  inherited,
                )
              : []
          add({ kind: 'form', children, ...shared(state) })
        }
      }
      last = undefined
    }
    return events
  }

  private look(state: State): Pick<PaintEvent, 'blend' | 'alpha' | 'masked'> {
    return {
      ...shared(state),
      ...(state.alpha !== undefined && state.alpha < 1 ? { alpha: state.alpha } : {}),
    }
  }

  private extGState(name: string): Partial<State> {
    const dict = this.dictOf(this.resource('ExtGState', name.slice(1)))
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
    const mask = this.get(dict, 'SMask')
    // `/None` turns a mask off; a dictionary (luminosity or alpha) turns one on
    if (mask instanceof PDFName) out.masked = undefined
    else if (mask instanceof PDFDict) out.masked = true
    return out
  }

  private pattern(name: string): Paint {
    const pattern = this.resource('Pattern', name)
    const dict = this.dictOf(pattern)
    if (numberOf(this.get(dict, 'PatternType')) !== 2) return { leftOut: 'pattern' }
    return this.shadingPaint(this.get(dict, 'Shading'), matrixOf(this.get(dict, 'Matrix')))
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
    const breaks = [0, ...fn.breaks.map((b) => (b - t0!) / (t1! - t0! || 1)), 1]
    for (let i = 0; i < breaks.length - 1; i++)
      for (let j = 0; j < 4; j++) {
        const offset = breaks[i]! + ((breaks[i + 1]! - breaks[i]!) * j) / 4
        if (offset >= 0 && offset <= 1)
          stops.push({ offset, color: toRgb(fn.at(t0! + offset * (t1! - t0!))) })
      }
    stops.push({ offset: 1, color: toRgb(fn.at(t1!)) })
    return { gradient: { type: type === 2 ? 'linear' : 'radial', coords, matrix, stops } }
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
      return { at: (t) => parts.flatMap((p) => p!.at(t)), breaks: [] }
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
        breaks: [],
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
 * A content stream's operators and operands. Names keep their `/` (`#xx` decoded); every
 * other operand (numbers, strings, arrays, dictionaries) is a `0`, as only names are read,
 * except that an empty string, or an array with no string in it that is not empty, is `''`:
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
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) yield operand('0')
      else if (word === 'true' || word === 'false' || word === 'null') yield operand('0')
      else if (word === 'ID') {
        // inline image data runs to an EI between white space
        INLINE_END.lastIndex = i
        i = INLINE_END.test(s) ? INLINE_END.lastIndex : s.length
      } else yield { type: 'op', value: word }
    }
  }
}
