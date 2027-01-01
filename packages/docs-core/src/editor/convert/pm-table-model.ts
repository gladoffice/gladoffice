// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  type Run,
  type TableCell,
  type TableModel,
  type TableParagraph,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'
import { nodeBookmarks, nodeFormat, nodeShell, inlineToRuns } from './generated-blocks'
import { normalizedFormat } from './signatures'
import { markRevision } from '../revision-fields'

/** a cell's margins without those its table style gives, unless they were changed since */
export function ownCellMar(attrs: PmNode['attrs']): Record<string, number> | null {
  const { cellMar, styleCellMar } = attrs ?? {}
  const own = Object.entries((cellMar ?? {}) as Record<string, number>).filter(
    ([side, twips]) => twips !== (styleCellMar as Record<string, number> | null)?.[side],
  )
  // one order, as signatures compare them
  return own.length ? Object.fromEntries(own.sort()) : null
}

export function tableStructureSignature(table: PmNode): string {
  return JSON.stringify({
    widths: table.attrs?.colWidthsPct ?? null,
    widthPx: table.attrs?.widthPx ?? null,
    widthPct: table.attrs?.widthPct ?? null,
    autoFit: table.attrs?.tblAutoFit ?? null,
    autoFitEdited: table.attrs?.tblAutoFitEdited ?? false,
    cellMar: table.attrs?.cellMar ?? null,
    cellMarEdited: table.attrs?.cellMarEdited ?? false,
    tblStyle: table.attrs?.tblStyleId ?? null,
    tblAlign: table.attrs?.tblAlign ?? null,
    bidiVisual: table.attrs?.bidiVisual ?? false,
    tblFloat: table.attrs?.tblFloat ?? null,
    tblFloatXTwips: table.attrs?.tblFloatXTwips ?? null,
    tblFloatYTwips: table.attrs?.tblFloatYTwips ?? null,
    tblFloatHorzAnchor: table.attrs?.tblFloatHorzAnchor ?? null,
    tblFloatVertAnchor: table.attrs?.tblFloatVertAnchor ?? null,
    tblFloatDistance: table.attrs?.tblFloatDistance ?? null,
    tblFloatEdited: table.attrs?.tblFloatEdited ?? false,
    tblLook: table.attrs?.tblLook ?? null,
    tblLookEdited: table.attrs?.tblLookEdited ?? false,
    tblCaption: table.attrs?.tblCaption ?? null,
    tblDescription: table.attrs?.tblDescription ?? null,
    tblAltEdited: table.attrs?.tblAltEdited ?? false,
    tblPrSettled: table.attrs?.tblPrSettled ?? null,
    rows: (table.content ?? []).map(rowStructure),
  })
}

/** the structure part of a row's signature (heights, flags, raw trPr, cell attrs) */
function rowStructure(row: PmNode): unknown[] {
  return [
    row.attrs?.heightTwips ?? null,
    row.attrs?.heightRule ?? null,
    row.attrs?.repeatHeader ?? false,
    row.attrs?.repeatHeaderEdited ?? false,
    row.attrs?.cantSplit ?? false,
    row.attrs?.cantSplitEdited ?? false,
    // accepting/rejecting revisions strips records from trPr/tcPr: include them in the signature to trigger regeneration (works for empty rows too)
    row.attrs?.rawTrPr ?? null,
    row.attrs?.rowRevision ?? null,
    ...(row.content ?? []).map((cell) => [
      cell.type,
      cell.attrs?.colspan ?? 1,
      cell.attrs?.rowspan ?? 1,
      cell.attrs?.colwidth ?? null,
      cell.attrs?.fill ?? null,
      cell.attrs?.align ?? null,
      cell.attrs?.vAlign ?? null,
      cell.attrs?.borders ?? null,
      cell.attrs?.rawTcPr ?? null,
      cell.attrs?.cellRevision ?? null,
      cell.attrs?.textDirection ?? null,
      ownCellMar(cell.attrs),
      cell.attrs?.noWrap ?? null,
      cell.attrs?.tcPrEdited ?? false,
      // a cell turned into grid space (w:gridBefore/w:gridAfter) is a structural change
      cell.attrs?.gridGap ?? false,
    ]),
  ]
}

/** marks the cell text patch writes itself: they never force a table rewrite */
const PATCHED_MARKS = new Set(['inlineSdt', 'docPtab'])

function inlineFormattingSignature(content: PmNode[] | undefined): string[] {
  const styles: string[] = []
  for (const node of content ?? []) {
    // the schema re-sorts marks by rank on load, so the parse-side order must not count
    const marks = JSON.stringify(
      [...(node.marks ?? [])]
        .filter((mark) => !PATCHED_MARKS.has(mark.type))
        .sort((a, b) => a.type.localeCompare(b.type, 'en'))
        .map((mark) => [mark.type, mark.attrs ?? null]),
    )
    // an edited or replaced run picture (run-picture.ts) goes to the cell patch
    const picture =
      node.type === 'docInlineImage'
        ? `${node.attrs?.xml ?? ''}${node.attrs?.replace ? ' replaced' : ''}`
        : ''
    // Different equations can have the same text. Let normalizedRuns compare their OMML.
    const math = node.type === 'docInlineMath' ? node.attrs?.omml : ''
    const style = node.type === 'text' ? marks : `${node.type}${picture}${math}${marks}`
    if (node.type === 'docInlineMath' || styles[styles.length - 1] !== style) styles.push(style)
  }
  return styles
}

/**
 * `original`, the signature as read, stands in for the cell paragraphs removed or joined to
 * another since (by their cellSource): the cell patch writes the others in place
 */
export function tableFormattingSignature(table: PmNode, original?: unknown): string {
  const was = readFormatting(original)
  return JSON.stringify((table.content ?? []).map((row, r) => rowFormatting(row, was[r])))
}

function readFormatting(signature: unknown): unknown[][][][] {
  try {
    return typeof signature === 'string' ? JSON.parse(signature) : []
  } catch {
    return []
  }
}

/** the paragraph attributes the cell patch writes (cellPPr, setMarkRevisions) */
const PATCHED =
  'styleId kind numId ilvl bidi align spaceBefore spaceAfter lineSpacing lineRule lineRawTwips indentLeft indentRight indentFirstLine paraUnits tabStops bookmarks hiddenBookmarks pageBreakBefore keepNext keepLines widowControl suppressLineNumbers contextualSpacing borders borderLines shadingFill dropCap sdtShell pPrChange pPrRejected paraMarkIns paraMarkDel'
/** those of them, and the comment ends, that are no part of a paragraph's format */
const LOOK =
  'styleId kind numId ilvl pPrChange bookmarks hiddenBookmarks commentStarts commentEnds'.split(' ')
/** those the file has nothing of, and the comment ends: the save takes out a deleted comment's */
const UNWRITTEN =
  'docxIndex sectionBreak cellSource cellBefore aiChanged caretMarks markHidden markLook runsOn bidiInferred shadingDisplay shadingClear borderReset commentStarts commentEnds'
const IN_PLACE = new Set(`${PATCHED} ${UNWRITTEN}`.split(' '))

/** every other attribute, also one that is not known here: a change of it rebuilds the row */
const unpatched = ({ type, attrs }: PmNode) =>
  type === 'docParagraph' || type === 'docListItem'
    ? Object.entries(attrs ?? {})
        .filter(([key, value]) => value != null && !IN_PLACE.has(key))
        .sort(([a], [b]) => (a < b ? -1 : 1))
    : null

function rowFormatting(row: PmNode, was?: unknown[][][]): unknown[][][] {
  return (row.content ?? []).map((cell, c) => {
    const out: unknown[][] = []
    const sources: unknown[] = []
    // paragraphs from elsewhere: an edit the cell patch writes beside the ones the file has
    const added: unknown[][] = []
    let source: unknown = null
    for (const paragraph of cell.content ?? []) {
      // the cell patch compares these itself, and cellSource counts paragraphs alone
      if (paragraph.type === 'docNestedTable' || paragraph.type === 'docCellBoxes') continue
      const entry = [
        [normalizedFormat(nodeFormat(paragraph)), ...LOOK.map((key) => paragraph.attrs?.[key])],
        unpatched(paragraph),
        inlineFormattingSignature(paragraph.content),
        [paragraph.attrs?.paraMarkIns ?? null, paragraph.attrs?.paraMarkDel ?? null],
      ]
      if (paragraph.attrs?.cellSource == null && (entry[1] as unknown[] | null)?.length === 0) {
        added.push(entry)
        source = null
        continue
      }
      // the second half of an Enter with its source's properties is written by the cell
      // patch like its source, so it does not rewrite the table
      const prev = out.at(-1)
      const half =
        source != null &&
        paragraph.attrs?.cellSource === source &&
        JSON.stringify(entry[1]) === JSON.stringify(prev?.[1])
      const split = half && JSON.stringify(entry[0]) === JSON.stringify(prev![0])
      source = paragraph.attrs?.cellSource ?? null
      // after Enter at the very start the text, and its formatting, is in the second part
      if (split && (prev![2] as string[]).length === 0) out[out.length - 1] = entry
      // a half with a look of its own is an edit, and still written in place
      else if (half && !split) prev![0] = [prev![0], entry[0]]
      else if (!split) {
        out.push(entry)
        sources.push(source)
      }
    }
    if (!out.length) return added
    if (added.length) out[0]![0] = [out[0]![0], added]
    const read = was?.[c]
    // new paragraphs have no such place: compared in order
    if (!Array.isArray(read) || !sources.every((s) => read[s as number])) return out
    const inOrder = sources.every((s, i) => !i || Number(s) > Number(sources[i - 1]))
    if (out.length < read.length && inOrder)
      return read.map((entry, s) => out[sources.indexOf(s)] ?? entry)
    // one that stands elsewhere in the cell now is patched as the one it was
    const isOther = ([, rest]: unknown[], i: number) =>
      JSON.stringify(rest) !== JSON.stringify(read[sources[i] as number]![1])
    return out.some(isOther) ? [...out, []] : out
  })
}

/** what of a row the cell patch cannot write: its structure, its paragraphs' other attributes and
 *  any block but those it compares itself (docs-source-roundtrip.md, Writer hygiene) */
const rowSignature = (row: PmNode, formatting: unknown[][][]) =>
  JSON.stringify([rowStructure(row), ...contentSignature(row, formatting)])

const contentSignature = (row: PmNode, formatting: unknown[][][]) => [
  // a paragraph without such attributes counts for nothing, however many there are
  formatting.map((cell) =>
    cell
      .map(([, rest]) => rest as unknown[] | null | undefined)
      .filter((rest) => rest?.length !== 0),
  ),
  (row.content ?? []).map((cell) =>
    (cell.content ?? []).flatMap(({ type, attrs }) =>
      /^doc(?:Paragraph|ListItem|NestedTable|CellBoxes)$/.test(type) ? [] : [[type, attrs ?? null]],
    ),
  ),
]

/** the same of one cell's content, opened as `was` */
export function cellSignature(cell: PmNode, was: PmNode): string {
  const [now, opened] = [cell, was].map((one) => ({ type: 'docTableRow', content: [one] }))
  return JSON.stringify(contentSignature(now!, rowFormatting(now!, rowFormatting(opened!))))
}

export const tableRowSignatures = (table: PmNode): string[] =>
  (table.content ?? []).map((row) => rowSignature(row, rowFormatting(row)))

/** per row of `table`, the row of the opened table it was read as, each taken once */
function rowSources(table: PmNode): Array<number | null> {
  const taken = new Set<unknown>()
  return (table.content ?? []).map((row) => {
    const source = row.attrs?.rowSource as number | null | undefined
    if (source == null || taken.has(source)) return null
    taken.add(source)
    return source
  })
}

/** the controls and custom XML that came into a row with paragraphs from elsewhere */
export const addedControls = (row: TableModel['rows'][number]): number =>
  row
    .flatMap((cell) => cell.richParas ?? [])
    .map(({ shell }) => controlsIn(shell?.openXml))
    .reduce((sum, n) => sum + n, 0)

const CONTROL = /<w:(?:sdt|customXml)[\s>]/g
export const controlsIn = (xml = ''): number => xml.match(CONTROL)?.length ?? 0

/** per row, the content controls and custom XML inside its cells, not around them or the row */
export function cellControls(tableXml: string): number[] {
  let depth = 0
  const counts: number[] = []
  for (const [tag] of tableXml.matchAll(/<\/?w:tc[\s>]|<w:(?:tr|sdt|customXml)[\s>]/g)) {
    if (tag.startsWith('</')) depth--
    else if (tag.startsWith('<w:tc')) depth++
    else if (depth === 0 && tag.startsWith('<w:tr')) counts.push(0)
    else if (depth > 0 && !tag.startsWith('<w:tr')) counts[counts.length - 1]!++
  }
  return counts
}

/** the cells of `row` are still those of the opened row `source`, in their order */
const hasItsCells = (row: PmNode, source: number): boolean => {
  let last = -1
  return (row.content ?? []).every(({ attrs }) => {
    if (attrs?.cellPlace === undefined) return true
    if (attrs.cellMerged) return false
    const [, from, column] = String(attrs.cellPlace).split('.').map(Number)
    const isNext = from === source && column! > last
    last = column!
    return isNext
  })
}

/** those of `rowSources` whose changes the cell patch can write */
export function patchableRows(table: PmNode): Array<number | null> {
  const signatures = (table.attrs?.originalRows as string[] | null | undefined) ?? []
  const was = readFormatting(table.attrs?.originalFormatting)
  return rowSources(table).map((source, i) => {
    const row = table.content![i]!
    if (source === null || !hasItsCells(row, source)) return null
    return rowSignature(row, rowFormatting(row, was[source])) === signatures[source] ? source : null
  })
}

export function paragraphText(node: PmNode): string {
  return inlineToRuns(node.content ?? [])
    .map((run) => run.text)
    .join('')
}

/** the lines of a nested cell as opened; its `paras` lack the symbols the page shows */
export const cellTexts = ({ richParas, paras }: TableCell): string[] =>
  richParas?.some(({ runs }) => runs.some((run) => run.sym))
    ? richParas.map(({ runs }) => runs.map((run) => run.text).join(''))
    : paras

/** what of a paragraph typing in its cell can change, to compare */
export const markedText = ({ runs, paraMarkIns, paraMarkDel }: TableParagraph): string =>
  JSON.stringify([runs, paraMarkIns, paraMarkDel])

/** `paragraphs` without the pictures of the runs `gone`, counted over all of them; the runs stay */
export function withoutPictures(
  paragraphs: readonly TableParagraph[] = [],
  gone: readonly number[],
): TableParagraph[] {
  let at = 0
  const left = (run: Run) => (gone.includes(at++) ? { ...run, image: undefined } : run)
  return paragraphs.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map(left) }))
}

/** a nested table is the one opened as `opened`, of which only cells were typed in (plain text) or
 *  lost pictures since */
export function isTypedIn(table: TableModel, opened: TableModel): boolean {
  const [now, was] = [table, opened].map(({ rows }) => rows.flat())
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  return (
    now!.length === was!.length &&
    same(table.rowRevisions, opened.rowRevisions) &&
    now!.every(({ richParas, gonePictures, typedRuns }, i) => {
      const own = was![i]!.richParas
      return (
        !richParas ||
        typedRuns ||
        same(richParas, gonePictures ? withoutPictures(own, gonePictures) : own)
      )
    })
  )
}

/** the control a paragraph came into its cell with; of one over several blocks it may hold
 *  only the opening or closing tags, so its text comes alone */
function cellShell(paragraph: PmNode) {
  const shell = nodeShell(paragraph)
  return shell?.group === undefined ? shell : undefined
}

/** Convert native table cells back to the physical OOXML-style TableModel grid. */
export function pmTableToModel(table: PmNode): TableModel {
  type ActiveSpan = {
    remaining: number
    span: number
    cell: Omit<TableModel['rows'][number][number], 'paras'>
  }
  let active = new Map<number, ActiveSpan>()
  const rows: TableModel['rows'] = []
  let maximumColumns = 0

  const rowHeightsTwips: Array<number | null> = []
  const rowHeightRules: NonNullable<TableModel['rowHeightRules']> = []
  const repeatHeaderRows: Array<boolean | null> = []
  const rowCantSplit: Array<boolean | null> = []
  const rawTrPrs: Array<string | null> = []
  const rowRevisions: TableModel['rowRevisions'] = []
  // oneMarkerPerComment keeps the last end. The first half with text keeps the starts.
  const written = new Set<string>()
  const fresh = (paragraph: PmNode, text?: PmNode) =>
    Object.fromEntries(
      (['commentStarts', 'commentEnds'] as const).flatMap((end) => {
        const ids = nodeBookmarks(paragraph, end)?.filter(
          (id) =>
            end === 'commentEnds' ||
            (!written.has(end + id) && !(text && nodeBookmarks(text, end)?.includes(id))),
        )
        ids?.forEach((id) => written.add(end + id))
        return ids?.length ? [[end, ids]] : []
      }),
    ) as Pick<TableParagraph, 'commentStarts' | 'commentEnds'>
  for (const rowNode of table.content ?? []) {
    rowHeightsTwips.push((rowNode.attrs?.heightTwips as number | null) ?? null)
    rowHeightRules.push(
      (rowNode.attrs?.heightRule as NonNullable<TableModel['rowHeightRules']>[number]) ?? null,
    )
    repeatHeaderRows.push(
      rowNode.attrs?.repeatHeaderEdited || table.attrs?.docxIndex == null
        ? !!rowNode.attrs?.repeatHeader
        : null,
    )
    rowCantSplit.push(
      rowNode.attrs?.cantSplitEdited || table.attrs?.docxIndex == null
        ? !!rowNode.attrs?.cantSplit
        : null,
    )
    rawTrPrs.push((rowNode.attrs?.rawTrPr as string | null) ?? null)
    rowRevisions.push(
      (rowNode.attrs?.rowRevision as NonNullable<TableModel['rowRevisions']>[number]) ?? null,
    )
    const entries: Array<{ column: number; cell: TableModel['rows'][number][number] }> = []
    const occupied = new Set<number>()
    for (const [column, span] of active) {
      entries.push({
        column,
        cell: {
          ...span.cell,
          paras: [''],
          colSpan: span.span > 1 ? span.span : undefined,
          vMerge: 'continue',
          // the change of the cell above is its own
          tcPrChange: null,
        },
      })
      for (let i = 0; i < span.span; i++) occupied.add(column + i)
    }

    const added = new Map<number, ActiveSpan>()
    let cursor = 0
    for (const cellNode of rowNode.content ?? []) {
      while (occupied.has(cursor)) cursor++
      const colspan = Math.max(1, Number(cellNode.attrs?.colspan) || 1)
      const rowspan = Math.max(1, Number(cellNode.attrs?.rowspan) || 1)
      const style = {
        fill: (cellNode.attrs?.fill as string | null) ?? undefined,
        color: (cellNode.attrs?.color as string | null) ?? undefined,
        bold: cellNode.attrs?.bold ? true : undefined,
        align: (cellNode.attrs?.align as TableModel['rows'][number][number]['align']) ?? undefined,
        vAlign: (cellNode.attrs?.vAlign as TableCell['vAlign'] | null) ?? undefined,
        borders: (cellNode.attrs?.borders as TableCell['borders'] | null) ?? undefined,
        rawTcPr: (cellNode.attrs?.rawTcPr as string | null) ?? undefined,
        gridGap: cellNode.attrs?.gridGap ? true : undefined,
        // edited tcPr groups are written from the attrs; a null direction / margin
        // set means "explicitly horizontal" / "same as the table" (element removed)
        ...(cellNode.attrs?.tcPrEdited || table.attrs?.docxIndex == null
          ? {
              tcPrEdited: true,
              textDirection:
                (cellNode.attrs?.textDirection as TableCell['textDirection']) ?? 'lrTb',
              cellMarTwips: ownCellMar(cellNode.attrs) ?? {},
              noWrap: !!cellNode.attrs?.noWrap,
            }
          : {}),
      }
      const cellParas = (cellNode.content ?? []).filter(
        (n) => n.type === 'docParagraph' || n.type === 'docListItem',
      )
      // its last paragraph was moved away from its text boxes
      if (!cellParas.length) cellParas.push({ type: 'docParagraph' })
      // nested tables round-trip with the model: text edits use the surgical patch, structural regeneration emits the whole table (nested tables no longer dropped)
      const nestedModels: TableModel[] = []
      const nestedAnchors: number[] = []
      let paraCount = 0
      const cellBoxes: TextboxDisplay[] = []
      const cellBoxAnchors: number[] = []
      const heldBoxes: number[] = []
      for (const n of cellNode.content ?? []) {
        if (n.type === 'docParagraph' || n.type === 'docListItem') paraCount++
        else if (n.type === 'docNestedTable' && n.attrs?.model) {
          nestedModels.push({ ...(n.attrs.model as TableModel), place: n.attrs.place as string })
          nestedAnchors.push(paraCount)
        } else if (n.type === 'docCellBoxes' && Array.isArray(n.attrs?.boxes)) {
          for (const box of n.attrs.boxes as TextboxDisplay[]) {
            heldBoxes.push((n.attrs.cellSource as number | null | undefined) ?? -1)
            cellBoxes.push(box)
            cellBoxAnchors.push(paraCount)
          }
        }
      }
      entries.push({
        column: cursor,
        cell: {
          ...style,
          paras: cellParas.map(paragraphText),
          richParas: cellParas.map((paragraph, i) => ({
            ...nodeFormat(paragraph),
            ...(paragraph.attrs?.styleId ? { styleId: String(paragraph.attrs.styleId) } : {}),
            ...(paragraph.type === 'docListItem' && paragraph.attrs?.numId
              ? {
                  list: {
                    kind: (paragraph.attrs.kind as 'bullet' | 'ordered') ?? 'bullet',
                    numId: String(paragraph.attrs.numId),
                    ilvl: Number(paragraph.attrs.ilvl) || 0,
                  },
                }
              : {}),
            ...(typeof paragraph.attrs?.cellSource === 'number'
              ? { source: paragraph.attrs.cellSource }
              : {}),
            ...(paragraph.attrs?.cellBefore ? { before: true as const } : {}),
            shell: cellShell(paragraph),
            ...(paragraph.attrs?.pPrChange ? { pPrChange: String(paragraph.attrs.pPrChange) } : {}),
            ...(paragraph.attrs?.pPrRejected ? { pPrRejected: true as const } : {}),
            paraMarkIns: markRevision(paragraph, 'ins') ?? undefined,
            paraMarkDel: markRevision(paragraph, 'del') ?? undefined,
            bookmarks: nodeBookmarks(paragraph, 'bookmarks'),
            hiddenBookmarks: nodeBookmarks(paragraph, 'hiddenBookmarks'),
            ...fresh(paragraph, paragraph.attrs?.cellBefore ? cellParas[i + 1] : undefined),
            runs: inlineToRuns(paragraph.content ?? []),
          })),
          ...(nestedModels.length > 0
            ? { nestedTables: nestedModels, nestedTableAnchors: nestedAnchors }
            : {}),
          ...(cellBoxes.length > 0
            ? { anchoredBoxes: cellBoxes, anchoredBoxAnchors: cellBoxAnchors }
            : {}),
          heldBoxes,
          colSpan: colspan > 1 ? colspan : undefined,
          vMerge: rowspan > 1 ? 'restart' : undefined,
        },
      })
      if (rowspan > 1) added.set(cursor, { remaining: rowspan - 1, span: colspan, cell: style })
      for (let i = 0; i < colspan; i++) occupied.add(cursor + i)
      cursor += colspan
    }
    maximumColumns = Math.max(maximumColumns, occupied.size)
    rows.push(entries.sort((a, b) => a.column - b.column).map((entry) => entry.cell))

    const next = new Map<number, ActiveSpan>()
    for (const [column, span] of active) {
      if (span.remaining > 1) next.set(column, { ...span, remaining: span.remaining - 1 })
    }
    for (const [column, span] of added) next.set(column, span)
    active = next
  }

  let colWidthsPct = (table.attrs?.colWidthsPct as number[] | null) ?? undefined
  let colWidthsTwips: number[] | undefined
  const firstRow = table.content?.[0]?.content ?? []
  const explicit = firstRow.flatMap((cell) => (cell.attrs?.colwidth as number[] | null) ?? [])
  if (explicit.length === maximumColumns && explicit.every((width) => width > 0)) {
    const total = explicit.reduce((sum, width) => sum + width, 0)
    colWidthsPct = explicit.map((width) => (width / total) * 100)
    // a column still at its read width (in whole pixels) keeps its exact twips
    const read = table.attrs?.colWidthsTwips as number[] | null | undefined
    colWidthsTwips = explicit.map((width, i) =>
      read?.length === explicit.length && Math.max(1, Math.round(read[i]! / 15)) === width
        ? read[i]!
        : Math.round(width * 15),
    )
  } else if (colWidthsPct?.length !== maximumColumns) {
    colWidthsPct = Array.from({ length: maximumColumns }, () => 100 / maximumColumns)
  }
  const tblStyleAttr = table.attrs?.tblStyleId as string | null | undefined
  const isNew = table.attrs?.docxIndex == null
  const tablePropsEdited = (name: string): boolean => isNew || table.attrs?.[name] === true
  const visibleFloat =
    table.attrs?.tblFloat === 'left' || table.attrs?.tblFloat === 'right'
      ? (table.attrs.tblFloat as 'left' | 'right')
      : null
  const suppressedFloat =
    table.attrs?.tblFloatSuppressed &&
    (table.attrs?.tblFloatSource === 'left' || table.attrs?.tblFloatSource === 'right')
      ? (table.attrs.tblFloatSource as 'left' | 'right')
      : null
  const floatSide = visibleFloat ?? suppressedFloat
  const floatPosition =
    floatSide && (table.attrs?.tblFloatXTwips != null || table.attrs?.tblFloatYTwips != null)
      ? {
          xTwips: Number(table.attrs?.tblFloatXTwips) || 0,
          yTwips: Number(table.attrs?.tblFloatYTwips) || 0,
          xSpec: (table.attrs?.tblFloatXSpec ?? undefined) as NonNullable<
            TableModel['floatPos']
          >['xSpec'],
          ySpec: (table.attrs?.tblFloatYSpec ?? undefined) as NonNullable<
            TableModel['floatPos']
          >['ySpec'],
          ...(table.attrs?.tblFloatHorzAnchor
            ? {
                horzAnchor: table.attrs.tblFloatHorzAnchor as NonNullable<
                  TableModel['floatPos']
                >['horzAnchor'],
              }
            : {}),
          ...(table.attrs?.tblFloatVertAnchor
            ? {
                vertAnchor: table.attrs.tblFloatVertAnchor as NonNullable<
                  TableModel['floatPos']
                >['vertAnchor'],
              }
            : {}),
          ...(table.attrs?.tblFloatDistance
            ? {
                distanceTwips: table.attrs.tblFloatDistance as NonNullable<
                  TableModel['floatPos']
                >['distanceTwips'],
              }
            : {}),
        }
      : undefined
  return {
    rows,
    ...(colWidthsPct ? { colWidthsPct } : {}),
    ...(colWidthsTwips ? { colWidthsTwips } : {}),
    ...(table.attrs?.cellSpacingTwips
      ? { cellSpacingTwips: Number(table.attrs.cellSpacingTwips) }
      : {}),
    ...(table.attrs?.tblPrSettled
      ? { tblPrChange: { author: '', resolved: table.attrs.tblPrSettled as 'accept' | 'reject' } }
      : {}),
    ...(table.attrs?.tblFill ? { fill: String(table.attrs.tblFill) } : {}),
    ...(rowHeightsTwips.some((h) => h !== null) ? { rowHeightsTwips, rowHeightRules } : {}),
    ...(repeatHeaderRows.some((value) => value !== null) ? { repeatHeaderRows } : {}),
    ...(rowCantSplit.some((value) => value !== null) ? { rowCantSplit } : {}),
    ...(rawTrPrs.some((r) => r !== null) ? { rawTrPrs } : {}),
    ...(rowRevisions.some((revision) => revision !== null) ? { rowRevisions } : {}),
    ...(table.attrs?.noOwnBorders
      ? { borders: {} }
      : isNew && table.attrs?.borders
        ? { borders: table.attrs.borders as NonNullable<TableModel['borders']> }
        : {}),
    ...(table.attrs?.bidiVisual || !isNew ? { bidiVisual: !!table.attrs?.bidiVisual } : {}),
    // null (cleared) → '' removes explicitly; undefined leaves it alone
    ...(tblStyleAttr !== undefined ? { tblStyleId: tblStyleAttr ?? '' } : {}),
    // explicit only when set ('left' = remove w:jc); null leaves the original
    // tblPr untouched so unmapped w:jc values (e.g. 'start') survive rebuilds
    ...(table.attrs?.tblAlign ? { align: table.attrs.tblAlign as TableModel['align'] } : {}),
    ...(tablePropsEdited('tblAutoFitEdited')
      ? { autoFit: table.attrs?.tblAutoFit as NonNullable<TableModel['autoFit']> }
      : {}),
    ...(tablePropsEdited('cellMarEdited') && table.attrs?.cellMar
      ? { cellMarTwips: table.attrs.cellMar as NonNullable<TableModel['cellMarTwips']> }
      : {}),
    ...(tablePropsEdited('tblFloatEdited')
      ? { floatSide, ...(floatPosition ? { floatPos: floatPosition } : {}) }
      : {}),
    ...(tablePropsEdited('tblLookEdited') && table.attrs?.tblLook
      ? { tableLook: table.attrs.tblLook as NonNullable<TableModel['tableLook']> }
      : {}),
    // an opened one keeps it in its w:tblPr
    ...(isNew && table.attrs?.tblRowBandSize
      ? { rowBandSize: Number(table.attrs.tblRowBandSize) }
      : {}),
    // new tables only carry alt text when set; edited ones write '' to drop the element
    ...(table.attrs?.tblAltEdited ||
    (isNew && (table.attrs?.tblCaption || table.attrs?.tblDescription))
      ? {
          caption: String(table.attrs?.tblCaption ?? ''),
          description: String(table.attrs?.tblDescription ?? ''),
        }
      : {}),
  }
}

/** a table wider than the paper is shown narrower (clampTableColWidths): unless resized, its columns
 *  are written as wide as the file has them */
export function withFileWidths(table: PmNode, model: TableModel, file?: TableModel): TableModel {
  const { colWidthsTwips: read } = file ?? {}
  const { colWidthsTwips: now } = model
  const isAsShown = JSON.stringify(now) === JSON.stringify(table.attrs?.colWidthsTwips)
  if (!read || read.length !== now?.length || file!.widthPct || !isAsShown) return model
  const total = (widths: number[]) => widths.reduce((sum, width) => sum + width, 0)
  return total(read) > total(now) ? { ...model, colWidthsTwips: read } : model
}
