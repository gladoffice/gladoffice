// SPDX-License-Identifier: Apache-2.0
/**
 * The score as a PDF or an image (docs/spec/music.md, Score PDF and image): the score as
 * written (repeat signs, not written out), with or without the accompaniment tracks,
 * drawn off screen with VexFlow as the editor draws it,
 * the music glyphs turned into paths, then laid out on pages (PDF, PNG) or stacked into one
 * image (SVG). Loaded only on these exports.
 */
import bravuraUrl from '@vexflow-fonts/bravura/bravura.woff2?url'
import {
  TICKS_PER_WHOLE,
  byline,
  parseKey,
  sectionContexts,
  writtenChord,
  type MusicDoc,
} from '@gladoffice/music-core'
import { layoutScore } from './full-score'
import { cursorX, PRINT_FILL_LAST, type LaidSystem } from './layout'
import { trackName } from './names'
import { inherited, layOutPages, paperFor, scorePdf } from './score-pdf'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { region } from '@gladoffice/platform/region'
import type { DrawnBar } from './notation'
import { staffBottom } from './score-hit'
import { translate, type MusicStrings } from './strings'
import { escapeMarkup } from '@gladoffice/platform/escape'

type ScoreFormat = 'pdf' | 'svg'
export { paperFor } from './score-pdf'
export { isRtlText } from './lyric-text'

interface ScoreExportOptions {
  lang: string
  strings: MusicStrings
  /** the reader's locale for the paper size (the CLI's), default Settings › Region */
  locale?: string
  /** the auto accompaniment tracks (pad, arpeggio, bass, drums) too; default on */
  accompaniment?: boolean
  /** the opening tempo mark, as the editor's Show tempo on the score; default off */
  tempo?: boolean
  /**
   * Hosts without the app's files (the CLI): the Bravura bytes, and the PDF's text in
   * the standard Times faces instead of the GladOffice fonts (right-to-left lyrics still
   * in the GladOffice faces of their script, when the host can read them)
   */
  musicFont?: () => Promise<Uint8Array>
  standardText?: boolean
  /** PDF: hears the characters no font could draw (left out of the PDF), if any */
  missing?: (chars: string) => void
  /** hears the share of the systems drawn after each one, short of the whole */
  progress?: (share: number) => void
  /** aborting it stops the export before the next system or step */
  signal?: AbortSignal
}

/** How the editor follows a drawing: its progress and its Cancel (Interchange). */
interface DrawWatch {
  progress?: (share: number) => void
  signal?: AbortSignal
}

/** The main thread back at most this often while systems are drawn, in ms. */
const SLICE = 50

/** The width the image's systems are laid out at, in CSS pixels. */
const LAYOUT_WIDTH = 900
/**
 * The PDF's: wider, so a page's content width (A4 or Letter) scales a staff (40 px) to
 * about 3.7 mm, the usual staff size of a full score (rastral 8), and more bars fit a
 * system
 */
export const PRINT_WIDTH = 2000
/**
 * A score of one or two staves (a lead sheet, a melody, a piano part): a staff of about
 * 5.3 mm (between rastral 3 and 4), the size of a song sheet or a part
 */
export const PRINT_WIDTH_FEW = 1400

/** The PDF's layout width for a score of `staves` staves a system. */
export const printWidth = (staves: number) => (staves <= 2 ? PRINT_WIDTH_FEW : PRINT_WIDTH)
const SVG_NS = 'http://www.w3.org/2000/svg'
/** room kept above and below a system's drawn marks */
const TRIM_PAD = 10
const INK = '#000000'
const PAPER = '#ffffff'

/** One system as drawn: its SVG, cut to the rows it draws in. */
export interface PrintedSystem {
  svg: SVGSVGElement
  width: number
  /** the drawn rows, in the system's own coordinates */
  top: number
  height: number
  /** the margin left of the system for the staff names, the same for every system */
  left: number
}

export async function exportScore(
  doc: MusicDoc,
  format: ScoreFormat,
  options: ScoreExportOptions,
): Promise<Uint8Array> {
  const { systems, width, meta } = await printed(doc, format === 'pdf', options)
  if (format === 'pdf')
    return scorePdf(systems, meta, width, paperOf(options), {
      standardText: options.standardText === true,
      ...(options.missing ? { missing: options.missing } : {}),
    })
  return new TextEncoder().encode(scoreSvg(systems, meta).text)
}

/**
 * The score image (PNG): the PDF's pages at 2x, one PNG a page, as the command line
 * writes them (docs/spec/music/interchange.md, Score PDF and image).
 */
export async function scorePagePngs(
  doc: MusicDoc,
  options: ScoreExportOptions,
): Promise<Uint8Array[]> {
  const { pages, width, height } = await pageSvgs(doc, options)
  const pngs: Uint8Array[] = []
  for (const text of pages) {
    options.signal?.throwIfAborted()
    pngs.push(await scorePng({ text, width, height }))
  }
  return pngs
}

/**
 * The PDF's pages as SVG images, one a page, laid out as the PDF lays them out (the
 * command line's PNG: docs/spec/music/cli-and-acceptance.md, Render formats).
 */
export async function scorePageSvgs(doc: MusicDoc, options: ScoreExportOptions): Promise<string[]> {
  return (await pageSvgs(doc, options)).pages
}

async function pageSvgs(
  doc: MusicDoc,
  options: ScoreExportOptions,
): Promise<{ pages: string[]; width: number; height: number }> {
  const { systems, width, meta } = await printed(doc, true, options)
  const layout = layOutPages(systems, meta, width, paperOf(options))
  const [pageWidth, pageHeight] = layout.size
  const text = (x: number, y: number, size: number, anchor: string, words: string, bold = false) =>
    `<text x="${r(x)}" y="${r(y)}" text-anchor="${anchor}" font-family="serif" font-size="${size}px"${bold ? ' font-weight="700"' : ''} fill="${INK}">${escapeMarkup(words)}</text>`
  const pages = Array.from({ length: layout.pages }, (_, page) => {
    const parts = [`<rect width="100%" height="100%" fill="${PAPER}"/>`]
    if (page === 0 && layout.title !== undefined)
      parts.push(text(pageWidth / 2, layout.title, 18, 'middle', meta.title, true))
    if (page === 0 && layout.composer !== undefined)
      parts.push(text(pageWidth - layout.margin, layout.composer, 10.5, 'end', meta.composer))
    for (const placed of layout.systems)
      if (placed.page === page)
        parts.push(
          systemMarkup(
            placed.system,
            `translate(${r(layout.x)} ${r(placed.y)}) scale(${layout.scale}) translate(0 ${-placed.system.top})`,
          ),
        )
    parts.push(text(pageWidth / 2, layout.number, 9, 'middle', String(page + 1)))
    return svgDocument(meta.title, pageWidth, pageHeight, parts)
  })
  return { pages, width: pageWidth, height: pageHeight }
}

const paperOf = (options: ScoreExportOptions) => paperFor(options.locale ?? `und-${region()}`)

/** The score's systems drawn and outlined, at the PDF's width (`print`) or the image's. */
async function printed(
  doc: MusicDoc,
  print: boolean,
  options: ScoreExportOptions,
): Promise<{ systems: PrintedSystem[]; width: number; meta: ScoreMeta }> {
  const accompaniment = options.accompaniment ?? true
  const width = print
    ? printWidth(writtenSystems(doc, accompaniment)[0]?.spec.staves.length ?? 1)
    : LAYOUT_WIDTH
  const { progress, signal } = options
  const systems = await drawScore(
    doc,
    accompaniment,
    options.strings,
    width,
    options.tempo === true,
    { ...(progress ? { progress } : {}), ...(signal ? { signal } : {}) },
  )
  await outlineMusicGlyphs(
    systems.map((s) => s.svg),
    options.musicFont,
  )
  signal?.throwIfAborted()
  // the song's metadata on the score (interchange.md, Song metadata)
  const meta = {
    title: doc.meta.title,
    composer: byline(doc.meta),
    author: (doc.meta.authors ?? []).map((a) => a.name).join('; '),
  }
  return { systems, width, meta }
}

/** The song with its chord symbols as a part that sounds `transpose` semitones away reads them. */
const writtenChords = (doc: MusicDoc, transpose: number): MusicDoc => ({
  ...doc,
  sections: doc.sections.map((section) => {
    const contexts = sectionContexts(doc, section)
    return {
      ...section,
      bars: section.bars.map((bar, i) => ({
        ...bar,
        ...(bar.chords && {
          chords: bar.chords.map((c) => ({
            ...c,
            symbol: writtenChord(c.symbol, parseKey(contexts[i]!.key)!, transpose),
          })),
        }),
      })),
    }
  }),
})

/**
 * The score as written, as the editor's one score lays it out (`layoutScore`): sections in
 * their order with their repeat signs, and with `accompaniment` the auto tracks as each bar
 * plays the first time, in the lighter ink. Where every staff is read in one written key, the
 * chord symbols are too (format-ops.md, Tracks › Written key).
 */
export function writtenSystems(
  doc: MusicDoc,
  accompaniment: boolean,
  width = LAYOUT_WIDTH,
  tempo = false,
): LaidSystem[] {
  const parts = doc.tracks.filter((t) => accompaniment || t.kind === 'notes')
  const by = parts[0]?.transpose ?? 0
  // octaves apart, parts still read one key
  if (by % 12 && parts.every((t) => ((t.transpose ?? 0) - by) % 12 === 0))
    doc = writtenChords(doc, by)
  return layoutScore(doc, width, accompaniment, tempo, PRINT_FILL_LAST)
}

/**
 * Draws every system off screen, with the staff names, section names and chord symbols.
 * Watched (the editor's export), it reports the share drawn after each system, short of
 * the whole, which writing the file takes, and gives the main thread back between
 * systems so the share paints and a Cancel is heard.
 */
export async function drawScore(
  doc: MusicDoc,
  accompaniment: boolean,
  strings: MusicStrings,
  width = LAYOUT_WIDTH,
  tempo = false,
  watch: DrawWatch = {},
): Promise<PrintedSystem[]> {
  const { progress, signal } = watch
  const notation = await import('./notation')
  await notation.loadNotationFont()
  signal?.throwIfAborted()
  const host = document.createElement('div')
  // measured (getBBox) but never seen
  host.style.cssText = `position:fixed;left:-${width * 4}px;top:0;width:${width}px;visibility:hidden;pointer-events:none`
  document.body.append(host)
  try {
    // labels drawn wider stay as large on paper as the editor's are on screen, up to 1.6x
    const labelScale = Math.min(1.6, width / LAYOUT_WIDTH)
    const laid = writtenSystems(doc, accompaniment, width, tempo)
    const printed: PrintedSystem[] = []
    let slice = performance.now()
    for (const system of laid) {
      if ((progress || signal) && performance.now() - slice > SLICE) {
        await nextPaint()
        slice = performance.now()
      }
      signal?.throwIfAborted()
      printed.push(drawSystem(system))
      progress?.(printed.length / (laid.length + 1))
    }
    // one left margin for every system, as wide as the widest staff name, so they align
    const names = printed.flatMap((s) => [
      ...s.svg.querySelectorAll<SVGTextElement>('.music-print-labels text[text-anchor="end"]'),
    ])
    const left = Math.max(
      0,
      ...names.map(
        (t) =>
          textWidth(t.textContent ?? '', fontPx(t.getAttribute('font-size')), t) +
          2 * NAME_GAP * labelScale,
      ),
    )
    for (const system of printed) system.left = Math.ceil(left)
    return printed
    function drawSystem(system: LaidSystem): PrintedSystem {
      const target = host.appendChild(document.createElement('div'))
      // drawn once with the editor's estimated spacing, then again with measured print spacing
      const first = notation.drawSystem(target, system.spec)
      const staveY = system.spec.staffTops?.[0] ?? notation.STAVE_Y
      const spec = {
        ...system.spec,
        ...printSpacing(target.querySelector('svg')!, first, system, staveY, labelScale),
      }
      const bars = notation.drawSystem(target, spec)
      const svg = target.querySelector('svg')!
      addLabels(svg, system, bars, doc, strings, labelScale)
      const full = spec.height
      let top = 0
      let height = full
      const box = typeof svg.getBBox === 'function' ? safeBox(svg) : null
      if (box && box.height > 0) {
        top = Math.max(0, Math.floor(box.y - TRIM_PAD))
        height = Math.min(full, Math.ceil(box.y + box.height + TRIM_PAD)) - top
      }
      return { svg, width: spec.width, top, height, left: 0 }
    }
  } finally {
    host.remove()
  }
}

/** Clear space between one staff's lowest mark and the next staff's highest. */
const STAFF_CLEAR = 14
/** At least this much from one staff's bottom line to the next one's top line. */
const MIN_STAFF_DISTANCE = 36
/** From a staff's name, in the left margin, to the system's left edge (addLabels). */
const NAME_GAP = 6
/** A section's boxed name (addLabels, at y 2, 18 high) and the gap below it. */
const SECTION_ROOM = 22

/** The top of a bar's chord symbols: above its first staff and that staff's notes. */
function chordRowTop(staff: DrawnBar['staves'][number], scale: number): number {
  return Math.min(staff.top - 34 * scale, ...staff.events.map((e) => e.box.y - 24 * scale))
}

/**
 * Print spacing (docs/spec/music.md, Score PDF and image): each staff only as far
 * from the next as their marks need, measured on the first drawing. Every drawn mark
 * belongs to the staff nearest its middle; marks taller than a staff's reach (bar
 * lines across staves, braces) are left out. Without a layout engine (jsdom) the
 * notes' boxes stand in for the marks.
 */
function printSpacing(
  svg: SVGSVGElement,
  bars: DrawnBar[],
  system: LaidSystem,
  staveY: number,
  labelScale: number,
): { staffTops: number[]; height: number } {
  const lines = bars[0]!.staves.map((staff) => ({
    top: staff.top,
    // the tablature under a staff keeps its distance from it
    bottom: staffBottom(staff),
  }))
  const reach = lines.length > 1 ? lines[1]!.top - lines[0]!.top : Infinity
  const high = lines.map((l) => l.top)
  const low = lines.map((l) => l.bottom)
  const nearest = (y: number) => {
    let best = 0
    lines.forEach((l, k) => {
      if (
        Math.abs(y - (l.top + l.bottom) / 2) <
        Math.abs(y - (lines[best]!.top + lines[best]!.bottom) / 2)
      )
        best = k
    })
    return best
  }
  const add = (y0: number, y1: number) => {
    if (!(y1 > y0) || y1 - y0 > reach * 0.9) return
    const k = nearest((y0 + y1) / 2)
    high[k] = Math.min(high[k]!, y0)
    low[k] = Math.max(low[k]!, y1)
  }
  let measured = false
  if (typeof (svg as SVGGraphicsElement).getBBox === 'function')
    for (const mark of svg.querySelectorAll<SVGGraphicsElement>('path, rect, text')) {
      try {
        const box = mark.getBBox()
        if (box.width || box.height) {
          add(box.y, box.y + box.height)
          measured = true
        }
      } catch {
        // not laid out
      }
    }
  if (!measured) {
    for (const bar of bars)
      for (const staff of bar.staves) for (const e of staff.events) add(e.box.y, e.box.y + e.box.h)
    // words (lyrics, dynamics, pedal marks) from their baseline and size; the music
    // glyphs are within the notes' boxes
    for (const text of svg.querySelectorAll('text')) {
      if (/bravura/i.test(inherited(text, 'font-family') ?? '')) continue
      const y = parseFloat(text.getAttribute('y') ?? '')
      const size = fontPx(inherited(text, 'font-size'))
      if (Number.isFinite(y)) add(y - size * 0.8, y + size * 0.25)
    }
    // VexFlow's rectangles: bar lines, and a volta's bracket high over the first staff
    for (const rect of svg.querySelectorAll('rect')) {
      const y = parseFloat(rect.getAttribute('y') ?? '')
      const height = parseFloat(rect.getAttribute('height') ?? '')
      if (rect.getAttribute('opacity') !== '0' && Number.isFinite(y) && Number.isFinite(height))
        add(y, y + height)
    }
  }
  // the chord symbols over the first staff (addLabels), and a section's boxed name above them
  bars.forEach((bar, b) => {
    const staff = bar.staves[0]
    if (staff && system.bars[b]?.chords?.length)
      high[0] = Math.min(high[0]!, chordRowTop(staff, labelScale))
  })
  if (system.bars.some((bar) => bar.sectionStart))
    high[0] = high[0]! - (SECTION_ROOM * labelScale - TRIM_PAD)
  // a stave's y is above its top line by VexFlow's own space; keep that offset
  const offset = lines[0]!.top - staveY
  const tops: number[] = []
  let at = lines[0]!.top - high[0]! + TRIM_PAD
  lines.forEach((line, k) => {
    if (k > 0) {
      const previous = lines[k - 1]!
      const need = low[k - 1]! - previous.bottom + (line.top - high[k]!) + STAFF_CLEAR
      at += previous.bottom - previous.top + Math.max(MIN_STAFF_DISTANCE, need)
    }
    tops.push(at - offset)
  })
  const last = lines.at(-1)!
  const height = Math.ceil(
    at + (last.bottom - last.top) + (low.at(-1)! - last.bottom) + TRIM_PAD * 2,
  )
  return { staffTops: tops, height }
}

function safeBox(svg: SVGSVGElement): DOMRect | null {
  try {
    return svg.getBBox()
  } catch {
    return null
  }
}

function svgText(
  parent: Element,
  text: string,
  x: number,
  y: number,
  font: { size: number; weight?: number; italic?: boolean },
): SVGTextElement {
  const node = document.createElementNS(SVG_NS, 'text')
  node.setAttribute('x', String(x))
  node.setAttribute('y', String(y))
  node.setAttribute('font-family', 'serif')
  node.setAttribute('font-size', `${font.size}px`)
  if (font.weight && font.weight !== 400) node.setAttribute('font-weight', String(font.weight))
  if (font.italic) node.setAttribute('font-style', 'italic')
  node.setAttribute('fill', INK)
  node.textContent = text
  parent.append(node)
  return node
}

/** The page's HTML labels over a system (ScoreView), as SVG text in the same places. */
function addLabels(
  svg: SVGSVGElement,
  system: LaidSystem,
  bars: DrawnBar[],
  doc: MusicDoc,
  strings: MusicStrings,
  scale = 1,
): void {
  const group = document.createElementNS(SVG_NS, 'g')
  group.setAttribute('class', 'music-print-labels')
  bars.forEach((bar, b) => {
    const laid = system.bars[b]
    const first = bar.staves[0]
    if (b === 0 && bar.staves.length > 1)
      bar.staves.forEach((staff, k) => {
        if (system.spec.staves[k]?.label === false) return
        const track = doc.tracks.find((t) => t.id === staff.track)
        const name = track ? trackName(track, strings) : translate(strings, 'role_drums')
        const size = 11 * scale
        svgText(group, name, -NAME_GAP * scale, (staff.top + staff.bottom) / 2 + size * 0.35, {
          size,
          italic: true,
        }).setAttribute('text-anchor', 'end')
      })
    if (laid?.sectionStart) {
      const name =
        laid.sectionName +
        (laid.repeatPass && laid.repeatPass > 1
          ? ` ${translate(strings, 'repeatPass', { n: laid.repeatPass })}`
          : '')
      const label = svgText(group, name, bar.x + 4 * scale, 2 + 13 * scale, {
        size: 12 * scale,
        weight: 700,
      })
      const box = document.createElementNS(SVG_NS, 'rect')
      box.setAttribute('x', String(bar.x))
      box.setAttribute('y', '2')
      box.setAttribute('width', String(textWidth(name, 12 * scale, label) + 8 * scale))
      box.setAttribute('height', String(18 * scale))
      box.setAttribute('fill', 'none')
      box.setAttribute('stroke', INK)
      box.setAttribute('stroke-width', '1')
      group.append(box)
    }
    if (!first) return
    const top = Math.max(2, chordRowTop(first, scale))
    for (const chord of laid?.chords ?? []) {
      const x = cursorX(bar, (chord.beat - 1) * (TICKS_PER_WHOLE / bar.timeSig[1]), bar.ticks)
      svgText(group, chord.symbol, x, top + 15 * scale, { size: 14 * scale, weight: 600 })
    }
  })
  svg.append(group)
}

/** A label's width: measured where the browser lays text out, estimated elsewhere. */
function textWidth(text: string, size: number, node: SVGTextElement): number {
  try {
    const width = node.getComputedTextLength?.()
    if (width && width > 0) return width
  } catch {
    // not laid out (jsdom)
  }
  return text.length * size * 0.6
}

// ---------------------------------------------------------------- music glyphs as paths

interface GlyphFont {
  unitsPerEm: number
  hasGlyphForCodePoint(cp: number): boolean
  glyphForCodePoint(cp: number): {
    advanceWidth: number
    path: { commands: { command: string; args: number[] }[] }
  }
}

let bravura: Promise<GlyphFont> | undefined

/** Bravura from our own origin, as the editor draws it */
async function fetchBravura(): Promise<Uint8Array> {
  const response = await fetch(new URL(bravuraUrl, document.baseURI))
  if (!response.ok) throw new Error('Could not load the music font.')
  return new Uint8Array(await response.arrayBuffer())
}

async function loadBravura(bytes: () => Promise<Uint8Array> = fetchBravura): Promise<GlyphFont> {
  bravura ??= (async () => {
    const { loadFontkit } = await import('@gladoffice/pdf-text')
    const [fontkit, font] = await Promise.all([loadFontkit(), bytes()])
    return fontkit.create(font) as unknown as GlyphFont
  })()
  bravura.catch(() => (bravura = undefined))
  return bravura
}

/** A CSS font size in pixels: points are 4/3 px, numbers and px are pixels. */
function fontPx(size: string | null): number {
  if (!size) return 16
  const value = parseFloat(size)
  if (!Number.isFinite(value)) return 16
  return /pt\s*$/i.test(size) ? (value * 4) / 3 : value
}

const r = (n: number) => Math.round(n * 100) / 100

/** Replaces the Bravura text of each SVG with the glyphs' outlines. */
async function outlineMusicGlyphs(
  svgs: SVGSVGElement[],
  musicFont?: () => Promise<Uint8Array>,
): Promise<void> {
  const texts = svgs.flatMap((svg) =>
    [...svg.querySelectorAll('text')].filter((t) =>
      /bravura/i.test(inherited(t, 'font-family') ?? ''),
    ),
  )
  if (!texts.length) return
  const font = await loadBravura(musicFont)
  for (const text of texts) {
    const size = fontPx(inherited(text, 'font-size'))
    const scale = size / font.unitsPerEm
    let x = parseFloat(text.getAttribute('x') ?? '0')
    const y = parseFloat(text.getAttribute('y') ?? '0')
    let d = ''
    // characters the music font lacks (a tempo's "= 96", written in the music font's
    // family) stay text, in the score's serif
    const words: SVGTextElement[] = []
    let word: SVGTextElement | null = null
    for (const char of text.textContent ?? '') {
      const cp = char.codePointAt(0)!
      if (!font.hasGlyphForCodePoint(cp)) {
        if (!word) {
          word = document.createElementNS(SVG_NS, 'text')
          word.setAttribute('x', String(r(x)))
          word.setAttribute('y', String(r(y)))
          word.setAttribute('font-family', 'serif')
          word.setAttribute('font-size', `${r(size)}px`)
          word.setAttribute('fill', inherited(text, 'fill') ?? INK)
          word.setAttribute('stroke', 'none')
          word.textContent = ''
          words.push(word)
        }
        word.textContent += char
        x += size * (char === ' ' ? 0.25 : 0.5)
        continue
      }
      word = null
      const glyph = font.glyphForCodePoint(cp)
      for (const { command, args } of glyph.path.commands) {
        const p = (i: number) => `${r(x + args[i]! * scale)} ${r(y - args[i + 1]! * scale)}`
        if (command === 'moveTo') d += `M${p(0)}`
        else if (command === 'lineTo') d += `L${p(0)}`
        else if (command === 'quadraticCurveTo') d += `Q${p(0)} ${p(2)}`
        else if (command === 'bezierCurveTo') d += `C${p(0)} ${p(2)} ${p(4)}`
        else if (command === 'closePath') d += 'Z'
      }
      x += glyph.advanceWidth * scale
    }
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', d)
    path.setAttribute('fill', inherited(text, 'fill') ?? INK)
    path.setAttribute('class', 'music-glyph')
    path.setAttribute('stroke', 'none')
    const transform = text.getAttribute('transform')
    for (const node of [path, ...words]) if (transform) node.setAttribute('transform', transform)
    text.replaceWith(...(d ? [path] : []), ...words)
  }
}

// ---------------------------------------------------------------- one image

export interface ScoreMeta {
  title: string
  /** the byline at the top right: the composers, else every author (`byline`) */
  composer: string
  /** every author's name, joined with "; " (the PDF's Author) */
  author?: string
}

/**
 * attributes of VexFlow's <svg> that are not drawing defaults; its font family is the
 * music font, whose text is outlined by now
 */
const ROOT_ONLY = new Set([
  'width',
  'height',
  'viewBox',
  'xmlns',
  'style',
  'pointer-events',
  'class',
  'id',
  'font-family',
])

/** The whole score as one SVG: white paper, the title and composer, then every system. */
function scoreSvg(
  systems: PrintedSystem[],
  meta: ScoreMeta,
): { text: string; width: number; height: number } {
  const left = systems[0]?.left ?? 0
  const width = LAYOUT_WIDTH + left
  let y = 24
  const parts: string[] = [`<rect width="100%" height="100%" fill="${PAPER}"/>`]
  if (meta.title) {
    y += 26
    parts.push(
      `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="serif" font-size="26px" font-weight="700" fill="${INK}">${escapeMarkup(meta.title)}</text>`,
    )
  }
  if (meta.composer) {
    y += 22
    parts.push(
      `<text x="${width - 24}" y="${y}" text-anchor="end" font-family="serif" font-size="14px" fill="${INK}">${escapeMarkup(meta.composer)}</text>`,
    )
  }
  y += 12
  for (const system of systems) {
    parts.push(systemMarkup(system, `translate(${left} ${r(y - system.top)})`))
    y += system.height
  }
  const height = Math.ceil(y + 24)
  return { text: svgDocument(meta.title, width, height, parts), width, height }
}

/** A system's drawing as a group of the score's SVG, placed by `transform`. */
function systemMarkup(system: PrintedSystem, transform: string): string {
  const serializer = new XMLSerializer()
  const inner = [...system.svg.childNodes]
    .map((node) => serializer.serializeToString(node))
    .join('')
  // the drawing's defaults (fill, stroke, font) are on VexFlow's own <svg>
  const defaults = [...system.svg.attributes]
    .filter((a) => !ROOT_ONLY.has(a.name))
    .map((a) => ` ${a.name}="${escapeMarkup(a.value)}"`)
    .join('')
  return `<g transform="${transform}"${defaults}>${inner}</g>`
}

function svgDocument(title: string, width: number, height: number, parts: string[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<title>${escapeMarkup(title)}</title>${parts.join('')}</svg>\n`
  )
}

/** A page drawn at 2x. */
async function scorePng(svg: { text: string; width: number; height: number }): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(svg.width * 2)
  canvas.height = Math.round(svg.height * 2)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser cannot draw the score image. Try SVG instead.')
  const url = URL.createObjectURL(new Blob([svg.text], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    context.fillStyle = PAPER
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    URL.revokeObjectURL(url)
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('This browser cannot write the score image. Try SVG instead.')
  return new Uint8Array(await blob.arrayBuffer())
}
