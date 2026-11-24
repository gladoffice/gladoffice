// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An exported website or deck carries no script, event handler, javascript: URL or remote
// load that comes from the document's own content (docs/spec/quality.md, Security: exports).
// The document is read the way every .glad is read (parseGladOfficeFile), as one from
// someone else would be.
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createImage, createShape, createText } from '../../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../gladoffice-file'
import { exportHtml } from './bundle'
import type { ArtboardDocument } from '../../types'
import { createMedia } from '../../media/media'
import { createEmbed, parseEmbedCode } from '../../embed/embed'

const EVIL = '<script>alert(1)</script><img src=x onerror=alert(2)>" onmouseover="alert(7)'
const JS = 'javascript:alert(3)'
const REMOTE = 'https://evil.example/x.png'

function hostile(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.name = `Title ${EVIL}`
  const page = d.pages[0]!
  page.elements = [
    createText({
      text: `Hello ${EVIL}`,
      name: `name ${EVIL}`,
      link: { url: JS },
      paragraphs: [{ runs: [{ text: 'Hello', href: JS }, { text: ` ${EVIL}` }] }],
    } as never),
    createText({ text: 'data', link: { url: 'data:text/html,<script>alert(4)</script>' } }),
    createText({ text: 'vb', link: { url: ' JaVaScRiPt:alert(5)' } }),
    createImage({ src: REMOTE, name: `alt ${EVIL}` }),
    createImage({ src: JS }),
    createImage({ src: 'data:text/html,<script>alert(6)</script>' }),
    createShape({ fill: `url(${REMOTE})` as never, link: { url: JS } }),
    createText({
      text: 'font',
      fontFamily: `x');}@import url(${REMOTE});a{b:url(${REMOTE})`,
    } as never),
  ]
  page.name = `page ${EVIL}`
  page.background = `red;background:url(${REMOTE})` as never
  page.elements.push(
    createText({ text: 'colour', color: `red;background-image:url(${REMOTE})` } as never),
    createShape({
      fill: `#fff;background:url(${REMOTE})`,
      stroke: `#000"><script>alert(8)</script>`,
    } as never),
    {
      ...createImage({
        src: 'data:image/svg+xml,<svg onload=alert(9) xmlns="http://www.w3.org/2000/svg"/>',
      }),
    },
  )
  const snippet = parseEmbedCode(
    '<blockquote>post</blockquote><script>parent.document.title = "alert(10)"</script>',
  )
  if ('error' in snippet) throw new Error(snippet.error)
  page.elements.push(createEmbed(snippet))
  return parseGladOfficeFile(serializeDoc(d))
}

/** every text file of the export */
async function exported(doc: ArtboardDocument, format: 'single' | 'folder'): Promise<string[]> {
  const blob = await exportHtml(doc, 'site', { format })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  if (format === 'single') return [new TextDecoder().decode(bytes)]
  return Object.entries(unzipSync(bytes))
    .filter(([name]) => /\.(html|css|js|svg|json|md|txt)$/.test(name))
    .map(([, data]) => strFromU8(data))
}

/** what an export may not hold from the document's content: read as the browser would */
function leaks(text: string): string[] {
  const found: string[] = []
  const dom = new DOMParser().parseFromString(text, 'text/html')
  for (const el of dom.querySelectorAll('*')) {
    for (const attr of el.attributes) {
      if (/^on/i.test(attr.name)) found.push(`handler ${attr.name} on <${el.localName}>`)
      if (/^\s*(javascript|vbscript|data:text\/html)/i.test(attr.value.replace(/[\s\0]/g, '')))
        found.push(`${attr.name}=${attr.value.slice(0, 40)} on <${el.localName}>`)
      if (/evil\.example/i.test(attr.value)) found.push(`remote ${attr.name} on <${el.localName}>`)
    }
    // an embed snippet runs in a frame of its own, never in the page's origin
    if (el.localName === 'iframe' && el.hasAttribute('srcdoc')) {
      const sandbox = el.getAttribute('sandbox')
      if (sandbox === null || /allow-same-origin/.test(sandbox))
        found.push(`srcdoc frame with sandbox="${sandbox}"`)
    } else if (el.localName === 'script' && /alert\(/.test(el.textContent ?? ''))
      found.push('script from content')
    if (el.localName === 'style' && /evil\.example|@import/i.test(el.textContent ?? ''))
      found.push('remote load in a stylesheet')
  }
  // a plain stylesheet or script file
  if (!/<html|<!doctype/i.test(text) && /evil\.example|@import/i.test(text))
    found.push('remote load in a file')
  return found
}

describe('an exported website from someone else’s document', () => {
  it('is refused when its video or audio would load from outside the file', () => {
    const d = createDocument({ width: 800, height: 600 })
    d.pages[0]!.elements = [
      createMedia({ kind: 'video', src: REMOTE, mimeType: 'video/mp4', name: 'v' }),
    ]
    expect(() => parseGladOfficeFile(serializeDoc(d))).toThrow(/never loads a remote address/)
  })

  for (const format of ['single', 'folder'] as const)
    it(`carries no script, handler, javascript: URL or remote load from its content (${format})`, async () => {
      const files = await exported(hostile(), format)
      const found = files.flatMap(leaks)
      expect([...new Set(found)]).toEqual([])
    })
})

describe('an SVG export of someone else’s document', () => {
  it('carries no script, handler, javascript: URL or remote load from its content', async () => {
    const { pageToSvg } = await import('../svg')
    const svg = pageToSvg(hostile(), 0)
    const dom = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const found: string[] = []
    for (const el of dom.querySelectorAll('*')) {
      if (/^(script|foreignObject)$/i.test(el.localName) && /alert\(/.test(el.textContent ?? ''))
        found.push(`<${el.localName}> from content`)
      for (const attr of el.attributes) {
        if (/^on/i.test(attr.name)) found.push(`handler ${attr.name} on <${el.localName}>`)
        if (/^(javascript|vbscript|data:text\/html)/i.test(attr.value.replace(/[\s\0]/g, '')))
          found.push(`${attr.name}=${attr.value.slice(0, 40)} on <${el.localName}>`)
        if (/evil\.example/i.test(attr.value)) found.push(`remote ${attr.name} on <${el.localName}>`)
      }
      if (el.localName === 'style' && /evil\.example|@import/i.test(el.textContent ?? ''))
        found.push('remote load in a stylesheet')
    }
    // an embedded HTML document (foreignObject) is read as the browser reads it
    for (const fo of dom.querySelectorAll('foreignObject')) found.push(...leaks(fo.innerHTML))
    expect([...new Set(found)]).toEqual([])
  })
})
