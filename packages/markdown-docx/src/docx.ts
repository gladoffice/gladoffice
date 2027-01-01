// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// for the CLI; shared with Code & Text as @gladoffice/markdown-docx. Diagram fences become
// pictures through a renderer the host supplies (./diagrams in a browser page).
import type { JSONContent } from '@tiptap/core'
import {
  BLANK_BULLET_NUM_ID,
  TABLE_HEADER_FILL,
  buildBlankDocx,
  generateTableModelXml,
  mathParagraphXml,
  parseDocx,
  readSectionSettings,
  saveDocx,
  withRunSides,
} from '@gladoffice/docx-engine'
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import { latexToOmml } from '@gladoffice/math-latex/parse'
import type {
  GeneratedBlock,
  NewImage,
  ParaFormat,
  ParsedDoc,
  Run,
  SaveBlock,
  SaveOptions,
  TableCell,
  TableModel,
  TableParagraph,
} from '@gladoffice/docx-engine'
import { isDiagramLang, type DiagramLang, type DiagramRenderer } from './diagrams-core'

/**
 * A link target the document may carry: http, https, mailto or a bookmark, as Docs takes
 * them (security review 2026-11-13); any other link stays its text.
 */
function safeHref(href: unknown): href is string {
  if (typeof href !== 'string') return false
  const text = href.trim()
  if (text.startsWith('#')) return text.length > 1
  return /^(?:https?:\/\/|mailto:)/i.test(text)
}

/** A text's or picture's link, when the document may carry it. */
function linkOf(node: JSONContent): Pick<Run, 'link'> {
  const href = node.marks?.find((mark) => mark.type === 'link')?.attrs?.href
  return safeHref(href) ? { link: { href } } : {}
}

/** Resolve an authored image src to embeddable bytes; null → fall back to alt text */
export type ImageLoader = (src: string) => Promise<NewImage | null>

interface DocxMapping {
  blocks: SaveBlock[]
  options: SaveOptions
}

const MAX_LIST_LEVEL = 4
const INDENT_STEP = 360
/** decimal abstractNum of the blank template (numbering.xml: 0 = bullet, 1 = decimal) */
const DECIMAL_ABSTRACT_NUM_ID = '1'
const CODE_FONT = 'Consolas'
const CODE_FILL = 'F2F3F5'
/** Word's built-in styles for quotes and code (docs/spec/docs-built-in-styles.md) */
const QUOTE_STYLE = 'Quote'
const CODE_STYLE = 'HTMLPreformatted'
const CODE_CHAR_STYLE = 'HTMLCode'

// ── inline content → Run[] ──

function runsFromInline(content: JSONContent[] | undefined): Run[] {
  const runs: Run[] = []
  for (const child of content ?? []) {
    if (child.type === 'hardBreak') {
      runs.push({ text: '\n' })
      continue
    }
    if (child.type === 'inlineMath') {
      const latex = String(child.attrs?.latex ?? '')
      if (!latex) continue
      try {
        // a Word equation within the line; its text is the LaTeX, for search
        runs.push({ text: latex, math: { omml: `<m:oMath>${latexToOmml(latex)}</m:oMath>` } })
      } catch {
        // LaTeX outside the OMML converter's subset: keep the source visible
        runs.push({ text: `$${latex}$`, font: CODE_FONT })
      }
      continue
    }
    if (child.type === 'image') {
      runs.push(altTextRun(child))
      continue
    }
    if (child.type === 'noteRef') {
      const id = String(child.attrs?.label)
      runs.push({ text: id, noteRef: { kind: 'footnote', id } })
      continue
    }
    if (child.type !== 'text' || !child.text) continue
    // a line end of the source is white space
    const run: Run = { text: child.text.replace(/[ \t]*\n[ \t]*/g, ' ') }
    for (const mark of child.marks ?? []) {
      if (mark.type === 'bold') run.bold = true
      else if (mark.type === 'italic') run.italic = true
      else if (mark.type === 'strike') run.strike = true
      // black is the page's own ink, as in a paste
      else if (mark.type === 'textColor' && mark.attrs!.color !== '000000')
        run.color = mark.attrs!.color
      else if (mark.type === 'textFill') run.shading = mark.attrs!.color
      else if (mark.type === 'code') {
        run.font = CODE_FONT
        run.styleId = CODE_CHAR_STYLE
      }
    }
    Object.assign(run, linkOf(child))
    runs.push(run)
  }
  return runs
}

function plainText(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? ''
  return (node.content ?? []).map(plainText).join('')
}

/**
 * A note as the plain text a new note of Word has, a line a paragraph. What that cannot hold is
 * written out: a list's numbers and signs, a heading's sign, a link's address.
 */
export function noteText(node: JSONContent): string {
  const { type, attrs, content = [] } = node
  const each = content.map(noteText)
  if (type === 'blockMath') return `$$${attrs?.latex}$$`
  if (type === 'horizontalRule') return '---'
  if (type === 'codeBlock') return plainText({ content })
  if (type === 'tableRow') return each.join(' | ')
  if (type === 'taskItem') return `[${attrs?.checked ? 'x' : ' '}] ${each.join('\n')}`
  if (type === 'orderedList')
    return each.map((t, i) => `${(attrs?.start ?? 1) + i}. ${t}`).join('\n')
  if (type === 'bulletList' || type === 'taskList') return each.map((t) => `- ${t}`).join('\n')
  // a picture alone is a block of its own
  const line = type === 'image' ? [node] : content
  if (line === content && type !== 'paragraph' && type !== 'heading') return each.join('\n')
  const words = runsFromInline(line).map(({ text, math, link, noteRef }) => {
    if (math) return `$${text}$`
    if (noteRef) return `[^${text}]`
    const bare = [text, `http://${text}`, `mailto:${text}`]
    return link?.href && !bare.includes(link.href) ? `${text} (${link.href})` : text
  })
  return (type === 'heading' ? `${'#'.repeat(attrs?.level)} ` : '') + words.join('').trim()
}

// ── mapping walker ──

interface WalkContext {
  blocks: SaveBlock[]
  restartNums: NonNullable<NonNullable<SaveOptions['numbering']>['restartNums']>
  nextOrderedNumId: number
  pendingImages: Array<{ index: number; image: JSONContent }>
  /** diagram fences, drawn after the walk; each keeps its code block if it cannot be */
  pendingDiagrams: Array<{ index: number; lang: DiagramLang; source: string }>
  /** the section's text width (twips): a table's columns share it */
  textWidth: number
  /** marks right-to-left text; the Markdown session, whose document holds no runs, does so at the save */
  sides: boolean
}

function mergeFormat(base: ParaFormat | undefined, extra: ParaFormat): ParaFormat {
  return { ...base, ...extra, indentLeft: (base?.indentLeft ?? 0) + (extra.indentLeft ?? 0) }
}

/** `base` with the alignment and fill an HTML paragraph has of its own (html-look.ts) */
function looked({ attrs }: JSONContent, base?: ParaFormat): ParaFormat | undefined {
  if (!attrs?.align && !attrs?.fill) return base
  return {
    ...base,
    ...(attrs.align && { align: attrs.align }),
    ...(attrs.fill && { shadingFill: attrs.fill }),
  }
}

/** the direction of a paragraph and its runs (docs/spec/docs-direction-controls-ui.md, Runs by script) */
function sided({ sides }: WalkContext, runs: Run[]): { runs: Run[]; bidi?: true } {
  if (!sides) return { runs }
  const bidi = firstStrongDir(runs.map((run) => run.text).join('')) === 'rtl'
  return { runs: withRunSides(runs, bidi), ...(bidi ? { bidi } : {}) }
}

function pushParagraph(ctx: WalkContext, block: GeneratedBlock): void {
  const { runs, bidi } = sided(ctx, block.runs)
  const format = bidi ? { ...block.format, bidi } : block.format
  ctx.blocks.push({ kind: 'generated', block: { ...block, runs, format } })
}

function altTextRun(image: JSONContent): Run {
  const alt = String(image.attrs?.alt ?? '') || String(image.attrs?.src ?? '')
  return { text: `[${alt}]`, italic: true, color: '888888', ...linkOf(image) }
}

/**
 * Runs cannot carry pictures: each inline image becomes a picture block of its
 * own (a placeholder until the async load), the text around it its own block.
 */
function pushTextblock(
  ctx: WalkContext,
  content: JSONContent[] | undefined,
  block: (runs: Run[]) => GeneratedBlock,
): void {
  if (!content?.some((child) => child.type === 'image')) {
    pushParagraph(ctx, block(runsFromInline(content)))
    return
  }
  let segment: JSONContent[] = []
  const flush = () => {
    if (segment.some((child) => child.type !== 'text' || child.text?.trim())) {
      pushParagraph(ctx, block(runsFromInline(segment)))
    }
    segment = []
  }
  for (const child of content) {
    if (child.type !== 'image') {
      segment.push(child)
      continue
    }
    flush()
    ctx.pendingImages.push({ index: ctx.blocks.length, image: child })
    ctx.blocks.push({ kind: 'generated', block: { type: 'paragraph', runs: [] } })
  }
  flush()
}

function walkList(
  ctx: WalkContext,
  node: JSONContent,
  kind: 'bullet' | 'ordered',
  ilvl: number,
  numId: string,
  base?: ParaFormat,
): void {
  for (const item of node.content ?? []) {
    if (item.type !== 'listItem' && item.type !== 'taskItem') continue
    let firstPara = true
    for (const child of item.content ?? []) {
      if (child.type === 'paragraph') {
        const runs = runsFromInline(child.content)
        if (item.type === 'taskItem') {
          runs.unshift({ text: item.attrs?.checked ? '☑ ' : '☐ ' })
        }
        if (firstPara && item.type !== 'taskItem') {
          pushParagraph(ctx, {
            type: 'listItem',
            list: { kind, numId, ilvl: Math.min(ilvl, MAX_LIST_LEVEL) },
            runs,
            format: looked(child, base),
          })
        } else {
          // task items and continuation paragraphs indent under the marker
          pushParagraph(ctx, {
            type: 'paragraph',
            runs,
            format: mergeFormat(base, { indentLeft: INDENT_STEP * (ilvl + 1) }),
          })
        }
        firstPara = false
      } else if (child.type === 'bulletList' || child.type === 'taskList') {
        walkList(ctx, child, 'bullet', ilvl + 1, BLANK_BULLET_NUM_ID, base)
      } else if (child.type === 'orderedList') {
        walkList(ctx, child, 'ordered', ilvl + 1, allocOrderedNumId(ctx, child, ilvl + 1), base)
      } else {
        walkBlock(ctx, child, mergeFormat(base, { indentLeft: INDENT_STEP * (ilvl + 1) }))
      }
    }
  }
}

function allocOrderedNumId(ctx: WalkContext, node: JSONContent, level: number): string {
  const numId = String(ctx.nextOrderedNumId++)
  ctx.restartNums.push({
    numId,
    abstractNumId: DECIMAL_ABSTRACT_NUM_ID,
    startOverrides: { [Math.min(level, MAX_LIST_LEVEL)]: node.attrs?.start ?? 1 },
  })
  return numId
}

function tableParagraphs(ctx: WalkContext, cell: JSONContent): TableParagraph[] {
  const paras: TableParagraph[] = []
  const align: ParaFormat['align'] = cell.attrs?.align ?? undefined
  for (const child of cell.content ?? []) {
    if (child.type === 'paragraph')
      paras.push({
        ...sided(ctx, runsFromInline(child.content)),
        ...looked(child, align && { align }),
      })
  }
  return paras.length > 0 ? paras : [{ runs: [] }]
}

function mapTable(ctx: WalkContext, node: JSONContent): TableModel {
  const rows: TableCell[][] = []
  const repeatHeaderRows: boolean[] = []
  for (const row of node.content ?? []) {
    if (row.type !== 'tableRow') continue
    const cells: TableCell[] = []
    for (const cell of row.content ?? []) {
      if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') continue
      const isHeader = cell.type === 'tableHeader'
      const rich = tableParagraphs(ctx, cell)
      // the engine's limit, so the widths below count the columns it writes
      const span = Math.min(Math.floor(Number(cell.attrs?.colspan)) || 1, 1000)
      cells.push({
        paras: rich.map((p) => p.runs.map((r) => r.text).join('')),
        richParas: rich,
        ...(span > 1 ? { colSpan: span } : {}),
        ...(isHeader ? { bold: true, fill: TABLE_HEADER_FILL } : {}),
        ...(cell.attrs?.fill && { fill: cell.attrs.fill }),
      })
    }
    if (cells.length > 0) {
      rows.push(cells)
      repeatHeaderRows.push(row.content!.every((cell) => cell.type === 'tableHeader'))
    }
  }
  // the engine's own default grid is US Letter's 9,360 twips, wider than A4's text
  const columns = rows.reduce(
    (most, row) =>
      Math.max(
        most,
        row.reduce((n, cell) => n + (cell.colSpan ?? 1), 0),
      ),
    1,
  )
  const width = Math.floor(ctx.textWidth / columns)
  return { rows, repeatHeaderRows, colWidthsTwips: Array.from({ length: columns }, () => width) }
}

function walkBlock(ctx: WalkContext, node: JSONContent, base?: ParaFormat): void {
  switch (node.type) {
    case 'paragraph':
      pushTextblock(ctx, node.content, (runs) => ({
        type: 'paragraph',
        runs,
        format: looked(node, base),
      }))
      break
    // @tiptap/markdown leaves a picture on its own line at block level
    case 'image':
      pushTextblock(ctx, [node], (runs) => ({ type: 'paragraph', runs, format: base }))
      break
    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 1, 1), 6) as number
      pushTextblock(ctx, node.content, (runs) => ({
        type: 'heading',
        level,
        runs,
        format: looked(node, base),
      }))
      break
    }
    case 'bulletList':
      walkList(ctx, node, 'bullet', 0, BLANK_BULLET_NUM_ID, base)
      break
    case 'orderedList':
      walkList(ctx, node, 'ordered', 0, allocOrderedNumId(ctx, node, 0), base)
      break
    case 'taskList':
      walkList(ctx, node, 'bullet', 0, BLANK_BULLET_NUM_ID, base)
      break
    case 'blockquote':
      for (const child of node.content ?? []) {
        const format = mergeFormat(base, { indentLeft: INDENT_STEP, borders: 'l' })
        // Word's Quote style, kept left-aligned at the quote's indent like the Markdown session
        if (child.type === 'paragraph')
          pushTextblock(ctx, child.content, (runs) => ({
            type: 'paragraph',
            styleId: QUOTE_STYLE,
            runs,
            format: { ...format, align: 'left', indentRight: 0 },
          }))
        else walkBlock(ctx, child, format)
      }
      break
    case 'codeBlock': {
      const source = plainText(node)
      const lang = node.attrs?.language
      if (isDiagramLang(lang))
        ctx.pendingDiagrams.push({
          index: ctx.blocks.length,
          lang: lang.trim() as DiagramLang,
          source,
        })
      const code: GeneratedBlock = {
        type: 'paragraph',
        styleId: CODE_STYLE,
        runs: [{ text: source, font: CODE_FONT, sizeHalfPoints: 19 }],
        format: mergeFormat(base, { shadingFill: CODE_FILL }),
      }
      pushParagraph(ctx, code)
      break
    }
    case 'horizontalRule':
      pushParagraph(ctx, {
        type: 'paragraph',
        runs: [],
        format: mergeFormat(base, { borders: 'b' }),
      })
      break
    case 'table': {
      const table = mapTable(ctx, node)
      // Only the save context can allocate relationships for links in cells.
      ctx.blocks.push({
        kind: 'render',
        render: (save) => generateTableModelXml(table, undefined, save),
      })
      break
    }
    case 'blockMath': {
      const latex = String(node.attrs?.latex ?? '')
      try {
        ctx.blocks.push({ kind: 'xml', xml: mathParagraphXml(latexToOmml(latex)) })
      } catch {
        // LaTeX outside the OMML converter's subset: keep the source visible
        pushParagraph(ctx, {
          type: 'paragraph',
          runs: [{ text: `$$${latex}$$`, font: CODE_FONT }],
          format: base,
        })
      }
      break
    }
    default: {
      // unknown block: keep its text so nothing silently disappears
      const text = plainText(node)
      if (text.trim()) pushParagraph(ctx, { type: 'paragraph', runs: [{ text }], format: base })
    }
  }
}

/**
 * Map a ProseMirror document to docx-engine SaveBlocks for `into`, the parsed document
 * they will be saved into (pure except image loading).
 */
export async function mapDocToSaveBlocks(
  doc: JSONContent,
  into: ParsedDoc,
  loadImage: ImageLoader,
  drawDiagram?: DiagramRenderer,
  sides = false,
): Promise<DocxMapping> {
  const section = readSectionSettings(into)
  const ctx: WalkContext = {
    blocks: [],
    restartNums: [],
    nextOrderedNumId: 100,
    pendingImages: [],
    pendingDiagrams: [],
    textWidth: section.pageWidth - section.marginLeft - section.marginRight,
    sides,
  }
  for (const node of doc.content ?? []) walkBlock(ctx, node)

  for (const { index, image: source } of ctx.pendingImages) {
    const image = await loadImage(String(source.attrs?.src ?? '')).catch(() => null)
    ctx.blocks[index] = image
      ? { kind: 'image', image }
      : { kind: 'generated', block: { type: 'paragraph', runs: [altTextRun(source)] } }
  }

  // one at a time: Mermaid renders serially anyway
  for (const { index, lang, source } of drawDiagram ? ctx.pendingDiagrams : []) {
    const image = await drawDiagram!({ lang, source }).catch(() => null)
    if (image) ctx.blocks[index] = { kind: 'image', image: { align: 'center', ...image } }
  }

  const options: SaveOptions =
    ctx.restartNums.length > 0 ? { numbering: { restartNums: ctx.restartNums } } : {}
  return { blocks: ctx.blocks, options }
}

/** md document (PM JSON) → brand-new .docx bytes, fully local */
export async function exportDocxBytes(
  doc: JSONContent,
  loadImage: ImageLoader,
  drawDiagram?: DiagramRenderer,
  footnotes?: SaveOptions['footnotes'],
): Promise<Uint8Array> {
  const parsed = await parseDocx(await buildBlankDocx())
  const mapping = await mapDocToSaveBlocks(doc, parsed, loadImage, drawDiagram, true)
  return saveDocx(parsed, mapping.blocks, { ...mapping.options, paraIds: true, footnotes })
}
