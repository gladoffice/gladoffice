// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'

import {
  looksLikeMarkdown,
  markdownPasteHtml,
  markdownPasteHtmlOffThread,
} from '@gladoffice/docs-core/editor/markdown-paste'
import { MARKUP_LIMITS } from '@gladoffice/markdown-docx/off-thread'

describe('looksLikeMarkdown', () => {
  it('recognizes unambiguous constructs on their own', () => {
    expect(looksLikeMarkdown('## Heading\n\nBody text.')).toBe(true)
    expect(looksLikeMarkdown('```js\nconsole.log(1)\n```')).toBe(true)
    expect(looksLikeMarkdown('See [the docs](https://example.com) for details.')).toBe(true)
    expect(looksLikeMarkdown('This is **important** to know.')).toBe(true)
    expect(looksLikeMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |')).toBe(true)
  })

  it('requires repetition for list and quote markers', () => {
    expect(looksLikeMarkdown('- one item only')).toBe(false)
    expect(looksLikeMarkdown('- one\n- two')).toBe(true)
    expect(looksLikeMarkdown('1. first\n2. second')).toBe(true)
    expect(looksLikeMarkdown('> single quoted line')).toBe(false)
    expect(looksLikeMarkdown('> line one\n> line two')).toBe(true)
  })

  it('does not treat Python dunder identifiers as bold markers', () => {
    expect(looksLikeMarkdown('def __init__(self):\n    self.__name__ = "x"')).toBe(false)
    expect(looksLikeMarkdown('call __main__ before __exit__ runs')).toBe(false)
  })

  it('leaves ordinary prose alone', () => {
    expect(looksLikeMarkdown('Meeting notes from Monday.\nBudget is $100.')).toBe(false)
    expect(looksLikeMarkdown('Use the # channel for questions.')).toBe(false)
    expect(looksLikeMarkdown('1. A single numbered sentence.')).toBe(false)
    expect(looksLikeMarkdown('a * b * c = abc')).toBe(false)
  })
})

describe('markdownPasteHtml', () => {
  it('converts headings, emphasis, lists, and code fences', async () => {
    const html = await markdownPasteHtml('## Title\n\nSome **bold** text.\n\n- one\n- two')
    expect(html).toContain('<h2>')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<ul>')
    expect(html).toContain('<li>one</li>')
    const fenced = await markdownPasteHtml('```\nlet x = 1\n```')
    expect(fenced).toContain('<pre><code>')
  })

  it('normalizes Windows line endings before conversion', async () => {
    const html = await markdownPasteHtml('# A\r\n\r\n- x\r\n- y')
    expect(html).toContain('<h1>')
    expect(html).toContain('<li>y</li>')
  })

  it('returns null for plain prose so the literal paste path runs', async () => {
    expect(await markdownPasteHtml('Just an ordinary sentence.')).toBeNull()
    expect(await markdownPasteHtml('Line one.\nLine two.')).toBeNull()
  })

  it('converts GFM tables', async () => {
    const html = await markdownPasteHtml('| A | B |\n| --- | --- |\n| 1 | 2 |')
    expect(html).toContain('<table border="1">')
    expect(html).toContain('<td>1</td>')
  })
})

describe('markdownPasteHtmlOffThread', () => {
  it('gives what the page parse gave', async () => {
    for (const text of [
      '## Title\n\nSome **bold** text.\n\n- one\n- two',
      '| A | B |\n| --- | --- |\n| 1 | 2 |',
      '# A\r\n\r\n- x\r\n- y',
      'Just an ordinary sentence.',
    ])
      expect(await markdownPasteHtmlOffThread(text)).toBe(await markdownPasteHtml(text))
  })

  it('a paste over the limits stays literal text', async () => {
    const big = `## Title\n\n${'x'.repeat(MARKUP_LIMITS.maxChars)}`
    expect(await markdownPasteHtmlOffThread(big)).toBeNull()
    const nested = Array.from({ length: 200 }, (_, i) => `${'  '.repeat(i)}- item ${i}`).join('\n')
    expect(await markdownPasteHtmlOffThread(nested)).toBeNull()
  })
})
