// SPDX-License-Identifier: Apache-2.0
/** A new document: text, Breaks > Next Page, Landscape, a header, Save, and the file opened again. */
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { fixture } from './helpers/agent-controller-fixture'
import { headers, pages, sectPrs, step, turnPage, type Opened } from './helpers/sections'

/** the blank document's one paragraph, two lines typed in it, and a break before the second */
async function typed() {
  const opened = await fixture([{ type: 'docParagraph', attrs: { docxIndex: 0 } }])
  const { editor, ribbonActions } = opened.controller
  editor.commands.focus('end')
  editor.commands.insertContent('First part')
  editor.commands.splitBlock()
  flushSync()
  ribbonActions.onInsertSectionBreak('nextPage')
  flushSync()
  editor.commands.insertContent('Second part')
  flushSync()
  expect(opened.controller.sections).toHaveLength(2)
  expect(opened.controller.activeSection).toBe(1)
  return opened
}
const type = ({ controller: c }: Opened, text: string) => {
  expect(c.commitHfAt(c.activeSection, 'header', 'default', { text })).toBe(true)
  flushSync()
}
const words = ({ controller: { editor } }: Opened) =>
  editor.state.doc.children.map((node) => node.textContent).filter(Boolean)
/** the file opened again is the document, and is saved again as it is */
async function reopened(opened: Opened) {
  const before = [await pages(opened), await headers(opened), await headers(opened, 'footer')]
  const again = await fixture((await opened.serialize()).bytes)
  expect(again.controller.savedSections).toHaveLength(before[0]!.length)
  expect([await pages(again), await headers(again), await headers(again, 'footer')]).toEqual(before)
  expect(words(again)).toEqual(['First part', 'Second part'])
  return again
}

it('the second part is landscape, and both have the header, after Save and reopen', async () => {
  const opened = await typed()
  turnPage(opened, 'landscape')
  type(opened, 'My header')
  opened.controller.ribbonActions.onHfAction({
    type: 'pageNumber',
    kind: 'footer',
    align: 'center',
  })
  flushSync()
  expect(opened.controller.hfResolveAt(0, 'footer', 'default').value).not.toBeNull()
  expect(await pages(opened)).toEqual(['P', 'L'])
  expect(await headers(opened)).toEqual(['My header', '^My header'])
  const [first, second] = await sectPrs(opened)
  expect(first).not.toContain('landscape')
  expect(second).toContain('w:orient="landscape"')
  const again = await reopened(opened)

  // each part of the opened file is still changed by itself
  turnPage(again, 'landscape')
  expect((await pages(again)).filter((page) => page === 'L').length).toBeGreaterThan(0)
})

it('Undo in the middle takes back one step at a time, and what follows is saved', async () => {
  const opened = await typed()
  turnPage(opened, 'landscape')
  step(opened, 'undo')
  expect(await pages(opened)).toEqual(['P', 'P'])
  type(opened, 'Gone')
  step(opened, 'undo')
  expect(await headers(opened)).toEqual(['', '^'])
  turnPage(opened, 'landscape')
  type(opened, 'My header')
  step(opened, 'undo')
  step(opened, 'redo')
  expect(await pages(opened)).toEqual(['P', 'L'])
  expect(await headers(opened)).toEqual(['My header', '^My header'])
  await reopened(opened)
})

it('the break undone after the header and the page: one part, and Redo brings all back', async () => {
  const opened = await typed()
  turnPage(opened, 'landscape')
  type(opened, 'My header')
  let steps = 0
  while (opened.controller.sections.length > 1) {
    step(opened, 'undo')
    steps++
  }
  expect(await pages(opened)).toEqual(['P'])
  while (steps--) step(opened, 'redo')
  expect(await pages(opened)).toEqual(['P', 'L'])
  expect(await headers(opened)).toEqual(['My header', '^My header'])
  await reopened(opened)
})

it('Portrait back leaves both parts as they were', async () => {
  const opened = await typed()
  const before = await sectPrs(opened)
  turnPage(opened, 'landscape')
  turnPage(opened, 'portrait')
  type(opened, 'My header')
  expect(await pages(opened)).toEqual(['P', 'P'])
  const size = (xml: string) => xml.match(/<w:pgSz\b[^>]*>/)![0].replace(' w:orient="portrait"', '')
  expect((await sectPrs(opened)).map(size)).toEqual(before.map(size))
  await reopened(opened)
})

it('saved in the middle, the same document goes on: the next Save has the later changes too', async () => {
  const opened = await typed()
  const { controller: c } = opened
  turnPage(opened, 'landscape')
  const saved = await opened.serialize()
  const file = { ...saved, id: 'x.docx', name: 'x.docx' }
  expect(c.adoptSavedFile(file, { receipt: saved.receipt })).toBe(true)
  flushSync()
  type(opened, 'My header')
  c.editor.commands.setTextSelection(1)
  flushSync()
  expect(c.activeSection).toBe(0)
  turnPage(opened, 'landscape')
  expect(await pages(opened)).toEqual(['L', 'L'])
  turnPage(opened, 'portrait')
  expect(await pages(opened)).toEqual(['P', 'L'])
  expect(await headers(opened)).toEqual(['My header', '^My header'])
  await reopened(opened)
})
