// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { decodeText, encodeText, type OfficeFile } from '@gladoffice/platform'
import type { JSONContent } from '@tiptap/core'
import { createMarkdownSession } from '../src/web/markdown-session'
import { createTextFormatAdapter } from '../src/web/text-format-adapter'
function harness(format: 'txt' | 'html') {
  let document: JSONContent | null = null
  const session = createMarkdownSession(
    {
      initializeDocx: async (input) => {
        if (!input.isCurrent()) return false
        document = input.document
        return true
      },
      readDocument: () => document,
    },
    createTextFormatAdapter(format),
  )
  return {
    session,
    get document() {
      return document!
    },
  }
}
function source(text: string, format: 'txt' | 'html'): OfficeFile {
  return {
    id: 'source',
    name: `source.${format}`,
    bytes: encodeText(text, 'utf-16le', true),
    mimeType: format === 'txt' ? 'text/plain' : 'text/html',
    lastModified: 1,
  }
}
it('Docs text sessions preserve literal text, encoding, empty lines and edited reopen', async () => {
  const original = source('# not a heading\r\n\r\n**literal** <html>\r\n', 'txt')
  const view = harness('txt')
  expect(await view.session.open(original)).toMatchObject({ ok: true })
  const clean = await view.session.serialize()
  expect(clean.ok && clean.file.bytes).toEqual(original.bytes)
  expect(view.document.content).toHaveLength(4)
  view.document.content![0].content![0].text = 'Edited # literal'
  const capture = await view.session.serialize()
  expect(capture.ok).toBe(true)
  if (!capture.ok) return
  expect(decodeText(capture.file.bytes)).toEqual({
    text: 'Edited # literal\r\n\r\n**literal** <html>\r\n',
    encoding: 'utf-16le',
    bom: true,
  })
  const reopened = harness('txt')
  expect(await reopened.session.open(capture.file)).toMatchObject({ ok: true })
  expect(reopened.document.content![0].content![0].text).toBe('Edited # literal')
  expect(view.session.dirty).toBe(true)
  expect(view.session.adoptSaved({ ...capture.file, name: 'renamed.txt' }, capture.receipt)).toBe(
    true,
  )
  expect(view.session.dirty).toBe(false)
})
it('Docs text sessions refuse unrepresentable edits without replacement bytes', async () => {
  const view = harness('txt')
  await view.session.open(source('Original', 'txt'))
  view.document.content![0].content![0].marks = [{ type: 'bold' }]
  expect(await view.session.serialize()).toMatchObject({
    ok: false,
    reason: 'diagnostics',
    diagnostics: [expect.objectContaining({ code: 'plain-text-formatting', severity: 'error' })],
  })
  expect(view.session.dirty).toBe(true)
})
it('Docs HTML sessions preserve clean bytes and report semantic conversion limits', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'))
  try {
    const original = source(
      '<html><body><style>p{color:red}</style><h1>Title</h1><p><strong>Body</strong></p><script>throw 1</script></body></html>',
      'html',
    )
    const view = harness('html')
    const opened = await view.session.open(original)
    expect(opened).toMatchObject({
      ok: true,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'html-styling-normalized' }),
        expect.objectContaining({ code: 'html-active-content-removed' }),
      ]),
    })
    const clean = await view.session.serialize()
    expect(clean.ok && clean.file.bytes).toEqual(original.bytes)
    view.document.content![0].content![0].text = 'Edited title'
    const capture = await view.session.serialize()
    expect(capture.ok).toBe(true)
    if (!capture.ok) return
    const html = decodeText(capture.file.bytes)!.text
    expect(html).toContain('Edited title')
    expect(html).toContain('<strong>Body</strong>')
    expect(html).not.toContain('<script')
    expect(html).toContain('charset="utf-16le"')
    const reopened = harness('html')
    expect(await reopened.session.open(capture.file)).toMatchObject({ ok: true })
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})

it('Docs text sessions reject paragraph formatting and page-break loss', async () => {
  for (const change of ['alignment', 'page-break']) {
    const view = harness('txt')
    await view.session.open(source('Original', 'txt'))
    const paragraph = view.document.content![0]
    if (change === 'alignment') paragraph.attrs = { ...paragraph.attrs, align: 'center' }
    else paragraph.content!.push({ type: 'hardBreak', attrs: { pageBreak: true } })
    const capture = await view.session.serialize()
    expect(capture).toMatchObject({ ok: false, reason: 'diagnostics' })
    expect(capture).not.toHaveProperty('file')
  }
})
it('Docs HTML sessions reject merged-table semantics instead of dropping them', async () => {
  const view = harness('html')
  expect(
    await view.session.open(source('<table><tr><td colspan="2">Merged</td></tr></table>', 'html')),
  ).toMatchObject({
    ok: false,
    diagnostics: [expect.objectContaining({ code: 'html-merged-table', severity: 'error' })],
  })
})
