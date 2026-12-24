// SPDX-License-Identifier: Apache-2.0
// What our ops do beyond upstream's: each is upstream's op with a step before or after it.
import {
  getSlideNotes,
  isChartexKind,
  replacedChartWorkbooks,
  type HeaderFooterOptions,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import {
  GuidedError,
  lookup,
  type Op,
  type OpContext,
  type OpDef,
  type OpRecord,
  register,
  resolveSlide,
} from '../ops/registry'
import { resolveChart } from '../ops/table-ops'
import { chartPatch, chartTextFields } from './chart-fields'
import './layout-ops'

declare module '../ops/registry' {
  interface OpRecord {
    /** findReplace over the deck: where the text is still read, as the op does not reach there */
    remaining?: string[]
    /** what the op could not keep */
    warning?: string
  }
}

function extend(name: string, ours: (theirs: OpDef) => Partial<OpDef>): void {
  const theirs = lookup(name)
  register({ ...theirs, ...ours(theirs) })
}

/** PowerPoint's and the design chart's "bar" lies on its side; "column" stands up */
const withKind = (op: Op): Op =>
  op.kind === 'column'
    ? { ...op, kind: 'bar', barDir: 'col' }
    : op.kind === 'bar' && op.barDir !== 'col'
      ? { ...op, barDir: 'bar' }
      : op

/** A chart of the 2014 extension has its text in another form, which nothing here writes */
function refuseChartText(opName: string, fields: object, kind: unknown): void {
  const text = ['fontSize', 'color', 'fontFamily'].filter((f) => f in fields)
  if (text.length && isChartexKind(kind as string))
    throw new GuidedError(
      `op "${opName}": ${text.map((f) => `"${f}"`).join(', ')} cannot be set on a ${String(kind)} chart; leave it out.`,
    )
}

extend('addChart', (theirs) => ({
  validate(op, ctx) {
    theirs.validate(withKind(op), ctx)
    chartTextFields(op, 'addChart')
    refuseChartText('addChart', op, op.kind)
  },
  apply(op, ctx) {
    return { ...theirs.apply(withKind(op), ctx), op }
  },
}))

const WORKBOOK_REPLACED =
  "the chart's Excel data were replaced by a new workbook with only its values: the old workbook (its formulas, other sheets or link) could not take the new data"

extend('setChart', (theirs) => ({
  validate(op, ctx) {
    theirs.validate({ ...op, patch: chartPatch(op) }, ctx)
    const { el } = resolveChart(ctx, op)
    const patch = op.patch as Record<string, unknown>
    if (el.type === 'chart') refuseChartText('setChart', patch, patch.kind ?? el.chart.kind)
  },
  apply(op, ctx) {
    const before = replacedChartWorkbooks(ctx.opened)
    const record = { ...theirs.apply({ ...op, patch: chartPatch(op) }, ctx), op, after: op.patch }
    return replacedChartWorkbooks(ctx.opened) > before
      ? { ...record, warning: WORKBOOK_REPLACED }
      : record
  },
}))

extend('addSmartArt', (theirs) => ({
  validate(op, ctx) {
    theirs.validate(op, ctx)
    const count = (op.items as unknown[]).length
    // a venn of shapes draws at most four circles: more would be dropped from the slide
    if (op.layout === 'venn' && !op.real && count > 4)
      throw new GuidedError(
        `op "addSmartArt": a venn draws 2-4 overlapping groups, not ${count}; keep the four that overlap, or use "matrix" or "list".`,
      )
  },
}))

extend('setTransition', (theirs) => ({
  validate(op, ctx) {
    theirs.validate(op, ctx)
    if (op.duration !== undefined && !(typeof op.duration === 'number' && op.duration >= 0))
      throw new GuidedError('op "setTransition": "duration" is milliseconds, 0 or more.')
  },
  apply(op, ctx) {
    const record = theirs.apply(op, ctx)
    const ms = op.duration as number | undefined
    if (ms !== undefined && op.kind !== 'none') setSpeed(resolveSlide(ctx, op).slide, ms)
    return record
  },
}))

/**
 * PowerPoint's three speeds, nearest to the duration (as the pptx-artboard export writes them),
 * over the engine's own (a morph's spd="slow" p14:dur="800"), and the exact length where the
 * engine writes one.
 */
function setSpeed(slide: Slide, ms: number): void {
  const spd = `spd="${ms <= 600 ? 'fast' : ms <= 875 ? 'med' : 'slow'}"`
  slide.bodySuffix = slide.bodySuffix.replace(/<p:transition\b[^>]*>/g, (tag) =>
    (/\bspd="/.test(tag)
      ? tag.replace(/\bspd="[^"]*"/, () => spd)
      : tag.replace('<p:transition', () => `<p:transition ${spd}`)
    ).replace(/\bp14:dur="[^"]*"/, () => `p14:dur="${Math.round(ms)}"`),
  )
}

extend('findReplace', (theirs) => ({
  apply(op, ctx) {
    let record: OpRecord
    try {
      record = theirs.apply(op, ctx)
    } catch (error) {
      const elsewhere = remainingMatches(ctx, op)
      if (!elsewhere.length) throw error
      throw new GuidedError(
        `op "findReplace": "${op.find}" is only where findReplace does not reach: ${elsewhere.join(', ')}.`,
      )
    }
    const remaining = remainingMatches(ctx, op)
    return remaining.length ? { ...record, remaining } : record
  },
}))

/** Where the text is still read in the slides searched, though findReplace does not reach it. */
function remainingMatches(ctx: OpContext, op: Op): string[] {
  if (op.elementId != null || op.firstOnly) return []
  const fold = (s: string) => (op.matchCase ? s : s.toLowerCase())
  const has = (texts: Array<string | undefined>) =>
    texts.some((text) => text && fold(text).includes(fold(String(op.find))))
  const textOf = (el: SlideElement): string[] => {
    if (el.type === 'group') return el.children.flatMap(textOf)
    if (el.type !== 'text' && el.type !== 'shape') return []
    return (el.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join(''))
  }
  const { archive, deck } = ctx.opened
  return deck.slides.flatMap((slide, i) => {
    if (op.slideIndex != null && op.slideIndex !== i) return []
    const inside = (el: SlideElement): string[] => {
      if (el.type === 'group') return el.children.flatMap(inside)
      if (el.type === 'chart') {
        const { title, categories, series } = el.chart
        const texts = [title, ...categories, ...series.map((s) => s.name)]
        return has(texts) ? [`chart ${el.id} on slide ${i}`] : []
      }
      if (el.type !== 'passthrough' || !has((el.previewShapes ?? []).flatMap(textOf))) return []
      return [`SmartArt ${el.id} on slide ${i}`]
    }
    return [
      ...(has([getSlideNotes(archive, slide.path)])
        ? [`speaker notes of slide ${i} (setNotes)`]
        : []),
      ...slide.elements.flatMap(inside),
    ]
  })
}

extend('applyHeaderFooter', (theirs) => ({
  apply(op, ctx) {
    const settings = op.settings as HeaderFooterOptions
    if (ctx.opened.deck.slides.every((slide, i) => hasHeaderFooter(slide, i, settings)))
      throw new GuidedError('op "applyHeaderFooter": nothing changed (same settings as before).')
    return theirs.apply(op, ctx)
  },
}))

function hasHeaderFooter(slide: Slide, index: number, settings: HeaderFooterOptions): boolean {
  const slots = [
    { type: 'ftr', text: settings.footer },
    { type: 'dt', text: settings.date, field: settings.dateAuto ? 'datetime1' : undefined },
    { type: 'sldNum', text: settings.slideNum ? String(index + 1) : '', field: 'slidenum' },
  ]
  return slots.every(({ type, text, field }) => {
    const placeholders = slide.elements.filter((el) => el.placeholder === type)
    if (!text) return placeholders.length === 0
    const [el] = placeholders
    if (placeholders.length !== 1 || (el?.type !== 'text' && el?.type !== 'shape')) return false
    const paragraphs = el.text?.paragraphs
    return (
      paragraphs?.map((p) => p.runs.map((r) => r.text).join('')).join('\n') === text &&
      paragraphs.every((p) => p.runs.every((r) => r.field === field))
    )
  })
}
