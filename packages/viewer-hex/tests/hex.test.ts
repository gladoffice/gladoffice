// SPDX-License-Identifier: Apache-2.0
// The hex viewer (docs/spec/conversions.md, Unknown files).
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { tick } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { columnAt, digitAt, MAX_SCROLL_HEIGHT, ROW_HEIGHT, row, visibleRows } from '../src/dump'
import { HexEdits } from '../src/edits'
import { mountEditor } from '../src/index'
import { hexReader } from '../src/reader'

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
async function open(bytes: Uint8Array, chosen = false, more: Partial<EditorContext> = {}) {
  container = document.createElement('div')
  document.body.append(container)
  const handle = await mountEditor(container, { ...context(file(bytes)), chosen, ...more })
  for (let i = 0; i < 5; i++) await tick()
  return handle
}

describe('dump', () => {
  test('rows show offset, hex bytes and ASCII', () => {
    const bytes = new Uint8Array([
      ...new TextEncoder().encode('Hello, hex!'),
      0x00,
      0x01,
      0x7f,
      0x80,
      0xff,
      0x20,
      0x41,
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

describe('edits', () => {
  test('an overwritten byte changes no other and leaves the file it opened alone', () => {
    const original = new Uint8Array([1, 2, 3, 4])
    const edits = new HexEdits(original)
    expect(edits.bytes()).toBe(original)
    edits.set(2, 0xff)
    expect([...edits.bytes()]).toEqual([1, 2, 0xff, 4])
    expect([...edits.subarray(1, 3)]).toEqual([2, 0xff])
    expect([...original]).toEqual([1, 2, 3, 4])
  })

  test('undo and redo take one byte at a time, and typing ends the redo', () => {
    const edits = new HexEdits(new Uint8Array([1, 2]))
    edits.set(0, 0xa1)
    edits.set(0, 0xab, true)
    edits.set(1, 0xcd)
    expect(edits.undo()).toBe(1)
    expect(edits.undo()).toBe(0)
    expect([...edits.bytes()]).toEqual([1, 2])
    expect(edits.undo()).toBeUndefined()
    expect(edits.redo()).toBe(0)
    expect([...edits.bytes()]).toEqual([0xab, 2])
    edits.set(1, 0xee)
    expect(edits.redo()).toBeUndefined()
    // every change counts, an undo and a redo too: never back
    expect(edits.rev).toBe(7)
  })

  test('a character of the hex column names its byte', () => {
    for (let column = 0; column < 16; column++) {
      expect(columnAt(digitAt(column))).toBe(column)
      expect(columnAt(digitAt(column) + 1)).toBe(column)
    }
    expect(columnAt(60)).toBe(15)
  })

  test("the agent reads the edited bytes and the opened file's type", async () => {
    const elf = new Uint8Array(32)
    elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1])
    const edits = new HexEdits(elf)
    edits.set(0, 0xaa)
    const reader = hexReader(elf, edits)
    expect(await reader.info()).toMatchObject({ size: 32, type: 'ELF' })
    expect((await reader.read({ part: 'bytes:0', limit: 1000 })).text).toContain('aa 45 4c 46')
  })
})

describe('viewer', () => {
  const press = async (...keys: (string | KeyboardEventInit)[]) => {
    for (const key of keys) {
      const init = typeof key === 'string' ? { key } : key
      container
        .querySelector('.hex-scroll')!
        .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
      await tick()
    }
  }
  const dump = () => container.querySelector('.hex-bytes')!.textContent!.trim()

  test('digits typed overwrite the byte at the cursor, and undo takes them back', async () => {
    const onEdit = vi.fn()
    const handle = await open(new Uint8Array([0x10, 0x20, 0x30]), false, { onEdit })
    await press('ArrowRight', 'a', 'B', 'c')
    expect(dump()).toBe('10 ab c0')
    expect(onEdit.mock.calls).toEqual([[1], [2], [3]])
    const saved = await handle.save()
    expect(saved).toMatchObject({ name: 'data.bin', rev: 3 })
    expect([...saved.bytes]).toEqual([0x10, 0xab, 0xc0])
    // not the opened file's date: the later of two windows' recovery copies stays
    expect(saved.lastModified).toBeGreaterThan(1)
    await press({ key: 'z', ctrlKey: true }, { key: 'z', ctrlKey: true })
    expect(dump()).toBe('10 20 30')
    expect(container.querySelector('[data-hex-at]')!.textContent).toBe('1: 20')
    expect(await handle.redo!()).toBe(true)
    await tick()
    expect(dump()).toBe('10 ab 30')
  })

  test('a file open in another window takes no edit', async () => {
    const onEdit = vi.fn()
    const handle = await open(new Uint8Array([0x10]), false, { onEdit })
    handle.setReadOnly!(true)
    await press('f', 'f')
    expect(dump()).toBe('10')
    handle.setReadOnly!(false)
    await press('f')
    handle.setReadOnly!(true)
    expect(await handle.undo!()).toBe(false)
    expect(dump()).toBe('f0')
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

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
  test('the keys move the cursor by a row, a screen and to either end, and the dump follows', async () => {
    // jsdom lays nothing out: the scroll area is 200 px tall and holds its 1,000 rows
    const rows = 1000
    const sized = (name: 'clientHeight' | 'scrollHeight', value: number) =>
      Object.defineProperty(HTMLElement.prototype, name, {
        configurable: true,
        get(this: HTMLElement) {
          return this.classList.contains('hex-scroll') ? value : 0
        },
      })
    sized('clientHeight', 200)
    sized('scrollHeight', rows * ROW_HEIGHT)
    try {
      const bytes = new Uint8Array(rows * 16).map((_, i) => i & 0xff)
      await open(bytes)
      const scroller = container.querySelector<HTMLElement>('.hex-scroll')!
      const at = () => container.querySelector('[data-hex-at]')!.textContent!.split(':')[0]
      const firstOffset = () => container.querySelector('.hex-offset')!.textContent
      await press('ArrowRight', 'ArrowDown')
      expect(at()).toBe('11')
      // a screen is the rows that fit less one: (200 / 20 - 1) rows
      await press('PageDown')
      expect(at()).toBe('a1')
      // row 10 is the first below the ten on screen
      expect(scroller.scrollTop).toBe(ROW_HEIGHT)
      await press('PageUp', 'ArrowUp')
      expect(at()).toBe('1')
      expect(scroller.scrollTop).toBe(0)
      await press('ArrowLeft')
      expect(at()).toBe('0')
      await press('End')
      expect(scroller.scrollTop).toBe(rows * ROW_HEIGHT)
      // the rows drawn follow: the last row is on screen
      expect(container.textContent).toContain(row(bytes, rows - 1).offset)
      expect(firstOffset()).not.toBe(row(bytes, 0).offset)
      await press('Home')
      expect(scroller.scrollTop).toBe(0)
      expect(firstOffset()).toBe(row(bytes, 0).offset)
      // a modified key is left to the browser
      const ctrl = new KeyboardEvent('keydown', {
        key: 'End',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
      scroller.dispatchEvent(ctrl)
      expect(ctrl.defaultPrevented).toBe(false)
      expect(scroller.scrollTop).toBe(0)
    } finally {
      delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
      delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
    }
  })
})
