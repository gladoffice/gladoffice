// SPDX-License-Identifier: Apache-2.0
/// Excel's distributed alignment (docs/spec/editors.md → Distributed alignment).
/// Horizontal `distributed` spreads the units of every line over the cell width
/// (CJK characters one by one, other text word by word, one unit centred), with
/// the indent on both sides; `justifyLastLine` adds half a gap at both ends.
/// Vertical `distributed` spreads the lines over the cell height. Univer has no
/// such layout, so the grid draws these cells here, and the print table places
/// the same lines and units.
import {
  extractPureTextFromCell,
  getDisplayValueFromCell,
  HorizontalAlign,
  VerticalAlign,
  type IStyleData,
} from '@univerjs/core'
import { DEFAULT_PADDING_DATA, Font, FontCache, getFontStyleString } from '@univerjs/engine-render'

/// Univer's HorizontalAlign.DISTRIBUTED.
export const HT_DISTRIBUTED = HorizontalAlign.DISTRIBUTED
/// GladOffice-only `ht`: distributed with `justifyLastLine` (Univer has no field for it).
export const HT_DISTRIBUTED_LAST = 7 as HorizontalAlign
/// GladOffice-only `vt`: vertical distributed (Univer's VerticalAlign stops at BOTTOM = 3).
export const VT_DISTRIBUTED = 4 as VerticalAlign

export type Measure = (text: string) => number
export type LineAlign = 'left' | 'center' | 'right' | 'distributed'
export type VerticalMode = 'top' | 'middle' | 'bottom' | 'distributed'

interface PlacedUnit {
  readonly text: string
  readonly x: number
  readonly width: number
}

interface PlacedLine {
  readonly top: number
  readonly units: readonly PlacedUnit[]
}

/// Han, kana, Hangul, CJK symbols and punctuation, full-width forms.
const CJK = new RegExp(
  '[\\u1100-\\u11FF\\u2E80-\\u2FDF\\u3000-\\u9FFF\\uA960-\\uA97F\\uAC00-\\uD7FF' +
    '\\uF900-\\uFAFF\\uFE30-\\uFE4F\\uFF00-\\uFFEF\\u{20000}-\\u{3FFFF}]',
  'u',
)

const isSpace = (char: string) => /\s/.test(char)

/// The units a distributed line spreads: each CJK character, and each run of
/// other characters up to a space.
export function splitUnits(line: string): string[] {
  const units: string[] = []
  let word = ''
  for (const char of line) {
    if (isSpace(char) || CJK.test(char)) {
      if (word) units.push(word)
      word = ''
      if (!isSpace(char)) units.push(char)
    } else word += char
  }
  if (word) units.push(word)
  return units
}

/// Lines of `text` no wider than `width`: breaks at spaces and around CJK
/// characters, keeps manual breaks, and cuts a word wider than the line.
export function wrapDistributed(text: string, width: number, measure: Measure): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    let line = ''
    let spaced = false
    let word = ''
    const place = (unit: string, space: boolean) => {
      const joined = line === '' ? unit : `${line}${space ? ' ' : ''}${unit}`
      if (line !== '' && measure(joined) > width) {
        lines.push(line)
        line = ''
      }
      if (line === '' && measure(unit) > width && [...unit].length > 1) {
        // a word wider than the line breaks between characters
        let piece = ''
        for (const char of unit) {
          if (piece !== '' && measure(piece + char) > width) {
            lines.push(piece)
            piece = ''
          }
          piece += char
        }
        line = piece
        return
      }
      line = line === '' ? unit : `${line}${space ? ' ' : ''}${unit}`
    }
    const flush = () => {
      if (word) place(word, spaced)
      if (word) spaced = false
      word = ''
    }
    for (const char of paragraph) {
      if (isSpace(char)) {
        flush()
        spaced = true
      } else if (CJK.test(char)) {
        flush()
        place(char, spaced)
        spaced = false
      } else word += char
    }
    flush()
    lines.push(line)
  }
  return lines
}

/// Places one line's units across `width`.
export function placeLine(
  line: string,
  width: number,
  measure: Measure,
  align: LineAlign,
  justifyLastLine = false,
): PlacedUnit[] {
  if (align !== 'distributed') {
    const lineWidth = measure(line)
    const x =
      align === 'center' ? (width - lineWidth) / 2 : align === 'right' ? width - lineWidth : 0
    return line === '' ? [] : [{ text: line, x, width: lineWidth }]
  }
  const units = splitUnits(line)
  if (units.length === 0) return []
  const widths = units.map(measure)
  const free = Math.max(0, width - widths.reduce((sum, w) => sum + w, 0))
  if (units.length === 1) {
    return [{ text: units[0]!, x: Math.max(0, (width - widths[0]!) / 2), width: widths[0]! }]
  }
  const gap = justifyLastLine ? free / units.length : free / (units.length - 1)
  let x = justifyLastLine ? gap / 2 : 0
  return units.map((text, index) => {
    const unit = { text, x, width: widths[index]! }
    x += widths[index]! + gap
    return unit
  })
}

/// Top of each of `count` lines in a box `height` tall.
export function lineTops(
  count: number,
  lineHeight: number,
  height: number,
  mode: VerticalMode,
): number[] {
  const total = count * lineHeight
  let start = mode === 'top' ? 0 : mode === 'middle' ? (height - total) / 2 : height - total
  let gap = 0
  if (mode === 'distributed') {
    if (count === 1) start = (height - lineHeight) / 2
    else {
      start = 0
      gap = Math.max(0, height - total) / (count - 1)
    }
  }
  return Array.from({ length: count }, (_, index) => start + index * (lineHeight + gap))
}

export interface DistributedLayout {
  readonly text: string
  /// box size, insets included
  readonly width: number
  readonly height: number
  readonly inset: { left: number; right: number; top: number; bottom: number }
  readonly align: LineAlign
  readonly justifyLastLine: boolean
  readonly vertical: VerticalMode
  readonly lineHeight: number
  readonly measure: Measure
}

/// The lines and units of a distributed cell, in box coordinates.
export function layoutDistributed(input: DistributedLayout): PlacedLine[] {
  const { inset, measure } = input
  const innerWidth = Math.max(0, input.width - inset.left - inset.right)
  const innerHeight = Math.max(0, input.height - inset.top - inset.bottom)
  // a rich-text cell's display text ends with its paragraph break
  const lines = wrapDistributed(input.text.replace(/(\r\n|\r|\n)$/, ''), innerWidth, measure)
  const tops = lineTops(lines.length, input.lineHeight, innerHeight, input.vertical)
  return lines.map((line, index) => ({
    top: inset.top + tops[index]!,
    units: placeLine(line, innerWidth, measure, input.align, input.justifyLastLine).map((unit) => ({
      ...unit,
      x: unit.x + inset.left,
    })),
  }))
}

interface DistributedStyle {
  readonly align: LineAlign | 'general'
  readonly justifyLastLine: boolean
  readonly vertical: VerticalMode
}

const LINE_ALIGN: Record<number, LineAlign> = { 1: 'left', 2: 'center', 3: 'right' }
const VERTICAL_MODE: Record<number, VerticalMode> = { 1: 'top', 2: 'middle', 3: 'bottom' }

/// The distributed alignment of a Univer style, or null when it has none.
export function distributedStyleOf(
  style: Pick<IStyleData, 'ht' | 'vt'> | null | undefined,
): DistributedStyle | null {
  const ht = style?.ht as number | undefined
  const vt = style?.vt as number | undefined
  const horizontal = ht === HT_DISTRIBUTED || ht === HT_DISTRIBUTED_LAST
  if (!horizontal && vt !== VT_DISTRIBUTED) return null
  return {
    align: horizontal ? 'distributed' : (LINE_ALIGN[ht ?? 0] ?? 'general'),
    justifyLastLine: ht === HT_DISTRIBUTED_LAST,
    vertical: vt === VT_DISTRIBUTED ? 'distributed' : (VERTICAL_MODE[vt ?? 0] ?? 'bottom'),
  }
}

/// Insets of a distributed cell: the indent (left padding) on both sides.
function distributedInset(
  style: Pick<IStyleData, 'pd'> | null | undefined,
  align: LineAlign | 'general',
) {
  const pd = style?.pd ?? DEFAULT_PADDING_DATA
  const left = pd.l ?? DEFAULT_PADDING_DATA.l!
  const right = pd.r ?? DEFAULT_PADDING_DATA.r!
  return {
    left,
    right: align === 'distributed' ? Math.max(left, right) : right,
    top: pd.t ?? DEFAULT_PADDING_DATA.t!,
    bottom: pd.b ?? DEFAULT_PADDING_DATA.b!,
  }
}

export function fontMeasure(font: string): {
  measure: Measure
  lineHeight: number
  ascent: number
} {
  const sample = FontCache.getMeasureText('A', font)
  return {
    measure: (text) => FontCache.getMeasureText(text, font).width,
    lineHeight: sample.fontBoundingBoxAscent + sample.fontBoundingBoxDescent,
    ascent: sample.fontBoundingBoxAscent,
  }
}

interface FontCacheLike {
  cellData?: { v?: unknown; t?: number | null; p?: unknown } | null
  style?: IStyleData
  fontString?: string
  vertexAngle?: number
  verticalAlign?: number
}

interface RenderBox {
  startX: number
  endX: number
  startY: number
  endY: number
  fontCache?: FontCacheLike
}

interface Ctx2D {
  save(): void
  restore(): void
  fillText(text: string, x: number, y: number): void
  font: string
  fillStyle: unknown
  strokeStyle?: unknown
  lineWidth?: number
  beginPath?(): void
  moveTo?(x: number, y: number): void
  lineTo?(x: number, y: number): void
  stroke?(): void
}

/// Draws one distributed cell into a context already translated to the cell
/// (the box is the cell or merge rectangle). Returns false when it cannot.
export function drawDistributedCell(ctx: Ctx2D, box: RenderBox): boolean {
  const cache = box.fontCache
  const distributed = distributedStyleOf(cache?.style)
  if (!cache || !distributed || (cache.vertexAngle ?? 0) !== 0) return false
  const cell = cache.cellData
  if (!cell) return true
  // a rich-text cell's model reports the font as "document": take its first run's
  const firstRun = (cell.p as { body?: { textRuns?: { ts?: object }[] } } | undefined)?.body
    ?.textRuns?.[0]?.ts
  const font = cell.p
    ? getFontStyleString({ ...cache.style, ...firstRun } as IStyleData).fontCache
    : cache.fontString
  if (!font) return false
  const text = cell.p
    ? extractPureTextFromCell(cell as never).replace(/\r?\n$/, '')
    : cell.v === undefined || cell.v === null
      ? ''
      : String(getDisplayValueFromCell(cell as never))
  if (text === '') return true
  const numeric = cell.t === 2 || (cell.t == null && typeof cell.v === 'number')
  const align: LineAlign =
    distributed.align === 'general'
      ? numeric
        ? 'right'
        : cell.t === 3
          ? 'center'
          : 'left'
      : distributed.align
  const { measure, lineHeight, ascent } = fontMeasure(font)
  const lines = layoutDistributed({
    text,
    width: box.endX - box.startX,
    height: box.endY - box.startY,
    inset: distributedInset(cache.style, distributed.align),
    align,
    justifyLastLine: distributed.justifyLastLine,
    vertical: distributed.vertical,
    lineHeight,
    measure,
  })
  const color = cache.style?.cl?.rgb ?? '#000000'
  ctx.save()
  ctx.font = font
  ctx.fillStyle = color
  for (const line of lines) {
    for (const unit of line.units) ctx.fillText(unit.text, unit.x, line.top + ascent)
    const first = line.units[0]
    const last = line.units[line.units.length - 1]
    if (!first || !last || !ctx.beginPath) continue
    const decorations = [
      ...(cache.style?.ul?.s ? [line.top + lineHeight - 1] : []),
      ...(cache.style?.st?.s ? [line.top + ascent - lineHeight * 0.3] : []),
    ]
    for (const y of decorations) {
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo!(first.x, y)
      ctx.lineTo!(last.x + last.width, y)
      ctx.stroke!()
    }
  }
  ctx.restore()
  return true
}

let installed = false

/// Routes distributed cells to drawDistributedCell; rotated ones keep Univer's
/// drawing, with vertical distributed centred.
export function installDistributedRender(): void {
  if (installed) return
  installed = true
  type RenderFontMethod = (
    this: unknown,
    ctx: Ctx2D,
    row: number,
    col: number,
    box: RenderBox,
    overflow: unknown,
  ) => unknown
  const fontProto = Font.prototype as unknown as Record<
    '_renderText' | '_renderDocuments',
    RenderFontMethod
  >
  for (const method of ['_renderText', '_renderDocuments'] as const) {
    const render = fontProto[method]
    fontProto[method] = function (ctx, row, col, box, overflow) {
      const cache = box?.fontCache
      if (!distributedStyleOf(cache?.style)) return render.call(this, ctx, row, col, box, overflow)
      if (drawDistributedCell(ctx, box)) return undefined
      if (cache?.verticalAlign !== VT_DISTRIBUTED) {
        return render.call(this, ctx, row, col, box, overflow)
      }
      box.fontCache = { ...cache, verticalAlign: 2 }
      try {
        return render.call(this, ctx, row, col, box, overflow)
      } finally {
        box.fontCache = cache
      }
    }
  }
}
