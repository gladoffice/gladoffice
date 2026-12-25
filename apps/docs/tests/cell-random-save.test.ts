// SPDX-License-Identifier: Apache-2.0
// Random tables under random table commands (docs-source-roundtrip.md, Writer hygiene): the file has
// what the page shows and nothing deleted, each chart as long as its cell stands, and whole bookmarks.
import { addColumnBefore, addRowBefore, deleteColumn, deleteRow } from '@tiptap/pm/tables'
import type { Command } from '@tiptap/pm/state'
import {
  deleteCells,
  insertRowsOrColumns,
  splitCellsInto,
  splitTableAtSelection,
} from '@gladoffice/docs-core/editor/table-ops'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { box, CHART, edit, inLine, p, PICTURE, run } from './helpers/cell-file'

const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const INLINE = inLine(
  'http://schemas.openxmlformats.org/drawingml/2006/picture',
  /<pic:pic>.*<\/pic:pic>/.exec(PICTURE)![0],
)

function randomTable(random: () => number) {
  let n = 0
  const charts = new Map<string, string>()
  let open = ''
  /** now and then one end of a bookmark, which may span cells and rows */
  const mark = () => {
    if (random() > 0.25) return ''
    const end = open
    open = open ? '' : `<w:bookmarkEnd w:id="${++n + 500}"/>`
    return end || `<w:bookmarkStart w:id="${n + 500}" w:name="b${n}"/>`
  }
  const piece = (place: string) => {
    const [id, kind] = [++n, random()]
    if (kind < 0.4) return run(`T${id}z `)
    if (kind < 0.6) return box(`X${id}z`).replace('id="9"', `id="${id}"`)
    if (kind < 0.8) return INLINE.replace('id="8" name="C"', `id="${id}" name="I${id}z"`)
    charts.set(`C${id}z`, place)
    return CHART(inLine).replace('id="8" name="C"', `id="${id}" name="C${id}z"`)
  }
  const some = (most: number) =>
    Array.from({ length: 1 + Math.floor(random() * most) }, (_, i) => i)
  const columns = some(3)
  const cell = (place: string) => {
    const content = some(2).map(() =>
      p(
        mark() +
          run(`T${++n}z `) +
          some(3)
            .map(() => piece(place))
            .join('') +
          mark(),
      ),
    )
    return `<w:tc>${content.join('')}</w:tc>${mark()}`
  }
  const rows = some(3).map(
    (r) => `<w:tr>${columns.map((c) => cell(`0.${r}.${c}`)).join('')}</w:tr>${mark()}`,
  )
  const grid = columns.map(() => '<w:gridCol w:w="2000"/>').join('')
  const bodyXml = `<w:tbl><w:tblPr/><w:tblGrid>${grid}</w:tblGrid>${rows.join('')}</w:tbl>${p(run('End') + open)}`
  return { bodyXml, charts }
}

const COMMANDS: Command[] = [
  addRowBefore,
  addColumnBefore,
  deleteRow,
  deleteColumn,
  insertRowsOrColumns(1, 'right', 900),
  deleteCells('shiftLeft'),
  deleteCells('shiftUp'),
  splitCellsInto(1, 2, false),
  splitCellsInto(2, 1, false),
  splitTableAtSelection(),
]
const tokens = (text: string, kinds: string) =>
  (text.match(new RegExp(`[${kinds}]\\d+z`, 'g')) ?? []).sort()

it.each(Array.from({ length: 60 }, (_, seed) => seed))('random table %i', async (seed) => {
  const random = randomOf(seed)
  const { bodyXml, charts } = randomTable(random)
  const file = await edit(await buildDocx({ bodyXml, withImage: true }))
  const { editor, at, drop, save } = file
  const pick = (places: number[]) => places[Math.floor(random() * places.length)]
  for (let i = 0; i < 3; i++) {
    const paragraph = pick(at('docParagraph').slice(0, -1))
    const picture = pick(at('docInlineImage'))
    const kind = random()
    if (kind < 0.2 && picture !== undefined) drop(picture)
    else if (paragraph !== undefined) {
      editor.commands.setTextSelection(paragraph + 1)
      if (kind < 0.35) editor.view.dispatch(editor.state.tr.insertText(`T${900 + i}z `))
      else COMMANDS[Math.floor(random() * COMMANDS.length)]!(editor.state, editor.view.dispatch)
    }
  }
  let page = ''
  const places = new Set<unknown>()
  editor.state.doc.descendants(({ type, text, attrs }) => {
    page += `${text ?? ''} `
    if (type.name === 'docCellBoxes') page += JSON.stringify(attrs.boxes)
    if (type.name === 'docInlineImage') page += attrs.xml
    if (attrs.cellPlace) places.add(attrs.cellPlace)
  })
  const { xml } = await save()
  expect(tokens(xml, 'TXI')).toEqual(tokens(page, 'TXI'))
  const alive = [...charts].flatMap(([chart, place]) => (places.has(place) ? [chart] : []))
  expect(tokens(xml, 'C')).toEqual(alive.sort())
  const order = new Map<string, string>()
  for (const [, side, id] of xml.matchAll(/<w:bookmark(Start|End)\b[^>]*?w:id="(\d+)"/g))
    order.set(id!, (order.get(id!) ?? '') + side![0])
  expect([...order].filter(([, sides]) => sides !== 'SE')).toEqual([])
})
