// SPDX-License-Identifier: Apache-2.0
// The look a table style gives a cell goes by the cell's place, also after the table is edited.
import {
  bandsInRow,
  styledCell,
  tableCardDisplay,
  type StyleInfo,
  type TableCell,
  type TableLook,
} from '@gladoffice/docx-engine'
import { Extension } from '@tiptap/core'
import { Fragment, type Node as PmNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { Step, StepResult, type Mappable } from '@tiptap/pm/transform'
import { ownCellMar } from '../convert/pm-table-model'
import { collapsedCellBw } from '../convert/to-pm'
import { TRACK_IGNORE } from '../revision-fields'
import { DEFAULT_TABLE_LOOK } from '../table-properties'
import { defaultParagraphStyle } from '../text-style-resolve'

type Look = Record<string, unknown>

const NO_CELL: TableCell = { paras: [] }

/** nothing but the content of its cells differs: attributes nobody set are the same object */
const isLaidOutAs = (table: PmNode, was: PmNode): boolean =>
  table.attrs === was.attrs &&
  table.childCount === was.childCount &&
  table.children.every((row, r) => {
    const old = was.child(r)
    return (
      row === old ||
      (row.attrs === old.attrs &&
        row.childCount === old.childCount &&
        row.children.every((cell, c) => cell.attrs === old.child(c).attrs))
    )
  })

/** the tables of `doc` laid out otherwise than in `old`, with their positions */
function changedTables(old: PmNode, doc: PmNode): [PmNode, number][] {
  let from = 0
  let [oldTo, to] = [old.childCount, doc.childCount]
  while (from < to && from < oldTo && doc.child(from) === old.child(from)) from++
  while (to > from && oldTo > from && doc.child(to - 1) === old.child(oldTo - 1)) {
    to--
    oldTo--
  }
  const isTable = ({ type }: PmNode) => type.name === 'docTable'
  const blocks = doc.children.slice(from, to)
  if (!blocks.some(isTable)) return []
  const were = old.children.slice(from, oldTo).filter(isTable)
  let end = doc.children.slice(0, from).reduce((sum, { nodeSize }) => sum + nodeSize, 0)
  return blocks.flatMap((block): [PmNode, number][] => {
    const pos = end
    end += block.nodeSize
    const isSame = !isTable(block) || were.some((was) => block === was || isLaidOutAs(block, was))
    return isSame ? [] : [[block, pos]]
  })
}

/** what the style of `table` gives its cells, by their position in it, as the reader works it out */
export function cellLooks(table: PmNode, styles: Map<string, StyleInfo>): Map<number, Look> {
  const { tblStyleId, tblLook, tblRowBandSize } = table.attrs
  const style = styles.get(tblStyleId)?.tableDisplay ?? tableCardDisplay(tblStyleId)
  const ownSide = defaultParagraphStyle(styles)?.display?.align
  const { map, width, height } = TableMap.get(table)
  // 0 stands for a missing cell, until the table is mended
  const cells = map.map((pos) => (pos ? table.nodeAt(pos) : null))
  // a row's columns count from its first cell, not from the grid space before it
  const rows = Array.from({ length: height }, (_, row) => {
    const isCell = cells.slice(row * width, (row + 1) * width).map((cell) => !cell?.attrs.gridGap)
    return { first: isCell.indexOf(true), count: isCell.filter(Boolean).length }
  })
  const cols = Math.max(...rows.map(({ count }) => count))
  const looks = new Map<number, Look>()
  const starts: number[] = []
  map.forEach((pos, i) => {
    const cell = cells[i]
    if (looks.has(pos) || !cell || cell.attrs.gridGap) return
    const row = Math.floor(i / width)
    const { fill, borders, align, bold, color, cellMarTwips } = styledCell(
      style && bandsInRow(style, table.child(row).attrs.heightTwips),
      (tblLook as TableLook | null) ?? DEFAULT_TABLE_LOOK,
      {
        row,
        rowSpan: cell.attrs.rowspan,
        rows: height,
        col: (i % width) - rows[row]!.first,
        span: cell.attrs.colspan,
        cols,
        bandSize: tblRowBandSize ?? undefined,
      },
    )
    starts.push(i)
    const own = ownCellMar(cell.attrs)
    const given = Object.entries(cellMarTwips ?? {}).filter(([side]) => !(own && side in own))
    const styleCellMar = given.length ? Object.fromEntries(given) : null
    looks.set(pos, {
      cellMar: own || styleCellMar ? { ...cellMarTwips, ...own } : null,
      styleCellMar,
      styleFill: fill,
      styleBorders: borders,
      styleAlign: ownSide ? null : align,
      bold,
      color,
    })
  })
  // the text keeps clear of the lines of the cells beside it, too
  const linesAt = (i: number) =>
    ({ ...cells[i]?.attrs, ...looks.get(map[i]!) }) as unknown as TableCell
  for (const i of starts) {
    const next = i + cells[i]!.attrs.colspan
    const beside = [
      i % width ? linesAt(i - 1) : NO_CELL,
      linesAt(i),
      next % width ? linesAt(next) : NO_CELL,
    ]
    looks.get(map[i]!)!.collapsedBw = collapsedCellBw(beside, 1)
  }
  return looks
}

const isLike = (attrs: Look, look: Look): boolean =>
  Object.entries(look).every(
    ([name, value]) => JSON.stringify(attrs[name]) === JSON.stringify(value),
  )

const hasLook = (table: PmNode): boolean =>
  !!table.attrs.tblStyleId ||
  table.children.some((row) =>
    row.children.some(
      ({ attrs }) =>
        attrs.styleFill ||
        attrs.styleBorders ||
        attrs.styleAlign ||
        attrs.styleCellMar ||
        attrs.bold ||
        attrs.color ||
        attrs.collapsedBw,
    ),
  )

/** Attributes of a table's cells by the cells' positions, in one step: one per attribute took a
 *  quarter of a second in a table of 300 rows. */
class CellLooksStep extends Step {
  /** what it changes, for those who ask a step (carried-ranges.ts) */
  readonly from: number
  readonly to: number
  constructor(readonly looks: [number, Look][]) {
    super()
    this.from = looks[0]![0]
    this.to = looks.at(-1)![0] + 1
  }
  apply(doc: PmNode): StepResult {
    const looks = new Map(this.looks)
    const inside = (parent: PmNode, start: number): PmNode => {
      let pos = start
      const children = parent.children.map((node) => {
        const at = pos
        pos += node.nodeSize
        const look = looks.get(at)
        if (look && looks.delete(at))
          return node.type.create({ ...node.attrs, ...look }, node.content, node.marks)
        const isAround = at < this.to && pos > this.from && /^docTable(Row)?$/.test(node.type.name)
        return isAround ? inside(node, at + 1) : node
      })
      const isSame = children.every((node, i) => node === parent.child(i))
      return isSame ? parent : parent.copy(Fragment.from(children))
    }
    const next = inside(doc, 0)
    return looks.size ? StepResult.fail('No table cell there') : StepResult.ok(next)
  }
  invert(doc: PmNode): CellLooksStep {
    return new CellLooksStep(
      this.looks.map(([pos, look]) => {
        const { attrs } = doc.nodeAt(pos)!
        return [pos, Object.fromEntries(Object.keys(look).map((name) => [name, attrs[name]]))]
      }),
    )
  }
  map(mapping: Mappable): CellLooksStep | null {
    const looks = this.looks.flatMap(([pos, look]): [number, Look][] => {
      const { deletedAfter, pos: at } = mapping.mapResult(pos)
      return deletedAfter ? [] : [[at, look]]
    })
    return looks.length ? new CellLooksStep(looks) : null
  }
  toJSON() {
    return { stepType: 'gladofficeCellLooks', looks: this.looks }
  }
  static fromJSON(_schema: unknown, json: { looks: [number, Look][] }): CellLooksStep {
    return new CellLooksStep(json.looks)
  }
}
try {
  Step.jsonID('gladofficeCellLooks', CellLooksStep)
} catch {
  // the module was loaded again (hot reload, tests): the first class reads the same JSON
}

export const TableStyleLook = Extension.create({
  name: 'tableStyleLook',
  addGlobalAttributes() {
    return [
      {
        types: ['docTable'],
        // the table's own rows per band (w:tblStyleRowBandSize)
        attributes: { tblRowBandSize: { default: null as number | null } },
      },
    ]
  },
  addProseMirrorPlugins() {
    const { storage } = this.editor
    return [
      new Plugin({
        appendTransaction(transactions, { doc: old }, { doc, tr }) {
          const styles = storage.listNumbering?.styles
          // Undo brings the looks back itself, and an opened file has them from the reader
          const isSettled = transactions.every(
            (edit) =>
              !edit.docChanged ||
              edit.getMeta('history$') ||
              edit.getMeta('addToHistory') === false,
          )
          if (!styles || isSettled) return null
          for (const [table, pos] of changedTables(old, doc)) {
            if (!hasLook(table)) continue
            const looks = [...cellLooks(table, styles)]
              .filter(([at, look]) => !isLike(table.nodeAt(at)!.attrs, look))
              .map(([at, look]): [number, Look] => [pos + 1 + at, look])
            if (looks.length) tr.step(new CellLooksStep(looks))
          }
          return tr.docChanged ? tr.setMeta(TRACK_IGNORE, true) : null
        },
      }),
    ]
  },
})
