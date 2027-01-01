// SPDX-License-Identifier: Apache-2.0
// The texts of a deck or design for a translation, and writing them back into the document
// (docs/spec/translate-document.md). DOM-free: the editor, the agent and the CLI share it.
import { isRightToLeft } from '@gladoffice/diagram-core'
import { isRtlLang } from '@gladoffice/i18n'
import {
  acceptTexts,
  markedText,
  translatedParts,
  type TextPlace,
  type TextRun as MarkedRun,
  type TranslatableText,
  type TranslatedPart,
} from '@gladoffice/i18n/translate-texts'
import { fitScriptFonts, scriptFamily } from '../agent/script-fonts'
import { texts } from '../find/find'
import { estimateMeasurer, refitText, textHeight, wordsFit, type LineMeasurer } from '../keep/fit'
import { redrawDiagram, syncDiagramText } from '../smartart/element'
import { isDiagram } from '../smartart/find'
import { graphLook } from '../smartart/graph'
import { directed, setParagraphs, textParagraphs } from '../text/runs'
import type { ArtboardDocument, CanvasElement, Page, TextElement, TextRun } from '../types'
import { pageHeight } from '../utils/pages'

/** A text of the document, and how its translation goes in. */
interface Slot {
  text: TranslatableText
  write(parts: TranslatedPart[]): void
}

/** a paragraph's runs, a line break inside one being a thing of its own */
const brokenRuns = (runs: readonly TextRun[]): TextRun[] =>
  runs.flatMap((run) =>
    run.text
      .split(/([\n\v\u2028])/)
      .filter((text, i, all) => text || all.length === 1)
      .map((text) => ({ ...run, text })),
  )
const isBreak = (text: string) => /^[\n\v\u2028]$/.test(text)

function* everyElement(els: readonly CanvasElement[]): Generator<CanvasElement> {
  for (const el of els) {
    if (el.master) continue
    yield el
    if (el.type === 'group') yield* everyElement(el.children)
  }
}
const own = (page: Page) => page.elements.filter((el) => !el.master)

function slotsOf(doc: ArtboardDocument): Slot[] {
  const slots: Slot[] = []
  doc.pages.forEach((page, i) => {
    const add = (
      id: string,
      place: TextPlace,
      runs: MarkedRun[],
      write: (parts: TranslatedPart[]) => void,
    ) => {
      const text = markedText(runs)
      if (text !== null)
        slots.push({ text: { id: `${page.id}/${id}`, place, page: i + 1, text, runs }, write })
    }
    /** a field that is one plain text */
    const plain = (
      id: string,
      place: TextPlace,
      text: string | undefined,
      set: (text: string) => void,
    ) => {
      if (text) add(id, place, [{ text }], (parts) => set(parts[0]!.text!))
    }
    for (const { id, el, writeBack } of texts(own(page))) {
      if (el.field || el.calc) continue
      textParagraphs(el).forEach((paragraph, at) => {
        const runs = brokenRuns(paragraph.runs)
        add(
          `${id}/${at}`,
          writeBack ? 'table' : 'text',
          runs.map(({ text, href }) => (isBreak(text) ? {} : { text, link: !!href })),
          (parts) => {
            // read again: a paragraph before it may have a new text
            const paragraphs = textParagraphs(el).map((p) => ({ ...p }))
            paragraphs[at]!.runs = parts.map(({ run, text }) => ({
              ...runs[run]!,
              ...(text === undefined ? {} : { text }),
            }))
            setParagraphs(el, paragraphs)
            writeBack?.()
          },
        )
      })
    }
    for (const el of everyElement(page.elements)) {
      if (el.type === 'image')
        // its text alternative holds 2,000 characters
        plain(`${el.id}/alt`, 'altText', el.alt, (text) => (el.alt = text.slice(0, 2000)))
      else if (el.type === 'form') {
        plain(`${el.id}/label`, 'text', el.label, (text) => (el.label = text))
        plain(`${el.id}/placeholder`, 'text', el.placeholder, (text) => (el.placeholder = text))
      } else if (el.type === 'chart') {
        const { chart: data } = el
        plain(`${el.id}/title`, 'chart', data.title, (text) => (data.title = text))
        for (const axis of ['category', 'value'] as const)
          plain(`${el.id}/${axis}`, 'chart', data.axisTitles?.[axis], (text) => {
            data.axisTitles![axis] = text
          })
        data.categories.forEach((name, n) =>
          plain(`${el.id}/category${n}`, 'chart', name, (text) => (data.categories[n] = text)),
        )
        data.series.forEach((series, n) =>
          plain(`${el.id}/series${n}`, 'chart', series.name, (text) => (series.name = text)),
        )
      }
    }
    page.notes?.split('\n').forEach((line, n) =>
      // no element has an empty id
      plain(`/notes/${n}`, 'notes', line, (text) => {
        const lines = page.notes!.split('\n')
        lines[n] = text
        page.notes = lines.join('\n')
      }),
    )
  })
  return slots
}

/** Every text of the document in page order, with its marks. */
export const designTexts = (doc: ArtboardDocument): TranslatableText[] =>
  slotsOf(doc).map(({ text }) => text)

/** A text box whose text no longer fits it. */
export interface OverflowingText {
  id: string
  /** from 1 */
  page: number
  text: string
}

function overflowing(doc: ArtboardDocument, measurer: LineMeasurer): Map<string, OverflowingText> {
  const found = new Map<string, OverflowingText>()
  doc.pages.forEach((page, i) => {
    for (const el of everyElement(page.elements)) {
      if (el.type !== 'text' || el.field || el.vertical || (el.columns ?? 1) > 1) continue
      const height = textHeight(el, measurer)
      const over =
        el.autoHeight === false || el.autofit === 'shrink'
          ? // a quarter of a line: less is only the leading
            height > el.height + Math.max(2, 0.25 * el.fontSize * el.lineHeight)
          : own(page).includes(el) && el.y + height > pageHeight(doc, page) + 2
      if (over || !wordsFit(el, measurer))
        found.set(el.id, { id: el.id, page: i + 1, text: el.text })
    }
  })
  return found
}

/**
 * Writes `given` (translations by id) into `doc` (mutated) in the direction and with fonts of
 * `lang`, fits the boxes again, and gives those whose text fitted before and does not now.
 * Throws, and writes nothing, when an id is unknown or a text's marks are wrong.
 */
export function writeDesignTexts(
  doc: ArtboardDocument,
  given: Readonly<Record<string, string>>,
  lang: string,
  measurer: LineMeasurer = estimateMeasurer,
): OverflowingText[] {
  const slots = slotsOf(doc)
  const accepted = acceptTexts(
    slots.map(({ text }) => text),
    given,
  )
  const before = overflowing(doc, measurer)
  const was = new Map(
    doc.pages.flatMap((page) => texts(own(page)).map(({ id, el }) => [id, el.text])),
  )
  const lines = new Map(
    slots.flatMap(({ text: { id, text, runs } }) =>
      given[id] !== undefined && runs.length === 1
        ? [[text, translatedParts(runs, given[id])![0]!.text!.trim()]]
        : [],
    ),
  )
  for (const { text, write } of slots) {
    const parts = accepted.get(text.id)
    if (parts) write(parts)
  }
  const rtl = isRtlLang(lang)
  for (const [index, page] of doc.pages.entries()) {
    for (const el of everyElement(page.elements)) {
      if (el.type === 'table') {
        if (rtl) el.rtl = true
        else delete el.rtl
      }
      if (el.type !== 'group' || !el.diagram) continue
      const drawn = isRightToLeft(el.diagram)
      if (isDiagram(el) && el.diagramParts) {
        const { rtl: _was, ...diagram } = syncDiagramText(el)
        if (isRightToLeft(diagram) === drawn) el.diagram = diagram
        else redrawDiagram(el, diagram, graphLook(doc, index))
      } else
        // a file's own drawing has no parts: it stays, and its outline takes the same lines
        el.diagram = {
          ...el.diagram,
          rtl: drawn,
          nodes: el.diagram.nodes.map((node) => ({
            ...node,
            text: node.text
              .split('\n')
              .map((line) => lines.get(line.trim()) ?? line)
              .join('\n'),
          })),
        }
    }
    for (const { el, writeBack } of texts(own(page))) {
      const now = textParagraphs(el)
      const turned = now.map((paragraph) => directed(paragraph, rtl, el))
      const changed = turned.some((paragraph, i) => paragraph !== now[i])
      if (changed) setParagraphs(el, turned)
      if (writeBack && (cellFonts(el) || changed)) writeBack()
    }
  }
  fitScriptFonts(doc.pages)
  for (const page of doc.pages)
    for (const el of everyElement(page.elements))
      if (el.type === 'text' && el.text !== was.get(el.id)) refitText(el, measurer)
  return [...overflowing(doc, measurer).values()].filter(({ id }) => !before.has(id))
}

/** A table cell's runs take a font with their script, as `fitScriptFonts` does for text boxes. */
function cellFonts(cell: TextElement): boolean {
  let changed = false
  const paragraphs = textParagraphs(cell).map((paragraph) => ({
    ...paragraph,
    runs: paragraph.runs.map((run) => {
      const fontFamily = scriptFamily(run.fontFamily ?? cell.fontFamily, run.text)
      changed ||= !!fontFamily
      return fontFamily ? { ...run, fontFamily } : run
    }),
  }))
  if (changed) setParagraphs(cell, paragraphs)
  return changed
}
