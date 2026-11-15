// SPDX-License-Identifier: Apache-2.0
// The hex viewer (docs/spec/conversions.md, Unknown files).
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { tick } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { MAX_SCROLL_HEIGHT, ROW_HEIGHT, row, visibleRows } from '../src/dump'
import { mountEditor } from '../src/index'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const file = (bytes: Uint8Array, name = 'data.bin'): OfficeFile => ({
  id: 'h',
  name,
  bytes,
  mimeType: '',
  lastModified: 1,
})
function context(opened: OfficeFile): EditorContext {
  return {
    file: opened,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
  }
}

let container: HTMLElement
afterEach(() => container?.remove())
async function open(bytes: Uint8Array, chosen = false) {
  container = document.createElement('div')
  document.body.append(container)
  const handle = await mountEditor(container, { ...context(file(bytes)), chosen })
  for (let i = 0; i < 5; i++) await tick()
  return handle
}

describe('dump', () => {
  test('rows show offset, hex bytes and ASCII', () => {
    const bytes = new Uint8Array([
      ...new TextEncoder().encode('Hello, hex!'),
      0x00, 0x01, 0x7f, 0x80, 0xff, 0x20, 0x41,
    ])
    expect(row(bytes, 0)).toEqual({
      offset: '00000000',
      hex: '48 65 6c 6c 6f 2c 20 68  65 78 21 00 01 7f 80 ff',
      ascii: 'Hello, hex!.....',
    })
    // the last row is short: the hex column keeps its width so ASCII lines up
    expect(row(bytes, 1)).toEqual({
      offset: '00000010',
      hex: '20 41' + ' '.repeat(43),
      ascii: ' A',
    })
  })

  test('a file taller than the scroll area scrolls through it proportionally', () => {
    const rows = 4 * 1024 * 1024 // 64 MiB
    const viewport = 600
    const end = visibleRows(MAX_SCROLL_HEIGHT - viewport, viewport, rows)
    expect(end.first + end.count).toBe(rows)
    const start = visibleRows(0, viewport, rows)
    expect(start).toMatchObject({ first: 0, top: 0 })
    expect(start.count).toBeLessThan(viewport / ROW_HEIGHT + 12)
  })
})

describe('viewer', () => {
  test('only the visible rows are rendered for a large file', async () => {
    const bytes = new Uint8Array(8 * 1024 * 1024)
    for (let i = 0; i < bytes.length; i += 4096) bytes[i] = i & 0xff
    await open(bytes)
    const rendered = container.querySelectorAll('[data-hex-row]').length
    expect(rendered).toBeGreaterThan(0)
    expect(rendered).toBeLessThan(100)
    const spacer = container.querySelector<HTMLElement>('.hex-spacer')!
    expect(spacer.style.height).toBe(`${MAX_SCROLL_HEIGHT}px`)
  })

  test('the notice shows the size and the detected type', async () => {
    const elf = new Uint8Array(2048)
    elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1])
    await open(elf)
    const notice = container.querySelector('[data-hex-notice]')!.textContent!
    expect(notice).toContain('This format cannot be opened; shown as hex')
    expect(notice).toContain('2.0 kB')
    expect(notice).toContain('Type: ELF')
    container.remove()
    await open(new Uint8Array([0x00, 0x13, 0x37]))
    const unknown = container.querySelector('[data-hex-notice]')!.textContent!
    expect(unknown).toContain('3 byte')
    expect(unknown).toContain('Type: Unknown')
  })

  test('a file the user chose to open as hex shows only its size and type', async () => {
    const png = new Uint8Array(2048)
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    await open(png, true)
    const notice = container.querySelector('[data-hex-notice]')!.textContent!
    expect(notice).not.toContain('cannot be opened')
    expect(notice).toContain('2.0 kB')
    expect(notice).toContain('Type: PNG')
  })

  test('the hex viewer offers no Save As formats', async () => {
    const original = new Uint8Array([1, 2, 3])
    const handle = await open(original)
    expect(handle.saveFormats?.()).toEqual([])
    // a save without a format hands back the file untouched
    expect((await handle.save()).bytes).toBe(original)
  })
})
