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
    const contents = tableCellContents(
      block.blockRevision ? unwrapBlockRevision(block.originalXml) : block.originalXml,
    )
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
        .map((cell) => [cell.attrs?.cellPlace, cell]),
    )
    return holders.get(place)
  }
  const openedAs = (cell: PmNode | undefined) => {
    const place = cell?.attrs?.cellPlace as string | null | undefined
    if (!place || cell!.attrs!.gridGap || holderOf(place) !== cell) return undefined
    return openedCells(Number.parseInt(place, 10)).get(place)
  }

  /** undefined where the cell holds what no patch can write */
  const contentOf = (node: PmNode, cell: TableCell, was: OpenedCell): string | undefined => {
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
