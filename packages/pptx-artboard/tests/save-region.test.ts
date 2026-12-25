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

/** an opened deck whose one object is an updating date */
async function datedDeck() {
  vi.useFakeTimers({ now: new Date(2026, 3, 3, 9), toFake: ['Date'] })
  const doc = createDocument({ width: 1920, height: 1080, name: 'T' })
  doc.pages[0]!.elements.push({
    ...createText({ text: '' }),
    field: 'date',
    fieldType: 'datetime1',
  })
  const { bytes } = await exportPptx(doc)
  const opened = await importPptx(bytes)
  const base = { bytes, source: opened.source, snapshot: structuredClone(opened.doc) }
  return { doc: opened.doc, base: base as never }
}

/** a box cut and pasted is written again, with today's date; one only changed keeps its own */
const paste = (box: { id: string }, id: number) => (box.id += id)

const savedDate = (bytes: Uint8Array) =>
  /<a:fld[\s\S]*?<a:t>([^<]*)/.exec(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!))?.[1]

it("the save worker writes a date in the page's Region", async () => {
  vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === 'gladoffice.ui.region' ? 'DE' : null),
  })
  const { doc, base } = await datedDeck()
  const box = doc.pages[0]!.elements[0]!
  paste(box, 0)
  expect(withPageNumber(box as never, 1).text).toBe('3.4.2026')
  const saver = pptxSaver(base, async () => null, savingWorker)
  expect(savedDate((await saver.save(doc)).bytes)).toBe('3.4.2026')
})

it('two saves that overlap each write their own Region', async () => {
  const { doc, base } = await datedDeck()
  const dates: unknown[] = []
  await new Promise<void>((resolve) => {
    const handle = saveHost((message) => {
      dates.push(message.kind === 'saved' ? savedDate(message.bytes) : message)
      if (dates.length === 2) resolve()
    })
    handle({ kind: 'open', base })
    for (const [id, region] of ['DE', 'US'].entries()) {
      const next = structuredClone(doc)
      paste(next.pages[0]!.elements[0]!, id)
      handle({ kind: 'save', id, doc: next, copied: new Map(), region })
    }
  })
  expect(dates).toEqual(['3.4.2026', '4/3/2026'])
})
