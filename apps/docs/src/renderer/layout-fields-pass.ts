// SPDX-License-Identifier: Apache-2.0
// One pagination pass's layout-time fields (docs/spec/docs-layout-fields.md): STYLEREF
// for the header/footer strips and PAGEREF for the body decorations.
import { SECTION_PAGES_MARK } from '@gladoffice/docx-engine'
import type { EditorView } from '@tiptap/pm/view'
import type { HfPartInfo, Run, SectionInfo, StyleInfo } from '@gladoffice/docx-engine'
import {
  formatPageNumber,
  pageAt,
  pageNumbers,
  type BlockBox,
  type PageSlice,
} from '@gladoffice/docs-core/pagination'
import {
  blockPlainText,
  layoutFields,
  pageRefBookmark,
  styleRefName,
  type LayoutFields,
  type LayoutPara,
} from '@gladoffice/docs-core/layout-fields'
import { instrFieldRanges, layoutParaOf } from '@gladoffice/docs-core/editor/layout-field-decos'
import { TopLevelPositions } from '@gladoffice/docs-core/editor/top-level-pos'

/** fields that keep their cached results everywhere */
export const NO_LAYOUT_FIELDS: LayoutFields = { hfField: () => null, bodyField: () => null }

const hasLayoutField = (runs: Run[]) =>
  runs.some(
    (r) =>
      r.text.includes(SECTION_PAGES_MARK) ||
      (r.instrField !== undefined && styleRefName(r.instrField) !== null),
  )

/** the document's header/footer parts hold a layout field */
function partsUseLayoutFields(parts: Record<string, HfPartInfo> | undefined): boolean {
  return Object.values(parts ?? {}).some((part) =>
    part.paras.some(
      (p) => hasLayoutField(p.runs) || !!p.cells?.some((c) => c.paras.some(hasLayoutField)),
    ),
  )
}

/** Header/footer results from measured canvas blocks alone (the preview snapshot has no view) */
export function domLayoutFields(
  blocks: BlockBox[],
  slices: PageSlice[],
  styles: Map<string, StyleInfo> | undefined,
  hfParts: Record<string, HfPartInfo> | undefined,
): LayoutFields {
  if (slices.length === 0 || !partsUseLayoutFields(hfParts)) return NO_LAYOUT_FIELDS
  const paras: LayoutPara[] = []
  const seen = new Set<Element>()
  for (const b of blocks) {
    if (!b.el || seen.has(b.el)) continue
    seen.add(b.el)
    const styleId = b.el.dataset.style
    if (styleId) paras.push({ top: b.top, styleId, text: blockPlainText(b.el) })
  }
  return layoutFields({
    slices,
    paras,
    pageOf: (top) => Math.max(0, Math.min(pageAt(slices, top + 1) - 1, slices.length - 1)),
    pageText: (i) => String(i + 1),
    styleName: (id) => styles?.get(id)?.name,
  })
}

export function passLayoutFields(opts: {
  view: EditorView
  blocks: BlockBox[]
  slices: PageSlice[]
  secList: SectionInfo[] | null | undefined
  styles: Map<string, StyleInfo> | undefined
  hfParts: Record<string, HfPartInfo> | undefined
  /** parsed blocks: passthrough blocks keep their bookmarks in the original XML only */
  parsedBlocks?: ReadonlyArray<{ docxIndex?: number | null; originalXml?: string | null }>
}): LayoutFields {
  const { view, blocks, slices, secList, styles } = opts
  if (slices.length === 0) return NO_LAYOUT_FIELDS
  const needsBody = instrFieldRanges(view.state.doc).some((r) => pageRefBookmark(r.instr) !== null)
  if (!needsBody && !partsUseLayoutFields(opts.hfParts)) return NO_LAYOUT_FIELDS
  const nums = secList ? pageNumbers(slices, secList) : slices.map((_, n) => n + 1)
  let byIdx: Map<number, string[]> | null = null
  const xmlBookmarks = () => {
    if (byIdx) return byIdx
    byIdx = new Map()
    for (const b of opts.parsedBlocks ?? []) {
      if (b.docxIndex == null || !b.originalXml?.includes('w:bookmarkStart')) continue
      byIdx.set(
        b.docxIndex,
        [...b.originalXml.matchAll(/<w:bookmarkStart\b[^>]*\bw:name="([^"]+)"/g)].map((m) => m[1]),
      )
    }
    return byIdx
  }
  const positions = new TopLevelPositions(view)
  const paras: LayoutPara[] = []
  const seen = new Set<Element>()
  for (const b of blocks) {
    if (!b.el || seen.has(b.el)) continue
    seen.add(b.el)
    const at = positions.of(b.el)
    const node = at ? view.state.doc.nodeAt(at.from) : null
    if (!node) continue
    const para = layoutParaOf(node, b.top)
    const idx = node.attrs?.docxIndex as number | null | undefined
    const xmlMarks =
      idx != null && node.type.name === 'docProtected' ? xmlBookmarks().get(idx) : undefined
    if (xmlMarks) para.bookmarks = [...(para.bookmarks ?? []), ...xmlMarks]
    paras.push(para)
  }
  return layoutFields({
    slices,
    paras,
    pageOf: (top) => Math.max(0, Math.min(pageAt(slices, top + 1) - 1, slices.length - 1)),
    pageText: (i) =>
      formatPageNumber(
        nums[i] ?? i + 1,
        secList?.[Math.min(slices[i].section, secList.length - 1)]?.pageNumberFmt,
      ),
    styleName: (id) => styles?.get(id)?.name,
  })
}
