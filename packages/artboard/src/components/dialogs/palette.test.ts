// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The command palette's commands (commands.ts), each run as the palette runs it and its
// effect asserted: insert, select, lock, align and distribute, the show, panels, animation,
// the page strip and zoom. The palette's own search and run are in panels/panels.test.ts.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createShape, createText } from '../../utils/factory'
import { designScale } from '../actions'
import { loadLazyParts } from '../lazy-parts'
import { ui } from '../uiState.svelte'
import { closeEditor, cmd, elements, openEditor, stubBrowser } from '../test-editor'
import { buildCommands } from './commands'
import type { ArtboardDocument, CanvasElement, ImageElement, TextElement } from '../../types'

// the panels load when first shown; the app preloads them when idle
beforeAll(() => loadLazyParts(), 120_000)
beforeAll(stubBrowser)
afterEach(() => {
  ui.presenting = false
  closeEditor()
})

/** the command `id` as the palette lists it now (null: hidden) */
const command = (id: string) =>
  buildCommands().find((c) => c.id === id && (!c.when || c.when())) ?? null
/** run the command `id` as the palette does */
const run = (id: string) => {
  const c = command(id)
  if (!c) throw new Error(`the palette does not list ${id} now`)
  c.run()
  flushSync()
}
const box = (id: string, x: number, y: number, size = 100) =>
  createShape({ id, shapeId: 'rect', x, y, width: size, height: size })
const find = (id: string) => elements().find((e) => e.id === id)!
const open = (els: CanvasElement[] = [], kind?: ArtboardDocument['kind']) =>
  openEditor(els, kind ? { kind, width: 1920, height: 1080 } : {})

describe('insert commands', () => {
  it('Add text adds a text box at the design’s scale, open to type', async () => {
    await open()
    run('text')
    const text = elements().at(-1) as TextElement
    expect(text.type).toBe('text')
    expect(text.fontSize).toBe(Math.round(48 * designScale()))
    expect(editor.editingTextId).toBe(text.id)
  })

  it('Add rectangle, Add circle and Add line add those shapes at the design’s scale', async () => {
    await open()
    const k = designScale()
    run('rect')
    run('circle')
    run('line')
    const [rect, circle, line] = elements()
    expect(rect).toMatchObject({ shapeId: 'rect', width: Math.round(280 * k) })
    expect(circle).toMatchObject({ shapeId: 'circle', width: Math.round(280 * k) })
    expect(line).toMatchObject({ type: 'line', width: Math.round(360 * k) })
    expect(editor.selection).toEqual([line!.id])
  })

  it('Add QR code puts a QR code picture of the site address on the page', async () => {
    await open()
    run('qr')
    const qr = elements().at(-1) as ImageElement
    expect(qr.type).toBe('image')
    expect(qr.generated).toMatchObject({ kind: 'qr', text: 'https://gladoffice.com' })
    expect(qr.src).toMatch(/^data:image\/svg\+xml/)
    expect(qr.width).toBe(Math.round(240 * designScale()))
  })
})

describe('panel commands', () => {
  it('Browse icons opens the Elements panel', async () => {
    await open()
    editor.activePanel = null
    flushSync()
    run('icons')
    expect(editor.activePanel).toBe('elements')
    await new Promise((r) => setTimeout(r))
    flushSync()
    // the side panel shows, with its Close button
    expect(cmd('panel.content.Close panel')).not.toBeNull()
  })

  it('Animate… opens the Animate panel for the selection', async () => {
    await open([box('a', 100, 100)])
    editor.select(['a'])
    run('animate')
    expect(editor.activePanel).toBe('animate')
    await new Promise((r) => setTimeout(r))
    flushSync()
    expect(document.querySelector('[data-animate-selection]')).not.toBeNull()
  })
})

describe('the show', () => {
  it('Present starts the show; a video lists Play full screen instead', async () => {
    await open([], 'deck')
    expect(command('play-full-screen')).toBeNull()
    run('present')
    expect(ui.presenting).toBe(true)
    ui.presenting = false
    await open([], 'video')
    expect(command('present')).toBeNull()
    run('play-full-screen')
    expect(ui.presenting).toBe(true)
  })
})

describe('Auto-animate all pages', () => {
  it('gives the texts of every page an entrance, in one undo step', async () => {
    await open([createText({ id: 't1', text: 'One' })])
    editor.addPage()
    editor.addElements([createText({ id: 't2', text: 'Two' })])
    const before = editor.past.length
    run('autoanimate')
    const animated = editor.doc.pages.map((p) =>
      p.elements.filter((e) => e.animation).map((e) => e.id),
    )
    expect(animated).toEqual([['t1'], ['t2']])
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(editor.doc.pages.flatMap((p) => p.elements).some((e) => e.animation)).toBe(false)
  })
})

describe('edit and arrange commands', () => {
  it('Select all selects every element that is neither locked nor hidden', async () => {
    await open([box('a', 0, 0), { ...box('l', 0, 0), locked: true }, box('b', 0, 0)])
    run('all')
    expect(editor.selection).toEqual(['a', 'b'])
  })

  it('Lock locks the selection, one undo step that Undo takes back', async () => {
    await open([box('a', 0, 0), box('b', 200, 0)])
    editor.select(['a'])
    const before = editor.past.length
    run('lock')
    expect(find('a').locked).toBe(true)
    expect(find('b').locked).toBeFalsy()
    // its selection frame shows the lock instead of handles
    const frame = document.querySelector('[data-selection-id="a"]')!
    expect(frame.querySelector('.artboard-lock-hint')).not.toBeNull()
    expect(frame.querySelector('[data-handle]')).toBeNull()
    // a locked element is no longer picked by Select all
    run('all')
    expect(editor.selection).toEqual(['b'])
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(find('a').locked).toBeFalsy()
  })

  it('Unlock unlocks the selection', async () => {
    await open([{ ...box('a', 0, 0), locked: true }])
    editor.select(['a'])
    run('unlock')
    expect(find('a').locked).toBe(false)
  })

  it('Align left, Align top and Align middle move one element to the page', async () => {
    await open([box('a', 300, 200)])
    editor.select(['a'])
    run('al')
    expect(find('a')).toMatchObject({ x: 0, y: 200 })
    run('at')
    expect(find('a')).toMatchObject({ x: 0, y: 0 })
    run('am')
    expect(find('a')).toMatchObject({ x: 0, y: 490 })
  })

  it('Distribute vertically spaces three elements evenly from top to bottom', async () => {
    await open([box('a', 0, 0), box('b', 0, 150), box('c', 0, 600)])
    editor.select(['a', 'b', 'c'])
    run('dv')
    expect([find('a').y, find('b').y, find('c').y]).toEqual([0, 300, 600])
  })
})

describe('page commands', () => {
  it('Delete page removes the current page; the toast’s Undo brings it back with its content', async () => {
    await open([box('a', 0, 0)])
    editor.addPage()
    editor.addElements([box('second', 50, 60)])
    const pages = editor.doc.pages.map((p) => p.id)
    const kept = JSON.stringify(editor.doc.pages[1])
    expect(editor.pageIndex).toBe(1)
    run('delpage')
    expect(editor.doc.pages.map((p) => p.id)).toEqual([pages[0]])
    // the toast says so and offers Undo
    const toast = await vi.waitFor(() => {
      const found = document.querySelector<HTMLButtonElement>('.app-toast-action')
      if (!found) throw new Error('no toast yet')
      return found
    })
    expect(toast.textContent?.trim()).toBe('Undo')
    expect(toast.parentElement!.textContent).toContain('Page deleted')
    toast.click()
    flushSync()
    expect(editor.doc.pages.map((p) => p.id)).toEqual(pages)
    expect(JSON.stringify(editor.doc.pages[1])).toBe(kept)
    // the toast fades out
    expect(document.querySelector('.app-toast')?.classList.contains('show')).toBe(false)
  })

  it('Resize design… opens the Resize dialog, run from the palette', async () => {
    await open([box('a', 0, 0)])
    ui.dialog = 'commands'
    flushSync()
    await tick()
    const input = document.body.querySelector<HTMLInputElement>('[role="dialog"] input')!
    input.value = 'resize design'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    // the command runs on the next frame, once the palette has closed
    await new Promise((resolve) => requestAnimationFrame(resolve))
    flushSync()
    await tick()
    expect(ui.dialog).toBe('resize')
    const dialog = document.body.querySelector<HTMLDialogElement>('dialog')!
    expect(dialog.open).toBe(true)
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Resize design',
    )
    ui.dialog = null
  })
})

describe('view commands', () => {
  it('Zoom out zooms out by the step Zoom in zooms in', async () => {
    await open()
    run('zout')
    expect(editor.zoom).toBeCloseTo(0.8)
    run('zin')
    expect(editor.zoom).toBeCloseTo(1)
  })
})

describe('Show or hide the page strip', () => {
  it('folds and shows the page strip of a design', async () => {
    await open()
    const shown = () => !!document.querySelector('[data-page-strip]')
    const start = shown()
    run('strip')
    expect(shown()).toBe(!start)
    run('strip')
    expect(shown()).toBe(start)
  })

  it('folds and shows the slide rail of a deck on a wide window, as the status bar does', async () => {
    await open([], 'deck')
    const rail = () => !!document.querySelector('[data-slide-rail]')
    const start = rail()
    run('strip')
    expect(rail()).toBe(!start)
    run('strip')
    expect(rail()).toBe(start)
  })
})
