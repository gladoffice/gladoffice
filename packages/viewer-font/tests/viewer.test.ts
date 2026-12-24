// SPDX-License-Identifier: Apache-2.0
// The Font viewer's tab (docs/spec/viewers.md, Font): Info, Sample, Glyphs and Save As.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { tick } from 'svelte'
import { decompress } from 'woff2-encoder'
import { afterEach, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'
import { readFont } from '../src/sfnt'
import { collectionOf } from './collection'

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
  // Info brings the facts back in place of the glyphs
  expect(container.querySelector('.vf-facts')).toBeNull()
  tab('Info').click()
  await settle()
  expect(tab('Info').getAttribute('aria-selected')).toBe('true')
  expect(tab('Glyphs').getAttribute('aria-selected')).toBe('false')
  expect(container.querySelector('.vf-facts')!.textContent).toContain('Roboto Mono')
  expect(container.querySelector('.vf-glyph')).toBeNull()
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['ttf', 'woff2'])
  const saved = await handle.save({ format: 'woff2' })
  expect(saved.name).toBe('Mono.woff2')
  expect(new TextDecoder().decode(saved.bytes.subarray(0, 4))).toBe('wOF2')
  // the saved WOFF2 unpacks to the same font
  const reopened = readFont(new Uint8Array(await decompress(saved.bytes)))
  expect(reopened).toMatchObject({ family: 'Roboto Mono', chars: readFont(sfnt).chars })
  handle.dispose()
})

test('the section tabs and the glyphs take the arrow keys, each one Tab stop', async () => {
  const sfnt = new Uint8Array(await decompress(woff2))
  const handle = await opened('Mono.ttf', sfnt, 'font/ttf')
  const key = async (name: string) => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true }),
    )
    await settle()
    return document.activeElement!
  }
  const stops = (what: string) => container.querySelectorAll(`${what}[tabindex="0"]`)
  ;(stops('[role="tab"]')[0] as HTMLElement).focus()
  expect((await key('End')).textContent).toBe('Glyphs')
  ;(document.activeElement as HTMLElement).click()
  await settle()
  expect(stops('[role="tab"]')).toHaveLength(1)
  expect(stops('.vf-glyph')).toHaveLength(1)
  // jsdom has no layout: one glyph a row, the headings between them are passed over
  ;(stops('.vf-glyph')[0] as HTMLElement).focus()
  const glyphs = () => [...container.querySelectorAll('.vf-glyph')]
  const [one, two, three] = glyphs().map((el) => el.getAttribute('aria-label'))
  const label = (el: Element) => el.getAttribute('aria-label')
  expect(label(document.activeElement!)).toBe(one)
  expect(label(await key('ArrowUp'))).toBe(one)
  expect(label(await key('ArrowRight'))).toBe(two)
  expect(label(await key('ArrowDown'))).toBe(three)
  expect(label(await key('ArrowLeft'))).toBe(two)
  expect(stops('.vf-glyph')).toHaveLength(1)
  handle.dispose()
})

test('a font collection opens as its first face and saves that face', async () => {
  const sfnt = new Uint8Array(await decompress(woff2))
  const handle = await opened('Pair.ttc', collectionOf([sfnt, sfnt]), 'font/collection')
  expect(container.querySelector('.vf-facts')!.textContent).toContain('Roboto Mono')
  const ttf = await handle.save({ format: 'ttf' })
  expect(ttf.name).toBe('Pair.ttf')
  expect([...ttf.bytes.subarray(0, 4)]).toEqual([0, 1, 0, 0])
  expect(readFont(ttf.bytes)).toMatchObject({ family: 'Roboto Mono' })
  expect(readFont(ttf.bytes).chars).toEqual(readFont(sfnt).chars)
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

const opened = async (name: string, bytes: Uint8Array, mimeType = 'font/ttf') => {
  container = document.createElement('div')
  document.body.append(container)
  const file: OfficeFile = { id: 'f', name, bytes, mimeType, lastModified: 1 }
  const handle = await mountEditor(container, context(file))
  await settle()
  return handle
}
const tabNamed = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (b) => b.textContent === name,
  )!

test('Save As TTF writes the font unwrapped from its WOFF2, and WOFF2 keeps the file', async () => {
  const handle = await opened('Mono.woff2', woff2, 'font/woff2')
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['ttf', 'woff2'])
  const ttf = await handle.save({ format: 'ttf' })
  expect(ttf.name).toBe('Mono.ttf')
  expect(ttf.mimeType).toBe('font/ttf')
  expect([...ttf.bytes.subarray(0, 4)]).toEqual([0, 1, 0, 0])
  // the same font as the reference decoder reads it (the byte layout may differ)
  const reference = readFont(new Uint8Array(await decompress(woff2)))
  const again = readFont(ttf.bytes)
  expect(again).toMatchObject({ family: 'Roboto Mono', cff: false })
  expect(again.chars).toEqual(reference.chars)
  const kept = await handle.save({ format: 'woff2' })
  expect(kept.bytes.length).toBe(woff2.length)
  expect(kept.bytes.every((byte, i) => byte === woff2[i])).toBe(true)
  handle.dispose()
})

test('a CFF font saves as OTF and as a WOFF2 holding the same OpenType font', async () => {
  const otf = new Uint8Array(
    readFileSync(
      join(import.meta.dirname, '../../../e2e/fixtures/conversion-matrix/viewers/matrix.otf'),
    ),
  )
  const handle = await opened('matrix.otf', otf, 'font/otf')
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['otf', 'woff2'])
  const saved = await handle.save({ format: 'otf' })
  expect(saved.name).toBe('matrix.otf')
  expect(saved.mimeType).toBe('font/otf')
  expect(new TextDecoder().decode(saved.bytes.subarray(0, 4))).toBe('OTTO')
  expect(readFont(saved.bytes)).toMatchObject({ cff: true, chars: readFont(otf).chars })
  const packed = await handle.save({ format: 'woff2' })
  expect(new TextDecoder().decode(packed.bytes.subarray(0, 4))).toBe('wOF2')
  const unpacked = new Uint8Array(await decompress(packed.bytes))
  expect(readFont(unpacked)).toMatchObject({ cff: true, chars: readFont(otf).chars })
  handle.dispose()
})

test('the sample text field changes every sample line', async () => {
  const handle = await opened('Mono.ttf', new Uint8Array(await decompress(woff2)))
  tabNamed('Sample').click()
  await settle()
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Sample text"]')!
  input.value = 'Sphinx of black quartz'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  const lines = [...container.querySelectorAll('.vf-sample')].map((p) => p.textContent)
  expect(lines).toHaveLength(7)
  expect(new Set(lines)).toEqual(new Set(['Sphinx of black quartz']))
  handle.dispose()
})

test("a variable font's axis slider sets the samples' variation", async () => {
  const variable = new Uint8Array(
    await decompress(
      new Uint8Array(
        readFileSync(
          join(import.meta.dirname, '../../fonts/hosted/murecho/a8ea041631545791.woff2'),
        ),
      ),
    ),
  )
  const handle = await opened('Murecho.ttf', variable)
  tabNamed('Sample').click()
  await settle()
  const root = container.querySelector<HTMLElement>('.vf')!
  const weight = readFont(variable).axes.find((a) => a.tag === 'wght')!
  expect(root.style.getPropertyValue('--vf-variation')).toBe(`'wght' ${weight.default}`)
  const slider = [...container.querySelectorAll<HTMLLabelElement>('.vf-axis')]
    .find((l) => l.textContent!.includes(weight.name))!
    .querySelector<HTMLInputElement>('input[type="range"]')!
  slider.value = String(weight.max)
  slider.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  expect(root.style.getPropertyValue('--vf-variation')).toBe(`'wght' ${weight.max}`)
  expect(slider.parentElement!.querySelector('output')!.textContent).toBe(String(weight.max))
  handle.dispose()
})
