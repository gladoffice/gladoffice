// SPDX-License-Identifier: Apache-2.0
// Ruler commands in a mounted Docs root: the click, drag and margin gestures write the
// paragraph and the section, and the saved file carries them (docs/testing/coverage.md).
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { closeHistory } from '@tiptap/pm/history'
import { unzipSync } from 'fflate'
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'
import { setMeasurementUnit } from '../src/renderer/units'

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>

/** The ruler spans `pageWidth` twips over 816 px starting at x = 100. */
const LEFT = 100
const PX = 816
async function openRuler() {
  setMeasurementUnit('in')
  const view = await nativeRetirementDocs()
  view.controller.editor.commands.insertContent('Ruler target')
  flushSync()
  view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="view"]')!.click()
  flushSync()
  view.target.querySelector<HTMLButtonElement>('[data-command="view.ribbonRuler"]')!.click()
  flushSync()
  const ruler = view.target.querySelector<HTMLElement>('[data-command="view.ruler-add-tab"]')!
  expect(ruler).not.toBeNull()
  vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: LEFT, y: 10, width: PX, height: 24 }),
  )
  return { view, ruler }
}
const section = (view: View) => view.controller.section!
const pageWidth = (view: View) => section(view).pageWidth
const xAt = (view: View, twips: number) => LEFT + (twips * PX) / pageWidth(view)
function mouse(target: EventTarget, type: string, clientX: number, clientY = 20) {
  flushSync(() =>
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 }),
    ),
  )
}
const stops = (view: View) =>
  JSON.parse(view.controller.editor.state.doc.firstChild!.attrs.tabStops ?? 'null') as
    { pos: number; val: string }[] | null
async function saved(view: View) {
  const { bytes } = await view.controller.serializeDocument()
  return {
    parsed: await parseDocx(bytes),
    xml: new TextDecoder().decode(unzipSync(bytes)['word/document.xml']),
  }
}

it('Docs ruler click adds a left tab stop to the paragraph and the saved file', async () => {
  const { view, ruler } = await openRuler()
  expect(stops(view)).toBeNull()
  mouse(ruler, 'click', xAt(view, 2880))
  expect(stops(view)).toEqual([{ pos: 2880, val: 'left' }])
  const { parsed } = await saved(view)
  expect(parsed.blocks[0].format?.tabStops).toEqual([{ pos: 2880, val: 'left' }])
  expect(view.controller.editor.commands.undo()).toBe(true)
  expect(stops(view)).toBeNull()
})

it('Docs ruler adds a stop of the type picked with the tab-type button', async () => {
  const { view, ruler } = await openRuler()
  const type = ruler.querySelector<HTMLButtonElement>('[data-command="view.ruler-tab-type"]')!
  flushSync(() => type.click())
  flushSync(() => type.click())
  expect(type.textContent).toBe('⌐')
  // the type button's own click never adds a stop
  expect(stops(view)).toBeNull()
  mouse(ruler, 'click', xAt(view, 4320))
  expect(stops(view)).toEqual([{ pos: 4320, val: 'right' }])
  flushSync(() => type.click())
  mouse(ruler, 'click', xAt(view, 2160))
  expect(stops(view)).toEqual([
    { pos: 2160, val: 'decimal' },
    { pos: 4320, val: 'right' },
  ])
  const { parsed } = await saved(view)
  expect(parsed.blocks[0].format?.tabStops).toEqual([
    { pos: 2160, val: 'decimal' },
    { pos: 4320, val: 'right' },
  ])
})

it('Docs ruler drags a tab stop off the ruler to remove it, and undo brings it back', async () => {
  const { view, ruler } = await openRuler()
  mouse(ruler, 'click', xAt(view, 2880))
  mouse(ruler, 'click', xAt(view, 5760))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(stops(view)).toHaveLength(2)
  // the removal is its own undo step however fast the gestures follow each other
  const { editor } = view.controller
  editor.view.dispatch(closeHistory(editor.state.tr))
  const stop = ruler.querySelector<HTMLElement>('[data-command="view.ruler-tab-move"]')!
  expect(stop.getAttribute('aria-valuenow')).toBe('2880')
  mouse(stop, 'mousedown', xAt(view, 2880))
  mouse(document, 'mousemove', xAt(view, 2880), 90)
  mouse(document, 'mouseup', xAt(view, 2880), 90)
  expect(stops(view)).toEqual([{ pos: 5760, val: 'left' }])
  const { parsed } = await saved(view)
  expect(parsed.blocks[0].format?.tabStops).toEqual([{ pos: 5760, val: 'left' }])
  expect(view.controller.editor.commands.undo()).toBe(true)
  expect(stops(view)).toEqual([
    { pos: 2880, val: 'left' },
    { pos: 5760, val: 'left' },
  ])
})

it('Docs ruler margin drag and keys change the section margins and the saved sectPr', async () => {
  const { view, ruler } = await openRuler()
  const { marginLeft, marginRight } = section(view)
  const handle = (side: 'left' | 'right') =>
    ruler.querySelector<HTMLElement>(`[data-command="view.ruler-margin"][data-side="${side}"]`)!
  const start = xAt(view, marginLeft)
  mouse(handle('left'), 'mousedown', start)
  mouse(document, 'mousemove', start + (720 * PX) / pageWidth(view))
  mouse(document, 'mouseup', start + (720 * PX) / pageWidth(view))
  flushSync()
  expect(section(view).marginLeft).toBe(marginLeft + 720)
  expect(section(view).marginRight).toBe(marginRight)
  handle('right').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }),
  )
  flushSync()
  expect(section(view).marginRight).toBe(marginRight + 720)
  const { parsed, xml } = await saved(view)
  const savedSection = readSections(parsed).at(-1)!.settings
  expect(savedSection.marginLeft).toBe(marginLeft + 720)
  expect(savedSection.marginRight).toBe(marginRight + 720)
  expect(xml).toMatch(new RegExp(`<w:pgMar [^>]*w:left="${marginLeft + 720}"`))
  expect(xml).toMatch(new RegExp(`<w:pgMar [^>]*w:right="${marginRight + 720}"`))
})
