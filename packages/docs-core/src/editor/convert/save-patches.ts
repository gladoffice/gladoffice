// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  nestedTableXmls,
  ommlFragmentsOf,
  openedAltOf,
  parseLazyMediaUrl,
  patchTableCellTexts,
  unwrapBlockRevision,
  type CellParaPatch,
  type CellTextsPatch,
  type ShapeStylePatch,
  type TableParagraph,
  type TextboxSizePatch,
  type Block,
  type ChartDisplay,
  type ChartPatch,
  type ChartSeriesPatch,
  type DrawingAlt,
  type FieldDisplay,
  type FieldTextPatch,
  type FormulaDisplay,
  type ImageWrap,
  type NewImage,
  type SaveBlock,
  type TableCell,
  type TableModel,
  type TextboxDisplay,
  type TextboxParaPatch,
  type TextboxParasPatchSet,
} from '@gladoffice/docx-engine'
import { replaceEquations } from '../equation'
import { shapeWrapOf } from '../floating-z-order'
import type { PmNode } from '../convert'
import { cellAsRejected, mergeRuns } from './generated-blocks'
import { cellTexts, isTypedIn, markedText, withoutPictures } from './pm-table-model'
import { normalizedFormat, normalizedRuns } from './signatures'

type Attrs = NonNullable<PmNode['attrs']>

/** where a floating block was put, from its anchor's bases; undefined without both axes */
export function offsetsOf({ imageOffsetXEmu: x, imageOffsetYEmu: y }: Attrs) {
  return x != null && y != null ? { x: Number(x), y: Number(y) } : undefined
}

/** a new image takes the look and the place its picture block has on the page */
export function asDrawn(image: NewImage, attrs: Attrs): NewImage {
  const align = attrs.imageAlign as NewImage['align'] | null
  if (align) image.align = align
  const wrap = attrs.imageWrap as ImageWrap | null
  if (wrap) image.wrap = wrap
  const offsets = offsetsOf(attrs)
  const bases = { relH: attrs.imageRelH ?? undefined, relV: attrs.imageRelV ?? undefined }
  if (offsets) image.posOffsetEmu = { ...offsets, ...bases }
  // as imagePatchOf: both axes, and only without offsets
  if (wrap && attrs.imagePosH && attrs.imagePosV) {
    image.posH = attrs.imagePosH as NewImage['posH']
    image.posV = attrs.imagePosV as NewImage['posV']
    image.posFrom = bases as NewImage['posFrom']
  }
  if (attrs.imageCrop) image.crop = attrs.imageCrop as NewImage['crop']
  if (attrs.imageZOrder != null) image.zOrder = Number(attrs.imageZOrder)
  if (attrs.imageRotDeg) image.rotDeg = Number(attrs.imageRotDeg)
  if (attrs.imageFlipH) image.flipH = true
  if (attrs.imageFlipV) image.flipV = true
  return image
}

/** rebuild a pasted image copy from its preview bytes; null when not materializable */
export function imageFromProtectedAttrs(node: PmNode): NewImage | null {
  if (node.attrs?.blockType !== 'image') return null
  const src = String(node.attrs?.imageDataUrl ?? '')
  const lazy = parseLazyMediaUrl(src)
  const m = lazy ? null : /^data:(image\/(?:png|jpeg|gif));base64,(.+)$/.exec(src)
  const widthPx = Number(node.attrs?.imageWidthPx)
  const heightPx = Number(node.attrs?.imageHeightPx)
  if ((!m && !lazy) || !widthPx || !heightPx) return null
  const image: NewImage = lazy
    ? { base64: '', mime: 'image/png', sourcePart: lazy.partPath, widthPx, heightPx }
    : { base64: m![2], mime: m![1] as NewImage['mime'], widthPx, heightPx }
  asDrawn(image, node.attrs!)
  // an SVG picture keeps its SVG beside the PNG (docs-insert-ui.md, SVG pictures)
  const svg = /^data:image\/svg\+xml;base64,(.+)$/.exec(String(node.attrs?.imageSvg ?? ''))
  if (svg) image.svgBase64 = svg[1]
  return image
}

/** the block with its drawing's alternative text, when that is not what it holds */
export function withNodeAlt(
  node: PmNode,
  block: SaveBlock,
  opened: ReadonlyMap<number, Block>,
): SaveBlock {
  const alt = node.attrs?.alt as DrawingAlt | null | undefined
  if (!alt) return block
  const source = 'docxIndex' in block ? opened.get(block.docxIndex!) : undefined
  const xml = block.kind === 'xml' ? block.xml : (source?.originalXml ?? '')
  const held =
    block.kind === 'image'
      ? { text: block.image.altText ?? '' }
      : openedAltOf(xml, source?.imageRId)
  return held && sameAlt(held, alt)
    ? block
    : { ...block, drawingAlt: { ...alt, rId: source?.imageRId } }
}

const sameAlt = (a: DrawingAlt, b: DrawingAlt) => a.text === b.text && a.decorative === b.decorative

/** cloned XML must not repeat the anchor's bookmark/comment/control ids, nor a control's binding */
export function stripAnchorMarkers(xml: string): string {
  return xml.replace(
    /<w(?:15)?:(?:bookmarkStart|bookmarkEnd|commentRangeStart|commentRangeEnd|commentReference|footnoteReference|endnoteReference|id|dataBinding)\b[^>]*\/>/g,
    '',
  )
}

/** chart data changes vs the parsed model; null when untouched or unpatchable */
export function chartPatchOf(
  node: PmNode,
  original: Block,
): { partPath: string; patch: ChartPatch } | null {
  const current = node.attrs?.chartDisplay as ChartDisplay | null
  const initial = original.chartDisplay
  if (!current || !initial || current.partPath !== initial.partPath) return null
  if (
    current.series.length !== initial.series.length ||
    current.categories.length !== initial.categories.length
  ) {
    return null
  }
  const patch: ChartPatch = {}
  if (initial.title !== undefined && (current.title ?? '') !== initial.title) {
    patch.title = current.title ?? ''
  }
  let catChanged = false
  const categories = current.categories.map((cat, i) => {
    if (cat === initial.categories[i]) return null
    catChanged = true
    return cat
  })
  if (catChanged) patch.categories = categories
  let serChanged = false
  const series = current.series.map((ser, i): ChartSeriesPatch | null => {
    const orig = initial.series[i]
    if (ser.values.length !== orig.values.length) return null
    const serPatch: ChartSeriesPatch = {}
    if (orig.name !== undefined && (ser.name ?? '') !== orig.name) serPatch.name = ser.name ?? ''
    let valChanged = false
    const values = ser.values.map((value, j) => {
      // gaps in the cache have no pt to patch; they stay read-only
      if (value === orig.values[j] || orig.values[j] === null) return null
      valChanged = true
      return value
    })
    if (valChanged) serPatch.values = values
    if (Object.keys(serPatch).length === 0) return null
    serChanged = true
    return serPatch
  })
  if (serChanged) patch.series = series
  if (Object.keys(patch).length === 0) return null
  return { partPath: initial.partPath, patch }
}

interface ImageBlockPatch {
  widthPx?: number
  heightPx?: number
  align?: 'left' | 'center' | 'right' | null
  /** null = back to inline; undefined = wrap unchanged */
  wrap?: ImageWrap | null
  /** stacking rank among overlapping anchors (bring-forward/send-back); undefined = keep */
  zOrder?: number
  /** posOffset in EMU for free-position floating images; undefined = keep */
  posOffsetX?: number
  posOffsetY?: number
  /** margin-relative align pair (Word position-gallery presets); undefined = keep */
  posH?: 'left' | 'center' | 'right'
  posV?: 'top' | 'center' | 'bottom'
  /** rotation (deg clockwise, 0 removes) / mirror flips; undefined = keep */
  rotDeg?: number
  flipH?: boolean
  flipV?: boolean
}

/** size/align/wrap changes on an original image block; null when untouched */
export function imagePatchOf(node: PmNode, original: Block): ImageBlockPatch | null {
  if (original.type !== 'image' || node.attrs?.blockType !== 'image') return null
  const patch: ImageBlockPatch = {}
  const w = node.attrs?.imageWidthPx ? Number(node.attrs.imageWidthPx) : null
  const h = node.attrs?.imageHeightPx ? Number(node.attrs.imageHeightPx) : null
  if (w && h && (w !== (original.imageWidthPx ?? null) || h !== (original.imageHeightPx ?? null))) {
    patch.widthPx = w
    patch.heightPx = h
  }
  const align = (node.attrs?.imageAlign as 'left' | 'center' | 'right' | null) ?? null
  if (align !== (original.imageAlign ?? null)) {
    patch.align = align
  }
  const wrap = (node.attrs?.imageWrap as ImageWrap | null) ?? null
  if (wrap !== (original.imageWrap ?? null)) {
    patch.wrap = wrap
  }
  const zOrder = node.attrs?.imageZOrder != null ? Number(node.attrs.imageZOrder) : undefined
  if (zOrder !== undefined && zOrder !== (original.imageZOrder ?? undefined)) {
    patch.zOrder = zOrder
  }
  // posOffset for free-position floating images
  for (const axis of ['X', 'Y'] as const) {
    const key = `imageOffset${axis}Emu` as const
    const offset = node.attrs[key]
    if (offset != null && Number(offset) !== original[key])
      patch[`posOffset${axis}`] = Number(offset)
  }
  const rotDeg = node.attrs?.imageRotDeg != null ? Number(node.attrs.imageRotDeg) : 0
  if (rotDeg !== (original.imageRotDeg ?? 0)) patch.rotDeg = rotDeg
  const flipH = !!node.attrs?.imageFlipH
  const flipV = !!node.attrs?.imageFlipV
  if (flipH !== (original.imageFlipH ?? false)) patch.flipH = flipH
  if (flipV !== (original.imageFlipV ?? false)) patch.flipV = flipV
  const posH = (node.attrs?.imagePosH as ImageBlockPatch['posH'] | null) ?? null
  const posV = (node.attrs?.imagePosV as ImageBlockPatch['posV'] | null) ?? null
  const aligned = posH && posV
  // applyImageWrap, which only runs when wrap is in the patch, writes the position pair, an
  // offset the file has no place for and one that counts from another base
  if (
    (aligned && (posH !== (original.imagePosH ?? null) || posV !== (original.imagePosV ?? null))) ||
    (patch.posOffsetX !== undefined && original.imageOffsetXEmu == null) ||
    // null in the attributes, undefined in the block
    node.attrs.imageRelH != original.imageRelH ||
    node.attrs.imageRelV != original.imageRelV
  )
    patch.wrap ??= wrap
  // it writes the anchor anew, so a picture aligned in the margin says its place each time
  if (patch.wrap && aligned) {
    patch.posH = posH
    patch.posV = posV
  }
  return Object.keys(patch).length > 0 ? patch : null
}

/** gridGap placeholders have no w:tc in the original XML: drop them so the
 *  patch grid's indexes line up with document-order w:tc segments */
function patchableCells(row: TableCell[] | undefined): TableCell[] {
  return (row ?? []).filter((cell) => !cell.gridGap)
}

/** per-cell text changes on an original table block; null when untouched */
export function tableTextsPatch(node: PmNode, original: Block): (string[] | null)[][] | null {
  if (original.type !== 'table' || node.attrs?.blockType !== 'table') return null
  const current = node.attrs?.table as TableModel | null
  const orig = original.table
  if (!current || !orig) return null
  let changed = false
  const texts = current.rows.map((row, r) => {
    const origRow = patchableCells(orig.rows[r])
    return patchableCells(row).map((cell, c) => {
      const originalCell = origRow[c]
      if (!originalCell || cell.vMerge === 'continue') return null
      if (cell.paras.join('\n') === originalCell.paras.join('\n')) return null
      changed = true
      return cell.paras
    })
  })
  return changed ? texts : null
}

/**
 * Per-cell patch of the rows of `original`, null when nothing changed; `rebuild` is told of a
 * row with a change that no patch expresses. `rows`: per row of `current` the row it was read
 * as; without it they are the same rows, looking the same, and only texts are compared.
 */
export function tableTextsPatchFromModel(
  current: TableModel,
  original: Block,
  rebuild: (row: number) => void,
  rows?: (number | null)[],
): (CellTextsPatch | null)[][] | null {
  if (original.type !== 'table' || !original.table) return null
  // a join and an Enter in one cell keep its paragraph count, not each one's place
  const moved = (rich: { source?: number }[]) =>
    rich.some((p, i) => p.source !== undefined && p.source !== i)
  const formatOf = (p: TableParagraph) =>
    JSON.stringify([normalizedFormat(p), p.styleId, p.list, p.pPrChange])
  const marksOf = ({ paraMarkIns, paraMarkDel }: TableParagraph) => ({
    ins: paraMarkIns ?? null,
    del: paraMarkDel ?? null,
  })
  const namesOf = (p: TableParagraph) => [...(p.hiddenBookmarks ?? []), ...(p.bookmarks ?? [])]
  const look = (p: TableParagraph) =>
    JSON.stringify([normalizedRuns(p.runs), formatOf(p), marksOf(p), namesOf(p)])
  // a reply to a comment over several paragraphs; what the file has stays at its place
  const had = new Set(
    original.table.rows
      .flat()
      .flatMap(({ richParas = [] }) =>
        richParas.flatMap((p) => [
          ...(p.commentStarts ?? []),
          ...(p.commentEnds ?? []),
          ...p.runs.flatMap((run) => run.commentIds ?? []),
        ]),
      ),
  )
  const repliesOf = (p: TableParagraph) => ({
    commentStarts: p.commentStarts?.filter((id) => !had.has(id)),
    commentEnds: p.commentEnds?.filter((id) => !had.has(id)),
  })
  const isReplied = (p: TableParagraph) =>
    Object.values(repliesOf(p)).some((ids) => ids && ids.length > 0)
  const placedIn =
    (was: TableParagraph[] | undefined, rich: TableParagraph[] | undefined) =>
    (p: TableParagraph, i = 0): CellParaPatch => {
      const patch = {
        runs: p.runs,
        source: p.source,
        before: p.before,
        marks: marksOf(p),
        bookmarks: namesOf(p),
        shell: p.shell,
        ...repliesOf(p),
        // Only the first half inherits the original XML.
        ...(p.source !== undefined &&
          p.source === rich?.[i - 1]?.source && { commentEnds: p.commentEnds }),
      }
      if (!rows) return patch
      const from = was?.[p.source!]
      // one from a cell merged into this one counts by that cell
      if (!from) return { ...patch, source: undefined, format: p }
      if (formatOf(p) === formatOf(from)) return patch
      return { ...patch, format: p, original: p.pPrRejected ? cellAsRejected(from) : from }
    }
  // a model made from the document names them itself: it lacks those of vertically merged cells
  const openedAt = new Map(
    original.table.rows
      .flat()
      .flatMap((cell) => cell.nestedTables ?? [])
      .map((table, i) => [table.place ?? `${original.docxIndex}.${i}`, table]),
  )
  /** which nested table of the opened cell each one of the cell is, -1 for one from elsewhere */
  const tablesOf = (cell: TableCell, originalCell: TableCell) =>
    (cell.nestedTables ?? []).map(({ place }) =>
      (originalCell.nestedTables ?? []).indexOf(openedAt.get(place ?? '')!),
    )
  let changed = false
  const now = rows
    ? original.table.rows.map((row, r) => current.rows[rows.indexOf(r)] ?? row)
    : current.rows
  const texts = now.map((row, r) => {
    const origRow = patchableCells(original.table!.rows[r])
    const cells = patchableCells(row)
    // moved into another row's vertical merge: its cells no longer stand where the file has them
    if (
      cells.length !== origRow.length ||
      cells.some((cell, c) => (cell.vMerge === 'continue') !== (origRow[c]?.vMerge === 'continue'))
    ) {
      rebuild(r)
      return []
    }
    const textsOf = (cell: TableCell, originalCell: TableCell): CellTextsPatch | null => {
      // nested tables: diff cell texts per table; changes go through the recursive surgical patch
      if (cell.nestedTables?.length && originalCell.nestedTables?.length) {
        const isSame = !rows && cell.paras.join('\n') === originalCell.paras.join('\n')
        const paras = (!isSame && ownParas(cell, originalCell)) || undefined
        const from = tablesOf(cell, originalCell)
        const nested = cell.nestedTables.map((nt, i) => {
          const origNt = originalCell.nestedTables![from[i]!]
          if (!origNt) return null
          // a row went when changes were settled: no text patch has a place for the others
          const shape = ({ rows }: TableModel) => rows.map((cells) => cells.length).join()
          if (shape(nt) !== shape(origNt)) rebuild(r)
          return nestedTextsDiff(nt, origNt)
        })
        // a paragraph dragged past a table: the texts are as they were
        const was = originalCell.nestedTableAnchors
        const isElsewhere = (at: number, i: number) => from[i]! >= 0 && at !== was?.[from[i]!]
        if (!paras && cell.nestedTableAnchors?.some(isElsewhere)) rebuild(r)
        if (!paras && nested.every((g) => g === null)) return null
        changed = true
        return { nested, paras, anchors: cell.nestedTableAnchors }
      }
      return ownParas(cell, originalCell)
    }
    /** the cell's own paragraphs, without its nested tables */
    const ownParas = (
      cell: TableCell,
      originalCell: TableCell,
    ): readonly CellParaPatch[] | null => {
      const origTexts = parsedCellParaTexts(originalCell)
      const origRich = originalCell.richParas
      const placed = placedIn(origRich, cell.richParas)
      // formatting changed somewhere in the table: patch each paragraph whose runs or settings
      // differ, keeping the others (and their drawings) as written
      if (rows) {
        const rich = cell.richParas
        const read = rich?.filter((p) => p.source !== undefined).length ?? 0
        if (
          !rich ||
          !origRich ||
          rich.length !== origRich.length ||
          moved(rich) ||
          (read > 0 && read < rich.length)
        ) {
          // paragraphs added, removed or joined: each goes back with its source's controls;
          // where all are new they are typed over the old ones, beside what the page does not show
          if (rich?.length && origRich?.length) {
            changed = true
            const last = origRich.length - 1
            return rich.map((p, i) => placed(read ? p : { ...p, source: Math.min(i, last) }, i))
          }
          rebuild(r)
          return null
        }
        const patch = rich.map((p, i): CellParaPatch =>
          look(p) === look(origRich[i]!) && !isReplied(p) ? null : placed({ ...p, source: i }),
        )
        if (patch.every((p) => p === null)) return null
        changed = true
        return patch
      }
      if (cell.paras.join('\n') === origTexts.join('\n')) return null
      changed = true
      const rich = cell.richParas
      // rich paragraph patches keep per-run formatting, hyperlinks and images;
      // untouched paragraphs (per-index text match) keep their original bytes
      if (rich && rich.length === cell.paras.length) {
        if (rich.length === origTexts.length && !moved(rich)) {
          return rich.map((p, i): CellParaPatch =>
            p.runs.map((run) => run.text).join('') === origTexts[i] ? null : { runs: p.runs },
          )
        }
        return rich.map(placed)
      }
      return cell.paras
    }
    return cells.map((cell, c): CellTextsPatch | null => {
      const originalCell = origRow[c]
      // the PM model never carries continuation-cell content: their original bytes stay
      if (!originalCell || cell.vMerge === 'continue') return null
      const patch = textsOf(cell, originalCell)
      const tables = [...(originalCell.nestedTables ?? []).keys()]
      const anchors = originalCell.anchoredBoxAnchors ?? []
      const held = tablesOf(cell, originalCell)
      const heldBoxes = cell.heldBoxes ?? anchors
      const goneBoxes = (originalCell.anchoredBoxes ?? []).flatMap(({ drawingIndex }, i) => {
        const para = anchors[i]!
        return heldBoxes.includes(para) ? [] : [{ para, drawing: drawingIndex }]
      })
      if (!held.every((n, i) => n >= 0 && (!i || n > held[i - 1]!))) rebuild(r)
      if (!goneBoxes.length && held.length === tables.length) return patch
      changed = true
      const [kept, paras] =
        patch && 'nested' in patch
          ? [patch.nested, patch.paras]
          : [undefined, (patch as readonly CellParaPatch[] | null) ?? undefined]
      const nested = tables.map((i) =>
        held.includes(i) ? (kept?.[held.indexOf(i)] ?? null) : 'gone',
      )
      return { nested, paras, anchors: cell.nestedTableAnchors, goneBoxes }
    })
  })
  return changed ? texts : null
}

/**
 * Original-cell paragraph texts in the same encoding the PM model uses (run
 * texts with tabs/breaks/symbols as control/decoded chars). The parse-side
 * paras cache is built with a plain text extractor that drops them, so
 * comparing against it flags every break/tab/symbol cell as edited and sends
 * the whole untouched table through the lossy cell-text patch.
 */
function parsedCellParaTexts(cell: TableCell): string[] {
  return cell.richParas?.length
    ? cell.richParas.map((p) => p.runs.map((run) => run.text).join(''))
    : cell.paras
}

/** per-cell diff of one nested table's texts and deleted pictures; null = untouched cell, null entry = untouched paragraph */
function nestedTextsDiff(
  current: TableModel,
  original: TableModel,
): (CellTextsPatch | null)[][] | null {
  if (current.rows.length !== original.rows.length) return null
  let changed = false
  const grid = current.rows.map((row, r) => {
    const origRow = patchableCells(original.rows[r])
    return patchableCells(row).map((cell, c): CellTextsPatch | null => {
      const originalCell = origRow[c]
      if (!originalCell || cell.vMerge === 'continue') return null
      if (cell.typedRuns) {
        const opened = originalCell.richParas ?? []
        const isPlaced = cell.richParas!.length === opened.length
        const paras = cell.richParas!.map((p, i): CellParaPatch =>
          isPlaced && p.source === i && markedText(p) === markedText(opened[i]!)
            ? null
            : {
                runs: p.runs,
                source: p.source,
                marks: { ins: p.paraMarkIns ?? null, del: p.paraMarkDel ?? null },
              },
        )
        if (paras.every((p) => p === null)) return null
        changed = true
        return paras
      }
      const text = JSON.stringify(cell.paras)
      const richTexts = parsedCellParaTexts(originalCell)
      const plain = cell.richParas ? originalCell.paras : cellTexts(originalCell)
      const { lineSources } = cell
      const moved = lineSources?.some((sources, i) => sources.length !== 1 || sources[0] !== i)
      const isSame =
        !moved && (text === JSON.stringify(plain) || text === JSON.stringify(richTexts))
      if (isSame && !cell.gonePictures) return null
      changed = true
      const pictures =
        cell.gonePictures &&
        withoutPictures(originalCell.richParas, cell.gonePictures).map(({ runs }, source) =>
          runs.every((run, i) => run === originalCell.richParas![source]!.runs[i])
            ? null
            : { runs, source },
        )
      if (isSame) return { pictures }
      if (moved || cell.paras.length !== originalCell.paras.length)
        return { pictures, paras: cell.paras, lineSources }
      const paras = cell.paras.map((p, i) => (p === plain[i] || p === richTexts[i] ? null : p))
      return { pictures, paras }
    })
  })
  return changed ? grid : null
}

/** the tables directly inside a table of the file, null where its XML and its model differ in them */
export function nestedIn({ table, originalXml, blockRevision }: Block) {
  const models = table?.rows.flat().flatMap((cell) => cell.nestedTables ?? [])
  if (!models?.length || !originalXml) return null
  const xmls = nestedTableXmls(blockRevision ? unwrapBlockRevision(originalXml) : originalXml)
  return xmls.length === models.length ? { models, xmls } : null
}

const placesIn = ({ type, attrs, content }: PmNode): unknown[] =>
  type === 'docNestedTable' ? [attrs?.place] : (content ?? []).flatMap(placesIn)

/**
 * For the tables of `doc` that are written again from their models: a nested table is written as the
 * file has it at its place, with the cells typed in, wherever it stands now. A copy, which shares
 * its place, is generated (docs-source-roundtrip.md, Writer hygiene).
 */
export function nestedXmlWriter(doc: PmNode, originals: ReadonlyMap<number, Block>) {
  const opened = new Map<number, ReturnType<typeof nestedIn>>()
  let places: unknown[] | undefined
  const written = (table: TableModel): TableModel => {
    const [index, i] = (table.place ?? '').split('.').map(Number) as [number, number]
    const original = originals.get(index)
    if (!table.place || !original) return table
    if (!opened.has(index)) opened.set(index, nestedIn(original))
    const { models, xmls } = opened.get(index) ?? {}
    places ??= placesIn(doc)
    const alone = places.indexOf(table.place) === places.lastIndexOf(table.place)
    if (!models?.[i] || !alone || !isTypedIn(table, models[i])) return table
    const texts = nestedTextsDiff(table, models[i])
    return { ...table, xml: texts ? patchTableCellTexts(xmls![i]!, texts, models[i]) : xmls![i] }
  }
  return (model: TableModel): TableModel => ({
    ...model,
    rows: model.rows.map((row) =>
      row.map((cell) =>
        cell.nestedTables ? { ...cell, nestedTables: cell.nestedTables.map(written) } : cell,
      ),
    ),
  })
}

/** rich-run signature of one textbox paragraph, for per-paragraph change detection */
export function textboxParaSignature(para: TextboxDisplay['paras'][number]): string {
  return JSON.stringify([para.align ?? null, normalizedRuns(para.runs)])
}

/** all-empty sub-editor content counts as "still no text" for a paras:[] box */
export function boxStillEmpty(paras: TextboxDisplay['paras']): boolean {
  return paras.every((p) => p.runs.every((r) => !r.image && r.text === ''))
}

/**
 * Per-box, per-paragraph rich-run patches on an original textbox block,
 * addressed by the box's txbxIndex (or shapeId for a box gaining its first
 * text); null when untouched. Unchanged paragraphs stay null so the engine
 * keeps their original bytes.
 */
export function textboxParasPatch(node: PmNode, original: Block): TextboxParasPatchSet | null {
  const current = node.attrs?.textboxes as TextboxDisplay[] | null
  const orig = original.textboxes
  if (!current || !orig || current.length !== orig.length) return null
  const byIndex: (TextboxParaPatch | null)[][] = []
  const inject: Array<{ shapeId: string; paras: TextboxParaPatch[] }> = []
  current.forEach((box, i) => {
    const origBox = orig[i]
    const origParas = origBox.paras
    const same =
      box.paras.length === origParas.length &&
      box.paras.every((p, j) => textboxParaSignature(p) === textboxParaSignature(origParas[j]))
    if (same || (origParas.length === 0 && boxStillEmpty(box.paras))) return
    if (origBox.txbxIndex !== undefined) {
      byIndex[origBox.txbxIndex] = box.paras.map((p, j) => {
        if (
          j < origParas.length &&
          textboxParaSignature(p) === textboxParaSignature(origParas[j])
        ) {
          return null
        }
        // align is always explicit so a removed alignment also clears w:jc
        return { runs: mergeRuns(p.runs), opened: origParas[j]?.runs, align: p.align ?? null }
      })
    } else if (origBox.shapeId) {
      inject.push({
        shapeId: origBox.shapeId,
        paras: box.paras.map((p) => ({ runs: mergeRuns(p.runs), align: p.align ?? null })),
      })
    }
  })
  if (byIndex.length === 0 && inject.length === 0) return null
  return {
    ...(byIndex.length > 0 ? { byIndex } : {}),
    ...(inject.length > 0 ? { inject } : {}),
  }
}

export function textboxSizesPatch(
  node: PmNode,
  original: Block,
): (TextboxSizePatch | null)[] | null {
  const current = node.attrs?.textboxes as TextboxDisplay[] | null
  const initial = original.textboxes
  if (!current || !initial || current.length !== initial.length) return null
  let changed = false
  const sizes = current.map((box, index) => {
    // a resize on an autofit box (no initial heightPx) pins its height:
    // patchTextboxSizes drops spAutoFit so Word honors the fixed extent
    const wPx = box.widthPx && box.widthPx !== initial[index].widthPx ? box.widthPx : null
    const hPx = box.heightPx && box.heightPx !== initial[index].heightPx ? box.heightPx : null
    if (wPx == null && hPx == null) return null
    changed = true
    return { wPx, hPx }
  })
  return changed ? sizes : null
}

export function textboxStylesPatch(
  node: PmNode,
  original: Block,
): (ShapeStylePatch | null)[] | null {
  const current = node.attrs?.textboxes as TextboxDisplay[] | null
  const initial = original.textboxes
  if (!current || !initial || current.length !== initial.length) return null
  let changed = false
  const styles = current.map((box, index) => {
    const fillHex =
      (box.fill ?? null) !== (initial[index].fill ?? null) ? (box.fill ?? null) : undefined
    const borderHex =
      (box.borderColor ?? null) !== (initial[index].borderColor ?? null)
        ? (box.borderColor ?? null)
        : undefined
    if (fillHex === undefined && borderHex === undefined) return null
    changed = true
    return { fillHex, borderHex }
  })
  return changed ? styles : null
}

interface ShapeWrapChange {
  index: number
  shapeId?: string
  drawingIndex?: number
  wrap: ImageWrap | null
  wrapChanged: boolean
  z?: number
  zChanged: boolean
}

/** Per-box wrap/rank changes of a shape node vs its parsed original. */
export function shapeWrapPatchOf(
  node: { attrs?: Record<string, unknown> } | null,
  original: Block,
): ShapeWrapChange[] {
  const boxes = node?.attrs?.textboxes as TextboxDisplay[] | undefined
  const originals = original.textboxes
  if (!Array.isArray(boxes) || !originals?.length) return []
  const out: ShapeWrapChange[] = []
  const count = Math.min(boxes.length, originals.length)
  for (let i = 0; i < count; i++) {
    const mode = shapeWrapOf(boxes[i])
    const origMode = shapeWrapOf(originals[i])
    const z = boxes[i].z ?? 0
    const origZ = originals[i].z ?? 0
    const wrapChanged = mode !== origMode
    const zChanged = z !== origZ
    if (wrapChanged || zChanged) {
      out.push({
        index: i,
        shapeId: boxes[i].shapeId,
        drawingIndex: originals[i].drawingIndex,
        wrap: mode,
        wrapChanged,
        ...(zChanged ? { z } : {}),
        zChanged,
      })
    }
  }
  return out
}

export function fieldTextPatch(
  attrs: PmNode['attrs'],
  initial: FieldDisplay | undefined,
): FieldTextPatch | null {
  const current = attrs?.fieldDisplay as FieldDisplay | null
  if (!current || !initial || current.kind !== initial.kind) return null
  const patch: FieldTextPatch = {}
  if ((current.left ?? '') !== (initial.left ?? '')) patch.left = current.left ?? ''
  if (current.kind === 'tocLine' && (current.right ?? '') !== (initial.right ?? '')) {
    patch.right = current.right ?? ''
  }
  if (!Object.keys(patch).length) return null
  return { ...patch, opened: { left: initial.left ?? '', right: initial.right ?? '' } }
}

/** the file's paragraph with its equations replaced by the edited ones; null when unedited */
export function formulaXmlPatch(node: PmNode, original: Block): string | null {
  const omml = (node.attrs?.formulaDisplay as FormulaDisplay | null)?.omml
  const was = original.formulaDisplay?.omml
  if (!omml || !was || omml === was || !original.originalXml) return null
  return replaceEquations(original.originalXml, ommlFragmentsOf(was), ommlFragmentsOf(omml))
}
