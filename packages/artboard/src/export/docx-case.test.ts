// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The letter case of a Word export (docs/spec/design-docx-export.md, Characters).
import { expect, it, vi } from 'vitest'
import type { TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { readDocxPages } from './docx'

vi.mock('modern-screenshot', () => ({
  domToCanvas: async () => ({
    width: 1,
    height: 1,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4) }) }),
    toBlob: (done: (b: Blob | null) => void) => done(null),
  }),
}))
vi.mock('@gladoffice/fonts/picture', () => ({ pictureFonts: () => async () => false }))

it('the Word export writes text in the case the page shows, a word across two styles as one', async () => {
  // jsdom lays nothing out: the page is 800 × 600 px and every character 10 px wide
  const rect = (left: number, width: number, height: number) =>
    ({ left, top: 0, width, height, right: left + width, bottom: height }) as DOMRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(0, 800, 600))
  Range.prototype.getBoundingClientRect = function (this: Range) {
    return rect(this.startOffset * 10, 10, 20)
  }
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
  globalThis.CSS ??= { escape: (s: string) => s } as typeof CSS
  HTMLCanvasElement.prototype.getContext = (() => ({
    measureText: () => ({ fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
  })) as never

  const read = async (over: Partial<TextElement>) => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements = [createText(over)]
    const { pages } = await readDocxPages(doc)
    return String.fromCodePoint(...pages[0]!.chars.map((c) => c.code)).trim()
  }
  expect(await read({ text: "don't shout", textTransform: 'capitalize' })).toBe("Don't Shout")
  expect(await read({ text: 'LOUD', textTransform: 'lowercase' })).toBe('loud')
  const textTransform = 'capitalize' as const
  const runs = [
    { text: 'sh', textTransform },
    { text: 'out loud', textTransform, color: '#ff0000' },
  ]
  expect(await read({ text: 'shout loud', paragraphs: [{ runs }] })).toBe('Shout Loud')
})
