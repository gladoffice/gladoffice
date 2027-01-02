// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { effectiveBidi } from '../../editor/direction'
import type { PmMark, PmNode } from '../../editor/convert'
import { headingLevelOf, writtenLevel } from '../../editor/headings'
import { safeLinkHref } from '../../editor/link-actions'
import { emphasisDecls } from '../../editor/text-effects'
import { blockRangePositions, isTrackedDeleted } from '../doc-utils'
import { clip } from './context'
import { formulaLatex, inlineMathLatex } from '../../editor/equation'
import { isCodeParagraph, isCodeStyle, type StyleNames } from '../../code-paragraph'
import { QUOTE_BLOCK_PRESET } from './parse-html'

// ---- blocks -> restricted HTML ----

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function wrapInlineText(raw: string, marks: PmMark[]): string {
  let text = escapeHtml(raw)
  const has = (type: string) => marks.some((m: PmMark) => m.type === type)
  if (
    inlineImageMarkup &&
    marks.some((m) => m.type === 'docTextStyle' && m.attrs?.styleId === 'HTMLCode')
  )
    text = `<code>${text}</code>`
  const { vertAlign: raised, em } = marks.find((m) => m.type === 'docTextStyle')?.attrs ?? {}
  if (inlineImageMarkup && em)
    text = `<span style="${emphasisDecls(String(em)).join(';')}">${text}</span>`
  if (raised === 'superscript') text = `<sup>${text}</sup>`
  if (raised === 'subscript') text = `<sub>${text}</sub>`
  if (has('bold')) text = `<strong>${text}</strong>`
  if (has('italic')) text = `<em>${text}</em>`
  if (has('underline')) text = `<u>${text}</u>`
  if (has('strike')) text = `<s>${text}</s>`
  const link = marks.find((m: PmMark) => m.type === 'link')
  // only a target the allowlist takes is a link here (the model, the HTML and Markdown
  // exports read this markup); any other stays its text, as it is never clickable in Docs
  const href = safeLinkHref(link?.attrs?.href)
  if (href) text = `<a href="${escapeHtml(href)}">${text}</a>`
  return text
}

/** The inline objects of a range by the mark its HTML gives them; equal objects share one. */
export type KeptInline = Map<string, PmNode[]>

// Taken from the object itself: an assistant reads the whole document and rewrites one block of
// it, so a number counted from the start of a range would name another object there.
function keepMark(node: PmNode): string {
  const { dataUrl, num: _num, ...attrs } = node.attrs ?? {}
  const key = JSON.stringify([node.type, attrs, attrs.xml ? null : dataUrl])
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}

function inlineAtomToHtml(node: PmNode, kept?: KeptInline): string {
  if (
    kept &&
    node.type !== 'hardBreak' &&
    !(node.type === 'docInlineMath' && inlineMathLatex(node.attrs))
  ) {
    const mark = keepMark(node)
    kept.set(mark, [...(kept.get(mark) ?? []), node])
    return `<img data-keep="${mark}">`
  }
  if (node.type === 'hardBreak') return node.attrs?.softBreak ? ' ' : '<br>'
  if (node.type === 'docInlineMath') {
    // formulas round-trip as LaTeX (a file's read from its OMML); one without a LaTeX
    // form degrades to the flat token strip (structure lost if the model rewrites)
    const source = inlineMathLatex(node.attrs) ?? String(node.attrs?.text ?? '')
    return source ? `<formula>${escapeHtml(source)}</formula>` : ''
  }
  if (node.type === 'docRuby' || node.type === 'docEqLayout')
    return escapeHtml(String(node.attrs?.base ?? ''))
  if (!inlineImageMarkup) return ''
  if (node.type === 'docInlineImage') return inlineImageMarkup(node.attrs ?? {})
  if (node.type === 'docNoteRef') return noteRefHtml(String(node.attrs?.label))
  return ''
}

/** set for one blocksToHtml call that asked for in-line pictures (an export) */
let inlineImageMarkup: ((attrs: Record<string, unknown>) => string) | null = null

/** an export's note mark, which the Markdown schema (noteRef) or notesInHtml reads */
const noteRefHtml = (label: string) => `<sup data-note="${escapeHtml(label)}"></sup>`

/** Character offsets (relative to the block's content start) of the user's selection inside this block */
export interface InlineSelection {
  from: number
  to: number
}

/**
 * Inline content as restricted HTML. With `sel`, the selected span is
 * delimited by <sel>…</sel> (text nodes split at the boundaries). Every inline
 * node other than text is an atom, so it occupies exactly one position.
 */
function inlineToHtml(
  content: PmNode[] | undefined,
  sel?: InlineSelection,
  kept?: KeptInline,
): string {
  if (!content) return ''
  let html = ''
  let pos = 0
  let open = false
  let pending = sel && sel.from < sel.to ? sel : null
  const boundary = (at: number) => {
    if (!pending) return
    if (!open && at >= pending.from && at < pending.to) {
      html += '<sel>'
      open = true
    }
    if (open && at >= pending.to) {
      html += '</sel>'
      open = false
      pending = null
    }
  }
  for (const node of content) {
    // del-marked runs are pending deletions, not current content (but they still occupy positions)
    const deleted = (node.marks ?? []).some((m: PmMark) => m.type === 'del')
    if (node.type === 'text') {
      const text = node.text ?? ''
      const marks = node.marks ?? []
      const end = pos + text.length
      const cuts = [pos]
      if (pending) for (const c of [pending.from, pending.to]) if (c > pos && c < end) cuts.push(c)
      cuts.push(end)
      for (let i = 0; i < cuts.length - 1; i++) {
        boundary(cuts[i])
        if (!deleted) html += wrapInlineText(text.slice(cuts[i] - pos, cuts[i + 1] - pos), marks)
      }
      pos = end
      continue
    }
    boundary(pos)
    if (!deleted) html += inlineAtomToHtml(node, kept)
    pos += 1
  }
  boundary(pos)
  if (open) html += '</sel>'
  return html
}

/** plain text of a paragraph's inline content, hard breaks as newlines */
function inlineToPlainText(content: PmNode[] | undefined): string {
  if (!content) return ''
  return content
    .filter((n) => !(n.marks ?? []).some((m: PmMark) => m.type === 'del'))
    .map((n) => (n.type === 'hardBreak' ? '\n' : n.type === 'text' ? (n.text ?? '') : ''))
    .join('')
}

/** <pre> body: escaped plain text, the selected span delimited by <sel>…</sel> like the rich blocks */
function codeToHtml(content: PmNode[] | undefined, sel?: InlineSelection): string {
  if (!content) return ''
  if (inlineImageMarkup)
    return content
      .map((n) =>
        n.type === 'docNoteRef' ? inlineAtomToHtml(n) : escapeHtml(inlineToPlainText([n])),
      )
      .join('')
  const plain = inlineToPlainText(content)
  if (!sel || sel.from >= sel.to) return escapeHtml(plain)
  // deleted runs are dropped from the text but still occupy positions: map positions to text offsets
  let pos = 0
  let offset = 0
  let start = -1
  let end = -1
  for (const n of content) {
    const size = n.type === 'text' ? (n.text ?? '').length : 1
    const kept = !(n.marks ?? []).some((m: PmMark) => m.type === 'del')
    const width = kept ? (n.type === 'text' ? size : n.type === 'hardBreak' ? 1 : 0) : 0
    if (start < 0 && sel.from < pos + size)
      start = offset + (kept ? Math.max(sel.from - pos, 0) : 0)
    if (end < 0 && sel.to <= pos + size) end = offset + (kept ? Math.max(sel.to - pos, 0) : 0)
    pos += size
    offset += width
  }
  if (start < 0) start = plain.length
  if (end < 0) end = plain.length
  return `${escapeHtml(plain.slice(0, start))}<sel>${escapeHtml(plain.slice(start, end))}</sel>${escapeHtml(plain.slice(end))}`
}

/** paragraph carries the <blockquote> preset (see QUOTE_BLOCK_PRESET) */
function isQuoteParagraph(node: PmNode): boolean {
  return node.attrs?.borders === QUOTE_BLOCK_PRESET.borders && Number(node.attrs?.indentLeft) > 0
}

const direction = (node: PmNode) =>
  node.attrs?.bidiVisual || effectiveBidi(node.attrs ?? {}) ? ' dir="rtl"' : ''

function tableToHtml(table: PmNode, kept?: KeptInline): string {
  const rows = table.content!.map((row) => {
    const cells = (row.content ?? []).map((cell) => {
      const tag =
        cell.type === 'docTableHeader' || (inlineImageMarkup && row.attrs?.repeatHeader)
          ? 'th'
          : 'td'
      const span = (key: string) =>
        Number(cell.attrs?.[key]) > 1 ? ` ${key}="${Number(cell.attrs![key])}"` : ''
      const paras = cell.content!.filter((p) => /^doc(?:Paragraph|ListItem)$/.test(p.type))
      const dir = paras[0] ? direction(paras[0]) : ''
      const text = paras.map((p) => inlineToHtml(p.content, undefined, kept)).join('<br>')
      return `<${tag}${span('colspan')}${span('rowspan')}${dir}>${text}</${tag}>`
    })
    return `<tr>${cells.join('')}</tr>`
  })
  return `<table${direction(table)}>${rows.join('')}</table>`
}

/**
 * Serialize top-level nodes [startIndex, endIndex] into restricted HTML.
 * Consecutive list items of the same kind are grouped into ul/ol. With `sel`
 * (absolute positions), the selected characters are delimited by <sel>…</sel>.
 */
export function serializeRangeToHtml(
  editor: Editor,
  startIndex: number,
  endIndex: number,
  sel?: { from: number; to: number } | null,
  kept: KeptInline = new Map(),
): string {
  const json = editor.getJSON() as PmNode
  const inlineSel = (i: number): InlineSelection | undefined => {
    if (!sel) return undefined
    const pmNode = editor.state.doc.child(startIndex + i)
    const start = blockRangePositions(editor, startIndex + i, startIndex + i).from + 1
    const from = Math.max(sel.from, start) - start
    const to = Math.min(sel.to, start + pmNode.content.size) - start
    return from < to ? { from, to } : undefined
  }
  // a numbered heading as the heading it is, without its number: that comes from its style
  const styles = editor.storage.listNumbering?.styles
  const blocks = (json.content ?? []).slice(startIndex, endIndex + 1).map((node) => {
    const level = headingLevelOf(node.type, node.attrs, styles)
    return level ? { ...node, type: 'docHeading', attrs: { ...node.attrs, level } } : node
  })
  return serializeBlocks(
    blocks,
    styles,
    inlineSel,
    (i) => isTrackedDeleted(editor.state.doc.child(startIndex + i)),
    undefined,
    kept,
  )
}

/** How an export writes what the model gets only described. */
interface ExportMarkup {
  inlineImage(attrs: Record<string, unknown>): string
  /** a picture or equation of its own */
  block(node: PmNode): string
  /** the document's styles, for its code paragraphs */
  styles?: StyleNames
  /** a paragraph's first-line indent in letters */
  firstLine?(node: PmNode): number
}

/** The blocks of an export (exportContent in export-content.ts) as the same restricted HTML. */
export function blocksToHtml(blocks: PmNode[], markup: ExportMarkup): string {
  inlineImageMarkup = markup.inlineImage
  try {
    return serializeBlocks(blocks, markup.styles, undefined, undefined, markup)
  } finally {
    inlineImageMarkup = null
  }
}

/** the bookmarks of a block that links lead to, which an export alone has */
const targetsOf = (node: PmNode): string =>
  ((node.attrs?.targets as string[] | undefined) ?? [])
    .map((name) => `<span id="${escapeHtml(name)}"></span>`)
    .join('')

export function serializeBlocks(
  children: PmNode[],
  styles?: StyleNames,
  inlineSel?: (index: number) => InlineSelection | undefined,
  isDeleted?: (index: number) => boolean,
  markup?: ExportMarkup,
  kept?: KeptInline,
): string {
  const parts: string[] = []
  // open lists, outermost first; a deeper item nests inside the item above it, whose
  // </li> waits until the next item at its level or above (parseHtmlFragment reads
  // nesting back as ilvl)
  const lists: Array<{ tag: 'ul' | 'ol'; level: number; next: number }> = []
  let listHtml = ''
  const closeList = () => {
    listHtml += `</li></${lists.pop()!.tag}>`
  }
  const flushList = () => {
    if (lists.length === 0) return
    while (lists.length > 0) closeList()
    parts.push(listHtml)
    listHtml = ''
  }
  const pushListItem = (tag: 'ul' | 'ol', level: number, inner: string, node: PmNode) => {
    const value = node.attrs?.listValue
    const dir = direction(node)
    while (lists.length > 1 && lists[lists.length - 1].level > level) closeList()
    const top = lists[lists.length - 1]
    if (top && top.level >= level) {
      if (top.tag === tag) listHtml += '</li>'
      else if (lists.length === 1) {
        // a top-level list of the other kind is a list of its own
        flushList()
      } else closeList()
    }
    const open = lists[lists.length - 1]
    if (!open || open.level < level || open.tag !== tag) {
      const start =
        tag === 'ol' && typeof value === 'number' && value !== 1 ? ` start="${value}"` : ''
      listHtml += `<${tag}${start}${dir}>`
      lists.push({ tag, level, next: typeof value === 'number' ? value : 1 })
    }
    const list = lists[lists.length - 1]
    const number = tag === 'ol' && typeof value === 'number' ? value : list.next
    const jump = number === list.next ? '' : ` value="${number}"`
    list.next = number + 1
    // an export's Chinese, Japanese or Korean number, which `<ol>` alone would show as 1.
    const label = node.attrs?.listLabel as string | undefined
    const mark = label
      ? ` style="list-style-type: '${escapeHtml(label.replace(/[\\']/g, '\\$&'))} '"`
      : ''
    listHtml += `<li${jump}${mark}${dir}>${inner}`
  }

  // the last part is code of a code style
  let wasCode = false
  for (let i = 0; i < children.length; i++) {
    const node = children[i]
    const dir = direction(node)
    const inline = () => targetsOf(node) + inlineToHtml(node.content, inlineSel?.(i), kept)
    const inCode = wasCode
    wasCode = false
    if (isDeleted?.(i)) {
      // the deleted block still separates the surrounding lists in the document
      flushList()
      continue
    }
    if (node.type === 'docHeading') {
      flushList()
      const level = writtenLevel(node.attrs?.level)
      parts.push(`<h${level}${dir}>${inline()}</h${level}>`)
    } else if (node.type === 'docListItem') {
      const kind = (node.attrs?.kind as string) ?? 'bullet'
      const level = Math.max(0, Number(node.attrs?.ilvl) || 0)
      pushListItem(kind === 'ordered' ? 'ol' : 'ul', level, inline(), node)
    } else if (node.type === 'docParagraph') {
      flushList()
      if (isCodeParagraph(node, styles)) {
        const code = `${targetsOf(node)}${codeToHtml(node.content, inlineSel?.(i))}</pre>`
        const styled = isCodeStyle(node.attrs?.styleId, styles)
        // the consecutive paragraphs of a code style are the lines of one block
        if (styled && inCode) parts.push(`${parts.pop()!.slice(0, -'</pre>'.length)}\n${code}`)
        else parts.push(`<pre${dir}>${code}`)
        wasCode = styled
      } else if (isQuoteParagraph(node)) {
        parts.push(`<blockquote${dir}>${inline()}</blockquote>`)
      } else {
        const indent = markup?.firstLine?.(node)
        const style = indent ? ` style="text-indent: ${indent}em"` : ''
        parts.push(`<p${style}${dir}>${inline()}</p>`)
      }
    } else if (node.type === 'docTable') {
      flushList()
      parts.push(targetsOf(node) + tableToHtml(node, kept))
    } else if (markup) {
      flushList()
      parts.push(targetsOf(node) + markup.block(node))
    } else {
      flushList()
      const formula = node.attrs?.formulaDisplay as { tokens?: string[]; latex?: string } | null
      const latex = formulaLatex(formula)
      if (latex) {
        // full LaTeX recovered: the model can rewrite the formula losslessly
        parts.push(`<formula>${escapeHtml(latex)}</formula>`)
      } else if (formula?.tokens?.length) {
        parts.push(
          `<p>[Protected formula: ${escapeHtml(formula.tokens.join(' '))}, structure is read-only, kept as is]</p>`,
        )
      } else {
        const label = String(node.attrs?.label ?? node.attrs?.blockType ?? 'content')
        // fields (TOC lines, page numbers, dates…) expose their visible result text
        const preview = String(node.attrs?.previewText ?? '')
          .replace(/\s+/g, ' ')
          .trim()
        parts.push(
          `<p>[Protected content: ${escapeHtml(label)}${preview ? ` — visible text: "${escapeHtml(clip(preview, 300))}"` : ''}, kept as is]</p>`,
        )
      }
    }
  }
  flushList()
  return parts.join('\n')
}
