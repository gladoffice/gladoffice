// SPDX-License-Identifier: Apache-2.0
// The Font viewer's tab (docs/spec/viewers.md, Font): Info, Sample, Glyphs and Save As.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { tick } from 'svelte'
import { decompress } from 'woff2-encoder'
import { afterEach, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const woff2 = new Uint8Array(
  readFileSync(
    join(
      import.meta.dirname,
      '..',
      '..',
      'fonts',
      'hosted',
      'robotomono',
      'b81cd55177300649.woff2',
    ),
  ),
)

function context(file: OfficeFile): EditorContext {
  return {
    file,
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
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick()
}

test('a font shows its info, its glyphs and saves as TTF and WOFF2', async () => {
  const sfnt = new Uint8Array(await decompress(woff2))
  const file: OfficeFile = {
    id: 'f',
    name: 'Mono.ttf',
    bytes: sfnt,
    mimeType: 'font/ttf',
    lastModified: 1,
  }
  container = document.createElement('div')
  document.body.append(container)
  const handle = await mountEditor(container, context(file))
  await settle()
  expect(container.querySelector('.vf-facts')!.textContent).toContain('Roboto Mono')
  const tab = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (b) => b.textContent === name,
    )!
  tab('Sample').click()
  await settle()
  expect(container.querySelectorAll('.vf-sample')).toHaveLength(7)
  tab('Glyphs').click()
  await settle()
  expect(container.querySelector('.vf-block')!.textContent).toBe('Basic Latin')
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  const glyph = container.querySelector<HTMLButtonElement>('.vf-glyph[title="U+0020"]')!
  glyph.click()
  await settle()
  expect(writeText).toHaveBeenCalledWith(' ')
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['ttf', 'woff2'])
  const saved = await handle.save({ format: 'woff2' })
  expect(saved.name).toBe('Mono.woff2')
  expect(new TextDecoder().decode(saved.bytes.subarray(0, 4))).toBe('wOF2')
  handle.dispose()
})

test('a file that is not a font reports the failure in words', async () => {
  const file: OfficeFile = {
    id: 'f',
    name: 'x.ttf',
    bytes: new Uint8Array(40),
    mimeType: 'font/ttf',
    lastModified: 1,
  }
  const ctx = context(file)
  container = document.createElement('div')
  await expect(mountEditor(container, ctx)).rejects.toThrow()
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This file is not a font GladOffice can read.',
    // not a browser limit (platform EditorContext.onOpenFailed)
    false,
  )
})
