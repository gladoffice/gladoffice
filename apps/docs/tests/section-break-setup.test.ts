// SPDX-License-Identifier: Apache-2.0
/** Page setup right after Layout > Breaks, before a save, changes the part the caret is in. */
import { closeHistory } from '@tiptap/pm/history'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { readSections } from '@gladoffice/docx-engine'
import { sectionAt, sectionsInText } from '@gladoffice/docs-core/editor/sections-in-text'
import { measureBlocks } from '@gladoffice/docs-core/pagination'
import { fixture } from './helpers/agent-controller-fixture'
import {
  SIX,
  caret,
  copy,
  deleteBreak,
  find,
  insertBreak,
  move,
  newBreaks,
  pages,
  sectPrs,
  step,
  turn,
  turnPage,
} from './helpers/sections'

it('turns the part before the break, and the part after it', async () => {
  const first = await fixture()
  insertBreak(first, 'Beta')
  turn(first, 'Alpha')
  expect(await pages(first)).toEqual(['L', 'P'])

  const second = await fixture()
  insertBreak(second, 'Beta', 4)
  turn(second, ' source')
  expect(await pages(second)).toEqual(['P', 'L'])
})

it('turns the part between two breaks', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta')
  insertBreak(opened, 'Manual')
  turn(opened, 'Beta')
  expect(await pages(opened)).toEqual(['P', 'L', 'P'])
  turn(opened, 'Alpha')
  turn(opened, 'Beta', 'portrait')
  expect(await pages(opened)).toEqual(['L', 'P', 'P'])
})

it('paper size, header distance and page numbers reach the part before the break', async () => {
  const opened = await fixture()
  const { controller: c } = opened
  insertBreak(opened, 'Beta')
  c.ribbonActions.onPaperSizeAll(8391, 11906, 'portrait')
  caret(opened, 'Alpha')
  c.ribbonActions.onHfAction({ type: 'distance', kind: 'header', twips: 333 })
  c.ribbonActions.onPageNumFormat()
  c.setPgNumModal({ fmt: 'upperRoman', start: '4' })
  flushSync()
  c.applyPgNumFormat()
  flushSync()
  const [first, second] = await sectPrs(opened)
  expect(first).toContain('w:w="8391"')
  expect(second).toContain('w:w="8391"')
  expect(first).toContain('w:header="333"')
  expect(second).not.toContain('w:header="333"')
  expect(first).toMatch(/<w:pgNumType [^>]*upperRoman/)
  expect(second).not.toContain('upperRoman')
})

it('a break deleted again leaves one section, and Undo brings its part back', async () => {
  const opened = await fixture()
  const { controller: c } = opened
  insertBreak(opened, 'Beta')
  expect(c.sections).toHaveLength(2)
  deleteBreak(opened)
  expect(c.sections).toHaveLength(1)
  turn(opened, 'Alpha')
  expect(await pages(opened)).toEqual(['L'])
  step(opened, 'undo')
  step(opened, 'undo')
  expect(c.sections).toHaveLength(2)
  turn(opened, 'Alpha')
  expect(await pages(opened)).toEqual(['L', 'P'])
})

it('Backspace at the start of the text after a break deletes the break alone, and Undo brings it back', async () => {
  const opened = await fixture()
  const { editor } = opened.controller
  insertBreak(opened, 'Beta')
  turn(opened, 'Beta')
  const before = editor.state.doc
  const [at] = newBreaks(opened)
  caret(opened, 'Beta')
  editor.view.dispatch(closeHistory(editor.state.tr))
  const event = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })
  editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
  flushSync()
  expect(
    editor.state.doc.content.eq(before.content.cut(0, at).append(before.content.cut(at! + 1))),
  ).toBe(true)
  expect(await pages(opened)).toHaveLength(1)
  step(opened, 'undo')
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(await pages(opened)).toEqual(['P', 'L'])
})

it('of two breaks the one that is deleted takes its part with it', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta')
  insertBreak(opened, 'Manual')
  turn(opened, 'Beta')
  deleteBreak(opened, 0)
  expect(await pages(opened)).toEqual(['L', 'P'])
  turn(opened, 'Alpha', 'portrait')
  expect(await pages(opened)).toEqual(['P', 'P'])
  opened.controller.editor.commands.selectAll()
  opened.controller.editor.commands.deleteSelection()
  flushSync()
  expect(opened.controller.sections).toHaveLength(1)
})

it('Undo and Redo take the turned page and the break one by one', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta')
  turn(opened, 'Alpha')
  step(opened, 'undo')
  expect(await pages(opened)).toEqual(['P', 'P'])
  step(opened, 'undo')
  expect(opened.controller.sections).toHaveLength(1)
  expect(await pages(opened)).toEqual(['P'])
  step(opened, 'redo')
  step(opened, 'redo')
  expect(await pages(opened)).toEqual(['L', 'P'])
})

it('keeps the other sections of a document whose sections differ', async () => {
  const opened = await fixture(SIX)
  const before = await pages(opened)
  expect(before.slice(0, 2)).toEqual(['P', 'L'])
  insertBreak(opened, 'This title page', 10)
  turn(opened, 'This title')
  expect(await pages(opened)).toEqual(['L', ...before])
  caret(opened, ' page is centred')
  opened.controller.ribbonActions.onHfAction({ type: 'distance', kind: 'header', twips: 555 })
  flushSync()
  const tops = (await sectPrs(opened)).map((xml) => xml.includes('w:header="555"'))
  expect(tops.slice(0, 3)).toEqual([false, true, false])

  insertBreak(opened, 'A landscape section', 12, 'continuous')
  turn(opened, 'Wide table', 'portrait')
  const after = await pages(opened)
  expect(after).toHaveLength(before.length + 2)
  expect(after.slice(0, 4)).toEqual(['L', 'P', 'P', 'L continuous'])
  expect(after.slice(4)).toEqual(before.slice(2))
})

it('a continuous and an odd-page break start the part after them', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta', 0, 'continuous')
  insertBreak(opened, 'Manual', 0, 'oddPage')
  turn(opened, 'Alpha')
  expect(await pages(opened)).toEqual(['L', 'P continuous', 'P oddPage'])
})

it('a deleted break gives the section after it its own start back without Undo', async () => {
  const opened = await fixture()
  insertBreak(opened, 'Beta', 0, 'oddPage')
  expect(await pages(opened)).toEqual(['P', 'P oddPage'])
  deleteBreak(opened)
  expect(await pages(opened)).toEqual(['P'])

  const six = await fixture(SIX)
  const before = await sectPrs(six)
  insertBreak(six, 'A landscape section', 12, 'evenPage')
  insertBreak(six, 'A landscape ', 2, 'continuous')
  deleteBreak(six, 1)
  expect(await pages(six)).toHaveLength(before.length + 1)
  deleteBreak(six)
  expect(await sectPrs(six)).toEqual(before)
})

it('typing does not make a new list of sections', async () => {
  const opened = await fixture(SIX)
  const { controller: c } = opened
  insertBreak(opened, 'A landscape section', 12, 'continuous')
  const { sections, paginationContext } = c
  c.editor.commands.insertContent('more words')
  flushSync()
  expect(c.sections).toBe(sections)
  // the pages are laid out from scratch when it changes
  expect(c.paginationContext).toBe(paginationContext)
})

it('the pages have the sections of the text, whatever moved', async () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 10))
  const opened = await fixture(SIX)
  const { controller: c } = opened
  const saved = readSections(c.doc!.parsed)
  const agree = () => {
    const list = sectionsInText(c.editor.state.doc, saved)
    const { blocks } = measureBlocks(c.editor.view.dom, 0, 1, c.sectionEnds())
    const drawn = blocks.map(({ el, section }) => {
      const place = c.editor.state.doc.resolve(c.editor.view.posAtDOM(el!, 0)).index(0)
      expect(section, String(place)).toBe(sectionAt(list, place))
      return section!
    })
    return new Set(drawn).size
  }
  expect(agree()).toBe(6)
  // in a paragraph: both halves have the number of the block in the file
  insertBreak(opened, 'A landscape section', 12, 'continuous')
  expect(agree()).toBe(7)
  // at the start of a section: the new one holds the break alone, which has no height
  insertBreak(opened, 'Monthly')
  expect(c.sections).toHaveLength(8)
  expect(agree()).toBe(7)
  move(opened, newBreaks(opened)[1]!, find(opened, 'A landscape'))
  agree()
  deleteBreak(opened)
  expect(c.sections).toHaveLength(7)
  agree()
  step(opened, 'undo')
  expect(c.sections).toHaveLength(8)
  agree()
})

it("cut and pasted, dragged and joined breaks: the list is the saved file's list", async () => {
  // the break alone, cut and pasted further down
  const alone = await fixture()
  insertBreak(alone, 'Beta')
  turn(alone, 'Alpha')
  await copy(alone, newBreaks(alone)[0]!, newBreaks(alone)[0]! + 1, true)(find(alone, 'Manual') + 1)
  expect(await pages(alone)).toEqual(['L', 'P'])
  turn(alone, 'Beta', 'portrait')
  expect(await pages(alone)).toEqual(['P', 'P'])

  // with the text round it, cut and copied
  for (const cut of [true, false]) {
    const text = await fixture()
    const { editor } = text.controller
    insertBreak(text, 'Beta')
    turn(text, 'Alpha')
    const paste = copy(text, find(text, 'Alpha') + 1, find(text, 'Beta') + 5, cut)
    if (cut) expect(await pages(text)).toEqual(['P'])
    await paste(editor.state.doc.content.size - 1)
    expect(await pages(text)).toEqual(cut ? ['L', 'P'] : ['L', 'L', 'P'])
    if (cut) {
      step(text, 'undo')
      step(text, 'undo')
      expect(await pages(text)).toEqual(['L', 'P'])
    }
  }

  // dragged down, up, and a paragraph dragged over it
  const dragged = await fixture()
  insertBreak(dragged, 'Beta')
  move(dragged, newBreaks(dragged)[0]!, find(dragged, 'Manual'))
  turn(dragged, 'Beta')
  expect(await pages(dragged)).toEqual(['L', 'P'])
  move(dragged, newBreaks(dragged)[0]!, 0)
  move(dragged, find(dragged, 'Manual'), 0)
  turn(dragged, 'Alpha')
  turn(dragged, 'Manual', 'portrait')
  expect(await pages(dragged)).toEqual(['P', 'L'])

  // a break of the file, copied: it takes a page setup of its own
  const made = await fixture(SIX)
  insertBreak(made, 'A landscape section')
  const six = await fixture((await made.serialize()).bytes)
  const { doc } = six.controller.editor.state
  const own = doc.children.find(
    ({ type, attrs }) =>
      type.name === 'docProtected' &&
      six.controller.sections.some((s) => s.lastBlockIndex === attrs.docxIndex),
  )!
  let at = -1
  doc.forEach((node, pos) => {
    if (node === own) at = pos
  })
  const before = await pages(six)
  await copy(six, at, at + 1, false)(find(six, 'Monthly') + 1)
  expect(await pages(six)).toHaveLength(before.length + 1)
  const flipped = six.controller.sections[0]!.settings.orientation === 'portrait' ? 'L' : 'P'
  six.controller.editor.commands.setTextSelection(1)
  flushSync()
  turnPage(six, flipped === 'L' ? 'landscape' : 'portrait')
  expect((await pages(six))[0]![0]).toBe(flipped)
  expect(await pages(six)).toHaveLength(before.length + 1)
})

it.each([3, 11, 4, 12])(
  'a random walk of breaks, deletions, page turns, Undo and Redo keeps the list equal to the file (%i)',
  async (seed) => {
    let r = seed * 7919
    const random = (n: number) => {
      r = (r * 1103515245 + 12345) & 0x7fffffff
      return (r >> 8) % n
    }
    const opened = await fixture(seed % 2 ? undefined : SIX)
    const { controller: c } = opened
    for (let i = 0; i < 14; i++) {
      const texts: number[] = []
      c.editor.state.doc.forEach((node, pos) => {
        if (node.isTextblock && node.content.size > 1) texts.push(pos)
      })
      if (!texts.length) break
      const act = random(9)
      const at = texts[random(texts.length)]!
      const node = c.editor.state.doc.nodeAt(at)!
      const breaks = newBreaks(opened)
      if (act < 2) {
        c.editor.commands.setTextSelection(at + 1 + random(node.content.size))
        flushSync()
        c.ribbonActions.onInsertSectionBreak((['nextPage', 'continuous'] as const)[random(2)]!)
      } else if (act === 2 && breaks.length) deleteBreak(opened, random(breaks.length))
      else if (act === 3) {
        c.editor.commands.setTextSelection(at + 1)
        flushSync()
        const wide = c.sections[c.activeSection]!.settings.orientation === 'landscape'
        turnPage(opened, wide ? 'portrait' : 'landscape')
      } else if (act === 4) c.editor.commands.insertContentAt(at + 1, 'x')
      else if (act === 5) c.editor.commands.undo()
      else if (act === 6) c.editor.commands.redo()
      else if (act === 7 && breaks.length) move(opened, breaks[random(breaks.length)]!, at)
      else if (!node.attrs.sectionBreak && texts.length > 2)
        c.editor.commands.deleteRange({ from: at, to: at + node.nodeSize })
      flushSync()
      await pages(opened)
    }
  },
)
