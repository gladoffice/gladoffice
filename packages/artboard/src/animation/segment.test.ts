// SPDX-License-Identifier: Apache-2.0
// Text segmentation for the text effects (docs/spec/motion.md, 9.7).
import { describe, expect, it } from 'vitest'
import { animatedSegments, SEGMENT_SOURCE, segmentText } from './segment'

const words = (text: string, by = 'word') => animatedSegments(text, by).map((s) => s.s)

describe('text segmentation', () => {
  it('text splits into words and graphemes; shaping scripts stay whole; punctuation stays with its word', () => {
    expect(words('Hello, world!')).toEqual(['Hello,', 'world!'])
    expect(words('Hi 👋🏽', 'grapheme')).toEqual(['H', 'i', '👋🏽'])
    expect(words('你好世界', 'grapheme')).toEqual(['你', '好', '世', '界'])
    // Thai has no spaces: words come from the segmenter, and are never split into letters
    expect(words('สวัสดีครับ', 'grapheme')).toEqual(['สวัสดี', 'ครับ'])
    expect(words('مرحبا بالعالم', 'grapheme')).toEqual(['مرحبا', 'بالعالم'])
    expect(words('नमस्ते दुनिया', 'grapheme')).toEqual(['नमस्ते', 'दुनिया'])
    // a Latin word in the same text still splits
    expect(words('مرحبا Ok', 'grapheme')).toEqual(['مرحبا', 'O', 'k'])
    // graphemes of a word share the word's index
    expect(segmentText('ab cd', 'grapheme').map((s) => s.w)).toEqual([0, 0, -1, 1, 1])
  })

  it('the segments are the text again, in logical order (right-to-left text starts at its right)', () => {
    for (const text of ['Hello, world!', 'שלום עולם', '1,250 km\nnext line', '  lead and trail  '])
      for (const by of ['word', 'grapheme', 'line'])
        expect(
          segmentText(text, by)
            .map((s) => s.s)
            .join(''),
        ).toBe(text)
    expect(words('שלום עולם')).toEqual(['שלום', 'עולם'])
  })

  it('the exported segmenter splits as the module does', () => {
    const run = new Function(`return (${SEGMENT_SOURCE})`)() as typeof segmentText
    expect(run('Hello, world! 你好', 'grapheme')).toEqual(
      segmentText('Hello, world! 你好', 'grapheme'),
    )
  })
})
