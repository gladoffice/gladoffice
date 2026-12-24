// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The canvas's right-click menus (contextMenu.ts) in the mounted editor: each entry clicked
// and its effect asserted on the document, the view or the toolbar popover it opens.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createShape, createText } from '../../utils/factory'
import { builtinLayouts } from '../../layouts/layouts'
import { overlays, type MenuItem } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import { preview } from '../responsive/preview.svelte'
import { openCanvasMenu, openTextMenu } from './contextMenu'
import { closeEditor, cmd, elements, nodeOf, openEditor, stubBrowser } from '../test-editor'
import type { CanvasElement, GroupElement, Page, ShapeElement, TextElement } from '../../types'
import { clearToast, lastToast } from '../../../dev/src/toasts'

// jsdom draws no pictures: the page a picture is drawn from, and its size
const drawn = vi.hoisted(() => ({ calls: [] as { page: Page; width: number; height: number }[] }))
vi.mock('../../export/rasterize', async (original) => ({
  ...(await original<object>()),
  rasterizePage: async (page: Page, width: number, height: number) => {
    drawn.calls.push({ page, width, height })
    return new Blob(['png'], { type: 'image/png' })
  },
}))

beforeAll(stubBrowser)
const exec = vi.fn((_command: string, _ui?: boolean, _value?: string) => true)
let realExec: typeof document.execCommand
beforeEach(() => {
  realExec = document.execCommand
  document.execCommand = exec as never
})
afterEach(() => {
  document.execCommand = realExec
  exec.mockClear()
  drawn.calls.length = 0
  ui.ruler = false
  ui.gridlines = false
  ui.guides = false
  ui.presenting = false
  ui.dialog = null
  overlays.menu = null
  clearToast()
  closeEditor()
})

const box = (id: string, x = 100, y = 100, more: Partial<ShapeElement> = {}) =>
  createShape({ id, shapeId: 'rect', x, y, width: 100, height: 100, ...more })
const find = (id: string) => elements().find((e) => e.id === id)!

/**
 * Run the entry of the coverage id `id` (`context.Cut`: the entry labelled "Cut") in the
 * menu shown now, as a click on it does: the menu closes, then the entry runs. Menu entries
 * are data (overlays.menu), so they are picked there rather than in the rendered menu.
 */
async function run(id: string) {
  const label = id.slice(id.indexOf('.') + 1)
  const items = (overlays.menu?.items ?? []).filter(
    (i): i is Extract<MenuItem, { onClick: () => void }> => typeof i === 'object' && 'onClick' in i,
  )
  const entry = items.find((i) => i.label === label)
  if (!entry) throw new Error(`no "${label}" in ${items.map((i) => i.label)}`)
  expect(entry.disabled).toBeFalsy()
  overlays.menu = null
  entry.onClick()
  flushSync()
  // a toolbar popover opens after the menu has closed
  await new Promise((r) => setTimeout(r))
  flushSync()
}
/** the canvas menu for the element `target` (null: the page), and its entry `id` run */
async function choose(target: string | null, id: string) {
  openCanvasMenu(10, 10, target, { save: saved })
  await run(id)
}
/** the text menu of the text box being edited, and its entry `id` run */
async function chooseText(textId: string, id: string) {
  openTextMenu(10, 10, textId)
  await run(id)
}
const saved = vi.fn(async (_blob: Blob, _name: string) => true)

function applyLink(url: string) {
  const input = cmd<HTMLInputElement>('toolbar.link.Apply')!
  input.value = url
  input.dispatchEvent(new Event('input', { bubbles: true }))
  document.querySelector<HTMLButtonElement>('button[data-command="toolbar.link.Apply"]')!.click()
  flushSync()
}

describe('the element menu', () => {
  it('Cut copies the element to the clipboard and removes it; Paste brings it back', async () => {
    await openEditor([box('a'), box('b', 300)])
    await choose('a', 'context.Cut')
    expect(exec).toHaveBeenCalledWith('copy')
    expect(elements().map((e) => e.id)).toEqual(['b'])
    // a browser gives the page no mark of the copy, and the shape has no text
    const clipboard = { read: async () => [] }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
    await choose(null, 'context.Paste')
    await vi.waitFor(() => expect(elements()).toHaveLength(2))
    expect(elements()[1]).toMatchObject({ type: 'shape', x: 116, y: 116 })
  })

  it('Flip horizontally and Flip vertically mirror the selected shapes, each undoable', async () => {
    await openEditor([box('a'), box('b', 300)])
    editor.select(['a', 'b'])
    await choose('a', 'context.Flip horizontally')
    expect([find('a'), find('b')].map((e) => (e as ShapeElement).flipH)).toEqual([true, true])
    await choose('a', 'context.Flip vertically')
    expect((find('a') as ShapeElement).flipV).toBe(true)
    await choose('a', 'context.Flip vertically')
    expect((find('a') as ShapeElement).flipV).toBe(false)
    editor.undo()
    editor.undo()
    expect((find('a') as ShapeElement).flipV).toBeFalsy()
    expect((find('a') as ShapeElement).flipH).toBe(true)
  })

  it('Center on page centres one element on both axes', async () => {
    await openEditor([box('a', 30, 70)])
    await choose('a', 'context.Center on page')
    expect(find('a')).toMatchObject({ x: 490, y: 490 })
  })

  it('Align centers lines several elements up on their common centre', async () => {
    await openEditor([box('a', 0, 0), box('b', 300, 500)])
    editor.select(['a', 'b'])
    await choose('a', 'context.Align centers')
    expect(find('a')).toMatchObject({ x: 150, y: 250 })
    expect(find('b')).toMatchObject({ x: 150, y: 250 })
  })

  it('Delete removes the element and its toast undoes it', async () => {
    await openEditor([box('a'), box('b', 300)])
    await choose('a', 'context.Delete')
    expect(elements().map((e) => e.id)).toEqual(['b'])
    expect(lastToast()?.text).toBe('Element deleted')
    lastToast()!.action!.onClick()
    expect(elements().map((e) => e.id)).toEqual(['a', 'b'])
  })

  it('Save as image… draws the selection alone, cropped to its box, and hands it to the host', async () => {
    await openEditor([box('a', 100, 100, { name: 'Logo' }), box('b', 300, 150), box('c', 700, 700)])
    editor.select(['a', 'b'])
    await choose('a', 'context.Save as image…')
    await vi.waitFor(() => expect(saved).toHaveBeenCalled())
    const [{ page, width, height }] = drawn.calls
    expect([width, height]).toEqual([300, 150])
    expect(page.elements.map((e) => [e.id, e.x, e.y])).toEqual([
      ['a', 0, 0],
      ['b', 200, 50],
    ])
    expect(saved.mock.calls[0]![1]).toBe('Image.png')
    // one element is named after itself
    editor.select(['a'])
    await choose('a', 'context.Save as image…')
    await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(2))
    expect(saved.mock.calls[1]![1]).toBe('Logo.png')
  })

  it('Add auto layout gives a website group auto layout', async () => {
    const group = {
      ...box('g', 0, 0),
      type: 'group',
      width: 400,
      height: 140,
      children: [box('x', 0, 0), box('y', 200, 40)],
    } as unknown as GroupElement
    await openEditor([group], { kind: 'site', width: 1440, height: 900 })
    expect(preview.offered).toBe(true)
    const before = editor.past.length
    const plain = JSON.stringify(find('g'))
    await choose('g', 'context.Add auto layout')
    const g = find('g') as GroupElement
    expect(g.autoLayout).toMatchObject({ direction: 'column' })
    // the side-by-side children become a row, spaced as they were drawn
    const row = g.children[0] as GroupElement
    expect(g.children).toHaveLength(1)
    expect(row.autoLayout).toMatchObject({ direction: 'row', gap: 100 })
    expect(row.children.map((c) => c.id)).toEqual(['x', 'y'])
    const [x, y] = row.children
    expect([x!.x, x!.y, y!.x, y!.y]).toEqual([0, 0, 200, 40])
    expect(y!.layout?.margin).toMatchObject({ t: 40 })
    // both are still drawn on the canvas
    expect(nodeOf('x')).not.toBeNull()
    expect(nodeOf('y')).not.toBeNull()
    // one undo step gives the plain group back
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    flushSync()
    expect(JSON.stringify(find('g'))).toBe(plain)
  })
})

describe('menu entries that open a toolbar popover', () => {
  it('Change shape opens the shape picker', async () => {
    await openEditor([box('a'), box('b', 300)])
    await choose('a', 'context.Change shape')
    document.querySelector<HTMLButtonElement>('[data-change-shape] [data-shape="circle"]')!.click()
    expect(find('a')).toMatchObject({ shapeId: 'circle', x: 100, y: 100 })
    expect(find('b')).toMatchObject({ shapeId: 'rect' })
    editor.undo()
    expect(find('a')).toMatchObject({ shapeId: 'rect' })
  })

  it('Link opens the link popover of the element', async () => {
    await openEditor([box('a'), box('b', 300)])
    await choose('a', 'context.Link')
    applyLink('https://example.com/report')
    expect(find('a').link).toEqual({ url: 'https://example.com/report' })
    expect(find('b').link).toBeUndefined()
    editor.undo()
    expect(find('a').link).toBeUndefined()
  })

  it('Size and position… opens the Position popover', async () => {
    await openEditor([box('a'), box('b', 300)])
    await choose('a', 'context.Size and position…')
    const width = cmd<HTMLInputElement>('toolbar.context.W')!
    expect(width.value).toBe('100')
    width.value = '240'
    width.dispatchEvent(new Event('input', { bubbles: true }))
    width.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(find('a').width).toBe(240)
    expect(find('b').width).toBe(100)
    editor.undo()
    expect(find('a').width).toBe(100)
  })

  it('Format… opens the Effects popover', async () => {
    await openEditor([box('a')])
    await choose('a', 'context.Format…')
    const shadow = document.querySelector<HTMLButtonElement>(
      '[role="switch"][aria-label="Shadow"]',
    )!
    expect(shadow.getAttribute('aria-checked')).toBe('false')
    shadow.click()
    flushSync()
    expect(find('a')).toMatchObject({ shadow: { x: 0, color: '#00000059' } })
    expect(shadow.getAttribute('aria-checked')).toBe('true')
    editor.undo()
    expect((find('a') as ShapeElement).shadow).toBeUndefined()
  })
})

describe('the page menu', () => {
  it('Select all selects every element', async () => {
    await openEditor([box('a'), box('b', 300)])
    await choose(null, 'context.Select all')
    expect(editor.selection).toEqual(['a', 'b'])
  })

  it('the ruler, gridlines and guides show and hide again', async () => {
    await openEditor()
    for (const [show, hide, flag] of [
      ['context.Show ruler', 'context.Hide ruler', () => ui.ruler],
      ['context.Show gridlines', 'context.Hide gridlines', () => ui.gridlines],
      ['context.Show guides', 'context.Hide guides', () => ui.guides],
    ] as const) {
      await choose(null, show)
      expect(flag()).toBe(true)
      await choose(null, hide)
      expect(flag()).toBe(false)
    }
  })

  it('Add horizontal guide adds a horizontal guide across the page', async () => {
    await openEditor()
    await choose(null, 'context.Show guides')
    const before = (editor.doc.guides ?? []).filter((g) => g.orient === 'h').length
    await choose(null, 'context.Add horizontal guide')
    expect((editor.doc.guides ?? []).filter((g) => g.orient === 'h')).toHaveLength(before + 1)
    expect(
      document.querySelectorAll('[data-command="canvas.guides.Horizontal guide"]'),
    ).toHaveLength(before + 1)
  })

  it('Add scene adds a scene, and none to a video 30 minutes long (with its toast)', async () => {
    await openEditor([], { kind: 'video', width: 1920, height: 1080 })
    await choose(null, 'context.Add scene')
    await choose(null, 'context.Add scene')
    expect(editor.doc.pages).toHaveLength(3)
    // three scenes of 10 minutes: the longest a scene is
    editor.mapDocument((d) => d.pages.forEach((p) => (p.advanceAfter = 600_000)))
    await choose(null, 'context.Add scene')
    expect(editor.doc.pages).toHaveLength(3)
    expect(lastToast()?.text).toBe('A video is at most 30 minutes long.')
  })

  it('Add page adds a page to a design; New slide adds the next layout to a deck', async () => {
    await openEditor()
    await choose(null, 'context.Add page')
    expect(editor.doc.pages).toHaveLength(2)
    await openEditor([], { kind: 'deck', width: 1920, height: 1080 })
    const layouts = builtinLayouts(1920, 1080)
    editor.applyPageLayout(layouts[0]!)
    await choose(null, 'context.New slide')
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.doc.pages[1]!.layout).toBe(layouts[1]!.id)
  })

  it('Layout… on a slide opens the layout picker with nothing selected', async () => {
    await openEditor([box('a')], { kind: 'deck', width: 1920, height: 1080 })
    editor.select(['a'])
    await choose(null, 'context.Layout…')
    expect(editor.selection).toEqual([])
    const layout = builtinLayouts(1920, 1080)[1]!
    document
      .querySelector<HTMLButtonElement>(`[data-layout-grid] [data-layout="${layout.id}"]`)!
      .click()
    expect(editor.page.layout).toBe(layout.id)
    expect(elements().some((element) => element.type === 'text')).toBe(true)
  })

  it('Reset slide puts moved placeholders back, one undo step', async () => {
    await openEditor([], { kind: 'deck', width: 1920, height: 1080 })
    editor.applyPageLayout(builtinLayouts(1920, 1080)[1]!)
    const placeholder = elements().find((e) => e.type === 'text') as TextElement
    const home = { x: placeholder.x, y: placeholder.y }
    editor.updateElements([placeholder.id], { x: home.x + 300, y: home.y + 200 })
    await choose(null, 'context.Reset slide')
    const after = elements().find((e) => e.id === placeholder.id)!
    expect({ x: after.x, y: after.y }).toEqual(home)
    editor.undo()
    expect(elements().find((e) => e.id === placeholder.id)).toMatchObject({ x: home.x + 300 })
  })

  it('Present starts the show', async () => {
    await openEditor([box('a')])
    expect(ui.presenting).toBe(false)
    await choose(null, 'context.Present')
    expect(ui.presenting).toBe(true)
  })

  it('Format background… opens the background panel with nothing selected', async () => {
    await openEditor([box('a')])
    editor.setPageBackground('#446688')
    editor.select(['a'])
    await choose(null, 'context.Format background…')
    expect(editor.selection).toEqual([])
    const reset = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-background-panel] button'),
    ].find((button) => button.textContent?.trim() === 'Reset background')!
    reset.click()
    expect(editor.page.background).toBe('#ffffff')
    expect(elements().map(({ id }) => id)).toEqual(['a'])
    editor.undo()
    expect(editor.page.background).toBe('#446688')
  })
})

describe('the text menu', () => {
  const words = (more: Partial<TextElement> = {}): CanvasElement =>
    createText({ id: 'w', text: 'Some words', ...more })

  it('Italic and Underline style the text box, and again turn it back', async () => {
    await openEditor([words()])
    await chooseText('w', 'text-context.Italic')
    await chooseText('w', 'text-context.Underline')
    const styled = find('w') as TextElement
    expect([styled.italic, styled.underline]).toEqual([true, true])
    await chooseText('w', 'text-context.Italic')
    expect((find('w') as TextElement).italic).toBe(false)
  })

  it('Bulleted list and Numbered list set the list style, and again remove it', async () => {
    await openEditor([words()])
    await chooseText('w', 'text-context.Bulleted list')
    expect((find('w') as TextElement).listStyle).toBe('bullet')
    await chooseText('w', 'text-context.Numbered list')
    expect((find('w') as TextElement).listStyle).toBe('number')
    await chooseText('w', 'text-context.Numbered list')
    expect((find('w') as TextElement).listStyle).toBe('none')
  })

  it('Link opens the link popover for the text box', async () => {
    await openEditor([words()])
    editor.select(['w'])
    flushSync()
    await chooseText('w', 'text-context.Link')
    applyLink('https://example.com/notes')
    expect(find('w')).toMatchObject({
      text: 'Some words',
      link: { url: 'https://example.com/notes' },
    })
    editor.undo()
    expect(find('w').link).toBeUndefined()
  })

  it('Cut, Copy and Select all run the browser’s own commands on the text', async () => {
    await openEditor([words()])
    await chooseText('w', 'text-context.Cut')
    await chooseText('w', 'text-context.Copy')
    await chooseText('w', 'text-context.Select all')
    expect(exec.mock.calls.map((c) => c[0])).toEqual(['cut', 'copy', 'selectAll'])
  })

  it('Paste types the clipboard’s text, or says which keys paste when it cannot be read', async () => {
    await openEditor([words()])
    const readText = vi.fn(async () => 'pasted')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } })
    await chooseText('w', 'text-context.Paste')
    await vi.waitFor(() => expect(exec).toHaveBeenCalledWith('insertText', false, 'pasted'))
    readText.mockRejectedValueOnce(new Error('denied'))
    await chooseText('w', 'text-context.Paste')
    await vi.waitFor(() => expect(lastToast()?.text).toBe('Press Ctrl+V to paste'))
  })
})
