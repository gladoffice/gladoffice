// SPDX-License-Identifier: Apache-2.0
// The cells of a table that is written again from its model: what a cell holds comes from its
// bytes in the opened file, patched, wherever the cell stands now (docs-source-roundtrip.md,
// Writer hygiene).
import {
  controlsAround,
  generateTableModelXml,
  patchTableCellTexts,
  tableCellContents,
  unwrapBlockRevision,
  withControlsAround,
  withTables,
  type Block,
  type TableCell,
  type TableModel,
} from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'
import { MERGED_FROM, placesOf } from '../merged-cells'
import { cellSignature, controlsIn } from './pm-table-model'
import { stripAnchorMarkers, tableTextsPatchFromModel } from './save-patches'

interface OpenedCell {
  block: Block
  node: PmNode
  model: TableCell
  /** what stands in its w:tc after the properties */
  content: string
  /** its row, and which cell of that row's XML it is */
  at: { row: number; cell: number }[]
}

/** the cells of the editor's row: it has none for one merged into the cell above */
const shown = (row: TableCell[] = []) => row.filter((cell) => cell.vMerge !== 'continue')

const isSame = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** of what the cell looks like, what is as it was opened */
const ownLook = (now: TableCell, was: TableCell, isInPlace: boolean): TableCell['ownLook'] => [
  ...(['fill', 'borders'] as const).filter((part) => isSame(now[part], was[part])),
  ...(isInPlace && (now.colSpan ?? 1) === (was.colSpan ?? 1) ? (['width'] as const) : []),
]

const isStruck = ({ attrs }: PmNode) =>
  (attrs?.blockRevision as Block['blockRevision'])?.kind === 'del'

interface MergedCell extends OpenedCell {
  /** a live cell with its paragraphs counted as in this one */
  numbered: (node: PmNode, model: TableCell) => [PmNode, TableCell]
}

const renumbered = (node: PmNode, to: (source: number) => number | null): PmNode => ({
  ...node,
  content: node.content?.map((child) => {
    const source = child.attrs?.cellSource
    if (typeof source !== 'number') return child
    return { ...child, attrs: { ...child.attrs, cellSource: to(source) } }
  }),
})

/** the opened cells a merged one is made of as one cell, their paragraphs counted through */
function asOne(parts: readonly (OpenedCell | undefined)[]): MergedCell {
  let count = 0
  const starts = parts.map((part) => {
    const start = count
    count += part?.model.richParas!.length ?? 0
    return part && start
  })
  const held = parts.flatMap((part, i) => (part ? [{ ...part, start: starts[i]! }] : []))
  const all = <T>(list: (model: TableCell) => T[] | undefined) =>
    held.flatMap(({ model }) => list(model) ?? [])
  const anchors = (key: 'nestedTableAnchors' | 'anchoredBoxAnchors') =>
    held.flatMap(({ model, start }) => (model[key] ?? []).map((at) => start + at))
  const place = (source: number) => {
    const start = starts[Math.floor(source / MERGED_FROM)]
    return start === undefined ? null : start + (source % MERGED_FROM)
  }
  const { block, node, model } = held[0]!
  return {
    block,
    at: held.flatMap((part) => part.at),
    node: {
      ...node,
      content: held.flatMap((part) => renumbered(part.node, (at) => part.start + at).content ?? []),
    },
    model: {
      ...model,
      paras: all(({ paras }) => paras),
      richParas: all(({ richParas }) => richParas),
      nestedTables: all(({ nestedTables }) => nestedTables),
      nestedTableAnchors: anchors('nestedTableAnchors'),
      anchoredBoxes: all(({ anchoredBoxes }) => anchoredBoxes),
      anchoredBoxAnchors: anchors('anchoredBoxAnchors'),
    },
    content: held.map(({ content }) => content).join(''),
    numbered: (live, now) => [
      renumbered(live, place),
      {
        ...now,
        richParas: now.richParas?.map(({ source, ...paragraph }) => {
          const at = source === undefined ? null : place(source)
          return at === null ? paragraph : { ...paragraph, source: at }
        }),
        heldBoxes: now.heldBoxes?.map((at) => (at < 0 ? at : (place(at) ?? -1))),
      },
    ],
  }
}

const bareXml = ({ blockRevision, originalXml }: Block): string =>
  blockRevision ? unwrapBlockRevision(originalXml ?? '') : (originalXml ?? '')

export function cellWriter(
  doc: PmNode,
  originals: ReadonlyMap<number, Block>,
  opened: (block: Block) => { node: PmNode; model: TableModel },
) {
  const read = new Map<number, Map<unknown, OpenedCell>>()
  /** the cells of the table at `index` as opened, by place */
  const openedCells = (index: number) => {
    let cells = read.get(index)
    if (cells) return cells
    read.set(index, (cells = new Map()))
    const block = originals.get(index)
    if (block?.type !== 'table' || !block.originalXml) return cells
    const contents = tableCellContents(bareXml(block))
    const { node, model } = opened(block)
    const filed = model.rows.map((row) => row.filter((cell) => !cell.gridGap))
    const sizes = (rows: unknown[][]) => rows.map((row) => row.length).join()
    // rows or cells the reader left out: no telling which is which
    if (sizes(filed) !== sizes(contents)) return cells
    for (const [r, row] of node.content!.entries())
      for (const [c, cell] of shown(model.rows[r]).entries()) {
        const at = { row: r, cell: filed[r]!.indexOf(cell) }
        const content = contents[r]![at.cell]
        const own = row.content![c]!
        if (content !== undefined)
          cells.set(own.attrs!.cellPlace, { block, node: own, model: cell, content, at: [at] })
      }
    return cells
  }

  // the pieces of a split cell share its place: the first, which has its content, is it. A table
  // struck under Track Changes shares its places with the new one: it is what the file holds
  let holders: Map<unknown, PmNode> | undefined
  const holderOf = (place: unknown) => {
    holders ??= new Map(
      [...doc.content!.filter(isStruck), ...doc.content!]
        .flatMap((node) => (node.type === 'docTable' ? node.content! : []))
        .flatMap((row) => row.content ?? [])
        .reverse()
        .flatMap((cell) => placesOf(cell.attrs).map((place) => [place, cell] as const)),
    )
    return holders.get(place)
  }
  /** what the cell was opened as: of a merged one, all it is made of as one cell */
  const openedAs = (cell: PmNode | undefined): MergedCell | undefined => {
    if (!cell || cell.attrs?.gridGap) return undefined
    const parts = placesOf(cell.attrs).map((place) =>
      place && holderOf(place) === cell
        ? openedCells(Number.parseInt(place, 10)).get(place)
        : undefined,
    )
    return parts.some(Boolean) ? asOne(parts) : undefined
  }

  /** undefined where the cell holds what no patch can write */
  const contentOf = (held: PmNode, live: TableCell, was: MergedCell): string | undefined => {
    const [node, cell] = was.numbered(held, live)
    if (cellSignature(node, was.node) !== cellSignature(was.node, was.node)) return undefined
    // a table that stands elsewhere among the paragraphs now is taken out and put in there
    return patched(cell, was, true) ?? patched(cell, was, false)
  }

  /** `inPlace`: the nested tables the cell was opened with stay where they are in its bytes */
  const patched = (cell: TableCell, was: MergedCell, inPlace: boolean): string | undefined => {
    let isWritten = true
    const fail = () => void (isWritten = false)
    const alone = (one: TableCell): TableModel => ({ rows: [[{ ...one, vMerge: undefined }]] })
    const table = alone(was.model)
    // a nested table the cell was not opened with, or whose rows are others, is put in after
    const { nestedTables = [], nestedTableAnchors = [] } = cell
    const opened = new Set(was.model.nestedTables?.map(({ place }) => place))
    const isOwn = ({ place, xml }: TableModel) =>
      inPlace && xml !== undefined && !!place && opened.delete(place)
    const stays = nestedTables.map(isOwn)
    const added = nestedTables.flatMap((nested, i) => {
      const xml = nested.xml ?? generateTableModelXml(nested)
      const at = nestedTableAnchors[i]! + stays.slice(0, i).filter(Boolean).length
      return stays[i] ? [] : [{ at, xml }]
    })
    const own = {
      ...cell,
      nestedTables: nestedTables.filter((_, i) => stays[i]),
      nestedTableAnchors: nestedTableAnchors.filter((_, i) => stays[i]),
    }
    const texts = tableTextsPatchFromModel(alone(own), { ...was.block, table }, fail, [0])
    const row = `<w:tr><w:tc>${was.content}</w:tc></w:tr>`
    const xml = texts ? patchTableCellTexts(row, texts, table, fail) : row
    const content = isWritten ? tableCellContents(xml)[0]?.[0] : undefined
    return content && withTables(content, added)
  }

  const around = new Map<Block, ReturnType<typeof controlsAround>>()
  const placed: Parameters<typeof withControlsAround>[4] = new Set()

  return {
    /** the table written as `xml` with the controls that were around its rows and cells */
    around: (table: PmNode, model: TableModel, xml: string): string => {
      const opened = (table.content ?? []).map((row) => (row.content ?? []).map(openedAs))
      const block = opened.flat().find(Boolean)?.block
      if (!block || !controlsIn(block.originalXml!)) return xml
      if (!around.has(block)) around.set(block, controlsAround(bareXml(block)))
      const { rows, cells } = around.get(block)!
      // a row's cells may come from others, the row itself is the one it was read as
      const sources = table.content!.map(({ attrs }) =>
        attrs?.rowSource == null ? [] : [attrs.rowSource as number],
      )
      const withCells = (row: string, r: number) => {
        if (model.keepRows?.[r] != null) return row
        const live = shown(model.rows[r])
        const from = model.rows[r]!.filter((cell) => !cell.gridGap).map(
          (cell) => opened[r]![live.indexOf(cell)]?.at ?? [],
        )
        const origins = new Set(from.flat().map((at) => at.row))
        // A wrapper with another cell takes precedence over one confined to the merge.
        for (const own of origins)
          for (const { from: start, to } of cells[own]!) {
            const inside = (at: OpenedCell['at'][number]) =>
              at.row === own && at.cell >= start && at.cell <= to
            const hits = from.map((parts) => parts.filter(inside))
            if (hits.filter((parts) => parts.length).length > 1)
              for (const [i, parts] of hits.entries()) if (parts.length) from[i] = parts
          }
        for (const own of origins) {
          if (!cells[own]!.length) continue
          const places = from.map((parts) => parts.map((at) => (at.row === own ? at.cell : -1)))
          row = withControlsAround(row, 'tc', places, cells[own]!, placed)
        }
        return row
      }
      return withControlsAround(xml, 'tr', sources, rows, placed, withCells)
    },
    /** `model` of `table` with the content of the cells the opened file has, but for its `keepRows` */
    write: function write(table: PmNode | undefined, model: TableModel): TableModel {
      const { colWidthsTwips: widths } = model
      const isAsWide = !!widths && isSame(widths, table?.attrs?.colWidthsTwips)
      return {
        ...model,
        rows: model.rows.map((row, r) => {
          if (model.keepRows?.[r] != null) return row
          const cells = shown(row)
          return row.map((cell, i) => {
            const node = table?.content?.[r]?.content?.[cells.indexOf(cell)]
            if (cell.nestedTables)
              cell = {
                ...cell,
                nestedTables: cell.nestedTables.map((nested) =>
                  nested.xml === undefined ? write(undefined, nested) : nested,
                ),
              }
            // Nested tables share their paragraphs with the editor and other copies.
            if (!table && cell.anchoredBoxes)
              cell = {
                ...cell,
                richParas: cell.richParas?.map((p) => ({ ...p, runs: [...p.runs] })),
              }
            const was = openedAs(node)
            cell.anchoredBoxes?.forEach(({ cellDrawings }, i) => {
              if (!cellDrawings || (was && cell.heldBoxes![i] !== -1)) return
              const paras = cell.richParas!
              const at = Math.min(cell.anchoredBoxAnchors![i]!, paras.length - 1)
              for (const xml of cellDrawings)
                paras[at]!.runs.push({
                  text: '',
                  image: { dataUrl: '', xml: stripAnchorMarkers(xml) },
                })
            })
            if (!was) return cell
            const contentXml = contentOf(node!, cell, was)
            // a cell shifted or pasted elsewhere has the width of its new column
            const column = row.slice(0, i).filter(({ gridGap }) => !gridGap).length
            const isInPlace =
              was.block.docxIndex === table!.attrs!.docxIndex && was.at[0]!.cell === column
            return {
              ...cell,
              ...(contentXml !== undefined && { contentXml }),
              ownLook: ownLook(cell, was.model, isAsWide && isInPlace),
            }
          })
        }),
      }
    },
    /**
     * How many controls the cells of a row had in the file. Cells that are nowhere now count too
     * where they may still be shown: merged into one of the row, or rewritten as one nobody opened.
     */
    controls: (row: PmNode, table: number): number => {
      const cells = (row.content ?? []).filter((cell) => !cell.attrs?.gridGap)
      const held = cells.map(openedAs)
      const spanOf = (cell: PmNode | undefined, way: string) => Number(cell?.attrs?.[way] ?? 1)
      const isMerged = held.some(
        (was, i) =>
          was &&
          ['colspan', 'rowspan'].some((way) => spanOf(cells[i], way) > spanOf(was.node, way)),
      )
      const from = Number(row.attrs?.rowSource ?? Number.NaN)
      const to = from + (isMerged ? Math.max(...cells.map((cell) => spanOf(cell, 'rowspan'))) : 1)
      const gone =
        isMerged || cells.some((cell, i) => !held[i] && cell.attrs?.cellPlace !== '')
          ? [...openedCells(table)].flatMap(([place, cell]) => {
              const at = Number(String(place).split('.')[1])
              return at >= from && at < to && !holderOf(place) ? [cell] : []
            })
          : []
      return [...held, ...gone].reduce((sum, cell) => sum + controlsIn(cell?.content), 0)
    },
  }
}
