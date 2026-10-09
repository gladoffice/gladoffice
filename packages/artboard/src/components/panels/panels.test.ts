// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Design editor panels the parity audit found without a test: Text, Layers, the
// status bar and the command palette, driven through the mounted editor.
import type { Platform } from '@gladoffice/platform'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import { createImage, createText } from '../../utils/factory'
import { ui } from '../uiState.svelte'

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

async function open() {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    platform: { settings: { get: async (_: string, d: unknown) => d, set: async () => {} } },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
  } as unknown as ArtboardEditorContext & { platform: Platform }
  const handle = await mountEditor(host, context)
  dispose = () => handle.dispose()
  flushSync()
  const button = (name: string | RegExp) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) => {
      const label = b.getAttribute('aria-label') ?? b.title ?? ''
      const text = b.textContent?.trim() ?? ''
      return typeof name === 'string'
        ? label === name || text === name
        : name.test(label) || name.test(text)
    })
  return { host, button }
}

const elements = () => editor.doc.pages[editor.pageIndex]!.elements

describe('design panels', () => {
  it('the Text panel adds a heading, ready to type', async () => {
    const { button } = await open()
    button('Text')!.click()
    flushSync()
    button(/^Add a heading/)!.click()
    flushSync()
    const added = elements().at(-1)!
    expect(added.type).toBe('text')
    expect(editor.selection).toEqual([added.id])
  })

  it('the Layers panel lists elements and hides and locks them', async () => {
    const { button, host } = await open()
    editor.addElements([
      createText({ id: 'one', text: 'One' }),
      createText({ id: 'two', text: 'Two' }),
    ])
    // a row's buttons act on that row (with nothing else selected)
    editor.clearSelection()
    button('Layers')!.click()
    flushSync()
    expect(host.textContent).toContain('One')
    expect(host.textContent).toContain('Two')
    button('Hide')!.click()
    flushSync()
    expect(elements().filter((el) => el.hidden)).toHaveLength(1)
    button('Lock')!.click()
    flushSync()
    expect(elements().filter((el) => el.locked)).toHaveLength(1)
  })

  it('the status bar shows the page and zooms', async () => {
    const { button, host } = await open()
    expect(host.textContent).toContain('Page 1 / 1')
    const before = editor.zoom
    button('Zoom in')!.click()
    flushSync()
    expect(editor.zoom).toBeCloseTo(Math.min(5, before * 1.2))
    button('Zoom out')!.click()
    flushSync()
    expect(editor.zoom).toBeCloseTo(before)
  })

  it('the command palette finds and runs a command', async () => {
    await open()
    ui.dialog = 'commands'
    flushSync()
    await tick()
    const input = document.body.querySelector<HTMLInputElement>('[role="dialog"] input')!
    input.value = 'add rect'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    // the command runs on the next frame, once the palette has closed
    await new Promise((resolve) => requestAnimationFrame(resolve))
    flushSync()
    expect(elements().at(-1)?.type).toBe('shape')
    expect(ui.dialog).toBeNull()
  })

  it('editor dialogs are named modal dialogs that take focus and give it back', async () => {
    const { button } = await open()
    const opener = button('Resize')!
    opener.focus()
    opener.click()
    flushSync()
    await tick()
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const name = document.getElementById(dialog.getAttribute('aria-labelledby')!)
    expect(name?.textContent).toBe('Resize design')
    expect(dialog.contains(document.activeElement)).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    await tick()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('the image toolbar flips the selected image', async () => {
    const { button } = await open()
    editor.addElements([createImage({ id: 'pic', src: 'data:image/png;base64,iVBORw0KGgo=' })])
    editor.select(['pic'])
    flushSync()
    button('Flip horizontally')!.click()
    flushSync()
    expect(elements().find((el) => el.id === 'pic')).toMatchObject({ flipH: true })
  })

  it('text effects turn a shadow and a highlight on', async () => {
    const { button } = await open()
    editor.addElements([createText({ id: 'title', text: 'Title' })])
    editor.select(['title'])
    flushSync()
    button(/^Effects/)!.click()
    flushSync()
    const toggle = (name: string) =>
      document.body.querySelector<HTMLElement>(`[role="switch"][aria-label="${name}"]`)!
    toggle('Shadow').click()
    flushSync()
    toggle('Highlight').click()
    flushSync()
    const title = elements().find((el) => el.id === 'title') as {
      shadow?: unknown
      backgroundColor?: string
    }
    expect(title.shadow).toBeTruthy()
    expect(title.backgroundColor).toBeTruthy()
  })

  it('the colour picker sets the page background from a hex value', async () => {
    const { button } = await open()
    editor.clearSelection()
    flushSync()
    button('Page background color')!.click()
    flushSync()
    const hex = [...document.body.querySelectorAll<HTMLInputElement>('input')].find((input) =>
      input.value.startsWith('#'),
    )!
    hex.value = '#ff0066'
    hex.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(editor.page.background).toBe('#ff0066')
  })

  it('the font picker searches the self-hosted families and applies one', async () => {
    const { button } = await open()
    editor.addElements([createText({ id: 'title', text: 'Title' })])
    editor.select(['title'])
    flushSync()
    button('Font family')!.click()
    flushSync()
    const search = document.body.querySelector<HTMLInputElement>('input[placeholder^="Search"]')!
    // the virtual list's inner box is as tall as all matching rows
    const listHeight = () =>
      Number.parseFloat(
        search
          .closest('.oab-pop, [class*="shadow"]')!
          .querySelector<HTMLElement>('.oab-scroll > div[style*="position: relative"]')!.style
          .height,
      )
    const all = listHeight()
    search.value = 'noto serif'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(listHeight()).toBeLessThan(all)
    expect(listHeight()).toBeGreaterThan(0)
    const first = [...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      /noto serif/i.test(b.textContent ?? ''),
    )!
    first.click()
    flushSync()
    const family = (elements().find((el) => el.id === 'title') as { fontFamily?: string })
      .fontFamily
    expect(family?.toLowerCase()).toContain('noto serif')
  })
})
