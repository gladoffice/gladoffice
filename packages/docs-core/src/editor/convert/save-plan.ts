// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  patchFieldParagraphXml,
  applyImageWrap,
  applyImageZOrder,
  applyShapeZOrderAt,
  onPicture,
  patchImageParagraphXml,
  patchTableCellTexts,
  patchDrawingExtent,
  patchTextboxSizes,
  patchShapeStyles,
  patchTextboxParas,
  blockRunGroups,
  firstElement,
  generateTableModelXml,
  retargetOf,
  standInPictures,
  tableBlock,
  stripPPrChange,
  unwrapBlockRevision,
  type Block,
  type ChartDisplay,
  type ChartEdit,
  type CommentInfo,
  type FieldDisplay,
  type ImageWrap,
  type NewChart,
  type NewImage,
  type rtlByStyle,
  type EditorSaveBlock as SaveBlock,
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
  addedControls,
  cellControls,
  patchableRows,
  pmTableToModel,
} from './pm-table-model'
import {
  asDrawn,
  offsetsOf,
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
  formulaXmlPatch,
  nestedXmlWriter,
} from './save-patches'
import { applyRawPPr, asRejected, pmNodeToGeneratedBlock, mergeRuns } from './generated-blocks'
import { blockToPmNode } from './to-pm'
import { PARAGRAPH_ANCHORS } from '../revision-fields'
import { signatureOfBlock, signatureOfGenerated } from './signatures'
import { normalizeZoteroFieldParts } from './zotero-fields'
import { keepCommentEnds } from './comment-ends'
import { cellWriter } from './cell-writer'
import { groupTags, movedGroups, shellRoundHalves, type Halves } from './sdt-group'

export { normalizeZoteroFieldParts }

// ---- ProseMirror doc -> SaveBlock[] (dirty detection via content signatures) ----

export interface SavePlan {
  saveBlocks: SaveBlock[]
  /**
   * Chart data edits. These patch the chart's own zip part, not the body
   * paragraph, which stays byte-identical. See chartPartPatches.
   */
  chartPatches: ChartEdit[]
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

/** the file's own stacking values were replaced by ranks when it was opened (its XML holds them) */
function reRankedFile(blocks: Block[]): boolean {
  return (
    blocks.some((b) => b.imageZOrderNormalized || b.textboxes?.some((box) => box.zNormalized)) ||
    blockRunGroups(blocks).some((runs) => runs?.some((run) => run.image?.zOrderNormalized))
  )
}

/** a block's own markup, without the tags of a content control it shares with other blocks */
function withoutGroupShell(xml: string, shell?: SdtShell): string {
  if (shell?.group === undefined) return xml
  return xml.slice(shell.openXml.length, xml.length - shell.closeXml.length)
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
  comments?: CommentInfo[],
  isRtl?: RtlByStyle,
) {
  const steps = savePlanSteps(inputDoc, originalBlocks, elements, comments, isRtl)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

type RtlByStyle = ReturnType<typeof rtlByStyle>

/** `model` with the right-to-left direction its paragraphs' styles give, which no editor node holds */
function asDirected(model: TableModel, { table }: Block): TableModel {
  model.rows.forEach((row, r) =>
    row.forEach((cell, c) =>
      cell.richParas?.forEach((paragraph, p) => {
        if (table?.rows[r]?.[c]?.richParas?.[p]?.bidiInherited) paragraph.bidiInherited = true
      }),
    ),
  )
  return model
}

/** the block as it was opened, by the way an edited one takes: the save compares the two */
function openedBlock(original: Block) {
  const opened = pmNodeToGeneratedBlock(blockToPmNode(original))
  applyRawPPr(opened, original)
  return opened
}

/** Build the same plan, giving other tasks time between top-level blocks. */
export async function pmDocToSavePlanInSteps(
  inputDoc: PmNode,
  originalBlocks: Block[],
  elements: ElementRanges | undefined,
  comments: CommentInfo[],
  isRtl: RtlByStyle | undefined,
  between: () => Promise<void>,
  budgetMs = 12,
) {
  const steps = savePlanSteps(inputDoc, originalBlocks, elements, comments, isRtl)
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
  comments?: CommentInfo[],
  isRtl?: RtlByStyle,
): Generator<void, SavePlan & { materializedNumIds?: string[] }, void> {
  inputDoc = keepCommentEnds(inputDoc, originalBlocks, comments)
  const plan = yield* planSave(inputDoc, originalBlocks, isRtl)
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
  return { ...(yield* planSave(doc, originalBlocks, isRtl)), materializedNumIds: [...numIds] }
}

function* planSave(
  inputDoc: PmNode,
  originalBlocks: Block[],
  isRtl?: RtlByStyle,
): Generator<void, SavePlan, void> {
  const zoteroDoc = normalizeZoteroFieldParts(inputDoc)
  const originalByIndex = new Map<number, Block>()
  for (const block of originalBlocks) {
    if (!block.hidden && block.docxIndex !== null) originalByIndex.set(block.docxIndex, block)
  }

  // Mixed-encoding guard: parse compresses wild producer relativeHeight values
  // (LibreOffice writes 1, 2, …) to compact ranks, but the raw XML keeps the
  // wild bytes. Word paints by the raw value, so rewriting ONE anchor to the
  // base+rank encoding while wild siblings survive would invert the saved
  // paint order. Once any wrap/z-order edit exists, every normalized anchor is
  // rewritten to base+rank, run pictures and text boxes included; untouched documents still keep
  // their bytes.
  const hasZOrderEdit = (nodes: PmNode[] | undefined): boolean => {
    for (const n of nodes ?? []) {
      if (n.type === 'docInlineImage' && n.attrs?.zNormalized === false) return true
      if (n.type === 'docProtected') {
        const idx = n.attrs?.docxIndex as number | null | undefined
        const orig = idx !== null && idx !== undefined ? originalByIndex.get(idx) : undefined
        if (orig && shapeWrapPatchOf(n, orig).length > 0) return true
        if (orig && n.attrs?.blockType === 'image') {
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
  // the walk only for a re-ranked file: a stepped save must not walk the whole document first
  const harmonizeZOrders = reRankedFile(originalBlocks) && hasZOrderEdit(zoteroDoc.content)
  const reRanked = (n: PmNode): PmNode =>
    n.type === 'docInlineImage' && n.attrs?.zNormalized === true
      ? {
          ...n,
          attrs: {
            ...n.attrs,
            xml: applyImageZOrder(String(n.attrs.xml), Number(n.attrs.z ?? 0)),
            zNormalized: false,
          },
        }
      : n.content
        ? { ...n, content: n.content.map(reRanked) }
        : n
  const doc = harmonizeZOrders ? reRanked(zoteroDoc) : zoteroDoc
  const withNestedXml = nestedXmlWriter(doc, originalByIndex)
  const cells = cellWriter(doc, originalByIndex, (block) => {
    const node = blockToPmNode(block)
    return { node, model: asDirected(pmTableToModel(node), block) }
  })
  /** `model` of a table that is written again, with what the opened file has for it */
  const withOpened = (table: PmNode, model: TableModel) => cells.write(table, withNestedXml(model))
  // the re-ranked text boxes of a block whose own rank edits (`ranked`) are already written
  const reRankBoxes = (
    xml: string,
    original: Block,
    ranked: ReturnType<typeof shapeWrapPatchOf>,
  ): string =>
    (original.textboxes ?? []).reduceRight(
      (out, box, i) =>
        box.zNormalized && !ranked.some((c) => c.index === i && c.zChanged)
          ? applyShapeZOrderAt(out, { shapeId: box.shapeId, boxIndex: i }, box.z ?? 0)
          : out,
      xml,
    )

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
  const chartPatches: ChartEdit[] = []
  const chartCopies: (Partial<ChartEdit> & { at: number; partPath: string })[] = []
  const saveBlockIndexByDocx = new Map<number, number>()
  let changedCount = 0
  const usedIndexes = new Set<number>()
  const blocksInPlace = new Set(doc.content?.map((node) => node.attrs?.docxIndex))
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
    const revision = node.attrs?.blockRevision as SaveBlock['revision'] | null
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
      for (const { richParas = [] } of model.rows.flat())
        for (const paragraph of richParas)
          if (isRtl?.(paragraph.styleId, paragraph.list)) paragraph.bidiInherited = true
      standInPictures(model)
      if (original?.type === 'table') {
        usedIndexes.add(idx!)
        mapAnchor(idx!)
        const structurallyUnchanged =
          node.attrs?.originalStructure === tableStructureSignature(node)
        const was = node.attrs?.originalFormatting
        const looksAsRead =
          structurallyUnchanged &&
          was === tableFormattingSignature(node, was) &&
          patchableRows(node).every((row, r) => row === r)
        // edits patch the bare table; a revision it still has is written on it again
        const revisionCleared =
          !!original.blockRevision && original.blockRevision.kind !== revision?.kind
        const baseXml =
          original.blockRevision && original.originalXml
            ? unwrapBlockRevision(original.originalXml)
            : original.originalXml
        // the table as it was opened, by the way an edited one takes: the save compares the two
        let read: TableModel | undefined
        const opened = () =>
          (read ??= asDirected(pmTableToModel(blockToPmNode(original)), original))
        // the opened rows still there, their cells patched in place; the others are rebuilt
        const sources = looksAsRead ? model.rows.map((_, r) => r) : patchableRows(node)
        const failed = new Set<number>()
        const rebuild = (row: number) => failed.add(row)
        const texts = looksAsRead
          ? tableTextsPatchFromModel(model, original, rebuild)
          : tableTextsPatchFromModel(model, { ...original, table: opened() }, rebuild, sources)
        const patched =
          texts && baseXml ? patchTableCellTexts(baseXml, texts, opened(), rebuild) : baseXml
        const rows = sources.map((row) => (row !== null && failed.has(row) ? null : row))
        const inPlace = structurallyUnchanged && rows.every((row, r) => row === r)
        if (inPlace && (patched || !texts)) {
          if (patched && (texts || revisionCleared)) {
            changedCount++
            const edited = texts && { docxIndex: idx!, ...retargetOf(model) }
            pushBlock({ kind: 'xml', xml: patched, ...edited })
          } else pushBlock({ kind: 'original', docxIndex: idx! })
        } else {
          changedCount++
          // rows the edit left keep their bytes (docs-source-roundtrip.md, Writer hygiene)
          const again = withOpened(node, { ...model, keepRows: rows })
          const bare = generateTableModelXml(again, patched ?? undefined)
          const xml = cells.around(node, again, bare)
          // a rebuilt row has no content controls: the save refuses rather than drop one
          // silently (docs-source-roundtrip.md); a deleted row takes its controls with it
          const has = cellControls(xml)
          const lost = (row: PmNode, r: number) =>
            rows[r] === null && has[r]! - addedControls(model.rows[r]!) < cells.controls(row, idx!)
          if (node.content?.some(lost)) throw new Error(t('appDocsCellControlMoved'))
          // a control around the table stays
          const [before = '', after = ''] = baseXml?.split(/<w:tbl[ >][^]*<\/w:tbl>/) ?? []
          pushBlock({
            kind: 'xml',
            xml: before + xml + after,
            // the table keeps its first paragraph's id (agent-editors.md, Docs block ids)
            docxIndex: idx!,
            ...retargetOf(model),
          })
        }
      } else {
        changedCount++
        const again = withOpened(node, model)
        const block = tableBlock(again)
        if (block.kind === 'xml') block.xml = cells.around(node, again, block.xml)
        pushBlock(block)
      }
      return
    }
    if (node.type === 'docProtected') {
      const place = node.attrs?.docxIndex as number | null | undefined
      const idx = place ?? (node.attrs?.copyOf as number | null | undefined)
      if (idx !== null && idx !== undefined && originalByIndex.has(idx)) {
        // a cut and pasted block takes the opened one's place; else the opened block keeps it
        const copy = usedIndexes.has(idx) || (place !== idx && blocksInPlace.has(idx))
        const image = copy && imageFromProtectedAttrs(node)
        if (image) {
          changedCount++
          pushBlock({ kind: 'image', image })
          return
        }
        const opened = originalByIndex.get(idx)!
        if (!copy) {
          usedIndexes.add(idx)
          mapAnchor(idx)
        }
        // an accepted or rejected revision drops its wrapper, the insertion left under a rejected
        // deletion is written anew; edits patch the bare block
        let bare = opened.originalXml
        if (bare && opened.blockRevision && revision?.kind !== opened.blockRevision.kind)
          bare = unwrapBlockRevision(bare)
        if (bare && (copy || place !== idx)) bare = withoutGroupShell(bare, opened.sdtShell)
        if (bare && copy) bare = stripAnchorMarkers(bare)
        const original = bare === opened.originalXml ? opened : { ...opened, originalXml: bare }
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
        const formulaXml = formulaXmlPatch(node, original)
        // chart data edits live in the chart's own part; the body block stays original
        const chartPatch = chartPatchOf(node, original)
        if (copy && original.chartDisplay) {
          const { partPath } = original.chartDisplay
          chartCopies.push({ at: saveBlocks.length, partPath, patch: chartPatch?.patch })
        } else if (chartPatch) {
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
            ? (node.attrs?.imageReplace as {
                base64: string
                mime: string
                svgBase64?: string
              } | null)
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
            const { imageRelH, imageRelV } = node.attrs!
            const posOffset = offsetsOf(node.attrs!)
            const marginAlign =
              posOffset === undefined && imagePatch.posH && imagePatch.posV
                ? { h: imagePatch.posH, v: imagePatch.posV }
                : undefined
            // a wrap-only change must not reset an existing stacking rank: the
            // patch carries zOrder only when the rank itself changed
            const wrap = imagePatch.wrap
            xml = onPicture(xml, original.imageRId, (run) => {
              const placed = applyImageWrap(
                run,
                wrap,
                posOffset,
                marginAlign,
                imagePatch.zOrder ?? original.imageZOrder,
              )
              // the offsets count from the bases the picture is drawn from
              return posOffset
                ? placed.replace(
                    /([HV]) relativeFrom="(column|paragraph)/g,
                    (_, axis, base) =>
                      `${axis} relativeFrom="${(axis === 'H' ? imageRelH : imageRelV) ?? base}`,
                  )
                : placed
            })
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
                    ...(imageReplace.svgBase64 ? { svgBase64: imageReplace.svgBase64 } : {}),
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
          if (harmonizeZOrders) xml = reRankBoxes(xml, original, shapeWrapChanges)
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
        } else if (formulaXml) {
          changedCount++
          pushBlock({ kind: 'xml', xml: formulaXml })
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
        } else if (
          harmonizeZOrders &&
          original.textboxes?.some((box) => box.zNormalized) &&
          original.originalXml
        ) {
          changedCount++
          pushBlock({ kind: 'xml', xml: reRankBoxes(original.originalXml, original, []) })
        } else if ((copy || original !== opened) && original.originalXml) {
          changedCount++
          pushBlock({ kind: 'xml', xml: original.originalXml })
        } else {
          pushBlock({ kind: 'original', docxIndex: idx })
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
        if (genWrap !== undefined && genWrap !== null) {
          const posOffset = offsetsOf(node.attrs!)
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
        pushBlock({ kind: 'image', image: asDrawn(image, node.attrs) })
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
    const replacesOriginal =
      original !== undefined && !usedIndexes.has(idx!) && markHolders.get(idx) === node
    if (replacesOriginal && signatureOfBlock(original) === signatureOfGenerated(generated)) {
      usedIndexes.add(idx!)
      mapAnchor(idx!)
      pushBlock({ kind: 'original', docxIndex: idx! })
    } else {
      changedCount++
      // an in-place edit consumes its original anchor: it is replaced, not
      // deleted — and may reuse the anchor's original pPr bytes. A split twin
      // (anchor already consumed) gets no rawPPr, so revision records and
      // section props are never duplicated.
      const base = original && (node.attrs?.pPrRejected ? asRejected(original) : original)
      if (replacesOriginal) {
        usedIndexes.add(idx!)
        mapAnchor(idx!)
        applyRawPPr(generated, base!)
      } else if (original) {
        // A split twin has the settings and the mark's look of its source, but pPrChange and the
        // section's end belong only to the anchored original.
        delete generated.pPrChange
        const rawPPr = stripPPrChange(base!.rawPPr ?? '')
        const sectPr = firstElement(rawPPr, 'w:sectPr')
        if (rawPPr) applyRawPPr(generated, { ...base!, rawPPr: rawPPr.replace(sectPr, '') })
        // A grouped shell (partial open/close of a multi-block sdt) must be emitted
        // exactly once, by the anchor (shellRoundHalves puts it round all halves).
        if (generated.sdtShell?.group !== undefined) delete generated.sdtShell
      }
      // what the original holds is its own, and of new halves the first keeps what a join took in
      const held = original && !replacesOriginal ? markHolders.get(idx)?.attrs : undefined
      for (const name of PARAGRAPH_ANCHORS) {
        if (replacesOriginal) {
          // one the join took in with a half of another paragraph, which has it still
          const isOthers = (id: string) =>
            !original[name]?.includes(id) &&
            [...markHolders.values()].some((one) => isOwnAnchor(one, name, id))
          if (generated[name]?.some(isOthers))
            generated[name] = generated[name].filter((id) => !isOthers(id))
          continue
        }
        const left = generated[name]?.filter(
          (id) => !(held?.[name] as string[])?.includes(id) && !placed.has(`${name} ${id}`),
        )
        left?.forEach((id) => placed.add(`${name} ${id}`))
        if (left?.length) generated[name] = left
        else delete generated[name]
      }
      pushBlock({
        kind: 'generated',
        block: generated,
        ...(replacesOriginal ? { docxIndex: idx!, opened: openedBlock(original!) } : {}),
      })
    }
  }

  // of the halves of a split paragraph the first with text is the original, unless its mark was
  // inserted or the section ends with the last
  const markHolders = new Map<unknown, PmNode>()
  /** the paragraph was opened with the anchor and holds it */
  const isOwnAnchor = ({ attrs }: PmNode, name: (typeof PARAGRAPH_ANCHORS)[number], id: string) =>
    !!originalByIndex.get(attrs?.docxIndex as number)?.[name]?.includes(id) &&
    !!(attrs?.[name] as string[] | null | undefined)?.includes(id)
  /** the anchors written on paragraphs that are not the original */
  const placed = new Set<string>()
  for (const node of doc.content ?? []) {
    const first = markHolders.get(node.attrs?.docxIndex)
    const held = first?.attrs
    const later = held?.paraMarkIns || (!first?.content?.length && node.content?.length)
    if (!held || node.attrs?.sectionBreak || (later && !held.sectionBreak))
      markHolders.set(node.attrs?.docxIndex, node)
  }
  const halves: Halves[] = []
  for (const node of doc.content ?? []) {
    const from = saveBlocks.length
    planNode(node)
    const idx = node.attrs?.docxIndex as number | null | undefined
    if (idx != null && saveBlocks.length > from) {
      const last = halves.at(-1)
      if (last?.idx === idx) last.to = from
      else halves.push({ idx, from, to: from })
    }
    yield
  }
  // a copy goes on naming the original's chart part while both show the same numbers
  for (const { at, partPath, patch } of chartCopies) {
    const block = saveBlocks[at]
    if (block?.kind === 'xml' && (patch || chartPatches.some((edit) => edit.partPath === partPath)))
      block.chart = { partPath, patch: patch ?? {} }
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
    }
  }
  const moved = movedGroups(sdtGroupEmits)
  const movedEmits = [...moved].flatMap((group) => sdtGroupEmits.get(group)!)
  const movedMembers = [...originalByIndex.values()].filter((block) =>
    moved.has(sdtGroupOf.get(block.docxIndex!)!),
  )
  for (const { at, idx, openXml, closeXml } of groupTags(movedEmits, movedMembers)) {
    const sb = saveBlocks[at]
    const { originalXml, sdtShell } = originalByIndex.get(idx)!
    if (sb.kind === 'original' || sb.kind === 'xml') {
      const xml = sb.kind === 'xml' ? sb.xml : (originalXml ?? '')
      const revision = sb.revision ? { revision: sb.revision } : {}
      const base = sb.kind === 'xml' ? sb : { kind: 'xml' as const, docxIndex: idx, ...revision }
      const hasTags = xml.startsWith(sdtShell!.openXml) && xml.endsWith(sdtShell!.closeXml)
      const bare = hasTags ? withoutGroupShell(xml, sdtShell) : xml
      saveBlocks[at] = { ...base, xml: openXml + bare + closeXml }
    } else if (sb.kind === 'generated') sb.block.sdtShell = { ...sdtShell!, openXml, closeXml }
  }
  for (const [group, emits] of sdtGroupEmits) {
    if (moved.has(group)) continue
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
      if (idx === last || emits.some((emit) => emit.idx === idx)) continue
      const frag = originalByIndex.get(idx)?.sdtShell?.closeXml
      if (!frag) continue
      const prev = [...sorted].reverse().find((e) => e.idx < idx)
      if (prev) appendXml(prev.at, frag, false, group)
      else prefixFrags.push(frag)
    }
    if (prefixFrags.length > 0) appendXml(sorted[0].at, prefixFrags.join(''), true, group)
  }
  for (const [group, emits] of sdtGroupEmits) {
    if (moved.has(group)) continue
    const shell = sdtGroupShells.get(group)!
    if (shell.openXml && !emits.some((e) => e.open)) attachShell(emits[0], 'open')
    if (shell.closeXml && !emits.some((e) => e.close)) attachShell(emits[emits.length - 1], 'close')
  }
  for (const run of halves) {
    const original = originalByIndex.get(run.idx)
    if (original?.sdtShell?.group !== undefined)
      shellRoundHalves(saveBlocks, run, saveBlockIndexByDocx.get(run.idx), original)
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
