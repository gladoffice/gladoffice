// SPDX-License-Identifier: Apache-2.0
// Random tables under random table commands (docs-source-roundtrip.md, Writer hygiene): the file has
// what the page shows and nothing deleted, each chart as long as its cell stands, and whole bookmarks.
import {
  addColumnBefore,
  addRowBefore,
  CellSelection,
  deleteColumn,
  deleteRow,
} from '@tiptap/pm/tables'
import type { Command } from '@tiptap/pm/state'
import { mergeCells, placesOf } from '@gladoffice/docs-core/editor/merged-cells'
import {
  deleteCells,
  insertRowsOrColumns,
  splitCellsInto,
  splitTableAtSelection,
} from '@gladoffice/docs-core/editor/table-ops'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { box, CHART, control, edit, inLine, p, PICTURE, run, table } from './helpers/cell-file'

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

it('cell wrappers keep their own cells through merges, splits and shifts', async () => {
  const random = randomOf(17)
  const pick = (n: number) => Math.floor(random() * n)
  for (let i = 0; i < 60; i++) {
    const letters = [...'ABCDEFGH']
    const boundary = 1 + pick(7)
    const left = letters.slice(0, boundary)
    const right = letters.slice(boundary)
    const inner = right.slice(pick(right.length))
    const cells = (part: string[]) => part.map((c) => `<w:tc>${p(run(c))}</w:tc>`).join('')
    const wrap = (id: number, xml: string) =>
      (i + id) % 2
        ? control(xml).replace('"5"', `"${id}"`)
        : `<w:customXml w:element="${id}">${xml}</w:customXml>`
    const row =
      wrap(1, cells(left)) + wrap(2, cells(right.slice(0, -inner.length)) + wrap(3, cells(inner)))
    const bodyXml = table(...letters).replace(/<w:tr>.*<\/w:tr>/, `<w:tr>${row}</w:tr>`)
    const { editor, at, save } = await edit(await buildDocx({ bodyXml }))
    const { view } = editor
    const select = (a: number, b = a) => {
      const pos = at('docTableCell')
      const { doc, tr } = view.state
      view.dispatch(tr.setSelection(CellSelection.create(doc, pos[a]!, pos[b]!)))
    }
    const check = async (merged: string[]) => {
      const xml = new DOMParser().parseFromString((await save()).xml, 'application/xml')
      expect(xml.querySelector('parsererror')).toBeNull()
      const tags = [...xml.getElementsByTagName('*')]
      const outside = (c: string) => !merged.includes(c)
      const held = [left, right, inner].map((part, j) => {
        const id = String(j + 1)
        const tag =
          tags.find((t) => t.getAttribute('w:element') === id) ??
          tags.find((t) => t.localName === 'id' && t.getAttribute('w:val') === id)?.parentElement!
            .parentElement
        const text = tag?.textContent ?? ''
        expect([...text].filter(outside), `case ${i}`).toEqual(part.filter(outside))
        return merged.some((c) => text.includes(c))
      })
      const remain = [left.some(outside), right.some(outside)]
      if (remain[0] !== remain[1]) expect(held.slice(0, 2)).toEqual(remain)
    }
    if (left.length > 1 && pick(2)) {
      const gone = pick(left.length)
      select(gone)
      deleteCells('shiftLeft')(view.state, view.dispatch)
      left.splice(gone, 1)
      await check([])
    }
    const a = pick(left.length)
    const b = left.length + pick(right.length)
    const merged = left.concat(right).slice(a, b + 1)
    select(a, b)
    expect(mergeCells(view.state, view.dispatch)).toBe(true)
    await check(merged)
    select(a)
    expect(splitCellsInto(1, 2 + pick(2), false)(view.state, view.dispatch)).toBe(true)
    await check(merged)
    editor.destroy()
  }
})

it.each(Array.from({ length: 120 }, (_, seed) => seed))('random table %i', async (seed) => {
  const random = randomOf(seed)
  const { bodyXml, charts } = randomTable(random)
  const file = await edit(await buildDocx({ bodyXml, withImage: true }))
  const { editor, at, drop, save } = file
  const pick = (places: number[]) => places[Math.floor(random() * places.length)]
  /** nothing is typed in the space where a row ends early */
  const isEditable = (pos: number) => !editor.state.doc.resolve(pos).parent.attrs.gridGap
  const merge = () => {
    const [from, to] = [pick(at('docTableCell')), pick(at('docTableCell'))]
    const { state, view } = editor
    if (state.doc.resolve(from!).node(1) !== state.doc.resolve(to!).node(1)) return
    view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, from!, to!)))
    mergeCells(view.state, view.dispatch)
  }
  /** as a drop does: the paragraph comes with its attributes */
  const move = (paragraph: number) => {
    const { doc, tr } = editor.state
    const node = doc.nodeAt(paragraph)!
    if (doc.resolve(paragraph).parent.childCount < 2) return
    const cells = at('docTableCell').filter((cell) => isEditable(cell + 1))
    tr.delete(paragraph, paragraph + node.nodeSize)
    editor.view.dispatch(tr.insert(tr.mapping.map(pick(cells)! + 1), node))
  }
  for (let i = 0; i < 3; i++) {
    const paragraph = pick(at('docParagraph').slice(0, -1).filter(isEditable))
    const picture = pick(at('docInlineImage'))
    const kind = random()
    if (kind < 0.2 && picture !== undefined) drop(picture)
    else if (paragraph !== undefined) {
      editor.commands.setTextSelection(paragraph + 1)
      if (kind < 0.3) editor.view.dispatch(editor.state.tr.insertText(`T${900 + i}z `))
      else if (kind < 0.5) merge()
      else if (kind < 0.6) move(paragraph)
      else COMMANDS[Math.floor(random() * COMMANDS.length)]!(editor.state, editor.view.dispatch)
    }
  }
  let page = ''
  const places = new Set<unknown>()
  editor.state.doc.descendants(({ type, text, attrs }) => {
    page += `${text ?? ''} `
    // without a box's own markup (cellDrawings), which holds its text a second time
    if (type.name === 'docCellBoxes')
      page += JSON.stringify(attrs.boxes, (key, value) =>
        key === 'cellDrawings' ? undefined : value,
      )
    if (type.name === 'docInlineImage') page += attrs.xml
    if ('cellPlace' in attrs) placesOf(attrs).forEach((place) => places.add(place))
  })
  const { xml } = await save()
  expect(tokens(xml, 'XI')).toEqual(tokens(page, 'XI'))
  // a letter alike by chance keeps its run, with marks and drawings between it and the next
  const text = xml.replace(/<w:drawing>.*?<\/w:drawing>|<[^>]+>/gs, '')
  expect(tokens(text, 'T')).toEqual(tokens(page, 'T'))
  const alive = [...charts].flatMap(([chart, place]) => (places.has(place) ? [chart] : []))
  expect(tokens(xml, 'C')).toEqual(alive.sort())
  const order = new Map<string, string>()
  for (const [, side, id] of xml.matchAll(/<w:bookmark(Start|End)\b[^>]*?w:id="(\d+)"/g))
    order.set(id!, (order.get(id!) ?? '') + side![0])
  expect([...order].filter(([, sides]) => sides !== 'SE')).toEqual([])
})
