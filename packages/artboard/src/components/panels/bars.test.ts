// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The editor's bars and panels clicked in the mounted editor, each control's effect on the
// document or the view asserted: the context toolbar (paste style, opacity, Position's
// fields and distribute), Flip vertically, the Layers rows' Show and Unlock, a panel's
// Close, the status bar's Normal view, and the find bar's previous, Replace and Replace….
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createImage, createShape, createText } from '../../utils/factory'
import { effectiveElement } from '../../layout/breakpoints'
import { loadLazyParts } from '../lazy-parts'
import { preview } from '../responsive/preview.svelte'
import { ui } from '../uiState.svelte'
import { closeEditor, cmd, elements, nodeOf, openEditor, stubBrowser } from '../test-editor'
import type { CanvasElement, ImageElement, ShapeElement, TextElement } from '../../types'

// the panels load when first shown; the app preloads them when idle
beforeAll(() => loadLazyParts(), 120_000)
beforeAll(stubBrowser)
afterEach(() => {
  preview.set(null)
  ui.find = null
  ui.outline = false
  ui.sorter = false
  closeEditor()
})

const box = (id: string, x: number, y: number, more: Partial<ShapeElement> = {}) =>
  createShape({ id, shapeId: 'rect', x, y, width: 100, height: 100, ...more })
const find = (id: string) => elements().find((e) => e.id === id)!
const settle = async () => {
  flushSync()
  await new Promise((r) => setTimeout(r))
  flushSync()
}
/** the Position popover's number field `id`, typed into and committed with Enter */
function typeField(id: string, value: number) {
  const input = cmd<HTMLInputElement>(id)!
  input.value = String(value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  flushSync()
}
async function openPosition() {
  cmd('toolbar.context.Position')!.click()
  await settle()
}
const click = (id: string) => {
  cmd(id)!.click()
  flushSync()
}

describe('the context toolbar', () => {
  it('Paste style gives the selection the copied look', async () => {
    await openEditor([
      box('from', 0, 0, { fill: '#ff0000', strokeWidth: 6 }),
      box('to', 300, 0, { fill: '#00ff00' }),
    ])
    editor.select(['from'])
    editor.copyStyle()
    editor.select(['to'])
    flushSync()
    const to = () => find('to') as ShapeElement
    const before = { fill: to().fill, strokeWidth: to().strokeWidth }
    const steps = editor.past.length
    click('toolbar.context.Paste style (Ctrl+Alt+V)')
    expect(find('to')).toMatchObject({ fill: '#ff0000', strokeWidth: 6 })
    // the canvas draws the new look
    expect(nodeOf('to').innerHTML.toLowerCase()).toContain('#ff0000')
    // one undo step gives the old look back
    expect(editor.past.length).toBe(steps + 1)
    editor.undo()
    flushSync()
    expect(find('to')).toMatchObject(before)
    expect(nodeOf('to').innerHTML.toLowerCase()).not.toContain('#ff0000')
  })

  it('the Opacity slider sets the opacity, each step one undo step', async () => {
    await openEditor([box('a', 0, 0)])
    editor.select(['a'])
    flushSync()
    document.querySelector<HTMLElement>('button[data-command="toolbar.context.Opacity"]')!.click()
    await settle()
    // the trigger and the popover's slider carry the entry's id
    const slider = document.querySelector<HTMLInputElement>(
      'input[data-command="toolbar.context.Opacity"]',
    )!
    slider.value = '40'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(find('a').opacity).toBeCloseTo(0.4)
    editor.undo()
    expect(find('a').opacity).toBe(1)
  })

  it("Position's W, H and Rotate fields size and turn the element", async () => {
    await openEditor([box('a', 0, 0)])
    editor.select(['a'])
    flushSync()
    await openPosition()
    typeField('toolbar.context.W', 240)
    typeField('toolbar.context.H', 60)
    typeField('toolbar.context.Rotate', 30)
    expect(find('a')).toMatchObject({ width: 240, height: 60, rotation: 30 })
    // a value past the field's limits is held at them
    typeField('toolbar.context.Rotate', 900)
    expect(find('a').rotation).toBe(360)
  })

  it("at a website's phone width W and H write that breakpoint, the desktop design unchanged", async () => {
    await openEditor([box('a', 0, 0)], { kind: 'site', width: 1440, height: 900 })
    preview.set(390)
    editor.select(['a'])
    flushSync()
    expect(preview.bp).not.toBe('desktop')
    await openPosition()
    typeField('toolbar.context.W', 300)
    typeField('toolbar.context.H', 80)
    const el = find('a')
    expect([el.width, el.height]).toEqual([100, 100])
    const there = effectiveElement(el, preview.bp)
    expect([there.width, there.height]).toEqual([300, 80])
  })

  // its align and order buttons run alignSelection and reorderElements (store tests)
  it("Position opens its popover, showing the selected element's box", async () => {
    await openEditor([box('a', 300, 200, { width: 120, height: 80 })])
    editor.select(['a'])
    flushSync()
    expect(cmd('toolbar.context.W')).toBeNull()
    await openPosition()
    expect(cmd<HTMLInputElement>('toolbar.context.W')!.value).toBe('120')
    expect(cmd<HTMLInputElement>('toolbar.context.H')!.value).toBe('80')
    expect(cmd<HTMLInputElement>('toolbar.context.Rotate')!.value).toBe('0')
  })

  it('Distribute V spaces three selected elements evenly from top to bottom', async () => {
    await openEditor([box('a', 0, 0), box('b', 200, 100), box('c', 400, 600)])
    editor.select(['a', 'b', 'c'])
    flushSync()
    await openPosition()
    click('toolbar.context.Distribute V')
    expect([find('a').y, find('b').y, find('c').y]).toEqual([0, 300, 600])
  })

  it('Flip vertically mirrors the selected picture top to bottom, and back', async () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgo='
    await openEditor([createImage({ id: 'pic', src: PNG })])
    editor.select(['pic'])
    flushSync()
    click('toolbar.flip.Flip vertically')
    expect((find('pic') as ImageElement).flipV).toBe(true)
    click('toolbar.flip.Flip vertically')
    expect((find('pic') as ImageElement).flipV).toBe(false)
  })
})

describe('the Layers panel', () => {
  it("a row's Show and Unlock buttons show and unlock its element again", async () => {
    const hidden: CanvasElement = { ...createText({ id: 'one', text: 'One' }), hidden: true }
    const locked: CanvasElement = { ...createText({ id: 'two', text: 'Two' }), locked: true }
    await openEditor([hidden, locked])
    editor.activePanel = 'layers'
    await settle()
    click('panel.layers.Show')
    expect(find('one').hidden).toBeFalsy()
    click('panel.layers.Unlock')
    expect(find('two').locked).toBeFalsy()
  })
})

describe('the Layers rows', () => {
  it("a row's Hide takes its element off the canvas and Show brings it back, each one undo step", async () => {
    await openEditor([createText({ id: 'one', text: 'One' })])
    editor.activePanel = 'layers'
    await settle()
    const drawn = () => !!cmd('canvas.marquee')!.querySelector('[data-el-id="one"]')
    expect(drawn()).toBe(true)
    click('panel.layers.Hide')
    expect(find('one').hidden).toBe(true)
    expect(drawn()).toBe(false)
    editor.undo()
    flushSync()
    expect(find('one').hidden).toBeFalsy()
    expect(drawn()).toBe(true)
    click('panel.layers.Hide')
    click('panel.layers.Show')
    expect(find('one').hidden).toBeFalsy()
    expect(drawn()).toBe(true)
    editor.undo()
    flushSync()
    expect(find('one').hidden).toBe(true)
    expect(drawn()).toBe(false)
  })
})

describe('a side panel', () => {
  it('Close panel closes the open panel', async () => {
    await openEditor()
    editor.activePanel = 'layers'
    await settle()
    click('panel.content.Close panel')
    expect(editor.activePanel).toBeNull()
    expect(cmd('panel.content.Close panel')).toBeNull()
  })
})

describe('the status bar of a deck', () => {
  it('Normal leaves Outline view and Slide Sorter for the slide', async () => {
    await openEditor([], { kind: 'deck', width: 1920, height: 1080 })
    click('panel.status.Outline view')
    expect(ui.outline).toBe(true)
    click('panel.status.Normal')
    expect(ui.outline).toBe(false)
    click('panel.status.Slide Sorter')
    expect(ui.sorter).toBe(true)
    click('panel.status.Normal')
    expect(ui.sorter).toBe(false)
    expect(cmd('canvas.marquee')).not.toBeNull()
  })
})

describe('the find bar', () => {
  async function findBar(query: string) {
    await openEditor([
      createText({ id: 'one', text: 'cat one' }),
      createText({ id: 'two', text: 'cat two' }),
      createText({ id: 'three', text: 'cat three' }),
    ])
    ui.find = 'find'
    await settle()
    const input = cmd<HTMLInputElement>('find.Find')!
    input.value = query
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    return input
  }
  const count = () => document.querySelector('[data-find-count]')!.textContent!.trim()

  it('Find previous and Shift+Enter step back through the matches, wrapping around', async () => {
    const input = await findBar('cat')
    click('find.Find previous')
    expect(count()).toBe('3 / 3')
    expect(editor.selection).toEqual(['three'])
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }),
    )
    flushSync()
    expect(count()).toBe('2 / 3')
    expect(editor.selection).toEqual(['two'])
  })

  it('Escape gives the focus to the canvas, and the count is said', async () => {
    const input = await findBar('cat')
    expect(document.querySelector('[data-find-count]')!.getAttribute('role')).toBe('status')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(ui.find).toBeNull()
    expect(document.activeElement).toBe(document.querySelector('.artboard-viewport'))
  })

  it('Replace… opens the replace row, and Replace replaces the match shown and shows the next', async () => {
    await findBar('cat')
    click('find.Replace…')
    expect(ui.find).toBe('replace')
    const replacement = cmd<HTMLInputElement>('find.Replace with')!
    replacement.value = 'dog'
    replacement.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click('find.Find next')
    click('find.Replace')
    expect((find('one') as TextElement).text).toBe('dog one')
    expect((find('two') as TextElement).text).toBe('cat two')
    expect(editor.selection).toEqual(['two'])
  })
})
