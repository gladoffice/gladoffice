// SPDX-License-Identifier: Apache-2.0
// The cells of a table that is written again from its model: what a cell holds comes from its
// bytes in the opened file, patched, wherever the cell stands now (docs-source-roundtrip.md,
// Writer hygiene).
import {
  patchTableCellTexts,
  tableCellContents,
  unwrapBlockRevision,
  type Block,
  type TableCell,
  type TableModel,
} from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'
import { MERGED_FROM, placesOf } from '../merged-cells'
import { cellSignature, controlsIn } from './pm-table-model'
import { tableTextsPatchFromModel } from './save-patches'

interface OpenedCell {
  block: Block
  node: PmNode
  model: TableCell
  /** what stands in its w:tc after the properties */
  content: string
}

/** the cells of the editor's row: it has none for one merged into the cell above */
const shown = (row: TableCell[] = []) => row.filter((cell) => cell.vMerge !== 'continue')

const cellsIn = ({ type, content = [] }: PmNode): PmNode[] =>
  type === 'docTableRow'
    ? content
    : type === 'doc' || type === 'docTable'
      ? content.flatMap(cellsIn)
      : []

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

const bareXml = ({ blockRevision, originalXml = '' }: Block) =>
  blockRevision ? unwrapBlockRevision(originalXml) : originalXml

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
        const content = contents[r]![filed[r]!.indexOf(cell)]
        const own = row.content![c]!
        if (content !== undefined)
          cells.set(own.attrs!.cellPlace, { block, node: own, model: cell, content })
      }
    return cells
  }

  // the pieces of a split cell share its place: the first, which has its content, is it
  let holders: Map<unknown, PmNode> | undefined
  const holderOf = (place: unknown) => {
    holders ??= new Map(
      cellsIn(doc)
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
    let isWritten = true
    const fail = () => void (isWritten = false)
    const alone = (one: TableCell): TableModel => ({ rows: [[{ ...one, vMerge: undefined }]] })
    const table = alone(was.model)
    const texts = tableTextsPatchFromModel(alone(cell), { ...was.block, table }, fail, [0])
    const row = `<w:tr><w:tc>${was.content}</w:tc></w:tr>`
    const xml = texts ? patchTableCellTexts(row, texts, table, fail) : row
    return isWritten ? tableCellContents(xml)[0]?.[0] : undefined
  }

  return {
    /** `model` of `table` with the content of the cells the opened file has, but for its `keepRows` */
    write: (table: PmNode, model: TableModel): TableModel => ({
      ...model,
      rows: model.rows.map((row, r) => {
        if (model.keepRows?.[r] != null) return row
        const cells = shown(row)
        return row.map((cell) => {
          const node = table.content?.[r]?.content?.[cells.indexOf(cell)]
          const was = openedAs(node)
          const contentXml = was && contentOf(node!, cell, was)
          return contentXml === undefined ? cell : { ...cell, contentXml }
        })
      }),
    }),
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
