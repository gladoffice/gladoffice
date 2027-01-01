// SPDX-License-Identifier: Apache-2.0
// Print (docs/spec/editors.md, Print): what goes on which sheet, and how big a sheet is.
import { textParagraphs, paragraphsText } from '../text/runs'
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { pageHeight, pxPerInch } from '../utils/pages'

export type PrintLayout = 'slides' | 'notes' | 'outline' | 'handouts'
export type PerSheet = 1 | 2 | 3 | 4 | 6 | 9
export type Paper = 'a4' | 'letter'
export type Orientation = 'portrait' | 'landscape'

export interface PrintOptions {
  layout: PrintLayout
  /** handouts: slides a sheet */
  perSheet: PerSheet
  range: 'all' | 'current' | 'custom'
  /** the custom range as typed (`1-3, 5`) */
  custom: string
  /** print hidden slides too */
  hidden: boolean
  frame: boolean
  color: 'color' | 'grayscale' | 'bw'
  /** notes, outline and handouts */
  paper: Paper
  orientation: Orientation
}

export const PRINT_DEFAULTS: PrintOptions = {
  layout: 'slides',
  perSheet: 6,
  range: 'all',
  custom: '',
  hidden: false,
  frame: false,
  color: 'color',
  paper: 'a4',
  orientation: 'portrait',
}

export const PER_SHEET: PerSheet[] = [1, 2, 3, 4, 6, 9]

const PAPER: Record<Paper, [number, number]> = { a4: [8.268, 11.693], letter: [8.5, 11] }
/** regions that print on Letter */
const LETTER = new Set([
  'US',
  'CA',
  'MX',
  'PH',
  'CL',
  'CO',
  'VE',
  'PR',
  'GT',
  'CR',
  'PA',
  'DO',
  'SV',
  'NI',
  'HN',
  'BO',
])

/** Letter in the Americas (and for a bare `en`), A4 elsewhere. */
export function defaultPaper(language: string): Paper {
  let region: string | undefined
  try {
    region = new Intl.Locale(language).maximize().region
  } catch {
    region = undefined
  }
  return region && LETTER.has(region) ? 'letter' : 'a4'
}

/**
 * The 0-based page indexes of a range like `1-3, 5` (1-based, in order, no repeats),
 * clamped to the last page; null when the text is not a range.
 */
export function parseRange(text: string, count: number): number[] | null {
  const parts = text.split(',').map((p) => p.trim())
  const out = new Set<number>()
  for (const part of parts) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part)
    if (!m) return null
    const a = Number(m[1])
    const b = m[2] === undefined ? a : Number(m[2])
    const lo = Math.min(a, b)
    const hi = Math.min(Math.max(a, b), count)
    if (lo < 1 || lo > count) return null
    for (let i = lo; i <= hi; i++) out.add(i - 1)
  }
  return [...out].sort((x, y) => x - y)
}

/**
 * The pages an export of the whole document takes: a hidden slide stays out, unless every one
 * is hidden (docs/spec/editors/design-slides-more.md, Hidden slides).
 */
export function shownPages(doc: Pick<ArtboardDocument, 'pages'>): number[] {
  const all = doc.pages.map((_, i) => i)
  const shown = all.filter((i) => !doc.pages[i]!.hidden)
  return shown.length ? shown : all
}

/**
 * The page indexes of an agent's or the CLI's `pages` for an export, or why it is refused.
 * Indexes into the whole document, never a copy with fewer pages: a slide number on page 3
 * stays 3. A hidden slide goes out only when named by its own number, not inside `1-3`. A
 * Video document's video is always all its scenes, as in the dialog: its sound and
 * captions run on the whole video's clock (docs/spec/video.md, 4).
 */
export function exportPages(doc: ArtboardDocument, range: string, motion: boolean) {
  if (motion && doc.kind === 'video') return "a Video document's video is always all its scenes"
  const count = doc.pages.length
  const picked = parseRange(range, count)
  if (!picked) return `"${range}" is not a page range of this document (1-${count}), such as 1-3, 5`
  const named = new Set(range.split(',').map((part) => Number(part) - 1))
  const pages = picked.filter((i) => !doc.pages[i]!.hidden || named.has(i))
  return pages.length
    ? pages
    : `every slide in "${range}" is hidden: name one by its number, such as 5`
}

/** The pages that print, in order. */
export function printedPages(doc: ArtboardDocument, o: PrintOptions, current: number): number[] {
  if (o.range === 'current') return doc.pages[current] ? [current] : []
  const all = doc.pages.map((_, i) => i)
  const picked = o.range === 'custom' ? (parseRange(o.custom, doc.pages.length) ?? []) : all
  return o.hidden ? picked : picked.filter((i) => !doc.pages[i]!.hidden)
}

export function sheetsOf(doc: ArtboardDocument, pages: number[], o: PrintOptions): number[][] {
  if (o.layout === 'outline') return outlineSheets(doc, pages, o)
  const per = o.layout === 'handouts' ? o.perSheet : 1
  const out: number[][] = []
  for (let i = 0; i < pages.length; i += per) out.push(pages.slice(i, i + per))
  return out
}

/** Columns and rows of a handout sheet; `tall`: of portrait slides. */
export function handoutGrid(
  per: PerSheet,
  orientation: Orientation,
  tall = false,
): { cols: number; rows: number } {
  const portrait: Record<PerSheet, [number, number]> = {
    1: [1, 1],
    2: [1, 2],
    3: [1, 3],
    4: [2, 2],
    6: [2, 3],
    9: [3, 3],
  }
  const [c, r] = portrait[per]
  return (orientation === 'portrait' && !tall) || per === 3
    ? { cols: c, rows: r }
    : { cols: r, rows: c }
}

/** A sheet's size in inches: the slide itself, or the paper in its orientation. */
export function sheetSize(
  doc: ArtboardDocument,
  o: PrintOptions,
  page?: Page,
): { width: number; height: number } {
  const round = (n: number) => Math.round(n * 1000) / 1000
  if (o.layout === 'slides') {
    const perInch = pxPerInch(doc)
    return {
      width: round(doc.width / perInch),
      height: round(pageHeight(doc, page) / perInch),
    }
  }
  const [w, h] = PAPER[o.paper]
  return o.orientation === 'portrait' ? { width: w, height: h } : { width: h, height: w }
}

/** A slide's text for the outline: its title, then every other text top to bottom. */
export function outlineOf(page: Page): { title: string; lines: string[] } {
  const texts: TextElement[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') texts.push(el)
      else if (el.type === 'group') visit(el.children)
    }
  }
  visit(page.elements)
  const text = (el: TextElement) => paragraphsText(textParagraphs(el)).trim()
  const title = texts.find((el) => el.placeholder === 'title' && text(el))
  const rest = texts
    .filter((el) => el !== title)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .flatMap((el) => text(el).split('\n'))
    .map((l) => l.trim())
    .filter(Boolean)
  return { title: title ? text(title).replace(/\n/g, ' ') : '', lines: rest }
}

/**
 * The outline as PrintSheets sets it, in CSS px at 96 an inch: 12pt text at a 1.4 line
 * height, half an inch above and below, an inch and a half less in width, lines under the
 * title indented, a gap after each slide.
 */
const OUTLINE = { em: 16, line: 16 * 1.4, margin: 48, indent: 24, gap: 10 }
/** characters that take a whole em: CJK, Hangul, full-width forms */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/g

/** About how many lines a line of outline text wraps onto in `width` px. */
function wrappedLines(text: string, width: number): number {
  const wide = text.match(WIDE)?.length ?? 0
  const px = ((text.length - wide) * 0.55 + wide) * OUTLINE.em
  return Math.max(1, Math.ceil(px / width))
}

/** The outline's slides on each sheet: a new sheet when the next slide's text no longer fits. */
function outlineSheets(doc: ArtboardDocument, pages: number[], o: PrintOptions): number[][] {
  const sheet = sheetSize(doc, o)
  const room = sheet.height * 96 - 2 * OUTLINE.margin
  const width = sheet.width * 96 - 3 * OUTLINE.margin
  const out: number[][] = []
  let used = Infinity
  for (const i of pages) {
    const { title, lines } = outlineOf(doc.pages[i]!)
    const rows =
      wrappedLines(`${i + 1}. ${title}`, width) +
      lines.reduce((n, line) => n + wrappedLines(line, width - OUTLINE.indent), 0)
    const height = rows * OUTLINE.line + OUTLINE.gap
    if (used + height > room) {
      out.push([])
      used = 0
    }
    out.at(-1)!.push(i)
    used += height
  }
  return out
}
