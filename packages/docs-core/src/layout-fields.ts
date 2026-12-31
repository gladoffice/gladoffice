// SPDX-License-Identifier: Apache-2.0
// Fields Word evaluates against the page layout (docs/spec/docs-layout-fields.md):
// STYLEREF in headers/footers and PAGEREF in the body. Display only: callers show
// the results in decorations and header/footer strips, never in the document model.
import type { HeaderFooter, HfParagraph, HfStyleRun, Run } from '@gladoffice/docx-engine'

/** a top-level paragraph of the laid-out flow */
export interface LayoutPara {
  /** flow-coordinate top (px), the space PageSlice.start lives in */
  top: number
  styleId?: string
  text: string
  /** every bookmark (user and internal) starting in the paragraph */
  bookmarks?: readonly string[]
}

/** style name or id a plain STYLEREF field names; null for switches or other fields */
export function styleRefName(instr: string): string | null {
  const m = /^\s*STYLEREF\s+(?:"([^"]+)"|(\S+))\s*(?:\\\*\s*MERGEFORMAT\s*)?$/i.exec(instr)
  return m ? (m[1] ?? m[2]).trim() : null
}

/** bookmark a page-number PAGEREF field points at; null for \p (above/below) and other fields */
export function pageRefBookmark(instr: string): string | null {
  const m = /^\s*PAGEREF\s+(?:"([^"]+)"|(\S+))((?:\s+\\[^\s]+)*)\s*$/i.exec(instr)
  if (!m || /\\p\b/i.test(m[3] ?? '')) return null
  return (m[1] ?? m[2]).trim()
}

const styleKey = (s: string) => s.replace(/\s+/g, '').toLowerCase()

export interface LayoutFieldsInput {
  slices?: readonly { section: number }[]
  paras: readonly LayoutPara[]
  /** 0-based page index of a flow y (px) */
  pageOf: (top: number) => number
  /** displayed number of a 0-based page (its section's number format) */
  pageText: (pageIdx: number) => string
  /** style id → display name (w:name), for STYLEREF "Heading 1" against id Heading1 */
  styleName?: (styleId: string) => string | undefined
}

export interface LayoutFields {
  /** result of a field in the header/footer of page `pageIdx`, null = keep the cached text */
  hfField(instr: string, pageIdx: number): string | null
  /** result of a field in the body, null = keep the cached text */
  bodyField(instr: string): string | null
}

export function layoutFields(input: LayoutFieldsInput): LayoutFields {
  const { paras, pageOf, pageText, styleName } = input
  const counts = new Map<number, number>()
  for (const { section } of input.slices ?? []) counts.set(section, (counts.get(section) ?? 0) + 1)
  const byStyle = new Map<string, Array<{ page: number; text: string }>>()
  const bookmarkPage = new Map<string, number>()
  for (const p of paras) {
    const page = pageOf(p.top)
    for (const b of p.bookmarks ?? []) if (!bookmarkPage.has(b)) bookmarkPage.set(b, page)
    if (!p.styleId) continue
    const keys = new Set([styleKey(p.styleId)])
    const name = styleName?.(p.styleId)
    if (name) keys.add(styleKey(name))
    for (const k of keys) {
      let list = byStyle.get(k)
      if (!list) byStyle.set(k, (list = []))
      list.push({ page, text: p.text })
    }
  }
  return {
    hfField(instr, pageIdx) {
      if (instr === 'SECTIONPAGES') {
        const slice = input.slices?.[pageIdx]
        return slice ? String(counts.get(slice.section)) : null
      }
      const name = styleRefName(instr)
      if (name === null) return null
      const list = byStyle.get(styleKey(name))
      if (!list?.length) return null
      // first on the page, else the last before it, else the first after it (Word)
      let before: string | null = null
      for (const e of list) {
        if (e.page === pageIdx) return e.text
        if (e.page < pageIdx) before = e.text
        else return before ?? e.text
      }
      return before
    },
    bodyField(instr) {
      const name = pageRefBookmark(instr)
      if (name === null) return null
      const page = bookmarkPage.get(name)
      return page === undefined ? null : pageText(page)
    },
  }
}

/** a header/footer value with its field runs showing `text`'s results (unchanged runs keep identity) */
export function withHfFieldResults(
  value: HeaderFooter,
  text: (instr: string) => string | null,
): HeaderFooter {
  return mapHfRuns(value, (r) => {
    if (r.instrField === undefined) return r
    const shown = text(r.instrField)
    return shown === null || shown === r.text ? r : { ...r, text: shown }
  })
}

/** a header/footer value with every paragraph and cell run passed through `map` (unchanged runs keep identity) */
export function mapHfRuns(value: HeaderFooter, map: (run: Run) => Run): HeaderFooter {
  if (!value.paras) return value
  let changed = false
  const mapRuns = (runs: Run[]): Run[] => {
    let local = false
    const out = runs.map((r) => {
      const next = map(r)
      if (next !== r) local = true
      return next
    })
    if (!local) return runs
    changed = true
    return out
  }
  const paras = value.paras.map((p): HfParagraph => {
    const runs = mapRuns(p.runs)
    const cells = p.cells?.map((c) => {
      const cellParas = c.paras.map(mapRuns)
      return cellParas.some((r, i) => r !== c.paras[i]) ? { ...c, paras: cellParas } : c
    })
    const cellsChanged = !!cells && cells.some((c, i) => c !== p.cells![i])
    return runs !== p.runs || cellsChanged ? { ...p, runs, ...(cells ? { cells } : {}) } : p
  })
  return changed ? { ...value, paras } : value
}

const FONT_KEYS = ['font', 'fontAscii'] as const
/** right-to-left runs read the style's complex-script twins instead of these */
const LATIN_KEYS = ['sizeHalfPoints', 'bold', 'italic'] as const
const OTHER_KEYS = ['underline', 'strike', 'caps', 'color', 'charSpacingTwips'] as const

function withStyle(run: Run, style: HfStyleRun): Run {
  const keys = [
    ...(run.font || run.fontAscii ? [] : FONT_KEYS),
    ...(run.rtl ? [] : LATIN_KEYS),
    ...OTHER_KEYS,
  ].filter((key) => run[key] === undefined && style[key] !== undefined)
  return Object.assign({}, run, ...keys.map((key) => ({ [key]: style[key] })))
}

/** the strip as it is drawn: what a line's style gives stands on each of its runs */
export function withHfStyleRuns(value: HeaderFooter): HeaderFooter {
  if (!value.paras) return value
  const paras = value.paras.map((p): HfParagraph => {
    const { styleRun } = p
    const cells = p.cells?.map((c) => ({
      ...c,
      paras: c.paras.map((runs, i) => {
        const props = c.paraProps?.[i]
        const style = { sizeHalfPoints: props?.sizeHalfPoints, ...props?.styleRun }
        return runs.map((r) => withStyle(r, style))
      }),
    }))
    return {
      ...p,
      runs: styleRun ? p.runs.map((r) => withStyle(r, styleRun)) : p.runs,
      ...(cells ? { cells } : {}),
    }
  })
  return { ...value, paras }
}

/** visible text of a canvas block: editor chrome (contenteditable=false widgets) is skipped */
export function blockPlainText(el: HTMLElement): string {
  let out = ''
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) out += (child as Text).data
      else if (child.nodeType === 1) {
        const e = child as HTMLElement
        if (e.getAttribute('contenteditable') === 'false' || e.classList.contains('page-gap'))
          continue
        walk(e)
      }
    }
  }
  walk(el)
  return out.replace(/[\u200b\ufeff]/g, '').trim()
}
