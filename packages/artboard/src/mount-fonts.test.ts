// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentFontsLoaded } from './mount'
import { createDocument, createText } from './utils/factory'

const fonts = vi.hoisted(() => ({ declared: [] as string[][], loaded: [] as number[] }))
vi.mock('./fonts/loader', async (actual) => ({
  ...(await actual<typeof import('./fonts/loader')>()),
  ensureDocumentFonts: vi.fn(async (doc: { pages: unknown[] }) => {
    fonts.declared.push([String(doc.pages.length)])
  }),
}))
vi.mock('./keep/measure', () => ({
  loadTextFonts: vi.fn((pages: unknown[]) => {
    fonts.loaded.push(pages.length)
    // a font site that never answers
    return new Promise(() => undefined)
  }),
}))

describe("the document's fonts before the canvas (docs/spec/editors.md, Canvas performance)", () => {
  afterEach(() => vi.useRealTimers())

  it("the canvas waits for every page's fonts, at most a second", async () => {
    vi.useFakeTimers()
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages.push({ ...doc.pages[0]!, id: 'p2', elements: [createText({ text: 'Two' })] })
    let done = false
    void documentFontsLoaded(doc).then(() => (done = true))
    await vi.advanceTimersByTimeAsync(999)
    expect(fonts.declared).toEqual([['2']])
    expect(fonts.loaded).toEqual([2])
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
  })
})
