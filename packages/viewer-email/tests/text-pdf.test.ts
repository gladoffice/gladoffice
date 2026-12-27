// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it, vi } from 'vitest'
import { textPdf } from '../src/text-pdf'

it('Email PDF keeps ligature-forming words searchable', async () => {
  vi.stubGlobal('fetch', async (url: string | URL) => new Response(await readFile(new URL(url))))
  const text = 'office final efficient'
  const data = await textPdf([{ kind: 'text', text }])
  const task = getDocument({ data, verbosity: 0 })
  try {
    const page = await (await task.promise).getPage(1)
    const content = await page.getTextContent()
    expect(content.items.map((item) => ('str' in item ? item.str : '')).join('')).toBe(text)
  } finally {
    await task.destroy()
    vi.unstubAllGlobals()
  }
})
