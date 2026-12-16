// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * `marked` is a Markdown-to-HTML converter, not a sanitiser: it copies link
 * targets and raw inline HTML straight through. A clipboard can therefore hand
 * the docs editor an executable payload. CSP blocks a `javascript:` href only
 * where the page is served with a strict `script-src`, and the target would
 * still be stored in the document model and re-serialised to .docx. The
 * rendered HTML is therefore cleaned before it reaches the ProseMirror node
 * view.
 */
import { describe, expect, it } from 'vitest'

import { markdownPasteHtml } from '@gladoffice/docs-core/editor/markdown-paste'

/// Markdown shapes that trigger conversion (see STRONG_SIGNALS).
const md = async (...lines: string[]): Promise<string> =>
  (await markdownPasteHtml(lines.join('\n'))) ?? ''

describe('markdownPasteHtml strips script-carrying markup', () => {
  it('drops a javascript: href', async () => {
    const html = await md('## T', '', '[click](javascript:alert(1))')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('alert(1)')
    // the link text survives as plain text, only the target is gone
    expect(html).toContain('click')
  })

  it('drops a scheme-obfuscated href whatever its case', async () => {
    const html = await md('## T', '', '[click](JaVaScRiPt:alert(1))')
    expect(html.toLowerCase()).not.toContain('javascript:')
  })

  it('drops a data: URL that could smuggle a document', async () => {
    const html = await md(
      '## T',
      '',
      '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    )
    expect(html).not.toContain('data:text/html')
  })

  it('keeps a picture embedded in the Markdown', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const html = await md(
      '## Chart',
      '',
      `![chart](${png})`,
      '',
      `![page](data:image/svg+xml;base64,PHN2Zz4=)`,
    )
    expect(html).toContain(`src="${png}"`)
    expect(html).not.toContain('data:image/svg')
    // a link to a picture is still a link, refused like any data: address
    expect(await md('## T', '', `[x](${png})`)).not.toContain('href="data:')
  })

  it('removes raw script and iframe elements the converter passes through', async () => {
    const html = await md('<script>alert(1)</script>', '', '- one', '- two')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('alert(1)')
    const framed = await md('<iframe src="https://evil.example"></iframe>', '', '- one', '- two')
    expect(framed).not.toContain('<iframe')
  })

  it('strips inline event handler attributes', async () => {
    const html = await md('<img src="x" onerror="alert(1)">', '', '- one', '- two')
    expect(html.toLowerCase()).not.toContain('onerror')
  })
})

describe('markdownPasteHtml keeps ordinary formatting', () => {
  it('preserves the document structure it converted', async () => {
    const html = await md('## Title', '', 'Some **bold** text.', '', '- one', '- two')
    expect(html).toContain('<h2>')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<li>one</li>')
  })

  it('keeps http, https and mailto targets', async () => {
    const html = await md(
      '## T',
      '',
      '[a](https://example.com) [b](http://example.com) [c](mailto:a@b.c)',
    )
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('href="http://example.com"')
    expect(html).toContain('href="mailto:a@b.c"')
  })

  it('keeps an in-document anchor', async () => {
    expect(await md('## T', '', '[jump](#section-2)')).toContain('href="#section-2"')
  })
})
