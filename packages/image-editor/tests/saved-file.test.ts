// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What `saved` tells the Image tab (docs/spec/image-editor.md, Busy): the file is the shell's,
// and the place the last capture for a Save was read at is saved, never a copy's.
import { fireEvent, waitFor } from '@testing-library/svelte'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { decodeTga } from '../src/formats/tga'
import { mountEditor as mountTab } from '../src/shell.svelte'
import { at, stubBrowser } from './harness'
import { clickPixel, openTab } from './tab-harness'

vi.mock('@gladoffice/fonts', () => ({ ensureFont: vi.fn() }))
// the format worker's answers, on the page (jsdom has no Worker)
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: never) =>
    (await import('../src/formats/formats.worker')).answer(request),
}))

const black = [0, 0, 0, 255]

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("a later copy's capture cannot mark an earlier saved file at its revision", async () => {
  const { handle, canvas } = await openTab()
  clickPixel(canvas, 3, 5)
  const first = await handle.save()
  clickPixel(canvas, 30, 5)
  await nextPaint()
  await handle.save({ copy: true, agent: true })
  await handle.save({ background: true })
  handle.saved!({ ...first }, first.revision)
  const saved = decodeTga((await handle.save()).bytes)
  expect(at(saved, 3, 5)).toEqual(black)
  expect(at(saved, 30, 5)).toEqual(black)
})

it("saved marks the place of the last Save capture, not a later copy's", async () => {
  // two captures of an untouched picture return one array: the place is never found from it
  const { handle, canvas, dirty } = await openTab()
  const second = await handle.save()
  clickPixel(canvas, 3, 5)
  await nextPaint()
  const copy = await handle.save({ copy: true, agent: true })
  expect(copy.bytes).not.toBe(second.bytes)
  handle.saved!({ ...second, id: 'b', name: 'b.tga' }, second.revision)
  await nextPaint()
  expect(dirty.at(-1)).toBe(true)
  const next = await handle.save()
  expect(next.id).toBe('b')
  expect(at(decodeTga(next.bytes), 3, 5)).toEqual(black)
})

it('a saved file becomes the file the next Save writes', async () => {
  // Save As B: the next Save carries B's id, never the first file's
  const { handle, canvas } = await openTab()
  const clean = await handle.save()
  handle.saved!({ ...clean, id: 'b', name: 'b.tga' }, clean.revision)
  expect((await handle.save()).id).toBe('b')
  clickPixel(canvas, 3, 5)
  await nextPaint()
  const next = await handle.save()
  expect(next.id).toBe('b')
  expect(at(decodeTga(next.bytes), 3, 5)).toEqual(black)
})

/** a new, blank picture's tab with its start card, on a stand-in canvas */
async function startCard() {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { putImageData() {}, fillRect() {}, drawImage() {} }
      }
      async convertToBlob(options?: { type?: string }) {
        return new Blob([new Uint8Array([1])], { type: options?.type ?? 'image/png' })
      }
    },
  )
  const container = document.body.appendChild(document.createElement('div'))
  const dirty: boolean[] = []
  const handle = await mountTab(container, {
    platform: {} as Platform,
    lang: 'en',
    onDirty: (unsaved: boolean) => dirty.push(unsaved),
    onTitle() {},
    request() {},
  } as unknown as EditorContext)
  const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
  await waitFor(() => expect($('[data-pe-start-draw]')).not.toBeNull())
  const startDrawing = async () => {
    await fireEvent.input($('[data-pe-start-width]')!, { target: { value: '30' } })
    await fireEvent.input($('[data-pe-start-height]')!, { target: { value: '20' } })
    await fireEvent.click($('[data-pe-start-draw]')!)
    await nextPaint()
  }
  return { handle, dirty, startDrawing }
}

it('a Save captured before Start drawing never marks the new canvas saved', async () => {
  // Codex r9 P2.8: Start drawing changes the picture without an undo step
  const { handle, dirty, startDrawing } = await startCard()
  const before = await handle.save()
  await startDrawing()
  // a change all the same (agent-rpc.md, One save contract)
  expect(dirty.at(-1)).toBe(true)
  handle.saved!({ ...before, id: 'new', name: 'Untitled.png' }, before.revision)
  await nextPaint()
  expect(dirty.at(-1)).toBe(true)
  const next = await handle.save()
  expect(next.bytes).not.toBe(before.bytes)
  handle.dispose()
})

it('a Save after Start drawing writes the new canvas, not the one saved before', async () => {
  // Codex r10 P1.4: the save finished while the start card showed
  const { handle, dirty, startDrawing } = await startCard()
  const before = await handle.save()
  handle.saved!({ ...before, id: 'new', name: 'Untitled.png' }, before.revision)
  await nextPaint()
  expect((await handle.save()).bytes).toBe(before.bytes)
  await startDrawing()
  expect(dirty.at(-1)).toBe(true)
  const next = await handle.save()
  expect(next.bytes).not.toBe(before.bytes)
  expect(next.id).toBe('new')
  handle.dispose()
})

it('an edit undone before Save gives the opened bytes back unencoded', async () => {
  // Codex r15 P2.3: back at the opened place in the history, Save writes the file as it came
  // (a JPEG's EXIF Artist, which the encoder would drop, stays); the undo still counts
  const { handle, canvas } = await openTab()
  const opened = await handle.save()
  clickPixel(canvas, 3, 5)
  await nextPaint()
  expect(handle.undo!()).toBe(true)
  await nextPaint()
  const again = await handle.save()
  expect(again.bytes).toBe(opened.bytes)
  expect(again.revision).toBeGreaterThan(opened.revision!)
})

it('an undo asked while a save encodes changes neither its bytes nor its counter', async () => {
  // Codex r11 (snapshot first): the layers and the counter are read together, at once; an
  // undo asked once the Save has its turn waits behind it in the document's queue (Busy)
  const { handle, canvas, dirty } = await openTab()
  clickPixel(canvas, 3, 5)
  await nextPaint()
  const saving = handle.save()
  handle.undo!()
  const capture = await saving
  await nextPaint()
  expect(at(decodeTga(capture.bytes), 3, 5)).toEqual(black)
  // the undo landed after the capture: a change the save does not hold
  handle.saved!(capture, capture.revision)
  await nextPaint()
  expect(dirty.at(-1)).toBe(true)
  const next = await handle.save()
  expect(next.revision).toBeGreaterThan(capture.revision!)
  expect(at(decodeTga(next.bytes), 3, 5)).not.toEqual(black)
})
