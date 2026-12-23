// SPDX-License-Identifier: Apache-2.0
// The Archive viewer's tree controls (docs/spec/viewers.md, Archive): the filter, the sort
// columns, folding, selecting with the mouse and the keys, and Extract of the chosen rows.
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { tick } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

let container: HTMLElement
afterEach(() => {
  container?.remove()
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
})
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function open(bytes: Uint8Array, name = 'pack.zip') {
  // jsdom lays nothing out: the list is three rows tall
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('va-list') ? 3 * 28 : 0
    },
  })
  const ctx: EditorContext = {
    file: { id: 'f', name, bytes, mimeType: 'application/zip', lastModified: 1 } as OfficeFile,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
    openNew: vi.fn(),
  }
  container = document.createElement('div')
  document.body.append(container)
  await mountEditor(container, ctx)
  await settle()
  const list = container.querySelector<HTMLElement>('.va-list')!
  const labels = () =>
    [...container.querySelectorAll('.va-entry .va-label')].map((l) => l.textContent)
  const row = (label: string) =>
    [...container.querySelectorAll<HTMLElement>('.va-entry')].find(
      (r) => r.querySelector('.va-label')!.textContent === label,
    )!
  const selected = () =>
    [...container.querySelectorAll('.va-entry[aria-selected="true"] .va-label')].map(
      (l) => l.textContent,
    )
  const active = () => container.querySelector('.va-entry.active .va-label')?.textContent
  const key = async (k: string) => {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
    list.dispatchEvent(event)
    await settle()
    return event.defaultPrevented
  }
  const button = (text: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === text,
    )!
  return { ctx, list, labels, row, selected, active, key, button }
}

const tree = zipSync({
  'docs/readme.txt': strToU8('Hello'),
  'docs/x.txt': strToU8('X'),
  'b.txt': strToU8('B'),
  'c.txt': strToU8('C'),
})

describe('archive tree', () => {
  test('the filter shows the matching files by their paths, or says nothing matches', async () => {
    const { labels } = await open(tree)
    expect(labels()).toEqual(['docs', 'readme.txt', 'x.txt', 'b.txt', 'c.txt'])
    const input = container.querySelector<HTMLInputElement>('.va-filter')!
    input.value = 'READ'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(labels()).toEqual(['docs/readme.txt'])
    input.value = 'nothing'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(labels()).toEqual([])
    expect(container.querySelector('.va-empty')!.textContent).toBe('No entries match.')
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(labels()).toHaveLength(5)
  })

  test('each column sorts its way, a second click the other way, folders first', async () => {
    const at = (year: number) => new Date(year, 5, 1, 12)
    const bytes = zipSync({
      // stored: packed is its size; b is large but packs small
      'a.txt': [strToU8('a'.repeat(300)), { level: 0, mtime: at(2024) }],
      'b.txt': [strToU8('b'.repeat(500)), { level: 9, mtime: at(2022) }],
      'c.txt': [strToU8('c'.repeat(200)), { level: 0, mtime: at(2023) }],
      'z/inner.txt': [strToU8('z'), { level: 0, mtime: at(2021) }],
    })
    const { labels } = await open(bytes)
    const sort = async (label: string) => {
      ;[...container.querySelectorAll<HTMLButtonElement>('.va-sort')]
        .find((b) => b.textContent!.startsWith(label))!
        .click()
      await settle()
    }
    const files = () => labels().filter((l) => l !== 'z' && l !== 'inner.txt')
    expect(labels()[0]).toBe('z')
    expect(files()).toEqual(['a.txt', 'b.txt', 'c.txt'])
    await sort('Name')
    expect(files()).toEqual(['c.txt', 'b.txt', 'a.txt'])
    expect(labels()[0]).toBe('z')
    await sort('Size')
    expect(files()).toEqual(['c.txt', 'a.txt', 'b.txt'])
    await sort('Size')
    expect(files()).toEqual(['b.txt', 'a.txt', 'c.txt'])
    await sort('Packed')
    expect(files()).toEqual(['b.txt', 'c.txt', 'a.txt'])
    await sort('Packed')
    expect(files()).toEqual(['a.txt', 'c.txt', 'b.txt'])
    await sort('Modified')
    expect(files()).toEqual(['b.txt', 'c.txt', 'a.txt'])
    await sort('Modified')
    expect(files()).toEqual(['a.txt', 'c.txt', 'b.txt'])
    expect(container.querySelector('.va-sort [aria-hidden]')!.textContent).toBe(' ↓')
  })

  test("a folder's arrow folds and unfolds it", async () => {
    const { labels, row } = await open(tree)
    row('docs').querySelector<HTMLButtonElement>('.va-fold')!.click()
    await settle()
    expect(labels()).toEqual(['docs', 'b.txt', 'c.txt'])
    expect(row('docs').getAttribute('aria-expanded')).toBe('false')
    row('docs').querySelector<HTMLButtonElement>('.va-fold')!.click()
    await settle()
    expect(labels()).toEqual(['docs', 'readme.txt', 'x.txt', 'b.txt', 'c.txt'])
  })

  test('a click selects one row, Ctrl+click adds or removes; Extract saves the chosen files', async () => {
    const { ctx, row, selected, button } = await open(tree)
    expect(button('Extract').disabled).toBe(true)
    row('readme.txt').click()
    await settle()
    expect(selected()).toEqual(['readme.txt'])
    row('b.txt').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    row('c.txt').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }))
    await settle()
    expect(selected()).toEqual(['readme.txt', 'b.txt', 'c.txt'])
    row('c.txt').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    await settle()
    expect(selected()).toEqual(['readme.txt', 'b.txt'])
    // without a folder picker the chosen files come as one zip, x.txt and c.txt left out
    button('Extract').click()
    await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalledTimes(1))
    const saved = vi.mocked(ctx.exportFile).mock.calls[0]![0]
    expect(saved.name).toBe('pack.zip')
    expect(Object.keys(unzipSync(saved.bytes)).sort()).toEqual(['b.txt', 'docs/readme.txt'])
    // a plain click starts again; one file is saved as itself
    row('x.txt').click()
    await settle()
    expect(selected()).toEqual(['x.txt'])
    button('Extract').click()
    await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalledTimes(2))
    const one = vi.mocked(ctx.exportFile).mock.calls[1]![0]
    expect(one.name).toBe('x.txt')
    expect(new TextDecoder().decode(one.bytes)).toBe('X')
    // a chosen folder brings all of its files
    row('docs').click()
    await settle()
    button('Extract').click()
    await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalledTimes(3))
    const folder = vi.mocked(ctx.exportFile).mock.calls[2]![0]
    expect(Object.keys(unzipSync(folder.bytes)).sort()).toEqual(['docs/readme.txt', 'docs/x.txt'])
  })

  test('the keys move, fold, unfold, go to the parent and toggle the selection', async () => {
    const { key, active, selected, labels, row } = await open(tree)
    expect(active()).toBe('docs')
    await key('ArrowDown')
    expect(active()).toBe('readme.txt')
    expect(selected()).toEqual(['readme.txt'])
    await key('ArrowDown')
    expect(active()).toBe('x.txt')
    await key('ArrowUp')
    expect(active()).toBe('readme.txt')
    // ArrowLeft on a file inside a folder goes to the folder; on an open folder folds it
    await key('ArrowLeft')
    expect(active()).toBe('docs')
    await key('ArrowLeft')
    expect(labels()).toEqual(['docs', 'b.txt', 'c.txt'])
    // ArrowRight unfolds a folded folder, and does nothing on an open one
    await key('ArrowRight')
    expect(labels()).toHaveLength(5)
    expect(await key('ArrowRight')).toBe(false)
    // a screen is the rows in sight less one: two rows here
    await key('PageDown')
    expect(active()).toBe('x.txt')
    await key('PageDown')
    expect(active()).toBe('c.txt')
    await key('PageUp')
    expect(active()).toBe('x.txt')
    await key('Home')
    expect(active()).toBe('docs')
    await key('End')
    expect(active()).toBe('c.txt')
    expect(selected()).toEqual(['c.txt'])
    // Space takes the active row out of the selection, or adds it, keeping the rest
    await key('Home')
    expect(selected()).toEqual(['docs'])
    row('b.txt').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    await settle()
    expect(active()).toBe('b.txt')
    await key(' ')
    expect(selected()).toEqual(['docs'])
    await key(' ')
    expect(selected()).toEqual(['docs', 'b.txt'])
  })
})
