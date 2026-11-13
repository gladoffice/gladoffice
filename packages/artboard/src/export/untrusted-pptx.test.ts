// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// PowerPoint in and out of someone else's document (docs/spec/quality.md, Security: exports):
// a hostile .pptx opened in Slides and exported as a website carries no script, handler,
// javascript: URL or remote load; a hostile .glad saved as .pptx links only to safe
// addresses and pulls no picture from outside the file when PowerPoint opens it.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import { createDocument, createImage, createShape, createText } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { exportHtml } from './html/bundle'
import { createEmbed, parseEmbedCode } from '../embed/embed'

const EVIL = '<script>alert(1)</script><img src=x onerror=alert(2)>" onmouseover="alert(7)'
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const UNSAFE = /^\s*(javascript|vbscript|data:text\/html|file):/i

function leaks(text: string): string[] {
  const found: string[] = []
  const dom = new DOMParser().parseFromString(text, 'text/html')
  for (const el of dom.querySelectorAll('*')) {
    for (const attr of el.attributes) {
      if (/^on/i.test(attr.name)) found.push(`handler ${attr.name} on <${el.localName}>`)
      if (UNSAFE.test(attr.value.replace(/[\s\0]/g, '')))
        found.push(`${attr.name}=${attr.value.slice(0, 40)} on <${el.localName}>`)
      if (/evil\.example/i.test(attr.value)) found.push(`remote ${attr.name} on <${el.localName}>`)
    }
    if (el.localName === 'script' && /alert\(/.test(el.textContent ?? ''))
      found.push('script from content')
  }
  return found
}

/** a .pptx whose links, picture and names were turned hostile after it was written */
async function hostilePptx(): Promise<Uint8Array> {
  const d = createDocument({ width: 1280, height: 720 })
  d.pages[0]!.elements = [
    createText({
      text: `Hello ${EVIL}`,
      name: `name ${EVIL}`,
      link: { url: 'https://a.example/' },
    }),
    createText({ text: 'data', link: { url: 'https://b.example/' } }),
    createShape({ link: { url: 'https://c.example/' } }),
    createImage({ src: PNG, name: `alt ${EVIL}` }),
  ]
  const parts = unzipSync((await exportPptx(d)).bytes)
  const relsName = 'ppt/slides/_rels/slide1.xml.rels'
  let rels = strFromU8(parts[relsName]!)
  rels = rels
    .replace('https://a.example/', 'javascript:alert(3)')
    .replace('https://b.example/', 'data:text/html,&lt;script&gt;alert(4)&lt;/script&gt;')
    .replace('https://c.example/', ' JaVaScRiPt:alert(5)')
    .replace(
      /Target="\.\.\/media\/([^"]+)"/,
      'Target="https://evil.example/x.png" TargetMode="External"',
    )
  // the file really carries every hostile target
  for (const t of ['javascript:alert(3)', 'data:text/html', 'JaVaScRiPt:alert(5)', 'evil.example'])
    expect(rels).toContain(t)
  parts[relsName] = strToU8(rels)
  return zipSync(parts)
}

describe('a .pptx from someone else', () => {
  it('opened and exported as a website carries no script, handler, javascript: URL or remote load', async () => {
    const { doc } = await importPptx(await hostilePptx())
    for (const format of ['single', 'folder'] as const) {
      const bytes = new Uint8Array(await (await exportHtml(doc, 'deck', { format })).arrayBuffer())
      const texts =
        format === 'single'
          ? [new TextDecoder().decode(bytes)]
          : Object.entries(unzipSync(bytes))
              .filter(([n]) => /\.(html|css|js|svg)$/.test(n))
              .map(([, b]) => strFromU8(b))
      expect([...new Set(texts.flatMap(leaks))]).toEqual([])
    }
  })
})

describe('a .glad from someone else saved as .pptx', () => {
  it('links only to safe addresses and loads no picture from outside the file', async () => {
    const d = createDocument({ width: 1280, height: 720 })
    d.name = `Title ${EVIL}`
    d.pages[0]!.elements = [
      createText({ text: `Hello ${EVIL}`, link: { url: 'javascript:alert(3)' } }),
      createText({ text: 'x', link: { url: 'data:text/html,<script>alert(4)</script>' } }),
      createShape({ link: { url: ' JaVaScRiPt:alert(5)' } }),
      createImage({ src: 'https://evil.example/x.png' }),
      createImage({ src: 'javascript:alert(6)' }),
    ]
    const snippet = parseEmbedCode('<blockquote>post</blockquote><script>alert(10)</script>')
    if ('error' in snippet) throw new Error(snippet.error)
    d.pages[0]!.elements.push(createEmbed(snippet))
    const { bytes } = await exportPptx(parseGladOfficeFile(serializeDoc(d)))
    const found: string[] = []
    for (const [name, data] of Object.entries(unzipSync(bytes))) {
      if (!name.endsWith('.rels')) continue
      for (const m of strFromU8(data).matchAll(/<Relationship\b[^>]*>/g)) {
        const target = /Target="([^"]*)"/.exec(m[0])?.[1] ?? ''
        const plain = target.replace(/&amp;/g, '&').replace(/&lt;/g, '<')
        if (UNSAFE.test(plain.replace(/[\s\0]/g, ''))) found.push(`${name}: ${target}`)
        if (/evil\.example/.test(target)) found.push(`${name}: remote ${target}`)
      }
    }
    expect(found).toEqual([])
  })
})
