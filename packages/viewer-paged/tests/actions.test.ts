// SPDX-License-Identifier: Apache-2.0
// The DjVu & XPS viewer's buttons and keys (docs/spec/viewers.md, Fixed-page documents ›
// Page view), on the viewer mounted with a fake document.
import { tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../src/index'
import { fakeDocument } from './fixtures'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

vi.mock('../src/paged', async (original) => ({
  ...(await original<typeof import('../src/paged')>()),
  openPaged: async () => fakeDocument(5),
}))

const file = {
  id: 'f',
  name: 'scan.djvu',
  bytes: new TextEncoder().encode('AT&TFORM'),
  mimeType: 'image/vnd.djvu',
  lastModified: 0,
} as OfficeFile

let container: HTMLElement
afterEach(() => {
  container?.remove()
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
})

/** the viewer, its scroll area 832 × 600 (jsdom lays nothing out) */
async function open() {
  for (const [name, value] of [
    ['clientWidth', 832],
    ['clientHeight', 600],
  ] as const)
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('pv-scroll') ? value : 0
      },
    })
  container = document.createElement('div')
  document.body.append(container)
  const context = {
    file,
    lang: 'en',
    onDirty() {},
    onTitle() {},
    onOpenFailed() {},
    exportFile: async () => {},
  } as unknown as EditorContext
  const handle = await mountEditor(container, context)
  await tick()
  const q = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector)!
  const scroller = q('.pv-scroll')
  const field = q<HTMLInputElement>('[data-pv-page]')
  const width = () => parseFloat(q('.pv-page').style.width)
  const key = async (init: KeyboardEventInit) => {
    scroller.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
    )
    await tick()
  }
  const click = async (selector: string) => {
    q<HTMLButtonElement>(selector).click()
    await tick()
  }
  return { handle, scroller, field, width, key, click }
}

describe('paged viewer controls', () => {
  it('Previous and Next page move one page and stop at the ends', async () => {
    const { field, click } = await open()
    expect(field.value).toBe('1')
    await click('[data-pv-prev]')
    expect(field.value).toBe('1')
    await click('[data-pv-next]')
    await click('[data-pv-next]')
    expect(field.value).toBe('3')
    await click('[data-pv-prev]')
    expect(field.value).toBe('2')
  })

  it('the page field goes to the page typed on Enter or change, and puts back a bad value', async () => {
    const { field, scroller } = await open()
    const top = (page: number) =>
      parseFloat(container.querySelectorAll<HTMLElement>('.pv-page')[page - 1]!.style.top)
    const type = async (value: string, how: 'Enter' | 'change') => {
      field.value = value
      if (how === 'Enter')
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      else field.dispatchEvent(new Event('change', { bubbles: true }))
      await tick()
    }
    await type('4', 'Enter')
    expect(field.value).toBe('4')
    // the view scrolled to page 4: it sits below page 3 at the top
    expect(scroller.scrollTop).toBeGreaterThan(top(3))
    expect(scroller.scrollTop).toBeLessThanOrEqual(top(4))
    await type('2', 'change')
    expect(field.value).toBe('2')
    expect(scroller.scrollTop).toBeLessThanOrEqual(top(2))
    expect(scroller.scrollTop).toBeGreaterThan(top(1))
    // out of range clamps; not a number puts the current page back
    await type('99', 'Enter')
    expect(field.value).toBe('5')
    await type('abc', 'Enter')
    expect(field.value).toBe('5')
  })

  it('Page Up goes back a page', async () => {
    const { field, key } = await open()
    await key({ key: 'End' })
    expect(field.value).toBe('5')
    await key({ key: 'PageUp' })
    expect(field.value).toBe('4')
    await key({ key: 'PageUp' })
    expect(field.value).toBe('3')
  })

  it('Zoom in and Zoom out step the scale and leave Fit width; Fit width comes back', async () => {
    const { width, click, field } = await open()
    const fitted = width()
    const fit = () => container.querySelector('[data-pv-fit]')!.getAttribute('aria-pressed')
    expect(fit()).toBe('true')
    await click('[data-pv-zoom-in]')
    expect(fit()).toBe('false')
    const bigger = width()
    expect(bigger).toBeGreaterThan(fitted)
    await click('[data-pv-zoom-out]')
    await click('[data-pv-zoom-out]')
    expect(width()).toBeLessThan(bigger)
    expect(width()).toBeLessThan(fitted)
    await click('[data-pv-fit]')
    expect(fit()).toBe('true')
    expect(width()).toBe(fitted)
    expect(field.value).toBe('1')
  })

  it('Ctrl+minus zooms out and Ctrl+plus zooms back in', async () => {
    const { width, key } = await open()
    const fitted = width()
    await key({ key: '-', ctrlKey: true })
    const smaller = width()
    expect(smaller).toBeLessThan(fitted)
    await key({ key: '-', metaKey: true })
    expect(width()).toBeLessThan(smaller)
    await key({ key: '=', ctrlKey: true })
    expect(width()).toBe(smaller)
    // without Ctrl or ⌘ the minus key is the browser's
    const plain = new KeyboardEvent('keydown', { key: '-', bubbles: true, cancelable: true })
    container.querySelector('.pv-scroll')!.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(false)
  })
})
