// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import {
  addElement,
  addTable,
  createBlankPptx,
  editTableCellText,
  notesPathForSlide,
  openPptx,
  PackageArchive,
  savePptx,
  setSlideNotes,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import { runTxn, type Op } from '../../src/ops'

const offset = { x: 100000, y: 200000, cx: 3000000, cy: 1000000 }
const runs = [
  { text: 'Status ', bold: true },
  { text: 'pending', fontSize: 24 },
  { text: ' today', italic: true },
]
async function fixture(table = false) {
  const deck = await openPptx(await createBlankPptx())
  if (table) {
    const { slide, elementId } = addTable(deck, 0, { rows: 1, cols: 1, offset })!
    expect(editTableCellText(slide, elementId, 0, 0, [{ runs }])).toBe(true)
  } else {
    const box = addElement(deck.deck.slides[0]!, {
      kind: 'textbox',
      offset,
      paragraphs: [{ runs }],
    })
    box.transform.rot = 900000
    box.dirtyTransform = true
  }
  return openPptx(await savePptx(deck))
}

async function unchanged(opened: OpenedPptx, op: Op) {
  const before = structuredClone(opened.deck)
  const parts = await PackageArchive.open(await savePptx(opened))
  expect(runTxn(opened, { ops: [op] }).failures).toBeUndefined()
  expect(opened.deck).toStrictEqual(before)
  const after = await PackageArchive.open(await savePptx(opened))
  expect([...after.entries.keys()]).toEqual([...parts.entries.keys()])
  for (const [path, data] of parts.entries)
    expect(Buffer.compare(data, after.entries.get(path)!), path).toBe(0)
}

it('the same notes keep their formatting', async () => {
  const opened = await fixture()
  setSlideNotes(opened, 0, 'Discuss')
  const path = notesPathForSlide(opened.archive, opened.deck.slides[0]!.path)!
  const xml = opened.archive.readText(path)!.replace('<a:bodyPr/>', '<a:bodyPr anchor="b"/>')
  expect(xml).toContain('anchor="b"')
  opened.archive.entries.set(path, Buffer.from(xml))
  await unchanged(opened, { op: 'setNotes', target: { slide: 0 }, text: 'Discuss' })
})

it('the same box keeps its rotation and original XML', async () => {
  const opened = await fixture()
  const box = opened.deck.slides[0]!.elements[0]!
  expect(box.transform.rot).toBe(900000)
  await unchanged(opened, {
    op: 'setTransform',
    target: { slide: 0, el: box.id },
    box: box.transform.offset,
  })
})

const edits = ['setText', 'setTableCell']
function edit(opened: OpenedPptx, op: string, text: string) {
  return {
    op,
    target: { slide: 0, el: opened.deck.slides[0]!.elements[0]!.id },
    ...(op === 'setTableCell' ? { row: 0, col: 0 } : {}),
    paragraphs: [{ runs: [{ text }] }],
  }
}
it.each(edits)('%s leaves identical text untouched', async (op) => {
  const opened = await fixture(op === 'setTableCell')
  await unchanged(opened, edit(opened, op, 'Status pending today'))
})
it.each(edits)('%s keeps the runs around a changed word', async (op) => {
  const opened = await fixture(op === 'setTableCell')
  expect(runTxn(opened, { ops: [edit(opened, op, 'Status ready today')] }).applied).toBe(true)
  const saved = await openPptx(await savePptx(opened))
  const el = saved.deck.slides[0]!.elements[0]!
  const body = el.type === 'table' ? el.rows[0]![0]! : el
  expect(body).toMatchObject({
    text: { paragraphs: [{ runs: [runs[0], { text: 'ready', fontSize: 24 }, runs[2]] }] },
  })
})
