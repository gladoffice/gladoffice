// SPDX-License-Identifier: Apache-2.0
// Book chapters stay in foliate-js's frames without allow-scripts (docs/spec/viewers.md,
// Security): a script in a book never runs, even one that makes no network request.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeEpub } from '../src/epub-write'
import { makeBook } from '../src/foliate'
import { sampleBook, sampleCbz } from './fixtures'

// what the renderers' constructors use and jsdom lacks
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)
vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}))

afterEach(() => vi.restoreAllMocks())

/** the frames a renderer makes while `open` runs: its shadow root is closed */
async function framesOf(tag: string, file: File, open: (el: any, book: any) => unknown) {
  const frames: HTMLIFrameElement[] = []
  const create = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((name: string, options?: unknown) => {
    const el = create(name, options as ElementCreationOptions)
    if (name === 'iframe') frames.push(el as HTMLIFrameElement)
    return el
  }) as typeof document.createElement)
  const book = await makeBook(file)
  const el = create(tag)
  document.body.append(el)
  void Promise.resolve(open(el, book)).catch(() => {})
  await vi.waitFor(() => expect(frames.length).toBeGreaterThan(0))
  return frames
}

describe('book frames', () => {
  it('book chapters stay in foliate-js frames without allow-scripts', async () => {
    await import('../src/vendor/foliate-js/paginator.js')
    const bytes = writeEpub(sampleBook())
    const frames = await framesOf(
      'foliate-paginator',
      new File([bytes.slice()], 'book.epub', { type: 'application/epub+zip' }),
      (el, book) => {
        el.open(book)
        return el.goTo({ index: 0 })
      },
    )
    for (const frame of frames) expect(frame.getAttribute('sandbox')).toBe('allow-same-origin')
  })

  it('comic and fixed-layout pages stay in frames without allow-scripts', async () => {
    await import('../src/vendor/foliate-js/fixed-layout.js')
    const frames = await framesOf(
      'foliate-fxl',
      new File([sampleCbz().slice()], 'comic.cbz'),
      (el, book) => {
        el.open(book)
        return el.goTo({ index: 0 })
      },
    )
    for (const frame of frames) expect(frame.getAttribute('sandbox')).toBe('allow-same-origin')
  })
})
