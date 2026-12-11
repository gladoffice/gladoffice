// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  CITATION_FIELD_RE,
  patchFieldParagraphXml,
  applyImageWrap,
  applyImageZOrder,
  applyShapeZOrderAt,
  onPicture,
  patchImageParagraphXml,
  patchMathTokens,
  patchTableCellTexts,
  patchDrawingExtent,
  patchTextboxSizes,
  patchShapeStyles,
  patchTextboxParas,
  generateTableModelXml,
  type Block,
  type ChartDisplay,
  type ChartPatch,
  type FieldDisplay,
  type ImageWrap,
  type NewChart,
  type NewImage,
  type SaveBlock,
  type SdtShell,
  type TableModel,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { t } from '../../i18n/locale'
import { isStraightLineKind } from '../shape-svg'
import { shapeWrapOf } from '../floating-z-order'
import { applyShapeWrapForSaveAt } from '../shape-wrap-save'
import type { PmNode } from '../convert'
import {
  tableStructureSignature,
  tableFormattingSignature,
  paragraphFormatsOf,
  unwrapBlockRevisionXml,
  pmTableToModel,
  unchangedTableRows,
} from './pm-table-model'
import {
  tableHasNewImages,
  retargetedPictures,
  imageFromProtectedAttrs,
  stripAnchorMarkers,
  chartPatchOf,
  imagePatchOf,
  tableTextsPatch,
  tableTextsPatchFromModel,
  textboxParasPatch,
  textboxSizesPatch,
  textboxStylesPatch,
  shapeWrapPatchOf,
  fieldTextPatch,
  formulaTokensPatch,
} from './save-patches'
import { applyRawPPr, pmNodeToGeneratedBlock, mergeRuns } from './generated-blocks'
import { signatureOfBlock, signatureOfGenerated } from './signatures'

// ---- ProseMirror doc -> SaveBlock[] (dirty detection via content signatures) ----

export interface SavePlan {
  saveBlocks: SaveBlock[]
  /**
   * Chart data edits. These patch the chart's own zip part, not the body
   * paragraph, which stays byte-identical. See chartPartPatches.
   */
  chartPatches: Array<{ partPath: string; patch: ChartPatch }>
  /**
   * docxIndex of an original block -> its index in saveBlocks. Ink
   * annotations anchor by docxIndex and the engine wants finalBlocks indexes.
   */
  saveBlockIndexByDocx: Map<number, number>
  /** count of blocks whose content was regenerated */
  changedCount: number
  /** count of original blocks removed */
  deletedCount: number
  totalOriginal: number
}

/** Zotero's fields and the other reference managers' (docs-citation-fields.md) */
const ZOTERO_FIELD_INSTR_RE = CITATION_FIELD_RE
type ZoteroFieldPart = 'single' | 'begin' | 'inside' | 'end'
interface ZoteroTextRef {
  blockIndex: number
  /** ordinal of the leaf among the block's leaves, for adjacency checks */
  leafIndex: number
  node: PmNode
  markIndex: number
  instr: string
  fieldId: number | null
  part: string | null
}

/**
 * Zotero fields whose result spans paragraphs share a fieldId, and each run's
 * part decides where the field begin/end runs are written. Editing can leave a
 * group without those runs (paragraph deleted, begin run split by Enter, last
 * run's text removed, pasted copy without ids), so the parts are recomputed
 * from document order before saving: the first run begins, the last one ends,
 * and a group interrupted by another field or a non-paragraph block becomes
 * separate fields instead of swallowing what lies between.
 */
export function normalizeZoteroFieldParts(doc: PmNode): PmNode {
  const blocks = doc.content ?? []
  const refs: ZoteroTextRef[] = []
  const leafCounts: number[] = []
  const collect = (node: PmNode, blockIndex: number) => {
    if (node.content) {
      for (const child of node.content) collect(child, blockIndex)
      return
    }
    const leafIndex = leafCounts[blockIndex]++
    if (node.text === undefined) return
    const markIndex = (node.marks ?? []).findIndex(
      (m) => m.type === 'instrField' && ZOTERO_FIELD_INSTR_RE.test(String(m.attrs?.instr ?? '')),
    )
    if (markIndex < 0) return
    const attrs = node.marks![markIndex].attrs ?? {}
    const id = Number(attrs.fieldId)
    refs.push({
      blockIndex,
      leafIndex,
      node,
      markIndex,
      instr: String(attrs.instr ?? ''),
      fieldId: Number.isSafeInteger(id) && id > 0 ? id : null,
      part: typeof attrs.fieldPart === 'string' ? attrs.fieldPart : null,
    })
  }
  blocks.forEach((block, index) => {
    leafCounts[index] = 0
    collect(block, index)
  })
  if (refs.length === 0) return doc

  let nextId = Math.max(0, ...refs.map((ref) => ref.fieldId ?? 0)) + 1
  // runs that lost their id (clipboard round trip) rejoin as one field while they
  // touch each other with the same instruction (or end one paragraph and open the
  // next); two copies of a citation with text between them stay two fields, and
  // they never join a field that kept its id
  const touches = (prev: ZoteroTextRef, next: ZoteroTextRef) =>
    prev.blockIndex === next.blockIndex
      ? next.leafIndex === prev.leafIndex + 1
      : next.blockIndex === prev.blockIndex + 1 &&
        prev.leafIndex === leafCounts[prev.blockIndex] - 1 &&
        next.leafIndex === 0
  const lostId = new Set<ZoteroTextRef>()
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i]
    if (ref.fieldId !== null) continue
    const prev = refs[i - 1]
    const joins =
      prev !== undefined && lostId.has(prev) && prev.instr === ref.instr && touches(prev, ref)
    ref.fieldId = joins ? prev.fieldId : nextId++
    ref.part = null
    lostId.add(ref)
  }
  const groups = new Map<number, ZoteroTextRef[]>()
  const idsInBlock = new Map<number, Set<number>>()
  for (const ref of refs) {
    const id = ref.fieldId!
    groups.set(id, [...(groups.get(id) ?? []), ref])
    idsInBlock.set(ref.blockIndex, new Set([...(idsInBlock.get(ref.blockIndex) ?? []), id]))
  }
  const isParagraphBlock = (index: number) => {
    const type = blocks[index]?.type
    return type === 'docParagraph' || type === 'docHeading' || type === 'docListItem'
  }
  const desired = new Map<PmNode, { markIndex: number; fieldId: number; part: ZoteroFieldPart }>()
  for (const [id, members] of groups) {
    const segments: ZoteroTextRef[][] = [[members[0]]]
    for (let i = 1; i < members.length; i++) {
      const prev = members[i - 1]
      const cur = members[i]
      let split = false
      for (let b = prev.blockIndex + 1; b < cur.blockIndex && !split; b++) {
        const others = idsInBlock.get(b)
        split = !isParagraphBlock(b) || (others !== undefined && [...others].some((o) => o !== id))
      }
      if (split) segments.push([cur])
      else segments[segments.length - 1].push(cur)
    }
    segments.forEach((segment, si) => {
      const fieldId = si === 0 ? id : nextId++
      segment.forEach((ref, ri) => {
        const part: ZoteroFieldPart =
          segment.length === 1
            ? 'single'
            : ri === 0
              ? 'begin'
              : ri === segment.length - 1
                ? 'end'
                : 'inside'
        const idAttr = Number(ref.node.marks![ref.markIndex].attrs?.fieldId)
        if (idAttr !== fieldId || ref.part !== part)
          desired.set(ref.node, { markIndex: ref.markIndex, fieldId, part })
      })
    })
  }
  if (desired.size === 0) return doc

  const rebuild = (node: PmNode): PmNode => {
    const want = desired.get(node)
    if (want) {
      const marks = node.marks!.map((mark, i) =>
        i === want.markIndex
          ? { ...mark, attrs: { ...mark.attrs, fieldId: want.fieldId, fieldPart: want.part } }
          : mark,
      )
      return { ...node, marks }
    }
    if (!node.content) return node
    let changed = false
    const content = node.content.map((child) => {
      const next = rebuild(child)
      if (next !== child) changed = true
      return next
    })
    return changed ? { ...node, content } : node
  }
  return rebuild(doc)
}

/** Body element ranges of the parsed document (`parsed.extras.elements`), by docxIndex. */
export type ElementRanges = ReadonlyArray<{ start: number; end: number }>

/**
 * The blocks each w:altChunk expanded into, by docxIndex: the first keeps the
 * chunk element's bytes, the rest have empty ranges right after it.
 */
export function altChunkGroups(originalBlocks: Block[], elements: ElementRanges): number[][] {
  const groups: number[][] = []
  let current: number[] | null = null
  const blocks = originalBlocks
    .filter((block) => !block.hidden && block.docxIndex !== null)
    .sort((a, b) => a.docxIndex! - b.docxIndex!)
  for (const block of blocks) {
    const range = elements[block.docxIndex!]
    if (!block.altChunk || !range) current = null
    else if (range.start < range.end) groups.push((current = [block.docxIndex!]))
    else if (current) current.push(block.docxIndex!)
  }
  return groups
}

/**
 * Plan a save (docs/spec/docs-alt-chunks.md). A w:altChunk whose blocks all stay
 * original, in place and in order, is written back as the chunk element. When any
 * of them was edited, moved or deleted, the whole chunk becomes native content: its
 * surviving blocks are planned as new blocks, and `materializedNumIds` lists the
 * list numbering ids they use, for the caller to define.
 */
export function pmDocToSavePlan(
  inputDoc: PmNode,
  originalBlocks: Block[],
  elements?: ElementRanges,
) {
  const steps = savePlanSteps(inputDoc, originalBlocks, elements)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

/** Build the same plan, giving other tasks time between top-level blocks. */
export async function pmDocToSavePlanInSteps(
  inputDoc: PmNode,
  originalBlocks: Block[],
  elements: ElementRanges | undefined,
  between: () => Promise<void>,
  budgetMs = 12,
) {
  const steps = savePlanSteps(inputDoc, originalBlocks, elements)
  let start = performance.now()
  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done) return step.value
    if (performance.now() - start >= budgetMs) {
      await between()
      start = performance.now()
    }
  }
}

function* savePlanSteps(
  inputDoc: PmNode,
  originalBlocks: Block[],
  elements?: ElementRanges,
): Generator<void, SavePlan & { materializedNumIds?: string[] }, void> {
  const plan = yield* planSave(inputDoc, originalBlocks)
  const groups = elements ? altChunkGroups(originalBlocks, elements) : []
  const keptAt = (idx: number) =>
    plan.saveBlocks.findIndex((block) => block.kind === 'original' && block.docxIndex === idx)
  const broken = groups.filter((group) => {
    const first = keptAt(group[0])
    return first < 0 || group.some((idx, k) => keptAt(idx) !== first + k)
  })
  if (!broken.length) return plan
  const materialize = new Set(broken.flat())
  const numIds = new Set<string>()
  const collectNumIds = (node: PmNode) => {
    if (node.type === 'docListItem' && node.attrs?.numId != null)
      numIds.add(String(node.attrs.numId))
    node.content?.forEach(collectNumIds)
  }
  const doc: PmNode = {
    ...inputDoc,
    content: inputDoc.content?.map((node) => {
      const idx = node.attrs?.docxIndex
      if (typeof idx !== 'number' || !materialize.has(idx)) return node
      collectNumIds(node)
      return { ...node, attrs: { ...node.attrs, docxIndex: null } }
    }),
  }
  return { ...(yield* planSave(doc, originalBlocks)), materializedNumIds: [...numIds] }
}

function* planSave(inputDoc: PmNode, originalBlocks: Block[]): Generator<void, SavePlan, void> {
  const doc = normalizeZoteroFieldParts(inputDoc)
  const originalByIndex = new Map<number, Block>()
  for (const block of originalBlocks) {
    if (!block.hidden && block.docxIndex !== null) originalByIndex.set(block.docxIndex, block)
  }

  // Mixed-encoding guard: parse compresses wild producer relativeHeight values
  // (LibreOffice writes 1, 2, …) to compact ranks, but the raw XML keeps the
  // wild bytes. Word paints by the raw value, so rewriting ONE anchor to the
  // base+rank encoding while wild siblings survive would invert the saved
  // paint order. Once any wrap/z-order edit exists, every normalized anchor is
  // rewritten to base+rank; untouched documents still keep their bytes.
  const hasZOrderEdit = (nodes: PmNode[] | undefined): boolean => {
    for (const n of nodes ?? []) {
      if (n.type === 'docProtected' && n.attrs?.blockType === 'image') {
        const idx = n.attrs.docxIndex as number | null | undefined
        const orig = idx !== null && idx !== undefined ? originalByIndex.get(idx) : undefined
        if (orig) {
          const wrap = (n.attrs.imageWrap as ImageWrap | null) ?? null
          const z = n.attrs.imageZOrder != null ? Number(n.attrs.imageZOrder) : undefined
          if (wrap !== (orig.imageWrap ?? null) || (z !== undefined && z !== orig.imageZOrder))
            return true
        }
      }
      if (hasZOrderEdit(n.content)) return true
    }
    return false
  }
  const harmonizeZOrders =
    originalBlocks.some((b) => b.imageZOrderNormalized) && hasZOrderEdit(doc.content)

  // Multi-block sdt groups (one w:sdt split into N blocks): the shell open/close
  // bytes live on the first/last member. Track which surviving member emits
  // them so deleting or regenerating a boundary member never unbalances the sdt.
  const sdtGroupOf = new Map<number, number>()
  const sdtGroupShells = new Map<number, SdtShell>()
  // first/last original member per group: nested content controls leave wrapper
  // fragments on MIDDLE members' closeXml, so "emits closeXml" alone no longer
  // means "emits the group close" — only the boundary members do
  const sdtGroupFirst = new Map<number, number>()
  const sdtGroupLast = new Map<number, number>()
  for (const block of originalBlocks) {
    const shell = block.sdtShell
    if (block.hidden || block.docxIndex === null || shell?.group === undefined) continue
    sdtGroupOf.set(block.docxIndex, shell.group)
    if (!sdtGroupFirst.has(shell.group)) sdtGroupFirst.set(shell.group, block.docxIndex)
    sdtGroupLast.set(shell.group, block.docxIndex)
    const agg = sdtGroupShells.get(shell.group)
    if (!agg) sdtGroupShells.set(shell.group, { ...shell })
    else {
      if (shell.openXml) agg.openXml = shell.openXml
      if (shell.closeXml) agg.closeXml = shell.closeXml
    }
  }
  const sdtGroupEmits = new Map<
    number,
    Array<{ at: number; idx: number; open: boolean; close: boolean }>
  >()

  const saveBlocks: SaveBlock[] = []
  const chartPatches: Array<{ partPath: string; patch: ChartPatch }> = []
  const saveBlockIndexByDocx = new Map<number, number>()
  let changedCount = 0
  const usedIndexes = new Set<number>()
  /** record where an original anchor ended up in saveBlocks (set before push) */
  const mapAnchor = (idx: number) => saveBlockIndexByDocx.set(idx, saveBlocks.length)

  const recordSdtEmit = (node: PmNode, sb: SaveBlock, at: number) => {
    const idx = node.attrs?.docxIndex as number | null | undefined
    if (idx === null || idx === undefined) return
    if (saveBlockIndexByDocx.get(idx) !== at) return
    const group = sdtGroupOf.get(idx)
    if (group === undefined) return
    const shell = sdtGroupShells.get(group)!
    let open = false
    let close = false
    if (sb.kind === 'original') {
      const original = originalByIndex.get(idx)
      open = !!original?.sdtShell?.openXml
      close = !!original?.sdtShell?.closeXml
    } else if (sb.kind === 'generated') {
      open = !!sb.block.sdtShell?.openXml
      close = !!sb.block.sdtShell?.closeXml
    } else if (sb.kind === 'table') {
      open = !!sb.sdtShell?.openXml
      close = !!sb.sdtShell?.closeXml
    } else if (sb.kind === 'xml') {
      open = !!shell.openXml && sb.xml.startsWith(shell.openXml)
      close = !!shell.closeXml && sb.xml.endsWith(shell.closeXml)
    }
    // middle members may emit nested wrapper fragments; only the boundary
    // members' bytes are the group open/close the rebalance below cares about
    open = open && sdtGroupFirst.get(group) === idx
    close = close && sdtGroupLast.get(group) === idx
    let emits = sdtGroupEmits.get(group)
    if (!emits) sdtGroupEmits.set(group, (emits = []))
    emits.push({ at, idx, open, close })
  }

  const planNode = (node: PmNode) => {
    const revision = node.attrs?.blockRevision as {
      kind: 'ins' | 'del'
      author: string
      date?: string
      id?: string
    } | null
    const pushBlock = (block: SaveBlock) => {
      recordSdtEmit(node, block, saveBlocks.length)
      const savedRevision =
        block.kind === 'original' && originalByIndex.get(block.docxIndex)?.blockRevision
      // An original block already contains its revision, including the original run ids.
      saveBlocks.push(
        revision && JSON.stringify(revision) !== JSON.stringify(savedRevision)
          ? { ...block, revision }
          : block,
      )
    }
    if (node.type === 'docTable') {
      const idx = node.attrs?.docxIndex as number | null
      const original =
        idx !== null && idx !== undefined && !usedIndexes.has(idx)
          ? originalByIndex.get(idx)
          : undefined
      const model = pmTableToModel(node)
      if (tableHasNewImages(model)) {
        changedCount++
        if (original) {
          usedIndexes.add(idx!)
          mapAnchor(idx!)
        }
        pushBlock({
          kind: 'table',
          table: model,
          ...(original
            ? {
                docxIndex: idx!,
                originalXml: original.originalXml ?? undefined,
                sdtShell: original.sdtShell,
              }
            : {}),
        })
        return
      }
      if (original?.type === 'table') {
        usedIndexes.add(idx!)
        mapAnchor(idx!)
        const structurallyUnchanged =
          node.attrs?.originalStructure === tableStructureSignature(node)
        const formatting = tableFormattingSignature(node, node.attrs?.originalFormatting)
        const formattingUnchanged = node.attrs?.originalFormatting === formatting
        if (
          original.blockRevision &&
          !revision &&
          structurallyUnchanged &&
          formattingUnchanged &&
          original.originalXml
        ) {
          changedCount++
          pushBlock({ kind: 'xml', xml: unwrapBlockRevisionXml(original.originalXml) })
          return
        }
        // only the cells' character formatting changed: the cell patch writes it
        const runsOnly =
          structurallyUnchanged &&
          !formattingUnchanged &&
          paragraphFormatsOf(node.attrs?.originalFormatting) === paragraphFormatsOf(formatting)
        const tableTexts =
          structurallyUnchanged && (formattingUnchanged || runsOnly)
            ? tableTextsPatchFromModel(model, original, runsOnly)
            : null
        let unpatched = false
        const patched =
          tableTexts && tableTexts !== 'regenerate' && original.originalXml
            ? patchTableCellTexts(original.originalXml, tableTexts, () => (unpatched = true))
            : null
        if (patched !== null && !unpatched) {
          changedCount++
          const retarget = retargetedPictures(model)
          pushBlock({
            kind: 'xml',
            xml: patched,
            docxIndex: idx!,
            ...(retarget.length ? { retarget } : {}),
          })
        } else if (
          tableTexts === null &&
          structurallyUnchanged &&
          (formattingUnchanged || runsOnly)
        ) {
          pushBlock({ kind: 'original', docxIndex: idx! })
        } else {
          changedCount++
          // rows the edit left keep their bytes (docs-source-roundtrip.md, Writer hygiene)
          const keepRows = original.originalXml ? unchangedTableRows(node) : null
          const retarget = retargetedPictures(model)
          pushBlock({
            kind: 'xml',
            xml: generateTableModelXml(
              keepRows ? { ...model, keepRows } : model,
              original.originalXml ?? undefined,
            ),
            ...(retarget.length ? { retarget } : {}),
          })
        }
      } else {
        changedCount++
        pushBlock({ kind: 'xml', xml: generateTableModelXml(model) })
      }
      return
    }
    if (node.type === 'docProtected') {
      const idx = node.attrs?.docxIndex as number | null
      if (idx !== null && idx !== undefined && originalByIndex.has(idx) && !usedIndexes.has(idx)) {
        usedIndexes.add(idx)
        mapAnchor(idx)
        const original = originalByIndex.get(idx)!
        if (original.blockRevision && !revision && original.originalXml) {
          changedCount++
          pushBlock({ kind: 'xml', xml: unwrapBlockRevisionXml(original.originalXml) })
          return
        }
        const imagePatch = imagePatchOf(node, original)
        const tableTexts = tableTextsPatch(node, original)
        const textboxTexts = textboxParasPatch(node, original)
        const textboxSizes = textboxSizesPatch(node, original)
        const textboxStyles = textboxStylesPatch(node, original)
        const shapeWrapChanges = shapeWrapPatchOf(node, original)
        const textboxOffsetX =
          node.attrs?.imageOffsetXEmu != null ? Number(node.attrs.imageOffsetXEmu) : undefined
        const textboxOffsetY =
          node.attrs?.imageOffsetYEmu != null ? Number(node.attrs.imageOffsetYEmu) : undefined
        const textboxPositionChanged =
          !!original.textboxes?.length &&
          textboxOffsetX !== undefined &&
          textboxOffsetY !== undefined &&
          (textboxOffsetX !== original.imageOffsetXEmu ||
            textboxOffsetY !== original.imageOffsetYEmu)
        const fieldText = fieldTextPatch(node, original)
        const formulaTokens = formulaTokensPatch(node, original)
        // chart data edits live in the chart's own part; the body block stays original
        const chartPatch = chartPatchOf(node, original)
        if (chartPatch) {
          changedCount++
          chartPatches.push(chartPatch)
        }
        // chart resize rewrites the body drawing's extent
        const chartDisplay = node.attrs?.chartDisplay as ChartDisplay | null
        const chartSize =
          chartDisplay?.widthPx &&
          chartDisplay.heightPx &&
          (chartDisplay.widthPx !== original.chartDisplay?.widthPx ||
            chartDisplay.heightPx !== original.chartDisplay?.heightPx)
            ? { w: chartDisplay.widthPx, h: chartDisplay.heightPx }
            : null
        const imageReplace =
          original.type === 'image'
            ? (node.attrs?.imageReplace as { base64: string; mime: string; svg?: string } | null)
            : null
        if ((imagePatch || imageReplace) && original.originalXml) {
          changedCount++
          let xml = original.originalXml
          if (imagePatch) {
            // the alignment is the paragraph's, the rest the opened picture's
            const { align, ...picture } = imagePatch
            xml = onPicture(xml, original.imageRId, (run) => patchImageParagraphXml(run, picture))
            if (align !== undefined) xml = patchImageParagraphXml(xml, { align })
          }
          if (imagePatch?.wrap !== undefined) {
            const posOffset =
              imagePatch.posOffsetX !== undefined && imagePatch.posOffsetY !== undefined
                ? { x: imagePatch.posOffsetX, y: imagePatch.posOffsetY }
                : undefined
            const marginAlign =
              posOffset === undefined && imagePatch.posH && imagePatch.posV
                ? { h: imagePatch.posH, v: imagePatch.posV }
                : undefined
            // a wrap-only change must not reset an existing stacking rank: the
            // patch carries zOrder only when the rank itself changed
            const wrap = imagePatch.wrap
            xml = onPicture(xml, original.imageRId, (run) =>
              applyImageWrap(
                run,
                wrap,
                posOffset,
                marginAlign,
                imagePatch.zOrder ?? original.imageZOrder,
              ),
            )
          } else if (
            imagePatch?.zOrder !== undefined &&
            (node.attrs?.imageWrap as ImageWrap | null) != null
          ) {
            // z-order changed without a wrap-mode change on a still-floating
            // image: re-encode ONLY relativeHeight — a full anchor rebuild
            // would reset the position basis (relativeFrom) and distances
            const zOrder = imagePatch.zOrder
            xml = onPicture(xml, original.imageRId, (run) => applyImageZOrder(run, zOrder))
          } else if (
            imagePatch &&
            (imagePatch.posOffsetX !== undefined || imagePatch.posOffsetY !== undefined)
          ) {
            // posOffset changed without wrap change: patchImageParagraphXml already rewrote it
          } else if (
            harmonizeZOrders &&
            original.type === 'image' &&
            original.imageZOrderNormalized &&
            (node.attrs?.imageWrap as ImageWrap | null) != null
          ) {
            // geometry-only edit (resize/align/rotate) on a sibling that still
            // carries a wild producer relativeHeight: re-encode base+rank on
            // top of the geometry patch — relativeHeight only, the anchor's
            // position basis and wrap bytes must survive (see applyImageZOrder)
            xml = applyImageZOrder(xml, original.imageZOrder)
          }
          pushBlock({
            kind: 'xml',
            xml,
            ...(imageReplace
              ? {
                  replaceImage: {
                    base64: imageReplace.base64,
                    mime: imageReplace.mime as NewImage['mime'],
                    ...(imageReplace.svg ? { svg: imageReplace.svg } : {}),
                    ...(original.imageRId ? { rId: original.imageRId } : {}),
                  },
                }
              : {}),
          })
        } else if (tableTexts && original.originalXml) {
          changedCount++
          pushBlock({ kind: 'xml', xml: patchTableCellTexts(original.originalXml, tableTexts) })
        } else if (
          (textboxTexts ||
            textboxSizes ||
            textboxStyles ||
            textboxPositionChanged ||
            shapeWrapChanges.length > 0) &&
          original.originalXml
        ) {
          changedCount++
          let xml = original.originalXml
          if (textboxTexts) xml = patchTextboxParas(xml, textboxTexts)
          if (textboxSizes) xml = patchTextboxSizes(xml, textboxSizes)
          if (textboxStyles) xml = patchShapeStyles(xml, textboxStyles)
          for (const change of [...shapeWrapChanges].sort((a, b) => b.index - a.index)) {
            const location = { shapeId: change.shapeId, boxIndex: change.index }
            if (change.wrapChanged) {
              xml = applyShapeWrapForSaveAt(
                xml,
                location,
                change.wrap,
                change.zChanged ? change.z : undefined,
              )
            } else if (change.zChanged) {
              xml = applyShapeZOrderAt(xml, location, change.z ?? 0)
            }
          }
          if (textboxPositionChanged) {
            const firstBox = (node.attrs?.textboxes as TextboxDisplay[] | undefined)?.[0]
            const wrap =
              (firstBox ? shapeWrapOf(firstBox) : null) ??
              (node.attrs?.imageWrap as ImageWrap | null) ??
              original.imageWrap ??
              'square-left'
            const rank =
              firstBox?.z !== undefined
                ? Number(firstBox.z)
                : node.attrs?.imageZOrder != null
                  ? Number(node.attrs.imageZOrder)
                  : undefined
            xml = applyImageWrap(
              xml,
              wrap,
              { x: textboxOffsetX!, y: textboxOffsetY! },
              undefined,
              rank,
            )
          }
          pushBlock({ kind: 'xml', xml })
        } else if (fieldText && original.originalXml) {
          changedCount++
          pushBlock({ kind: 'xml', xml: patchFieldParagraphXml(original.originalXml, fieldText) })
        } else if (formulaTokens && original.originalXml) {
          changedCount++
          pushBlock({ kind: 'xml', xml: patchMathTokens(original.originalXml, formulaTokens) })
        } else if (chartSize && original.originalXml) {
          changedCount++
          pushBlock({
            kind: 'xml',
            xml: patchDrawingExtent(original.originalXml, chartSize.w, chartSize.h),
          })
        } else if (
          harmonizeZOrders &&
          original.type === 'image' &&
          original.imageZOrderNormalized &&
          original.imageWrap &&
          original.originalXml
        ) {
          // untouched anchor still carrying a wild producer relativeHeight:
          // re-encode ONLY that attribute to base+rank so it stays ordered
          // against the anchors this session re-encoded (harmonizeZOrders
          // pre-scan). Position/wrap bytes stay untouched — the picture must
          // not shift from a reorder it wasn't even part of.
          changedCount++
          pushBlock({
            kind: 'xml',
            xml: applyImageZOrder(original.originalXml, original.imageZOrder),
          })
        } else {
          pushBlock({ kind: 'original', docxIndex: idx })
        }
      } else if (idx !== null && idx !== undefined && originalByIndex.has(idx)) {
        // pasted copy: the anchor is consumed by the first occurrence, so clone from the block's own data
        const original = originalByIndex.get(idx)!
        const image = imageFromProtectedAttrs(node)
        if (image) {
          changedCount++
          pushBlock({ kind: 'image', image })
        } else if (original.originalXml) {
          changedCount++
          pushBlock({ kind: 'xml', xml: stripAnchorMarkers(original.originalXml) })
        } else {
          console.warn('dropping unclonable copy of protected block', node.attrs?.label)
        }
      } else if (node.attrs?.genXml) {
        // editor-created table or other self-contained fragment
        changedCount++
        let xml = String(node.attrs.genXml)
        const table = node.attrs?.table as TableModel | null
        if (table && node.attrs?.blockType === 'table') {
          xml = patchTableCellTexts(
            xml,
            table.rows.map((row) => row.map((cell) => cell.paras)),
          )
        }
        // editor-generated TOC lines: write the auto-refreshed page number back
        // (right only — the title is already in the genXml, and a left+right
        // patch bails out entirely when the title text nodes don't line up)
        const genField = node.attrs?.fieldDisplay as FieldDisplay | null
        if (genField?.kind === 'tocLine' && genField.right) {
          xml = patchFieldParagraphXml(xml, { right: genField.right })
        }
        // patch textbox paragraphs for newly-inserted textboxes/shapes with text
        const genTextboxes = node.attrs?.textboxes as TextboxDisplay[] | null
        const hasNonEmptyTextbox =
          genTextboxes != null &&
          genTextboxes.length > 0 &&
          genTextboxes.some((box) => box.paras.some((p) => p.runs.some((r) => r.text !== '')))
        if (hasNonEmptyTextbox) {
          // editor-built XML has exactly one txbxContent per box, in box order
          xml = patchTextboxParas(xml, {
            byIndex: genTextboxes!.map((box) =>
              box.paras.map((p) => ({ runs: mergeRuns(p.runs), align: p.align ?? null })),
            ),
          })
        }
        // persist resize/autogrow of newly-inserted single-box shapes/lines;
        // horizontal lines keep their zero-height extent (display box is a grab band)
        const genBox = genTextboxes?.length === 1 ? genTextboxes[0] : null
        if (genBox && (genBox.widthPx || genBox.heightPx)) {
          xml = patchTextboxSizes(xml, [
            {
              wPx: genBox.widthPx ?? null,
              hPx: isStraightLineKind(genBox.prst) ? null : (genBox.heightPx ?? null),
            },
          ])
        }
        if (genBox) {
          xml = patchShapeStyles(xml, [
            { fillHex: genBox.fill ?? null, borderHex: genBox.borderColor ?? null },
          ])
        }
        // apply wrap changes for floating textboxes/shapes
        const genWrap = node.attrs?.imageWrap as ImageWrap | null
        const genOffsetX =
          node.attrs?.imageOffsetXEmu != null ? Number(node.attrs.imageOffsetXEmu) : undefined
        const genOffsetY =
          node.attrs?.imageOffsetYEmu != null ? Number(node.attrs.imageOffsetYEmu) : undefined
        if (genWrap !== undefined && genWrap !== null) {
          const posOffset =
            genOffsetX !== undefined && genOffsetY !== undefined
              ? { x: genOffsetX, y: genOffsetY }
              : undefined
          // A moved shape retains its explicit drag offsets; other wrap changes
          // preserve vertical position and apply the requested horizontal side.
          xml = posOffset
            ? applyImageWrap(xml, genWrap, posOffset)
            : applyShapeWrapForSaveAt(xml, { boxIndex: 0 }, genWrap)
        }
        const genZ = node.attrs?.imageZOrder != null ? Number(node.attrs.imageZOrder) : undefined
        if (genZ !== undefined) xml = applyShapeZOrderAt(xml, { boxIndex: 0 }, genZ)
        pushBlock({ kind: 'xml', xml })
      } else if (node.attrs?.genImage) {
        changedCount++
        const image = { ...(node.attrs.genImage as NewImage) }
        if (node.attrs.imageWidthPx) image.widthPx = Number(node.attrs.imageWidthPx)
        if (node.attrs.imageHeightPx) image.heightPx = Number(node.attrs.imageHeightPx)
        const align = node.attrs.imageAlign as NewImage['align'] | null
        if (align) image.align = align
        const wrap = node.attrs.imageWrap as ImageWrap | null
        if (wrap) image.wrap = wrap
        if (node.attrs.imageZOrder != null) image.zOrder = Number(node.attrs.imageZOrder)
        if (node.attrs.imageRotDeg) image.rotDeg = Number(node.attrs.imageRotDeg)
        if (node.attrs.imageFlipH) image.flipH = true
        if (node.attrs.imageFlipV) image.flipV = true
        pushBlock({ kind: 'image', image })
      } else if (node.attrs?.genChart) {
        // in-place edits live in chartDisplay; the saved part reflects them
        changedCount++
        const spec = { ...(node.attrs.genChart as NewChart) }
        const display = node.attrs.chartDisplay as ChartDisplay | null
        if (display) {
          if (display.title !== undefined) spec.title = display.title
          spec.categories = display.categories
          spec.series = display.series.map((s, i) => ({
            name: s.name ?? spec.series[i]?.name ?? t('editorChartSeries', { num: i + 1 }),
            values: s.values,
          }))
        }
        pushBlock({
          kind: 'chart',
          chart: spec,
          ...(display?.widthPx && display.heightPx
            ? { extentPx: { w: display.widthPx, h: display.heightPx } }
            : {}),
        })
      } else {
        // picture that traveled through clipboard HTML (r136 cross-document
        // paste): no anchor and no genImage — rebuild from the preview bytes
        // or it silently vanishes on save
        const image = imageFromProtectedAttrs(node)
        if (image) {
          changedCount++
          pushBlock({ kind: 'image', image })
        }
      }
      // any other protected node without an anchor or generated payload cannot be regenerated; drop it
      return
    }

    const generated = pmNodeToGeneratedBlock(node)
    const idx = node.attrs?.docxIndex as number | null
    const original = idx !== null && idx !== undefined ? originalByIndex.get(idx) : undefined
    if (
      original &&
      !usedIndexes.has(idx!) &&
      signatureOfBlock(original) === signatureOfGenerated(generated)
    ) {
      usedIndexes.add(idx!)
      mapAnchor(idx!)
      pushBlock({ kind: 'original', docxIndex: idx! })
    } else {
      changedCount++
      // an in-place edit consumes its original anchor: it is replaced, not
      // deleted — and may reuse the anchor's original pPr bytes. A split twin
      // (anchor already consumed) gets no rawPPr, so revision records and
      // section props are never duplicated.
      const replacesOriginal = original !== undefined && !usedIndexes.has(idx!)
      if (replacesOriginal) {
        usedIndexes.add(idx!)
        mapAnchor(idx!)
        applyRawPPr(generated, original!)
      } else if (original) {
        // A split twin inherits the source node's attrs, but pPrChange and
        // bookmark/comment anchors belong only to the anchored original.
        delete generated.pPrChange
        delete generated.bookmarks
        delete generated.hiddenBookmarks
        delete generated.commentStarts
        delete generated.commentEnds
        // A grouped shell (partial open/close of a multi-block sdt) must be
        // emitted exactly once, by the anchor.
        if (generated.sdtShell?.group !== undefined) delete generated.sdtShell
      }
      pushBlock({
        kind: 'generated',
        block: generated,
        ...(replacesOriginal ? { docxIndex: idx! } : {}),
      })
    }
  }

  for (const node of doc.content ?? []) {
    planNode(node)
    yield
  }

  const attachShell = (emit: { at: number; idx: number }, side: 'open' | 'close') => {
    const group = sdtGroupOf.get(emit.idx)!
    const shell = sdtGroupShells.get(group)!
    const add = side === 'open' ? shell.openXml : shell.closeXml
    const sb = saveBlocks[emit.at]
    if (sb.kind === 'original') {
      const xml = originalByIndex.get(emit.idx)?.originalXml
      if (xml === undefined) return
      saveBlocks[emit.at] = {
        kind: 'xml',
        xml: side === 'open' ? add + xml : xml + add,
        docxIndex: emit.idx,
        ...(sb.revision ? { revision: sb.revision } : {}),
      }
    } else if (sb.kind === 'generated') {
      const gShell = sb.block.sdtShell ?? { ...shell, openXml: '', closeXml: '' }
      // concatenate: a nested wrapper fragment may already sit here, and the
      // group open must precede it (the group close must follow it)
      if (side === 'open') gShell.openXml = add + (gShell.openXml ?? '')
      else gShell.closeXml = (gShell.closeXml ?? '') + add
      sb.block.sdtShell = gShell
    } else if (sb.kind === 'table') {
      const tShell = sb.sdtShell ?? { ...shell, openXml: '', closeXml: '' }
      if (side === 'open') tShell.openXml = add + tShell.openXml
      else tShell.closeXml += add
      sb.sdtShell = tShell
    } else if (sb.kind === 'xml') {
      sb.xml = side === 'open' ? add + sb.xml : sb.xml + add
    }
  }
  // Nested content controls put inner wrapper fragments on MIDDLE members'
  // closeXml (between-children bytes: "</inner sdt><next inner sdt>"). A
  // deleted middle member must not take its fragment with it, or the group
  // saves unbalanced sdt XML. Reattach the fragment to the nearest surviving
  // member before it (else the first after), before the group-level open/close
  // rebalance below so the outer close still lands last.
  const appendXml = (at: number, frag: string, before: boolean, group: number) => {
    const sb = saveBlocks[at]
    if (sb.kind === 'original') {
      const xml = originalByIndex.get(sb.docxIndex)?.originalXml
      if (xml === undefined) return
      saveBlocks[at] = {
        kind: 'xml',
        xml: before ? frag + xml : xml + frag,
        docxIndex: sb.docxIndex,
        ...(sb.revision ? { revision: sb.revision } : {}),
      }
    } else if (sb.kind === 'generated') {
      const shell = sb.block.sdtShell ?? {
        ...sdtGroupShells.get(group)!,
        openXml: '',
        closeXml: '',
      }
      if (before) shell.openXml = frag + (shell.openXml ?? '')
      else shell.closeXml = (shell.closeXml ?? '') + frag
      sb.block.sdtShell = shell
    } else if (sb.kind === 'xml') {
      sb.xml = before ? frag + sb.xml : sb.xml + frag
    } else if (sb.kind === 'table') {
      const shell = sb.sdtShell ?? { ...sdtGroupShells.get(group)!, openXml: '', closeXml: '' }
      if (before) shell.openXml = frag + shell.openXml
      else shell.closeXml += frag
      sb.sdtShell = shell
    }
  }
  for (const [group, emits] of sdtGroupEmits) {
    const members = [...sdtGroupOf.entries()]
      .filter(([, g]) => g === group)
      .map(([idx]) => idx)
      .sort((a, b) => a - b)
    const last = members[members.length - 1]
    const sorted = [...emits].sort((a, b) => a.at - b.at)
    // deleted leading members all prepend to the first survivor: collect their
    // fragments in document order and prepend once, or they stack reversed
    const prefixFrags: string[] = []
    for (const idx of members) {
      if (idx === last || usedIndexes.has(idx)) continue
      const frag = originalByIndex.get(idx)?.sdtShell?.closeXml
      if (!frag) continue
      const prev = [...sorted].reverse().find((e) => e.idx < idx)
      if (prev) appendXml(prev.at, frag, false, group)
      else prefixFrags.push(frag)
    }
    if (prefixFrags.length > 0) appendXml(sorted[0].at, prefixFrags.join(''), true, group)
  }
  for (const [group, emits] of sdtGroupEmits) {
    const shell = sdtGroupShells.get(group)!
    if (shell.openXml && !emits.some((e) => e.open)) attachShell(emits[0], 'open')
    if (shell.closeXml && !emits.some((e) => e.close)) attachShell(emits[emits.length - 1], 'close')
  }

  const deletedCount = [...originalByIndex.keys()].filter((i) => !usedIndexes.has(i)).length
  return {
    saveBlocks,
    chartPatches,
    saveBlockIndexByDocx,
    changedCount,
    deletedCount,
    totalOriginal: originalByIndex.size,
  }
}
