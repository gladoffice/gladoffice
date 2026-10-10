// SPDX-License-Identifier: Apache-2.0
// Links on text runs (docs/spec/editors.md, Editing additions).
import { describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import { runLinkAttrs, sanitizeParagraphs } from './runs'

describe('links on text runs', () => {
  it('keep safe links and pages, drop scripts', () => {
    const el = createText({ text: 'abc' })
    ;(el as unknown as Record<string, unknown>).paragraphs = [
      {
        runs: [
          { text: 'a', href: 'https://example.com' },
          { text: 'b', href: 'javascript:alert(1)' },
          { text: 'c', href: 'page:p2' },
        ],
      },
    ]
    sanitizeParagraphs(el)
    const runs = el.paragraphs![0]!.runs
    expect(runs.map((r) => r.href)).toEqual(['https://example.com', undefined, 'page:p2'])
    expect(runLinkAttrs(el, runs[0]!)).toEqual({ url: 'https://example.com' })
    expect(runLinkAttrs(el, runs[2]!)).toEqual({ page: 'p2' })
    expect(runLinkAttrs(el, runs[1]!)).toEqual({})
  })
})
