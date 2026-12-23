// SPDX-License-Identifier: Apache-2.0
// A long deck's export leaves the page free (docs/spec/quality.md, Long tasks yield).
import { expect, it, vi } from 'vitest'
import { createDocument, createPage } from '@gladoffice/artboard/model'
import { exportPptx } from '../src/index'

it('a PowerPoint export yields after each slide', async () => {
  const yielded = vi.fn(async () => {})
  vi.stubGlobal('scheduler', { yield: yielded })
  try {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Long' })
    doc.pages = Array.from({ length: 12 }, () => createPage())
    await exportPptx(doc)
    expect(yielded.mock.calls.length).toBeGreaterThanOrEqual(12)
  } finally {
    vi.unstubAllGlobals()
  }
})
