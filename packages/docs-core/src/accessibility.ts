// SPDX-License-Identifier: Apache-2.0
// What keeps a document from readers who hear it or see little
// (docs/spec/document-accessibility.md, Part A). The Review panel, the assistant and the CLI's
// `docs check` all report what this finds; every fix is an op of `apply_ops`.
import type { Editor } from '@tiptap/core'
import type { Mark, Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import {
  drawingAltOf,
  type DocDefaults,
  type DrawingAlt,
  type StyleInfo,
} from '@gladoffice/docx-engine'
import { FILE_NAME_ALT, isFileName, namesColumns } from '@gladoffice/platform/accessibility'
import { contrastNeeded, contrastRatio } from '@gladoffice/platform/contrast'
import { fakeHeadings } from './accessibility/fake-heading'
import { blockNumber } from './ai/block-numbers'
import { isTrackedDeleted } from './ai/doc-utils'
import type { Op } from './ai/ops'
import { exportedText, headingLevelOf, visibleText } from './editor/headings'
import { highlightCss } from './editor/marks'
import { isBoxInText, runPicturesIn } from './editor/run-picture'
import { hexColor } from './editor/text-color'

export const ACCESSIBILITY_RULES = [
  'missing_alt_text',
  'empty_heading',
  'heading_skip',
  'fake_heading',
  'table_header',
  'low_contrast',
  'link_text',
  'no_language',
  'no_title',
] as const
export type AccessibilityRule = (typeof ACCESSIBILITY_RULES)[number]

export interface AccessibilityFinding {
  rule: AccessibilityRule
  /** English, for the assistant and the CLI; the panel has its own words for each rule */
  message: string
  /** the text it stands on, or stands beside */
  text: string
  /** top-level block; absent for the document as a whole */
  block?: number
  /** the place to select */
  from?: number
  to?: number
  /** which of a text block's pictures (setAltText's pictureIndex) */
  picture?: number
  /** the op that settles it, when one is certain */
  fix?: Op
}

export interface AccessibilityInput {
  doc: PmNode
  styles: ReadonlyMap<string, StyleInfo>
  docDefaults?: DocDefaults
  /** Info's title and languages */
  title?: string
  languages?: readonly string[]
  /** hex without '#'; white when absent */
  pageColor?: string | null
  /** the language the text is in, as far as it can be told: the no_language fix */
  textLanguage?: string
}

/** A drawing's alternative text as it will be saved; null for a block that has no drawing. */
export function altOfNode({ type, attrs }: PmNode): DrawingAlt | null {
  if (type.name === 'docInlineImage') return drawingAltOf(String(attrs.xml ?? ''))
  if (attrs.alt) return attrs.alt as DrawingAlt
  if (attrs.genImage) return { text: (attrs.genImage as { altText?: string }).altText ?? '' }
  if (attrs.genXml) return drawingAltOf(String(attrs.genXml))
  return attrs.genChart || attrs.imageDataUrl ? { text: '' } : null
}

/** a picture, chart, diagram or shape without words of its own: what needs an alternative text */
function isWordless({ attrs }: PmNode): boolean {
  if (attrs.decorative || attrs.invisibleMarker || attrs.fieldDisplay) return false
  if (attrs.blockType === 'image' || attrs.chartDisplay || attrs.diagramDisplay) return true
  const boxes = attrs.textboxes as { paras: { runs: { text: string }[] }[] }[] | null
  return !!boxes?.length && boxes.every((b) => b.paras.every((p) => p.runs.every((r) => !r.text)))
}

const VAGUE_LINK =
  /^(?:click |press |tap )?(?:here|this|this link|this page|link|more|read more|learn more|details)$/i
const ADDRESS = /^(?:https?:\/\/|www\.)\S+$/i

export function checkAccessibility(input: AccessibilityInput): AccessibilityFinding[] {
  const { doc, styles, docDefaults } = input
  const out: AccessibilityFinding[] = []
  const fakes = new Map(fakeHeadings(doc, styles, docDefaults).map((f) => [f.index, f]))
  let lastLevel = 0
  let firstHeading = ''
  let title = ''
  doc.forEach((node, pos, block) => {
    if (isTrackedDeleted(node)) return
    const text = visibleText(node, false).trim()
    if (/^title$/i.test(styles.get(String(node.attrs.styleId))?.name ?? '')) title ||= text
    const target = { blockIndexes: [block] }
    const whole = { block, from: pos, to: pos + node.nodeSize, text }
    const inside = { ...whole, from: pos + 1, to: pos + 1 + node.content.size }

    if (node.type.name === 'docProtected') {
      const message = isWordless(node) && altProblem(node)
      if (message)
        out.push({ rule: 'missing_alt_text', message, ...whole, text: beside(doc, block) })
      return
    }
    node.forEach((run, offset) => {
      const message = isBoxInText(run) && isWordless(run) && altProblem(run)
      const from = pos + 1 + offset
      if (message) out.push({ rule: 'missing_alt_text', message, block, from, to: from + 1, text })
    })
    runPicturesIn(node, pos).forEach((run, picture) => {
      const message = altProblem(run.node)
      if (message)
        out.push({
          rule: 'missing_alt_text',
          message,
          block,
          picture,
          from: run.pos,
          to: run.pos + 1,
          text,
        })
    })

    const level = headingLevelOf(node.type.name, node.attrs, styles)
    if (level && !text) {
      if (!node.textContent.trim() && !runPicturesIn(node, pos).length)
        out.push({
          rule: 'empty_heading',
          message: `heading level ${level} has no text`,
          ...inside,
          fix: { op: 'setHeadingLevel', target, level: 0 },
        })
    } else if (level) {
      if (lastLevel && level > lastLevel + 1)
        out.push({
          rule: 'heading_skip',
          message: `heading level jumps from ${lastLevel} to ${level}`,
          ...inside,
          fix: {
            op: 'setHeadingLevel',
            target: { blockIndexes: besideHeading(doc, styles, block, level) },
            level: lastLevel + 1,
          },
        })
      lastLevel = level
      if (level === 1) firstHeading ||= text
    }
    const fake = fakes.get(block)
    if (fake)
      out.push({
        rule: 'fake_heading',
        message: `a body paragraph set as a heading (${fake.how}); it is missing from the navigation pane, the table of contents and a screen reader's headings. The suggested op makes it a level-${fake.level} heading`,
        ...inside,
        fix: { op: 'setHeadingLevel', target, level: fake.level },
      })

    const first = node.type.name === 'docTable' ? node.firstChild : null
    if (first && !first.attrs.repeatHeader && hasHeader(node))
      out.push({
        rule: 'table_header',
        message:
          'the table marks no header row, so a screen reader cannot name the columns; the suggested op repeats its first row as header',
        ...whole,
        text: exportedText(first).replace(/\n/g, ' ').trim(),
        fix: { op: 'setTableLayout', target, repeatHeaderRows: 1 },
      })
    checkText(node, pos, block, input, out)
  })
  if (!exportedText(doc).trim()) return out

  const base = [...styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)
  if (!input.languages?.length && !docDefaults?.lang && !base?.display?.lang)
    out.push({
      rule: 'no_language',
      message: 'the document names no language, so a screen reader has to guess how to read it',
      text: '',
      ...(input.textLanguage && {
        fix: { op: 'setDocumentInfo', language: [input.textLanguage] },
      }),
    })
  title ||= firstHeading
  if (!input.title?.trim())
    out.push({
      rule: 'no_title',
      message: 'the document has no title in its Info; a reader hears the file name instead',
      text: title,
      ...(title && { fix: { op: 'setDocumentInfo', title } }),
    })
  return out
}

/** What is wrong with a drawing's alternative text. */
function altProblem(node: PmNode): string | undefined {
  const alt = altOfNode(node)
  if (!alt || alt.decorative) return undefined
  return !alt.text.trim() ? NO_ALT : isFileName(alt.text) ? FILE_NAME_ALT : undefined
}

/** A heading and those beside it under the same one: moved alone, it would take the others in. */
function besideHeading(
  doc: PmNode,
  styles: ReadonlyMap<string, StyleInfo>,
  block: number,
  level: number,
): number[] {
  const out: number[] = []
  for (let i = block; i < doc.childCount; i++) {
    const node = doc.child(i)
    const own = !isTrackedDeleted(node) && headingLevelOf(node.type.name, node.attrs, styles)
    if (own && own < level) break
    if (own === level) out.push(i)
  }
  return out
}

/** Whether a table has a header row to mark; one that lays out pictures has none. */
function hasHeader(table: PmNode): boolean {
  let pictured = false
  table.firstChild!.descendants((node) => void (pictured ||= !!altOfNode(node)))
  if (pictured) return false
  return namesColumns(
    table.children.map((row) =>
      row.children.map((cell) => {
        let strong = true
        cell.descendants((node) => void (strong &&= !node.isText || !!markOf(node, 'bold')))
        const { bold, fill, styleFill } = cell.attrs
        return {
          text: exportedText(cell).trim(),
          strong: strong || !!(bold || fill || styleFill),
        }
      }),
    ),
  )
}

/**
 * The open document's findings: its styles and defaults are the editor's own, and each fix names
 * its block by the number `apply_ops` knows it by.
 */
export function checkEditor(
  { state, storage }: Editor,
  rest: Omit<AccessibilityInput, 'doc' | 'styles' | 'docDefaults'>,
): AccessibilityFinding[] {
  const { styles, docDefaults } = storage.listNumbering
  const { doc } = state
  const found = checkAccessibility({ ...rest, doc, styles: styles ?? new Map(), docDefaults })
  return found.map((f) => {
    if (!f.fix || f.block === undefined) return f
    const { blockIndexes } = f.fix.target as { blockIndexes: number[] }
    const target = { blockIndexes: blockIndexes.map((index) => blockNumber(doc, index)) }
    return { ...f, fix: { ...f.fix, target } }
  })
}

/** Whether a PDF of the document may carry the PDF/UA mark, which has no rule for these two findings. */
export const meetsPdfUa = (found: readonly AccessibilityFinding[]): boolean =>
  found.every(({ rule }) => rule === 'low_contrast' || rule === 'link_text')

/** Selects a finding's place and shows it; its positions must be of the document as it is now. */
export function selectFinding({ state, view }: Editor, { from, to }: AccessibilityFinding): void {
  if (from === undefined || to === undefined) return
  const { doc, tr } = state
  const node = doc.nodeAt(from)
  const selection =
    node?.isAtom && !node.isText
      ? NodeSelection.create(doc, from)
      : node?.type.name === 'docTable'
        ? TextSelection.near(doc.resolve(from + 1))
        : TextSelection.create(doc, from, to)
  view.dispatch(tr.setSelection(selection).scrollIntoView())
  view.focus()
}

const NO_ALT =
  'no alternative text: a screen reader cannot say what it shows. setAltText gives it a text, or marks it decorative'

/** the text next to a block, which tells the reader of the list which picture is meant */
function beside(doc: PmNode, block: number): string {
  for (const i of [block + 1, block - 1]) {
    const text = i >= 0 && i < doc.childCount ? visibleText(doc.child(i), false).trim() : ''
    if (text) return text
  }
  return ''
}

const markOf = (node: PmNode, name: string): Mark | undefined =>
  node.marks.find((mark) => mark.type.name === name)

/** what surrounds a run: the fill behind it, and the colour and weight a table style gives it */
interface Around {
  fill: string
  color?: string
  bold?: boolean
}

/** low_contrast (once a paragraph for each pair of colours) and link_text */
function checkText(
  top: PmNode,
  topPos: number,
  block: number,
  { styles, docDefaults, pageColor }: AccessibilityInput,
  out: AccessibilityFinding[],
): void {
  const base = [...styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)
  const paragraph = (node: PmNode, pos: number, around: Around) => {
    const style = styles.get(String(node.attrs.styleId)) ?? base
    const own = node.attrs.shadingDisplay ?? node.attrs.shadingFill
    const inherited = node.attrs.shadingClear ? null : style?.display?.shadingFill
    const ground = hexColor(own) ?? hexColor(inherited) ?? around.fill
    const pairs = new Map<string, AccessibilityFinding>()
    let link: { href: string; from: number; to: number; text: string } | null = null
    const endLink = () => {
      const text = link?.text.trim() ?? ''
      if (link && (ADDRESS.test(text) || VAGUE_LINK.test(text)))
        out.push({
          rule: 'link_text',
          message: `the link's text does not say where it leads: "${text}"`,
          block,
          from: link.from,
          to: link.to,
          text,
        })
      link = null
    }
    node.forEach((run, offset) => {
      const from = pos + 1 + offset
      const to = from + run.nodeSize
      const look = markOf(run, 'docTextStyle')?.attrs ?? {}
      if (!run.isText || look.vanish || markOf(run, 'del')) return endLink()
      const href = String(markOf(run, 'link')?.attrs.href ?? '')
      if (link && link.href !== href) endLink()
      // a link inside the document has a contents entry or a heading as its text
      if (/^(?:https?|ftp):/i.test(href)) {
        if (link) Object.assign(link, { to, text: link.text + run.text })
        else link = { href, from, to, text: run.text! }
      }

      const char = styles.get(String(look.styleId))?.display
      const color = [
        look.color,
        char?.color,
        style?.display?.color,
        around.color,
        docDefaults?.color,
      ].find((c) => c != null)
      // the automatic colour turns white on a dark fill by itself
      const ink = hexColor(color)
      if (!ink || !run.text!.trim()) return
      const fill =
        highlightCss(look.highlight)?.slice(1) ??
        hexColor(look.shadingDisplay ?? look.shading) ??
        hexColor(char?.shading) ??
        ground
      const halfPoints = Number(
        look.sizeHalfPoints ??
          char?.sizeHalfPoints ??
          style?.display?.sizeHalfPoints ??
          docDefaults?.sizeHalfPoints ??
          20,
      )
      const bold =
        !look.boldOff &&
        (!!markOf(run, 'bold') || !!char?.bold || !!style?.display?.bold || !!around.bold)
      const ratio = contrastRatio(channels(ink), channels(fill))
      const needed = contrastNeeded(halfPoints / 2, bold)
      if (ratio >= needed) return
      const seen = pairs.get(ink + fill)
      if (seen) {
        seen.to = to
        seen.text = visibleText(node.cut(seen.from! - pos - 1, to - pos - 1), false).trim()
        return
      }
      pairs.set(ink + fill, {
        rule: 'low_contrast',
        message: `the text has a contrast of ${ratio.toFixed(1)}:1 (#${ink} on #${fill}); it takes ${needed}:1 to be read easily`,
        block,
        from,
        to,
        text: run.text!.trim(),
      })
    })
    endLink()
    out.push(...pairs.values())
  }
  const walk = (node: PmNode, pos: number, around: Around): void => {
    if (node.type.name === 'docProtected') return
    if (node.isTextblock) return paragraph(node, pos, around)
    const { tblFill, fill, styleFill, color, bold } = node.attrs
    const inner = {
      fill: hexColor(fill) ?? hexColor(styleFill) ?? hexColor(tblFill) ?? around.fill,
      color: color ?? around.color,
      bold: bold || around.bold,
    }
    node.forEach((child, offset) => walk(child, pos + 1 + offset, inner))
  }
  walk(top, topPos, { fill: hexColor(pageColor) ?? 'FFFFFF' })
}

const channels = (hex: string) =>
  [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
