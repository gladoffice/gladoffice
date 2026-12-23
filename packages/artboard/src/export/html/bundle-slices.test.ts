// SPDX-License-Identifier: Apache-2.0
// A long design's HTML export is written a page at a time (docs/spec/quality.md, Long tasks
// yield): counted in other tasks, not in time.
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { DocKind } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import { buildHtmlFiles, exportHtmlFiles } from './bundle'

afterEach(() => vi.restoreAllMocks())

it.each<DocKind>(['deck', 'site'])(
  'an HTML export leaves the page free between its pages (%s)',
  async (kind) => {
    const doc = { ...createDocument({ name: 'Long', width: 800, height: 600 }), kind }
    doc.pages = Array.from({ length: 30 }, (_, i) => ({
      ...createPage(),
      name: `Page ${i}`,
      elements: [createText({ text: `Text ${i}` })],
    }))
    // every look at the clock is a slice later, so each page ends its slice on any machine
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
    let tasks = 0
    let running = true
    const other = () => {
      tasks++
      if (running) setImmediate(other)
    }
    setImmediate(other)
    const files = await exportHtmlFiles(doc, kind)
    running = false
    expect(tasks).toBeGreaterThan(25)
    expect([...files.keys()]).toEqual([...buildHtmlFiles(doc, kind).keys()])
  },
)
