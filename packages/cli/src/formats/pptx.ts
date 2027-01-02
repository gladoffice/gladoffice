// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { isAllowed, type PathContext } from '../fs'
import { isAbsolute, resolve } from 'node:path'
import {
  builtinTableStyleName,
  chartDataRows,
  editableChartKind,
  copySlide,
  createBlankPptx,
  getSlideAdvanceTime,
  getCommentThreads,
  getRunLinks,
  getSlideComments,
  getSlideHidden,
  getSlideLinks,
  getSlideNotes,
  getSlideTransition,
  listMasterParts,
  listSlideLayouts,
  model3dPartOf,
  openPptx,
  readCustomShows,
  savePptx,
  type LinkTarget,
  type OpenedPptx,
  type Paragraph,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import { dropOldContentFrom } from '@gladoffice/ooxml-repair/old-content'
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import { stripVideoMetadata } from '@gladoffice/ooxml-repair/video'
import { toBase64 } from '@gladoffice/platform/base64'
import {
  elementDurableId,
  listSlideAnimations,
  runTxn,
  slideDurableId,
  type AnimationEntry,
  type Op,
  type TxnResult,
} from '@gladoffice/pptx-ops'
import { masterOfOwnIds, slideOfOwnIds } from '@gladoffice/pptx-artboard/shape-ids'
import { isModel3d } from '@gladoffice/scene3d-core/am3d'
import { parseOpsJson } from '../ops-input'
import { CliError, EXIT, type Warning } from '../result'
import { designMdError, designMdSlidesTheme } from './design-md'
import { pictureConverter } from './picture-convert'
import { clipText } from '../preview'
import { fromEmu, type ReadUnit } from '../length-units'

const EMU_PER_INCH = 914400
/** Image/media ops that take bytes, with the (possibly nested) field each one reads. A local file path there is read for the caller. */
const BYTES_FIELDS: Record<string, string[]> = {
  addPicture: ['bytes'],
  replacePicture: ['bytes'],
  addMedia: ['bytes', 'poster.bytes'],
  setImageFill: ['source.bytes'],
  setBackground: ['source.bytes'],
}

export async function openDeck(bytes: Uint8Array): Promise<OpenedPptx> {
  return openPptx(bytes)
}

export async function blankDeck(): Promise<OpenedPptx> {
  return openPptx(await createBlankPptx())
}

export async function saveDeck(opened: OpenedPptx): Promise<Uint8Array> {
  await dropOldContentFrom(opened.archive.entries, 'pptx')
  return savePptx(opened)
}

export function parseOps(text: string, source: string, warn?: (warning: Warning) => void): Op[] {
  const ops = parseOpsJson(text, source, warn)
  if (!ops) {
    throw new CliError(
      EXIT.usage,
      `${source}: expected an array of ops or { "ops": [...] }`,
      undefined,
      { reason: 'invalid_argument' },
    )
  }
  const bad = ops.findIndex(
    (op) =>
      !op ||
      typeof op !== 'object' ||
      Array.isArray(op) ||
      typeof (op as { op?: unknown }).op !== 'string',
  )
  if (bad !== -1) {
    throw new CliError(
      EXIT.usage,
      `${source}: ops[${bad}] must be an object with a string "op"`,
      undefined,
      { reason: 'invalid_argument' },
    )
  }
  return ops as Op[]
}

/** `importDesignMd { markdown }` as the `applyTheme` op it stands for */
function designMdOp(op: Op, index: number): Op {
  const markdown = (op as { markdown?: unknown }).markdown
  const reject = (error: string) =>
    new CliError(
      EXIT.usage,
      `op ${index} (importDesignMd) rejected: ${error}`,
      { failures: [{ index, op: 'importDesignMd', code: 'op_rejected', message: error }] },
      { reason: 'op_rejected' },
    )
  if (typeof markdown !== 'string' || !markdown)
    throw reject("markdown must be the DESIGN.md file's text")
  try {
    return designMdSlidesTheme(markdown) as Op
  } catch (err) {
    throw reject(designMdError(err))
  }
}

/** the source decks of a batch's pastes, each opened once */
type Sources = Map<string, Promise<OpenedPptx>>

/**
 * `pasteSlide { from, slide? }` as the op with the copied slide's bundle: Reuse Slides, the
 * slide of another deck (docs/spec/ai.md, Slides from another deck). A source it cannot use
 * is the op's refusal (a string), so best-effort applies the rest of the batch.
 */
async function reusedSlideOp(op: Op, ctx: PathContext, sources: Sources): Promise<Op | string> {
  const { from, slide = 0, ...rest } = op as Op & { from: unknown; slide?: unknown }
  const path = typeof from === 'string' ? (isAbsolute(from) ? from : resolve(ctx.cwd, from)) : ''
  if (!path || !isAllowed(path, ctx.env) || !existsSync(path))
    return `from must be a .pptx file you can read, got ${JSON.stringify(from)}`
  if (!sources.has(path)) sources.set(path, openDeck(new Uint8Array(readFileSync(path))))
  const source = await sources.get(path)!
  const count = source.deck.slides.length
  const bundle = Number.isInteger(slide) ? copySlide(source, slide as number) : null
  if (!bundle) return `slide must be 0-${count - 1}: ${basename(path)} has ${count} slides`
  return { ...rest, bundle } as Op
}

/**
 * Resolves fields that name a local file into what the ops expect: bytes, a theme, a slide.
 * An op whose file cannot be used stays as it is, its refusal in `errors` (one per op, null
 * for none; the field errors when given).
 */
export async function inlineLocalFiles(
  ops: Op[],
  ctx: PathContext,
  errors: (string | null)[] = ops.map(() => null),
): Promise<{ ops: Op[]; errors: (string | null)[] }> {
  const sources: Sources = new Map()
  const inlined = await Promise.all(
    ops.map(async (op, index) => {
      const next = await inlineLocalFile(op, index, ctx, sources)
      if (typeof next !== 'string') return next
      errors[index] ??= next
      return op
    }),
  )
  return { ops: inlined, errors }
}

async function inlineLocalFile(
  op: Op,
  index: number,
  ctx: PathContext,
  sources: Sources,
): Promise<Op | string> {
  // a DESIGN.md is the theme it names (docs/spec/stylepick.md 8.1)
  if (op.op === 'importDesignMd') return designMdOp(op, index)
  if (op.op === 'pasteSlide' && (op as { from?: unknown }).from !== undefined)
    return reusedSlideOp(op, ctx, sources)
  const fields = Object.hasOwn(BYTES_FIELDS, op.op) ? BYTES_FIELDS[op.op] : undefined
  if (!fields) return op
  const next = structuredClone(op) as Op
  for (const field of fields) {
    const value = getPath(next, field)
    if (typeof value !== 'string') continue
    const head = /^data:[^,]*,/.exec(value)?.[0] ?? ''
    const path = isAbsolute(value) ? value : resolve(ctx.cwd, value)
    // outside the roots it is left as it is, like a missing file: nothing there is probed
    if (head || !isAllowed(path, ctx.env) || !existsSync(path)) {
      const bytes = new Uint8Array(Buffer.from(value.slice(head.length), 'base64'))
      const cut = await withoutCameraData(bytes, op)
      if (cut !== bytes) setPath(next, field, head + toBase64(cut))
      continue
    }
    setPath(next, field, await withoutCameraData(new Uint8Array(readFileSync(path)), op))
    // the op's sibling "ext" is implied by the file name
    const extField = field.replace(/bytes$/, 'ext')
    if (!getPath(next, extField)) setPath(next, extField, extname(path).slice(1).toLowerCase())
  }
  return next
}

/**
 * What an op puts into a deck, without its camera data (docs/spec/office-hidden-data.md): a
 * turned photo drawn upright where there is a browser, else its orientation stays.
 */
async function withoutCameraData(bytes: Uint8Array, op: Op): Promise<Uint8Array> {
  if ((op as { kind?: unknown }).kind === 'video') bytes = stripVideoMetadata(bytes)
  if (jpegOrientation(bytes) > 1) {
    const converter = pictureConverter()
    bytes = (await converter.convert(bytes, 'image/jpeg', 'jpg')) ?? bytes
    await converter.close()
  }
  return stripPictureMetadata(bytes)
}

function getPath(obj: Record<string, unknown>, dotted: string): unknown {
  return dotted.split('.').reduce<unknown>((cur, key) => {
    return cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[key] : undefined
  }, obj)
}

function setPath(obj: Record<string, unknown>, dotted: string, value: unknown): void {
  const keys = dotted.split('.')
  let cur = obj
  for (const key of keys.slice(0, -1)) cur = cur[key] as Record<string, unknown>
  cur[keys[keys.length - 1]!] = value
}

/** Shapes that share an id get one each: a list of ids then names every shape apart. */
export function ownIds(opened: OpenedPptx): void {
  for (const index of opened.deck.slides.keys()) slideOfOwnIds(opened, index)
}

/** The same ids on the slide, layout or master `op` targets, before the op looks for a shape. */
function targetOwnIds(opened: OpenedPptx, { target }: Op): void {
  if (target?.part) masterOfOwnIds(opened.archive, target.part)
  const slide = target?.slide
  if (slide === undefined) return
  const index = opened.deck.slides.findIndex((s, i) => slide === i || slide === slideDurableId(s))
  if (index >= 0) slideOfOwnIds(opened, index)
}

interface ApplyOptions {
  isolation?: 'atomic' | 'per_op'
  dryRun?: boolean
}

export function applyOps(opened: OpenedPptx, ops: Op[], opts: ApplyOptions): TxnResult {
  for (const op of ops) targetOwnIds(opened, op)
  const r = runTxn(opened, { ops, isolation: opts.isolation, dryRun: opts.dryRun })
  return r.records ? { ...r, records: r.records.map((rec) => withDurableIds(opened, rec)) } : r
}

type OpRecord = NonNullable<TxnResult['records']>[number]

/**
 * A record's `created` ids as `slides read` shows them: the executor answers with the new
 * element's parse-time id (`chart_3p`, `spnew_1_…`), which no later read lists; the durable
 * id is computed from the element's bytes the way read computes it. Both target it while
 * the deck stays open, so later ops of the same batch keep working either way.
 */
function withDurableIds(opened: OpenedPptx, rec: OpRecord): OpRecord {
  if (!rec.created?.length || !rec.slideId) return rec
  const slide = opened.deck.slides.find((s) => slideDurableId(s) === rec.slideId)
  if (!slide) return rec
  const find = (els: SlideElement[], id: string): SlideElement | undefined => {
    for (const el of els) {
      if (el.id === id) return el
      const children = (el as { children?: SlideElement[] }).children
      const hit = children && find(children, id)
      if (hit) return hit
    }
    return undefined
  }
  const created = rec.created.map((id) => {
    const el = find(slide.elements, id)
    return (el && elementDurableId(el)) ?? id
  })
  return { ...rec, created }
}

/** Displayed style of the first run and the inheritance layer each value came from. */
export interface EffectiveStyle {
  fontSizePt?: number
  fontFamily?: string
  color?: string
  bold: boolean
  italic: boolean
  align?: string
  src: Record<string, string>
}

export interface ElementSummary {
  id: string | null
  type: string
  kind?: string
  name?: string
  placeholder?: string
  box: { x: number; y: number; cx: number; cy: number; unit?: ReadUnit }
  text?: string
  /** the text was clipped to the preview length; `--full` or `--max-chars` returns the rest */
  truncated?: true
  effective?: EffectiveStyle
  /** whole-element hyperlink: url, slide jump or named show action (`setLink` writes it) */
  link?: LinkTarget
  /** the words of the text that have a link of their own, in reading order */
  textLinks?: { text: string; link: LinkTarget }[]
  rows?: number
  cols?: number
  style?: { id: string; name: string | null; flags: string[] }
  /** a picture that is a clip or a 3D model's poster */
  media?: 'video' | 'audio' | 'model3d'
  /** a chart's data (full) */
  chart?: {
    kind: string
    barDir?: 'col' | 'bar'
    categories: string[]
    series: { name?: string; values: (number | null)[] }[]
  }
  /** a SmartArt diagram; an op names an item by its `node` or its `id` */
  diagram?: { edit: 'all' | 'text'; items: DiagramItem[] }
  children?: ElementSummary[]
}

interface DiagramItem {
  node: number[]
  id?: string
  text: string
  truncated?: true
  children?: DiagramItem[]
}

interface LayoutSummary {
  index: number
  /** the part path element ops take as `target.part` */
  path: string
  name: string
  type: string
  placeholders: Array<{ type: string; idx: string }>
  elements: ElementSummary[]
}
export const PREVIEW_CHARS = 300

interface SlideCommentSummary {
  author: string
  date: string
  text: string
  /** a PowerPoint 365 thread, which can only be read */
  readOnly?: true
  resolved?: true
  replies?: { author: string; date: string; text: string }[]
}

export interface SlideSummary {
  index: number
  id: string
  elements: ElementSummary[]
  /** the page timeline in play order; absent when the slide has no animations */
  animations?: AnimationEntry[]
  /** set only when the slide has one: its transition, auto-advance (ms), hidden state */
  transition?: string
  advanceMs?: number
  hidden?: true
  /** review comments on the slide (full) */
  comments?: SlideCommentSummary[]
  notes?: string
}

interface DeckSummary {
  slides: number
  size: { cx: number; cy: number; unit?: ReadUnit; inches: { width: number; height: number } }
  emu_per_inch: number
  layouts?: LayoutSummary[]
  masters?: Array<{ path: string; name: string; elements: ElementSummary[] }>
  /** the deck's custom shows, whose `id` an action links to */
  customShows?: ReturnType<typeof readCustomShows>
  pages: SlideSummary[]
}

/**
 * Structure an agent needs to target ops: durable ids, geometry in EMU, text previews.
 * `full` drops the clipping (whole text, every table row) and adds speaker notes, for
 * reading a deck as source material rather than targeting it.
 */
export function describeDeck(
  opened: OpenedPptx,
  only?: number,
  full = false,
  maxChars = full ? Infinity : PREVIEW_CHARS,
  layouts = false,
  unit: ReadUnit = 'emu',
): DeckSummary {
  ownIds(opened)
  const { deck } = opened
  const pages = deck.slides
    .map((slide, index) => ({ slide, index }))
    .filter(({ index }) => only === undefined || index === only)
    .map(({ slide, index }) => summarizeSlide(opened, slide, index, full, maxChars))
  const customShows = readCustomShows(opened)
  const chrome = layouts ? describeLayouts(opened, full, maxChars) : undefined
  if (unit !== 'emu')
    for (const page of [...pages, ...(chrome?.layouts ?? []), ...(chrome?.masters ?? [])])
      for (const el of page.elements) convertBoxes(el, unit)
  return {
    slides: deck.slides.length,
    size: {
      cx: fromEmu(deck.size.cx, unit),
      cy: fromEmu(deck.size.cy, unit),
      ...(unit !== 'emu' ? { unit } : {}),
      inches: {
        width: round(deck.size.cx / EMU_PER_INCH),
        height: round(deck.size.cy / EMU_PER_INCH),
      },
    },
    emu_per_inch: EMU_PER_INCH,
    ...chrome,
    ...(customShows.length ? { customShows } : {}),
    pages,
  }
}

/** The layouts a slide op can name and the masters, with the elements `target.part` edits. */
function describeLayouts(opened: OpenedPptx, full: boolean, maxChars: number) {
  const elements = (path: string) =>
    (masterOfOwnIds(opened.archive, path)?.elements ?? []).map((el) =>
      summarizeElement(el, full, maxChars, { elements: new Map(), words: [] }),
    )
  return {
    layouts: listSlideLayouts(opened.archive).map((l, index): LayoutSummary => ({
      index,
      path: l.path,
      name: l.name,
      type: l.layoutType,
      placeholders: l.placeholders.map((ph) => ({ type: ph.type || 'body', idx: ph.idx })),
      elements: elements(l.path),
    })),
    masters: listMasterParts(opened.archive)
      .filter((part) => part.kind === 'master')
      .map((part) => ({ path: part.partPath, name: part.name, elements: elements(part.partPath) })),
  }
}

function convertBoxes(el: ElementSummary, unit: ReadUnit): void {
  const { x, y, cx, cy } = el.box
  el.box = {
    x: fromEmu(x, unit),
    y: fromEmu(y, unit),
    cx: fromEmu(cx, unit),
    cy: fromEmu(cy, unit),
    unit,
  }
  for (const child of el.children ?? []) convertBoxes(child, unit)
}

function summarizeSlide(
  opened: OpenedPptx,
  slide: Slide,
  index: number,
  full: boolean,
  maxChars: number,
): SlideSummary {
  const links: SlideLinks = {
    elements: new Map(getSlideLinks(opened, index).map((l) => [l.elementId, l.target])),
    words: getRunLinks(opened, index),
  }
  const out: SlideSummary = {
    index,
    id: slideDurableId(slide),
    elements: slide.elements.map((el) => summarizeElement(el, full, maxChars, links)),
  }
  const animations = listSlideAnimations(slide)
  if (animations.length) out.animations = animations
  const transition = getSlideTransition(slide)
  if (transition && transition !== 'none') out.transition = transition
  const advance = getSlideAdvanceTime(slide)
  if (advance !== null) out.advanceMs = advance
  if (getSlideHidden(slide)) out.hidden = true
  if (full) {
    const threads = getCommentThreads(opened.archive, slide.path)
    const comments: SlideCommentSummary[] = [
      ...getSlideComments(opened.archive, slide.path).map((c) => ({
        author: c.author,
        date: c.dt,
        text: c.text,
      })),
      ...threads.map((c) => ({
        author: c.author,
        date: c.at,
        text: c.text,
        readOnly: true as const,
        ...(c.resolved ? { resolved: true as const } : {}),
        ...(c.replies.length
          ? { replies: c.replies.map((r) => ({ author: r.author, date: r.at, text: r.text })) }
          : {}),
      })),
    ]
    if (comments.length) out.comments = comments
    const notes = getSlideNotes(opened.archive, slide.path)
    if (notes) out.notes = notes
  }
  return out
}

interface SlideLinks {
  elements: Map<string, LinkTarget>
  words: ReturnType<typeof getRunLinks>
}

/** An element's linked words; neighbouring runs of one link are one entry. */
function textLinks(
  el: SlideElement,
  paragraphs: Paragraph[],
  words: SlideLinks['words'],
): NonNullable<ElementSummary['textLinks']> {
  const out: NonNullable<ElementSummary['textLinks']> = []
  let last: SlideLinks['words'][number] | undefined
  for (const word of words) {
    if (word.elementId !== el.id) continue
    const text = paragraphs[word.paraIndex]?.runs[word.runIndex]?.text ?? ''
    if (
      last?.paraIndex === word.paraIndex &&
      last.runIndex === word.runIndex - 1 &&
      JSON.stringify(last.target) === JSON.stringify(word.target)
    )
      out.at(-1)!.text += text
    else out.push({ text, link: word.target })
    last = word
  }
  return out
}

function summarizeElement(
  el: SlideElement,
  full: boolean,
  maxChars: number,
  links: SlideLinks,
): ElementSummary {
  const { offset } = el.transform
  const out: ElementSummary = {
    id: elementDurableId(el),
    type: el.type,
    box: { x: offset.x, y: offset.y, cx: offset.cx, cy: offset.cy },
  }
  if (el.name) out.name = el.name
  if (el.placeholder) out.placeholder = el.placeholder
  const link = links.elements.get(el.id)
  if (link) out.link = link
  switch (el.type) {
    case 'text':
    case 'shape': {
      // the preset geometry, as `addElement` takes it in `kind`
      if (el.presetGeometry) out.kind = el.presetGeometry
      const { text, truncated } = clipText(paragraphsText(el.text?.paragraphs ?? []), maxChars)
      if (text) out.text = text
      if (truncated) out.truncated = true
      const linked = textLinks(el, el.text?.paragraphs ?? [], links.words)
      if (linked.length) out.textLinks = linked
      const effective = effectiveStyle(el.text?.paragraphs ?? [])
      if (effective) out.effective = effective
      break
    }
    case 'table': {
      out.rows = el.rows.length
      out.cols = el.colWidths.length
      if (el.styleId) {
        out.style = {
          id: el.styleId,
          name: builtinTableStyleName(el.styleId) ?? null,
          flags: Object.entries(el.styleFlags ?? {})
            .filter(([, on]) => on)
            .map(([k]) => k),
        }
      }
      let clipped = !full && el.rows.length > 3
      out.text = (full ? el.rows : el.rows.slice(0, 3))
        .map((r) =>
          r
            .map((c) => {
              const cell = clipText(paragraphsText(c.text?.paragraphs ?? []), maxChars)
              clipped ||= cell.truncated
              return cell.text
            })
            .join(' | '),
        )
        .join('\n')
      if (clipped) out.truncated = true
      break
    }
    case 'group':
      out.children = el.children.map((child) => summarizeElement(child, full, maxChars, links))
      break
    case 'picture': {
      const media =
        el.media?.kind ??
        (model3dPartOf(el) || isModel3d(el.anchor.originalXml) ? 'model3d' : undefined)
      if (media) out.media = media
      break
    }
    case 'chart':
      if (full) {
        const { kind, barDir } = el.chart
        const { categories, series } = chartDataRows(el.chart)
        out.chart = {
          kind: kind === 'unknown' ? kind : editableChartKind(el.chart).derivedKind,
          ...(kind === 'bar' && barDir ? { barDir } : {}),
          categories,
          series: series.map((s) => ({ ...(s.name ? { name: s.name } : {}), values: s.values })),
        }
      }
      break
    case 'passthrough':
      out.kind = el.kind
      if (el.diagram)
        out.diagram = {
          edit: el.diagram.textOnly ? 'text' : 'all',
          items: diagramItems(el.diagram.items, [...(el.diagram.ids ?? [])], maxChars),
        }
      break
  }
  return out
}

/** The items of a diagram in outline order, as `ids` has their ids */
function diagramItems(
  items: Array<{ text: string; children?: unknown[] }>,
  ids: string[],
  maxChars: number,
  above: number[] = [],
): DiagramItem[] {
  return items.map((item, i) => {
    const node = [...above, i]
    const id = ids.shift()
    const { text, truncated } = clipText(item.text, maxChars)
    const children = diagramItems((item.children ?? []) as typeof items, ids, maxChars, node)
    return {
      node,
      ...(id ? { id } : {}),
      text,
      ...(truncated ? { truncated } : {}),
      ...(children.length ? { children } : {}),
    }
  })
}

function effectiveStyle(paragraphs: Paragraph[]): EffectiveStyle | undefined {
  const paragraph = paragraphs.find((p) => p.runs.some((r) => r.text))
  const run = paragraph?.runs.find((r) => r.text)
  if (!paragraph || !run) return undefined
  const src: Record<string, string> = { ...run.styleSrc }
  if (paragraph.alignSrc) src.align = paragraph.alignSrc
  return {
    ...(run.fontSize != null ? { fontSizePt: run.fontSize } : {}),
    ...(run.fontFamily ? { fontFamily: run.fontFamily } : {}),
    ...(run.color ? { color: run.color } : {}),
    bold: !!run.bold,
    italic: !!run.italic,
    ...(paragraph.align ? { align: paragraph.align } : {}),
    src,
  }
}

function paragraphsText(paragraphs: { runs: { text: string }[] }[]): string {
  return paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}
