// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A text, crop, points or notes session and the steps around it (docs/spec/editors/design.md,
// Steps and sessions).
import { flushSync } from 'svelte'
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createArtboardAgentSurface } from '../agent/surface'
import { placePixelPicture } from '../components/canvas/placeholders'
import NotesPane from '../components/panels/NotesPane.svelte'
import ColorPicker from '../components/pickers/ColorPicker.svelte'
import GestureSlider from '../components/ui/GestureSlider.svelte'
import { closeEditor, openEditor, stubBrowser } from '../components/test-editor'
import { styleText } from '../components/toolbar/textStyle'
import { setFontEmbedSetting } from '../fonts/embedding'
import { createDocument, createImage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ImageElement, ShapeElement, TextElement } from '../types'
import { editor, findElement } from './editorStore.svelte'

const find = <T extends CanvasElement>(id: string) =>
  editor.doc.pages.map((page) => findElement(page, id)).find(Boolean) as T | undefined
const text = () => find<TextElement>('text')?.text
const x = () => find<ShapeElement>('box')!.x
const type = (now: string, id = 'text') => editor.setEditedText(id, [{ runs: [{ text: now }] }])
const move = (to: number) => editor.updateElements(['box'], { x: to })
const steps = () => editor.past.length

beforeAll(stubBrowser)
/** a deck: a text and a box on slide one, a second slide; the box moved to 11 (one step) */
beforeEach(() => {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [
    createText({ id: 'text', text: 'Hello' }),
    createShape({ id: 'box', x: 700 }),
  ]
  doc.pages.push({ ...createDocument({ width: 1000, height: 800 }).pages[0]!, id: 'two' })
  editor.loadDoc(doc)
  move(11)
})
afterEach(() => document.body.replaceChildren())

/** a press and release, as the browser sends them before a click */
const press = async (target: Element) => {
  await fireEvent.pointerDown(target)
  await fireEvent.pointerUp(target)
}

describe('every edit is a step', () => {
  it('a colour picked with a click on a swatch, or typed as HEX, is one undo step', async () => {
    const { container } = render(ColorPicker, {
      value: '#336699',
      allowGradient: false,
      onChange: (fill) => editor.setPageBackground(fill, { transient: true }),
    })
    const start = editor.page.background
    const swatch = [...container.querySelectorAll<HTMLElement>('.swatch')].find(
      (button) => button.title !== start,
    )!
    await press(swatch)
    await fireEvent.click(swatch)
    expect(editor.page.background).not.toBe(start)
    expect(steps()).toBe(2)
    editor.undo()
    expect(editor.page.background).toBe(start)
    expect(x()).toBe(11)
    const hex = container.querySelector<HTMLInputElement>('.hex-row input')!
    await fireEvent.input(hex, { target: { value: '#112233' } })
    await fireEvent.keyDown(hex, { key: 'Enter' })
    flushSync()
    expect(editor.page.background).toBe('#112233')
    editor.undo()
    expect(editor.page.background).toBe(start)
    expect(x()).toBe(11)
  })

  it('a pixel picture put in an empty frame is one undo step', () => {
    editor.addElements([createImage({ id: 'frame', src: '', width: 100, height: 100 })])
    const before = editor.doc
    placePixelPicture('data:image/png;base64,iVBORw0KGgo=', 16, 16)
    expect(find<ImageElement>('frame')!.pixelated).toBe(true)
    editor.undo()
    expect(editor.doc).toBe(before)
  })
})

describe('a session ends as one step', () => {
  it.each([
    ['another page', () => editor.setPageIndex(1)],
    ['a slide chosen in the rail', () => editor.choosePage(1, 'extend')],
    ['another selection', () => editor.select(['box'])],
    ['Slide Master view', () => (editor.enterMasterView(), editor.closeMasterView())],
  ])('%s ends the text session, and later edits are their own steps', (_, leave) => {
    editor.startTextEdit('text')
    type('Hello you')
    leave()
    editor.setPageIndex(0)
    expect(editor.editingTextId).toBeNull()
    const typed = steps()
    move(12)
    editor.addPage()
    expect(steps() - typed).toBe(2)
    editor.undo()
    editor.undo()
    expect([text(), x()]).toEqual(['Hello you', 11])
    editor.undo()
    expect([text(), x()]).toEqual(['Hello', 11])
  })

  it('another page ends a crop and Edit Points as steps too', () => {
    editor.startEditPoints('box')
    editor.moveShapeVertex('box', 0, 50, 10)
    editor.setPageIndex(1)
    const ended = steps()
    editor.addPage()
    expect(steps() - ended).toBe(1)
    editor.undo()
    editor.undo()
    expect(find<ShapeElement>('box')!.path).toBeUndefined()
  })

  it('an emptied text box goes in the step that emptied it', () => {
    editor.startTextEdit('text')
    type('')
    editor.stopTextEdit()
    expect(find('text')).toBeUndefined()
    expect(steps()).toBe(2)
    editor.undo()
    expect(text()).toBe('Hello')
  })

  it('New Slide takes an emptied text box away, in the step before the slide', () => {
    editor.startTextEdit('text')
    type('')
    editor.addPage()
    expect(find('text')).toBeUndefined()
    expect([steps(), editor.pageIndex, editor.editingTextId]).toEqual([3, 1, null])
    editor.undo()
    expect([editor.doc.pages.length, find('text')]).toEqual([2, undefined])
    editor.undo()
    expect(text()).toBe('Hello')
    // also when the session's own Undo and Redo came first
    editor.startTextEdit('text')
    type('')
    editor.undo()
    editor.redo()
    editor.addPage()
    expect(find('text')).toBeUndefined()
  })

  it('a slider pressed before the first letter leaves the words their step', async () => {
    const { container } = render(GestureSlider, { value: 1, min: 0, max: 9, onChange: () => {} })
    editor.startTextEdit('text')
    await press(container.querySelector('input')!)
    type('Hello you')
    editor.stopTextEdit()
    expect(steps()).toBe(2)
    editor.undo()
    expect([text(), x()]).toEqual(['Hello', 11])
  })

  it('a slider or the colour picker pressed during a text session leaves it open', async () => {
    const slider = render(GestureSlider, {
      value: 400,
      min: 100,
      max: 900,
      onChange: (v) => styleText(['text'], { fontWeight: v }, { transient: true }),
    }).container.querySelector('input')!
    editor.startTextEdit('text')
    type('Hello you')
    await fireEvent.pointerDown(slider)
    for (const value of [500, 600, 700]) await fireEvent.input(slider, { target: { value } })
    await fireEvent.pointerUp(slider)
    await fireEvent.change(slider)
    const props = { value: '#336699', allowGradient: false, onChange: () => {} }
    await press(render(ColorPicker, props).container.querySelector('.swatch')!)
    type('Hello you all')
    // inside: the typing, the whole drag and the first typing, one by one
    const weight = () => find<TextElement>('text')!.fontWeight
    const start = 400
    expect(weight()).toBe(700)
    editor.undo()
    expect([text(), weight()]).toEqual(['Hello you', 700])
    editor.undo()
    expect([text(), weight()]).toEqual(['Hello you', start])
    editor.redo()
    editor.redo()
    expect(text()).toBe('Hello you all')
    editor.stopTextEdit()
    expect(steps()).toBe(2)
    editor.undo()
    expect([text(), x()]).toEqual(['Hello', 11])
  })

  it('speaker notes: other edits stay out, and typing after an undo is one step', async () => {
    const { container } = render(NotesPane, { kind: 'deck' })
    const field = container.querySelector('textarea')!
    const note = (value: string) => fireEvent.input(field, { target: { value } })
    await fireEvent.focus(field)
    await note('a')
    await note('ab')
    move(12)
    expect(steps()).toBe(3)
    editor.undo()
    expect([editor.page.notes, x()]).toEqual(['ab', 11])
    editor.undo()
    expect(editor.page.notes).toBeUndefined()
    await note('c')
    await note('cd')
    await note('cde')
    await fireEvent.blur(field)
    expect(steps()).toBe(2)
    editor.undo()
    expect(editor.page.notes).toBeUndefined()
  })
})

describe('edits beside an open session', () => {
  it('are steps of their own, a drag one of them, and the session goes on', () => {
    editor.startTextEdit('text')
    type('Hello you')
    move(12)
    editor.beginGesture()
    move(13)
    move(14)
    editor.endGesture()
    expect(editor.editingTextId).toBe('text')
    type('Hello you all')
    editor.stopTextEdit()
    const seen = []
    for (let k = 0; k < 4; k++) {
      editor.undo()
      seen.push([text(), x()])
    }
    expect(seen).toEqual([
      ['Hello you', 14],
      ['Hello you', 12],
      ['Hello you', 11],
      ['Hello', 11],
    ])
  })

  it('Undo in the box never takes back what came beside it with the typing', () => {
    editor.startTextEdit('text')
    type('Hello you')
    move(12)
    editor.undo()
    expect([text(), x()]).toEqual(['Hello you', 11])
    editor.undo()
    expect([text(), x()]).toEqual(['Hello', 11])
  })

  it('a late part of an earlier step joins it while a text is typed', () => {
    const base = editor.doc
    editor.startTextEdit('text')
    type('Hello you')
    editor.amendFrom(base, (doc) => void (doc.pages[1]!.name = 'Late'))
    type('Hello you all')
    editor.stopTextEdit()
    editor.undo()
    editor.undo()
    expect([text(), editor.doc.pages[1]!.name]).toEqual(['Hello', 'Late'])
  })
})

describe('a page command during a session', () => {
  it.each([
    ['a slide deleted', () => editor.deletePage(0), 1],
    ['a slide duplicated', () => editor.duplicatePage(1), 3],
    ['a slide moved', () => editor.movePage(1, 0), 2],
    ['a slide added', () => editor.addPage(), 3],
  ])('%s ends the session first, each its own step', (_, command, pages) => {
    editor.setPageIndex(1)
    editor.addElements([createText({ id: 'last', text: 'Last' })])
    const before = steps()
    editor.startTextEdit('last')
    type('Last words', 'last')
    command()
    expect([editor.editingTextId, editor.doc.pages.length, steps()]).toEqual([
      null,
      pages,
      before + 2,
    ])
    expect(editor.page).toBeDefined()
    editor.undo()
    expect([editor.doc.pages.length, find<TextElement>('last')!.text]).toEqual([2, 'Last words'])
    editor.undo()
    expect(find<TextElement>('last')!.text).toBe('Last')
  })
})

it('a crop saved while open and then cancelled is unsaved', () => {
  editor.addElements([createImage({ id: 'pic', src: 'data:,x', width: 100, height: 100 })])
  editor.startCrop('pic')
  editor.updateElements(['pic'], { cropScale: 2 })
  editor.markSaved()
  editor.stopCrop(true)
  expect([find<ImageElement>('pic')!.cropScale === 2, editor.dirty]).toEqual([false, true])
  editor.markSaved()
  editor.startCrop('pic')
  editor.stopCrop(true)
  expect(editor.dirty).toBe(false)
})

it('a linked change that lands during a drag is its own step', () => {
  editor.beginGesture()
  move(20)
  editor.mapApart((doc) => void (doc.pages[1]!.name = 'Late'))
  move(30)
  editor.endGesture()
  expect(steps()).toBe(4)
  editor.undo()
  expect([x(), editor.doc.pages[1]!.name]).toEqual([20, 'Late'])
})

it('an AI edit that fails leaves the typing after it one step', () => {
  editor.startTextEdit('text')
  type('Hello y')
  const refuse = () => {
    throw new Error('refused')
  }
  expect(() => editor.apart(refuse)).toThrow('refused')
  const before = steps()
  type('Hello yo')
  type('Hello you')
  editor.stopTextEdit()
  expect(steps() - before).toBe(1)
})

describe('an AI edit during a session', () => {
  const run = async (ops: unknown[]) => {
    const agent = createArtboardAgentSurface()
    await agent.beginRun({ runId: 'run', attachmentIds: [] })
    const call = (name: string, input: Record<string, unknown>) =>
      agent.execute({ runId: 'run', call: { id: name, name, input } })
    await call('design_read', {})
    const reply = await call('design_apply', { ops })
    expect(reply.ok && reply.value.isError).toBeFalsy()
    await agent.endRun({ runId: 'run' })
    return async () => {
      const undone = await agent.undoRun({ runId: 'run' })
      return undone.ok && undone.value
    }
  }

  it('is its own step, and Undo run takes back that alone', async () => {
    editor.startTextEdit('text')
    type('Hello you')
    const undoRun = await run([{ op: 'move', id: 'box', x: 40, y: 50 }])
    expect(editor.editingTextId).toBe('text')
    expect([text(), x(), steps()]).toEqual(['Hello you', 40, 3])
    expect(await undoRun()).toBe('undone')
    expect([text(), x()]).toEqual(['Hello you', 11])
    editor.undo()
    expect([text(), x()]).toEqual(['Hello', 11])
  })

  it('Undo run never takes back words typed after it', async () => {
    editor.startTextEdit('text')
    const undoRun = await run([{ op: 'move', id: 'box', x: 40, y: 50 }])
    type('Hello you')
    expect(await undoRun()).toBe('not-latest')
    expect([text(), x()]).toEqual(['Hello you', 40])
  })

  it('Undo run takes the run back once the words typed after it are taken back', async () => {
    editor.startTextEdit('text')
    const undoRun = await run([{ op: 'move', id: 'box', x: 40, y: 50 }])
    type('Hello you')
    type('Hello')
    expect(await undoRun()).toBe('undone')
    expect([text(), x()]).toEqual(['Hello', 11])
  })

  it('that removes another slide leaves the text open on its slide', async () => {
    editor.setPageIndex(1)
    editor.addElements([createText({ id: 'last', text: 'Last' })])
    editor.startTextEdit('last')
    type('Last words', 'last')
    await run([{ op: 'removePage', page: 0 }])
    expect([editor.pageIndex, editor.editingTextId]).toEqual([0, 'last'])
    type('Last words typed', 'last')
    editor.stopTextEdit()
    expect(find<TextElement>('last')!.text).toBe('Last words typed')
  })

  it('that removes the slide being typed on ends the session', async () => {
    editor.setPageIndex(1)
    editor.addElements([createText({ id: 'last', text: 'Last' })])
    editor.startTextEdit('last')
    type('Last words', 'last')
    await run([{ op: 'removePage', page: 1 }])
    expect([editor.pageIndex, editor.editingTextId, editor.selection]).toEqual([0, null, []])
    editor.undo()
    expect(find<TextElement>('last')!.text).toBe('Last words')
  })

  it('during a drag is its own step too', async () => {
    editor.beginGesture()
    move(20)
    await run([{ op: 'setText', id: 'text', text: 'Hi' }])
    move(30)
    editor.endGesture()
    expect(steps()).toBe(4)
    editor.undo()
    expect([text(), x()]).toEqual(['Hi', 20])
    editor.undo()
    expect([text(), x()]).toEqual(['Hello', 20])
  })

  it('redraws the text being typed when it changed it; once it removed it, later edits are steps', async () => {
    editor.startTextEdit('text')
    const drawn = editor.textRevision
    await run([{ op: 'setText', id: 'text', text: 'Hi' }])
    expect(editor.textRevision).toBeGreaterThan(drawn)
    await run([{ op: 'removeElement', id: 'text' }])
    const removed = steps()
    move(12)
    move(13)
    editor.stopTextEdit()
    expect(steps() - removed).toBe(2)
  })
})

describe('what is no edit', () => {
  it('Undo and Redo keep the new name, the font setting and folded sections', async () => {
    const onTitle = vi.fn()
    const { handle } = await openEditor([createShape({ id: 'box' })], { context: { onTitle } })
    editor.addSection('Intro')
    move(12)
    editor.undo()
    handle.rename!('New name')
    setFontEmbedSetting(editor, { embed: true, scope: 'font', families: null })
    editor.collapseSections(true)
    const kept = () => [editor.doc.name, !!editor.doc.fonts, editor.doc.sections?.[0]?.collapsed]
    editor.redo()
    flushSync()
    expect(kept()).toEqual(['New name', true, true])
    editor.undo()
    editor.undo()
    flushSync()
    expect(kept()).toEqual(['New name', true, undefined])
    expect(onTitle.mock.lastCall![0]).toBe('New name')
    // a name an edit gave is undone like any edit
    editor.mapDocument((doc) => void (doc.name = 'By the AI'))
    editor.undo()
    expect(editor.doc.name).toBe('New name')
    editor.redo()
    expect(editor.doc.name).toBe('By the AI')
    closeEditor()
  })

  it('a new name during a text session is no part of its step', () => {
    editor.startTextEdit('text')
    type('Hello there')
    editor.outside((doc) => void (doc.name = 'New name'))
    editor.undo()
    editor.stopTextEdit()
    expect([text(), editor.doc.name, steps()]).toEqual(['Hello', 'New name', 1])
  })

  it('Slide Master view closed with no edit keeps the new name', () => {
    editor.enterMasterView()
    editor.outside((doc) => void (doc.name = 'New name'))
    editor.closeMasterView()
    expect([editor.doc.name, steps()]).toEqual(['New name', 1])
  })
})

describe('the page an undo shows', () => {
  it('is the page it changed, when that is one other page', () => {
    editor.setPageIndex(1)
    editor.undo()
    expect([editor.pageIndex, x()]).toEqual([0, 700])
    editor.setPageIndex(1)
    editor.redo()
    expect([editor.pageIndex, x()]).toEqual([0, 11])
    // a change of every page leaves the page on show
    editor.setPageIndex(1)
    editor.applyBackgroundToAll()
    editor.mapDocument((doc) => doc.pages.forEach((page) => (page.background = '#123456')))
    editor.undo()
    expect(editor.pageIndex).toBe(1)
  })
})
