// SPDX-License-Identifier: Apache-2.0
// What our ops do beyond upstream's: each is upstream's op with a step before or after it.
import { readNumber, regionMarks } from '@gladoffice/platform/region-number'
import {
  firstSlideNumber,
  getSlideNotes,
  materializeSlide,
  isChartexKind,
  reparseDeck,
  requestedFooter,
  replacedChartWorkbooks,
  shapeAlt,
  withShapeAlt,
  type HeaderFooterOptions,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import {
  GuidedError,
  lookup,
  opNames,
  type Op,
  type OpContext,
  type OpDef,
  type OpRecord,
  register,
  resolveElement,
  resolveSlide,
} from '../ops/registry'
import { resolveChart } from '../ops/table-ops'
import { chartPatch, chartTextFields, newChartColors } from './chart-fields'
import { requireChoices } from './choices'
import './layout-ops'
import './recolor'
import { refuseRepeatedIds } from './repeated-ids'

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
  const text = ['fontSize', 'color', 'fontFamily', 'dataLabelFmt', 'valAxisFmt'].filter(
    (f) => f in fields,
  )
  if (text.length && isChartexKind(kind as string))
    throw new GuidedError(
      `op "${opName}": ${text.map((f) => `"${f}"`).join(', ')} cannot be set on a ${String(kind)} chart; leave it out.`,
    )
}

function chartCoordinates<T extends Record<string, unknown>>(fields: T, kind = fields.kind): T {
  if (typeof kind !== 'string' || !kind.startsWith('scatter') || !Array.isArray(fields.categories))
    return fields
  const marks = regionMarks('en-US')
  const categories = fields.categories.map((x, i) => {
    const value = readNumber(String(x).trim(), true, marks)
    if (!value)
      throw new GuidedError(
        `scatter categories[${i}] must be a numeric x coordinate (e.g. 1,200 or 5%), got ${JSON.stringify(x)}.`,
      )
    return String(value.v)
  })
  return { ...fields, categories }
}

extend('addChart', (theirs) => ({
  validate(op, ctx) {
    theirs.validate({ ...withKind(op), colorScheme: undefined }, ctx)
    newChartColors(op)
    chartTextFields(op, 'addChart')
    refuseChartText('addChart', op, op.kind)
  },
  apply(op, ctx) {
    const drawn = { ...chartCoordinates(withKind(op)), colorScheme: newChartColors(op) }
    return { ...theirs.apply(drawn, ctx), op }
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
    const { el } = resolveChart(ctx, op)
    const kind = el.type === 'chart' ? el.chart.kind : undefined
    const edit = chartPatch(op, kind)
    const patch = chartCoordinates(edit, edit.kind ?? kind)
    const record = { ...theirs.apply({ ...op, patch }, ctx), op, after: op.patch }
    return replacedChartWorkbooks(ctx.opened) > before
      ? { ...record, warning: WORKBOOK_REPLACED }
      : record
  },
}))

// what a person would take for a redaction leaves the picture in the file
extend('setRedaction', () => ({
  validate() {
    throw new GuidedError(
      'op "setRedaction" is not offered: it would only mark the picture, which stays in the file. Remove it with deleteElement.',
    )
  },
}))

extend('replaceFont', (theirs) => ({
  apply(op, ctx) {
    const record = theirs.apply(op, ctx)
    // the fonts change in the file alone: a later op on the slide would write the old ones back
    ctx.opened.deck.slides = reparseDeck(ctx.opened).deck.slides
    return record
  },
}))

/** ZIP (the Office formats) and compound file (their older ones, and a Package object) */
const DOCUMENT_MAGIC = [
  [0x50, 0x4b, 3, 4],
  [0xd0, 0xcf, 0x11, 0xe0],
]

extend('setOleObjectData', (theirs) => ({
  validate(op, ctx) {
    theirs.validate(op, ctx)
    const bytes = op.bytes as Uint8Array
    if (!DOCUMENT_MAGIC.some((magic) => magic.every((b, i) => bytes[i] === b)))
      throw new GuidedError(
        'op "setOleObjectData": "bytes" is not an Office file, and would replace the one the object holds.',
      )
  },
  apply(op, ctx) {
    const { archive, deck } = ctx.opened
    const before = new Map(archive.entries)
    const record = theirs.apply(op, ctx)
    const part = [...archive.entries].find(
      ([path, bytes]) => path.startsWith('ppt/embeddings/') && before.get(path) !== bytes,
    )?.[0]
    const name = part?.slice(part.lastIndexOf('/'))
    const holders = deck.slides.flatMap((slide, i) =>
      name && [...archive.readRels(slide.path).values()].some((rel) => rel.target.endsWith(name))
        ? [i]
        : [],
    )
    return holders.length > 1
      ? {
          ...record,
          warning: `slides ${holders.join(', ')} hold this object's file together: it changed on each of them`,
        }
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

/** findReplace's `elementId` as every op names an element, on the slide it needs */
const inElement = (op: Op): Op => {
  if (op.slideIndex == null)
    throw new GuidedError('op "findReplace": "elementId" needs "slideIndex", the slide it is on.')
  return { ...op, target: { slide: op.slideIndex as number, el: op.elementId as string } }
}

extend('findReplace', (theirs) => ({
  validate(op, ctx) {
    theirs.validate(op, ctx)
    if (op.elementId == null) return
    refuseRepeatedIds(inElement(op), ctx)
    resolveElement(ctx, inElement(op))
  },
  apply(op, ctx) {
    let record: OpRecord
    try {
      // the engine compares its own ids, which no reading gives
      const named =
        op.elementId == null ? op : { ...op, elementId: resolveElement(ctx, inElement(op)).el.id }
      record = { ...theirs.apply(named, ctx), op }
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

extend('setElementAltText', (theirs) => ({
  validate(op, ctx) {
    if (op.decorative === undefined) return theirs.validate(op, ctx)
    resolveElement(ctx, op)
    if (op.decorative !== true || op.text !== undefined)
      throw new GuidedError('op "setElementAltText" takes "text" or "decorative": true, not both.')
  },
  apply(op, ctx) {
    const { index, slide, el } = resolveElement(ctx, op)
    const xml = el.anchor.originalXml
    // upstream's step knows no decorative mark, which a text ends
    if (!op.decorative && shapeAlt(xml) !== '') return theirs.apply(op, ctx)
    if (op.decorative && shapeAlt(xml) === '')
      throw new GuidedError(`op "setElementAltText": element "${el.id}" is already decorative.`)
    const at = slide.elements.indexOf(el)
    el.anchor.originalXml = withShapeAlt(
      xml,
      op.decorative ? '' : (op.text as string).trim() || undefined,
    )
    slide.structureDirty = true
    const fresh = materializeSlide(ctx.opened, index)
    return { op, after: { elementId: fresh!.elements[at]!.id } }
  },
}))

extend('applyHeaderFooter', (theirs) => ({
  apply(op, ctx) {
    const settings = op.settings as HeaderFooterOptions
    const first = firstSlideNumber(ctx.opened.archive)
    if (ctx.opened.deck.slides.every((slide, i) => hasHeaderFooter(slide, first + i, settings)))
      throw new GuidedError('op "applyHeaderFooter": nothing changed (same settings as before).')
    return theirs.apply(op, ctx)
  },
}))

function hasHeaderFooter(slide: Slide, number: number, settings: HeaderFooterOptions): boolean {
  const slots = [
    { type: 'ftr', text: settings.footer },
    { type: 'dt', text: settings.date, field: settings.dateAuto ? 'datetime1' : undefined },
    { type: 'sldNum', text: settings.slideNum ? String(number) : '', field: 'slidenum' },
  ]
  return slots.every(({ type, text, field }) => {
    const placeholders = slide.elements.filter((el) => requestedFooter(el, settings) === type)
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

for (const name of opNames())
  extend(name, (theirs) => ({
    validate(op, ctx) {
      requireChoices(op)
      refuseRepeatedIds(op, ctx)
      theirs.validate(op, ctx)
    },
  }))
