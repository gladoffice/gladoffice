// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What `saved` tells the Image tab (docs/spec/image-editor.md, Busy): the file is the shell's,
// and only a capture the editor knows by its id marks its revision saved.
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { decodeTga } from '../src/formats/tga'
import { at, stubBrowser } from './harness'
import { clickPixel, openTab } from './tab-harness'

vi.mock('@gladoffice/fonts', () => ({ ensureFont: vi.fn() }))
// the format worker's answers, on the page (jsdom has no Worker)
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: never) =>
    (await import('../src/formats/formats.worker')).answer(request),
}))

const black = [0, 0, 0, 255]
const white = [255, 255, 255, 255]

beforeEach(stubBrowser)
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('a later capture cannot mark an earlier saved file at its revision', async () => {
  const { handle, canvas } = await openTab()
  clickPixel(canvas, 3, 5)
  const first = await handle.save({ capture: 'first' })
  clickPixel(canvas, 30, 5)
  await nextPaint()
  await handle.save({ background: true })
  handle.saved!({ ...first }, 'first')
  const saved = decodeTga((await handle.save()).bytes)
  expect(at(saved, 3, 5)).toEqual(black)
  expect(at(saved, 30, 5)).toEqual(black)
})

it('a saved file the editor did not capture marks nothing saved', async () => {
  // an outside agent's save of an earlier capture, its bytes rebuilt by the shell
  const { handle, canvas } = await openTab()
  clickPixel(canvas, 3, 5)
  const first = await handle.save()
  clickPixel(canvas, 30, 5)
  await nextPaint()
  handle.saved!({ ...first, bytes: first.bytes.slice() })
  const saved = decodeTga((await handle.save()).bytes)
  expect(at(saved, 3, 5)).toEqual(black)
  expect(at(saved, 30, 5)).toEqual(black)
})

it('a saved file the editor cannot match leaves every state a change, Undo included', async () => {
  // Codex r8: a stroke on A, its capture written as B and a mark the editor cannot match;
  // Undo back to the opening picture is still a change, as B holds the stroke
  const { handle, canvas, dirty } = await openTab()
  clickPixel(canvas, 3, 5)
  await nextPaint()
  const stroke = await handle.save({ capture: 'stroke' })
  handle.saved!({ ...stroke, id: 'b', name: 'b.tga', bytes: stroke.bytes.slice() }, 'other')
  await nextPaint()
  expect(handle.undo!()).toBe(true)
  await nextPaint()
  expect(dirty.at(-1)).toBe(true)
  const saved = await handle.save()
  expect(saved.id).toBe('b')
  expect(at(decodeTga(saved.bytes), 3, 5)).toEqual(white)
})

it('Undo after a matched outside save is a change', async () => {
  const { handle, canvas, dirty } = await openTab()
  clickPixel(canvas, 3, 5)
  await nextPaint()
  const stroke = await handle.save({ capture: 'stroke', copy: true, agent: true })
  handle.saved!({ ...stroke, id: 'b', name: 'b.tga', bytes: stroke.bytes.slice() }, 'stroke')
  await nextPaint()
  expect(dirty.at(-1)).toBe(false)
  handle.undo!()
  await nextPaint()
  expect(dirty.at(-1)).toBe(true)
})

it("a clean Save after an outside save never writes the first file's bytes", async () => {
  // Codex r8: the bytes the picture opened from (with A's metadata) are A's alone
  const { handle } = await openTab()
  const opened = await handle.save({ capture: 'opened' })
  handle.saved!({ ...opened, id: 'b', name: 'b.tga', bytes: opened.bytes.slice() })
  await nextPaint()
  const next = await handle.save()
  expect(next.id).toBe('b')
  expect(next.bytes).not.toBe(opened.bytes)
  expect(at(decodeTga(next.bytes), 20, 15)).toEqual(white)
})

it("a clean Save after a matched outside save writes that capture's bytes", async () => {
  // an agent's capture in the tab's own format, encoded afresh, then written as B
  const { handle } = await openTab()
  const opened = (await handle.save()).bytes
  const fresh = await handle.save({ capture: 'fresh', format: 'tga', agent: true, copy: true })
  expect(fresh.bytes).not.toBe(opened)
  handle.saved!({ ...fresh, id: 'b', name: 'b.tga' }, 'fresh')
  await nextPaint()
  const next = await handle.save()
  expect(next.id).toBe('b')
  expect(next.bytes).toBe(fresh.bytes)
})

it('two captures of a clean picture with one array are told apart by their ids', async () => {
  // Codex r8: the second capture of an untouched picture returns the same array
  const { handle, canvas, dirty } = await openTab()
  const first = await handle.save({ capture: 'first', copy: true, agent: true })
  const second = await handle.save({ capture: 'second' })
  expect(second.bytes).toBe(first.bytes)
  clickPixel(canvas, 3, 5)
  await nextPaint()
  handle.saved!({ ...first, id: 'b', name: 'b.tga' }, 'first')
  await nextPaint()
  // B holds the clean picture: the stroke is still a change, and the next Save encodes it
  expect(dirty.at(-1)).toBe(true)
  const next = await handle.save()
  expect(next.id).toBe('b')
  expect(at(decodeTga(next.bytes), 3, 5)).toEqual(black)
})

it('a saved file the editor did not capture still becomes the file the next Save writes', async () => {
  // an outside agent wrote B; the next Save must never carry the first file's id
  const { handle, canvas } = await openTab()
  const clean = await handle.save()
  handle.saved!({ ...clean, id: 'b', name: 'b.tga', bytes: clean.bytes.slice() })
  expect((await handle.save()).id).toBe('b')
  clickPixel(canvas, 3, 5)
  await nextPaint()
  const next = await handle.save()
  expect(next.id).toBe('b')
  expect(at(decodeTga(next.bytes), 3, 5)).toEqual(black)
})
