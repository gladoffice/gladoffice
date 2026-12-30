// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it, vi } from 'vitest'
import { emailPdf } from '../src/email-pdf'
import { en } from '../src/locales/en'
import { parseEml } from '../src/mime'

async function readPdf(text: string) {
  vi.stubGlobal('fetch', async (url: string | URL) => new Response(await readFile(new URL(url))))
  const eml = new TextEncoder().encode(
    'Subject: Test\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n' + text,
  )
  const data = await emailPdf(parseEml(eml), en, '')
  const task = getDocument({ data, verbosity: 0 })
  try {
    const page = await (await task.promise).getPage(1)
    const content = await page.getTextContent()
    return content.items
      .filter((item) => 'str' in item)
      .filter((item) => item.str)
      .slice(1)
  } finally {
    await task.destroy()
    vi.unstubAllGlobals()
  }
}

it('Email PDF keeps ligature-forming words searchable', async () => {
  const text = 'office final efficient'
  expect((await readPdf(text)).map((item) => item.str).join('')).toBe(text)
})

it('Email PDF preserves Arabic reading order, combining marks and emoji', async () => {
  const arabic = 'مرحبا بالعالم'
  const latin = 'Cafe\u0301 😀🚀'
  const mixed = 'مرحبا PDF'
  const items = await readPdf([arabic, latin, mixed].join('\n'))
  const first = items[0]!
  expect(first.transform[4] + first.width).toBeCloseTo(595.28 - 56, 0)
  expect(
    items
      .slice(0, -2)
      .map((item) => item.str)
      .join(''),
  ).toBe(arabic + latin)
  const [right, left] = items.slice(-2)
  expect([right!.str, left!.str]).toEqual(mixed.split(' '))
  expect(right!.transform[4] - (left!.transform[4] + left!.width)).toBeGreaterThan(1)
})
