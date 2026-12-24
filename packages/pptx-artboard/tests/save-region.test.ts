// SPDX-License-Identifier: Apache-2.0
// The save worker writes an updating date as the page shows it (docs/spec/pptx-mapping.md)
import { afterEach, expect, it, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createText, withPageNumber } from '@gladoffice/artboard/model'
import type { FromSaver, ToSaver } from '@gladoffice/artboard/pptx-saver'
import { exportPptx, importPptx } from '../src/index'
import { saveHost } from '../src/pptxSaveHost'
import { pptxSaver } from '../../artboard/src/pptx/pptxSaver'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** a worker's realm: the browser's language, no storage and no page */
function savingWorker() {
  const listeners = new Map<string, (event: { data: FromSaver }) => void>()
  const handle = saveHost((data) => listeners.get('message')!({ data }))
  return {
    addEventListener: (type: string, listener: (event: { data: FromSaver }) => void) =>
      listeners.set(type, listener),
    postMessage: (message: ToSaver) => {
      // the page has read its Region by now; what runs from here is the worker's
      if (message.kind === 'save') vi.stubGlobal('localStorage', undefined)
      handle(message)
    },
    terminate: () => {},
  } as unknown as Worker
}

it("the save worker writes a date in the page's Region", async () => {
  vi.useFakeTimers({ now: new Date(2026, 3, 3, 9), toFake: ['Date'] })
  vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === 'gladoffice.ui.region' ? 'DE' : null),
  })
  const doc = createDocument({ width: 1920, height: 1080, name: 'T' })
  doc.pages[0]!.elements.push({
    ...createText({ text: '' }),
    field: 'date',
    fieldType: 'datetime1',
  })
  const { bytes } = await exportPptx(doc)
  const opened = await importPptx(bytes)
  const base = { bytes, source: opened.source, snapshot: structuredClone(opened.doc) }
  const box = opened.doc.pages[0]!.elements[0]!
  box.x += 10
  expect(withPageNumber(box as never, 1).text).toBe('3.4.2026')
  const saver = pptxSaver(base as never, async () => null, savingWorker)
  const saved = await saver.save(opened.doc)
  const slide = strFromU8(unzipSync(saved.bytes)['ppt/slides/slide1.xml']!)
  expect(/<a:fld[\s\S]*?<a:t>([^<]*)/.exec(slide)?.[1]).toBe('3.4.2026')
})
