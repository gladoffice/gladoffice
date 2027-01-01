// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import {
  TABLE_HEADER_FILL,
  type Block,
  type Run,
  type TableCell,
  type TableModel,
} from '@gladoffice/docx-engine'
import { inlineToRuns, tableModelToPmNode, type PmMark, type PmNode } from '../../editor/convert'
import { CODE_BLOCK_PRESET } from '../../code-paragraph'
import { equationBlockJson, inlineEquationNodeJson } from '../../editor/equation'
import { safeLinkHref } from '../../editor/link-actions'
import { listNumber, numberListItems } from '../../editor/list-starts'
import type { KeptInline } from './serialize'

// ---- restricted HTML fragment -> PmNode[] ----

export interface NumIds {
  bullet: string | null
  ordered: string | null
}

/**
 * Preset paragraph format for <blockquote> (<pre> has CODE_BLOCK_PRESET): a combination of
 * existing Block-model properties, so the block stays fully editable and round-trips
 * byte-stable through parse -> generate -> parse (no schema/signature change).
 */
export const QUOTE_BLOCK_PRESET = {
  color: '666666',
  indentLeft: 720,
  borders: 'l',
} as const

/** pick an existing numbering id of the right kind so new list items join real docx numbering */
export function findNumId(blocks: Block[], kind: 'bullet' | 'ordered'): string | null {
  for (const block of blocks) {
    if (block.type === 'listItem' && block.list?.kind === kind) return block.list.numId
  }
  return null
}

function readFormula(latex: string, build: (latex: string) => PmNode): PmNode {
  try {
    return build(latex)
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e)
    throw new Error(`Cannot parse the LaTeX in <formula> (${reason}): ${latex}`, { cause: e })
  }
}

/**
 * The formulas of an HTML file as <formula> elements: the `data-latex` nodes our own exports
 * write, and MathML that carries its LaTeX (KaTeX's, Wikipedia's). Returns how many stay text:
 * LaTeX outside the parser's subset as its source, MathML without LaTeX as its letters.
 */
function readHtmlMath(root: Element): number {
  let asText = 0
  // KaTeX draws each formula again beside its MathML
  root.querySelectorAll('.katex-mathml + .katex-html').forEach((el) => el.remove())
  for (const el of root.querySelectorAll('[data-type$="-math"][data-latex], math')) {
    if (!root.contains(el)) continue // the MathML inside a data-latex node
    const annotation = el.querySelector('annotation[encoding="application/x-tex"]')
    const latex = (el.getAttribute('data-latex') ?? annotation?.textContent ?? '').trim()
    if (!latex) {
      el.querySelectorAll('annotation, annotation-xml').forEach((note) => note.remove())
      if (el.textContent?.trim()) asText++
      continue
    }
    try {
      inlineEquationNodeJson(latex)
      const formula = root.ownerDocument.createElement('formula')
      formula.textContent = latex
      el.replaceWith(formula)
    } catch {
      asText++
      const block = el.matches('[data-type="block-math"], [display="block"]')
      el.replaceWith(block ? `$$${latex}$$` : `$${latex}$`)
    }
  }
  return asText
}

const INLINE_MARK_TAGS: Record<string, string> = {
  strong: 'bold',
  b: 'bold',
  em: 'italic',
  i: 'italic',
  u: 'underline',
  s: 'strike',
  del: 'strike',
  strike: 'strike',
}

const takeInline = (el: Element, originals?: KeptInline) =>
  originals?.get(el.getAttribute('data-keep') ?? '')?.shift()

function parseInline(element: Node, marks: PmMark[], originals?: KeptInline): PmNode[] {
  const nodes: PmNode[] = []
  element.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = (child.textContent ?? '').replace(/ *\n\s*/g, ' ')
      if (text)
        nodes.push({ type: 'text', text, ...(marks.length > 0 ? { marks: [...marks] } : {}) })
      return
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return
    const el = child as Element
    const tag = el.tagName.toLowerCase()
    if (tag === 'img') {
      const node = takeInline(el, originals)
      if (node) nodes.push(node)
      return
    }
    if (tag === 'br') {
      nodes.push({ type: 'hardBreak' })
      return
    }
    if (tag === 'a') {
      // an unsafe target (javascript:, file:, ...) leaves the text unlinked
      const href = safeLinkHref(el.getAttribute('href'))
      const linked = href ? [...marks, { type: 'link', attrs: { href, rId: null } }] : marks
      nodes.push(...parseInline(el, linked, originals))
      return
    }
    if (tag === 'formula') {
      const latex = (el.textContent ?? '').trim()
      if (latex) nodes.push(readFormula(latex, inlineEquationNodeJson))
      return
    }
    const markType = tag === 'sup' || tag === 'sub' ? 'docTextStyle' : INLINE_MARK_TAGS[tag]
    if (markType) {
      const held = marks.find((m) => m.type === markType)
      const vertAlign = tag === 'sup' ? 'superscript' : 'subscript'
      // beside the attributes a quotation gives all its text
      const mark =
        markType === 'docTextStyle'
          ? { type: markType, attrs: { ...held?.attrs, vertAlign } }
          : { type: markType }
      nodes.push(...parseInline(el, [...marks.filter((m) => m !== held), mark], originals))
      return
    }
    // unknown inline tag (span etc.): keep its text content
    nodes.push(...parseInline(el, marks, originals))
  })
  return nodes
}

function blockNode(type: string, attrs: Record<string, unknown>, content: PmNode[]): PmNode {
  const node: PmNode = {
    type,
    attrs: { docxIndex: null, styleId: null, aiChanged: true, ...attrs },
  }
  if (content.length > 0) node.content = content
  return node
}

function parseList(
  el: Element,
  kind: 'bullet' | 'ordered',
  ilvl: number,
  numIds: NumIds,
  out: PmNode[],
  originals?: KeptInline,
): void {
  el.childNodes.forEach((child) => {
    if (child.nodeType !== Node.ELEMENT_NODE) return
    const item = child as Element
    const tag = item.tagName.toLowerCase()
    if (tag === 'ul' || tag === 'ol') {
      parseList(item, tag === 'ol' ? 'ordered' : 'bullet', ilvl + 1, numIds, out, originals)
      return
    }
    if (tag !== 'li') return
    const inline = item.ownerDocument.createDocumentFragment()
    const start = out.length
    const setNumber = listNumber(item.getAttribute('data-glad-number'))
    const attrs = {
      kind,
      numId: numIds[kind],
      ilvl: Math.min(ilvl, 4),
      ...(setNumber !== null && { setNumber }),
    }
    let numbered = false
    const flush = () => {
      const content = parseInline(inline, [], originals)
      inline.replaceChildren()
      if (!content.some((n) => n.type !== 'text' || n.text?.trim())) return
      out.push(
        numbered
          ? blockNode('docParagraph', {}, content)
          : blockNode('docListItem', attrs, content),
      )
      numbered = true
    }
    for (const part of [...item.childNodes]) {
      if (part.nodeType !== Node.ELEMENT_NODE || !(part as Element).matches('p,div,ul,ol,table')) {
        inline.append(part)
        continue
      }
      flush()
      const block = part as Element
      if (block.matches('ul,ol')) {
        parseList(
          block,
          block.localName === 'ol' ? 'ordered' : 'bullet',
          ilvl + 1,
          numIds,
          out,
          originals,
        )
      } else if (block.localName === 'table') {
        const table = parseTable(block, originals)
        if (table) out.push(table)
      } else {
        inline.append(block)
        flush()
      }
    }
    flush()
    if (out.length === start) out.push(blockNode('docListItem', attrs, []))
  })
}

/** stands for a run in a cell's text (a formula, a marked word) until the text is parted */
const RUN_SLOT = '\uFFFC'

/** paragraphs of one table cell: <br> and nested <p>/<div> split paragraphs */
function cellParas(
  cell: Element,
  bold: boolean,
  objects: PmNode[],
  originals?: KeptInline,
): Pick<TableCell, 'paras' | 'richParas'> {
  const paras: string[] = []
  const slots: Run[] = []
  let current = ''
  const push = () => {
    // a line break of the markup is no text at either end of a cell's line
    paras.push(current.replace(/^\s*\n\s*|\s*\n\s*$/g, '').replace(/ *\n\s*/g, ' '))
    current = ''
  }
  const addRuns = (runs: Run[]) => {
    slots.push(...runs)
    current += RUN_SLOT.repeat(runs.length)
  }
  const walk = (node: Node) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        current += (child.textContent ?? '').replaceAll(RUN_SLOT, '')
        return
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return
      const el = child as Element
      const tag = el.tagName.toLowerCase()
      if (tag === 'br') push()
      else if (tag === 'img') {
        const node = takeInline(el, originals)
        if (!node) return
        objects.push(node)
        addRuns([{ text: RUN_SLOT }])
      } else if (tag === 'formula') {
        const latex = (el.textContent ?? '').trim()
        if (!latex) return
        addRuns(inlineToRuns([readFormula(latex, inlineEquationNodeJson)]))
      } else if (tag === 'p' || tag === 'div') {
        if (current.trim()) push()
        walk(el)
        push()
      } else if (
        (INLINE_MARK_TAGS[tag] || /^(?:sup|sub|a)$/.test(tag)) &&
        !el.querySelector('p,div,img')
      ) {
        const inline = el.ownerDocument.createDocumentFragment()
        inline.append(el.cloneNode(true))
        for (const node of parseInline(inline, []))
          if (node.type === 'hardBreak') push()
          else addRuns(inlineToRuns([node]))
      } else walk(el)
    })
  }
  walk(cell)
  if (current || cell.lastChild?.nodeName === 'BR') push()
  if (slots.length === 0) return { paras: paras.length > 0 ? paras : [''] }
  const richParas = paras.map((para) => ({
    runs: para
      .split(/(\uFFFC)/)
      .filter(Boolean)
      .map((text) => {
        const run = text === RUN_SLOT ? slots.shift()! : { text }
        return bold && !run.math ? { ...run, bold } : run
      }),
  }))
  return { paras: richParas.map((p) => p.runs.map((run) => run.text).join('')), richParas }
}

/** A cell's own alignment, from text-align in its style or HTML's align attribute */
const cellAlign = (cell: Element | null) => {
  const style = /(?:^|;)\s*text-align\s*:\s*([a-z]+)/i.exec(cell?.getAttribute('style') ?? '')?.[1]
  const align = (style ?? cell?.getAttribute('align') ?? '').toLowerCase()
  return /^(?:left|center|right|justify)$/.test(align) ? align : undefined
}

/**
 * <table> -> protected table block: display TableModel + generated w:tbl
 * fragment. Cell texts are patched into the fragment at save time via the
 * existing genXml branch of pmDocToSavePlan (patchTableCellTexts), so the
 * model row/col counts must mirror the generated grid.
 */
function parseTable(el: Element, originals?: KeptInline): PmNode | null {
  const trs = Array.from(el.querySelectorAll('tr'))
  if (trs.length === 0) return null
  // A slot under a cell of several rows is an empty cell (null here), as a rewrite counts them.
  let covers = new Map<number, { rows: number; cols: number }>()
  const rawRows = trs.map((tr) => {
    const row: (Element | null)[] = []
    const next: typeof covers = new Map()
    let col = 0
    const pass = () => {
      for (let c = covers.get(col); c; c = covers.get(col)) {
        row.push(null)
        if (c.rows > 1) next.set(col, { ...c, rows: c.rows - 1 })
        col += c.cols
      }
    }
    for (const cell of tr.children) {
      if (!/^t[hd]$/i.test(cell.tagName)) continue
      pass()
      row.push(cell)
      const span = (name: string) => Math.max(1, Math.trunc(Number(cell.getAttribute(name))) || 1)
      const cols = span('colspan')
      if (span('rowspan') > 1) next.set(col, { rows: span('rowspan') - 1, cols })
      col += cols
    }
    pass()
    covers = next
    return row
  })
  const cols = Math.max(...rawRows.map((r) => r.length))
  if (cols === 0) return null
  const headerRow = rawRows[0].some((c) => c?.tagName.toLowerCase() === 'th')
  const objects: PmNode[] = []
  const rows: TableCell[][] = rawRows.map((cells, r) => {
    const isHeader = headerRow && r === 0
    const row: TableCell[] = cells.map((cell) => ({
      ...(cell ? cellParas(cell, isHeader, objects, originals) : { paras: [''] }),
      ...(isHeader ? { bold: true, fill: TABLE_HEADER_FILL } : {}),
    }))
    while (row.length < cols)
      row.push({ paras: [''], ...(isHeader ? { bold: true, fill: TABLE_HEADER_FILL } : {}) })
    return row
  })
  // equal column grid, like the ribbon insert and the save-path backfill
  // (pmTableToModel): without colWidthsPct the table renders with no <colgroup>,
  // leaving the fixed-layout column grid to the browser — fragile against
  // spanning pagination widgets and different from what a save/reload shows
  const table: TableModel = {
    rows,
    colWidthsPct: Array.from({ length: cols }, () => 100 / cols),
    // the page's text width, which the fixed grid's 6.5 in exceeds on A4
    widthPct: 100,
    autoFit: 'window',
  }
  const result = tableModelToPmNode(table)
  rawRows.forEach((cells, r) =>
    cells.forEach((cell, c) => {
      const align = cellAlign(cell)
      if (align)
        for (const p of result.content![r]!.content![c]!.content!) p.attrs = { ...p.attrs, align }
    }),
  )
  // Going through Word runs would discard picture attributes such as wrap distances.
  if (objects.length)
    for (const row of result.content!)
      for (const cell of row.content!)
        for (const p of cell.content!)
          p.content = p.content?.map((n) => (n.text === RUN_SLOT ? objects.shift()! : n))
  return result
}

/** <pre> -> mono/shaded paragraph; newlines preserved as hard breaks */
function parseCodeBlock(el: Element): PmNode | null {
  const text = (el.textContent ?? '').replace(/^\n/, '').replace(/\s+$/, '')
  if (!text) return null
  // Latin slot only: monospace applies to code text, an inherited CJK font stays intact
  const mark: PmMark = { type: 'docTextStyle', attrs: { fontAscii: CODE_BLOCK_PRESET.font } }
  const content: PmNode[] = []
  text.split('\n').forEach((line, i) => {
    if (i > 0) content.push({ type: 'hardBreak' })
    if (line !== '') content.push({ type: 'text', text: line, marks: [mark] })
  })
  return blockNode(
    'docParagraph',
    { shadingFill: CODE_BLOCK_PRESET.shadingFill, borders: CODE_BLOCK_PRESET.borders },
    content,
  )
}

/** <blockquote> -> indented gray paragraph with a left border */
function parseBlockquote(el: Element, originals?: KeptInline): PmNode | null {
  const mark: PmMark = { type: 'docTextStyle', attrs: { color: QUOTE_BLOCK_PRESET.color } }
  const inline = parseInline(el, [mark], originals)
  if (inline.length === 0) return null
  return blockNode(
    'docParagraph',
    { indentLeft: QUOTE_BLOCK_PRESET.indentLeft, borders: QUOTE_BLOCK_PRESET.borders },
    inline,
  )
}

/**
 * Parse a restricted HTML fragment returned by the model into top-level PmNodes.
 * Tolerates markdown code fences and plain-text responses. `onMathAsText` hears how many
 * formulas of an HTML file stay text.
 */
export function parseHtmlFragment(
  raw: string,
  numIds: NumIds,
  onMathAsText?: (count: number) => void,
  originals?: KeptInline,
): PmNode[] {
  let text = raw.trim()
  const fence = /```(?:html)?\s*([\s\S]*?)```/.exec(text)
  if (fence) text = fence[1].trim()
  if (!text) return []

  // plain text response (no tags): one paragraph per blank-line-separated chunk
  if (!/<[a-z][\s\S]*>/i.test(text)) {
    return text
      .split(/\n{2,}/)
      .map((para) =>
        blockNode('docParagraph', {}, [{ type: 'text', text: para.replace(/\s+/g, ' ').trim() }]),
      )
      .filter((n) => n.content?.[0]?.text)
  }

  const parsed = new DOMParser().parseFromString(trustedHtml(text), 'text/html')
  const mathAsText = readHtmlMath(parsed.body)
  if (mathAsText) onMathAsText?.(mathAsText)
  numberListItems(parsed.body)
  const out: PmNode[] = []
  const pushFormula = (el: Element) => {
    const latex = (el.textContent ?? '').trim()
    if (latex) out.push(readFormula(latex, equationBlockJson))
  }
  parsed.body.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const t = (child.textContent ?? '').trim()
      if (t) out.push(blockNode('docParagraph', {}, [{ type: 'text', text: t }]))
      return
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return
    const el = child as Element
    const tag = el.tagName.toLowerCase()
    const headingMatch = /^h([1-6])$/.exec(tag)
    if (headingMatch) {
      out.push(
        blockNode('docHeading', { level: Number(headingMatch[1]) }, parseInline(el, [], originals)),
      )
    } else if (tag === 'ul' || tag === 'ol') {
      parseList(el, tag === 'ol' ? 'ordered' : 'bullet', 0, numIds, out, originals)
    } else if (tag === 'table') {
      const node = parseTable(el, originals)
      if (node) out.push(node)
    } else if (tag === 'pre') {
      const node = parseCodeBlock(el)
      if (node) out.push(node)
    } else if (tag === 'blockquote') {
      const node = parseBlockquote(el, originals)
      if (node) out.push(node)
    } else if (tag === 'formula') {
      pushFormula(el)
    } else {
      const inline = parseInline(el, [], originals)
      if (tag === 'p' || inline.length > 0) out.push(blockNode('docParagraph', {}, inline))
    }
  })
  // blank paragraphs alone are no content: the tool refuses them, as it does an empty fragment
  return out.some((n) => n.type !== 'docParagraph' || n.content?.length) ? out : []
}

const BLOCK_TAG = /<\/?(h[1-6]|p|div|ul|ol|li|table|thead|tbody|tr|th|td|pre|blockquote)\b/gi

/**
 * Parse the replacement for a selected span: plain text or inline HTML, or a
 * single <p>…</p>. Any other block structure is refused — the selection lives
 * inside one text block, so a multi-block answer belongs to replace_blocks.
 */
export function parseInlineFragment(raw: string): PmNode[] {
  let text = raw.trim()
  const fence = /```(?:html)?\s*([\s\S]*?)```/.exec(text)
  if (fence) text = fence[1].trim()
  const single = /^<p(?:\s[^>]*)?>([\s\S]*)<\/p>$/i.exec(text)
  if (single) text = single[1]
  if (BLOCK_TAG.test(text)) {
    BLOCK_TAG.lastIndex = 0
    throw new Error(
      'replace_selection takes inline content for the selected span only; block tags (p/h*/ul/table…) mean a rewrite of whole blocks — use replace_blocks',
    )
  }
  const parsed = new DOMParser().parseFromString(trustedHtml(`<p>${text}</p>`), 'text/html')
  readHtmlMath(parsed.body)
  const p = parsed.body.firstElementChild
  return p ? parseInline(p, []) : []
}
