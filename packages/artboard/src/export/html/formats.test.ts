// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import {
  createDocument,
  createFormControl,
  createImage,
  createPage,
  createText,
} from '../../utils/factory'
import { createMedia } from '../../media/media'
import { createEmbed, parseEmbedCode } from '../../embed/embed'
import { buildHtmlFiles, exportHtml, folderHtmlFiles, htmlPageFiles } from './bundle'
import { presentedExport, singleHtmlFile } from './present'

const font = new Uint8Array(
  readFileSync(resolve('../fonts/hosted/quattrocento/51408a14450566cb.woff2')),
)
const embedded = {
  fonts: [
    {
      family: 'Quattrocento',
      path: 'quattrocento/regular.woff2',
      weight: [400, 400] as [number, number],
      mime: 'font/woff2' as const,
      bytes: font,
    },
  ],
  licenses: [{ path: 'quattrocento/OFL.txt', bytes: new TextEncoder().encode('Font licence') }],
  missing: [],
}
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

function project(kind: 'site' | 'app' | 'design' | 'deck') {
  const doc = { ...createDocument({ width: 800, height: 600 }), kind }
  doc.pages.push(createPage())
  doc.pages[1]!.name = 'Details'
  for (const [i, page] of doc.pages.entries())
    page.elements = [
      createText({
        id: 'title',
        text: `Page ${i + 1}`,
        fontFamily: 'Quattrocento',
        animation: { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0 },
      }),
      createText({
        id: 'nav',
        text: 'Next page',
        link: { page: doc.pages[1 - i]!.id, element: 'title' },
      }),
      createImage({ src: png }),
    ]
  return doc
}

it('HTML website folders carry shared CSS and JavaScript plus page styles and assets', async () => {
  for (const kind of ['site', 'app', 'design', 'deck'] as const) {
    const doc = project(kind)
    const files = folderHtmlFiles(buildHtmlFiles(doc, kind, embedded))
    expect(files.has('css/site.css')).toBe(true)
    expect(files.has('js/site.js')).toBe(true)
    expect(files.has('tokens.css')).toBe(true)
    expect(files.get('fonts/quattrocento/regular.woff2')).toEqual(font)
    expect(files.has('fonts/quattrocento/OFL.txt')).toBe(true)
    expect(files.has('assets/1.png')).toBe(true)
    for (const [path, value] of files) {
      if (!path.endsWith('.html')) continue
      const html = parse(value as string)
      expect(html.querySelector('style')).toBeNull()
      expect(html.querySelector('script:not([src])')).toBeNull()
      expect(html.querySelector('link[href="css/site.css"]')).not.toBeNull()
      expect(files.has(`css/${path.replace('.html', '.css')}`)).toBe(true)
      for (const el of html.querySelectorAll('link[href],script[src],img[src],iframe[src]')) {
        const ref = el.getAttribute('href') ?? el.getAttribute('src')!
        if (!/^(data:|https?:)/.test(ref)) expect(files.has(ref), `${path}: ${ref}`).toBe(true)
      }
    }
    const zip = await exportHtml(doc, kind, { format: 'folder' })
    expect(zip.type).toBe('application/zip')
    const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(strFromU8(entries['index.html']!)).toContain('css/site.css')
  }
})

it("a folder's stylesheets in css/ still reach the pictures in assets/", () => {
  const source = buildHtmlFiles(project('site'), 'site', embedded)
  expect(source.has('assets/1.png')).toBe(true)
  // the export's own CSS names extracted files this way (fly-through stills)
  const html = (source.get('index.html') as string)
    .replace('<style>', '<style>.a{background:url(assets/1.png)}')
    .replace('</head>', `<style>.b{background:url("assets/1.png")}</style></head>`)
  source.set('index.html', html)
  const files = folderHtmlFiles(source)
  const refs: string[] = []
  for (const [path, value] of files) {
    if (!path.startsWith('css/') || typeof value !== 'string') continue
    for (const [, , ref] of value.matchAll(/url\((["']?)([^)'"]+)\1\)/g)) {
      if (/^(data:|https?:|#)/.test(ref!)) continue
      const resolved = new URL(ref!, `https://site.test/${path}`).pathname.slice(1)
      expect(files.has(resolved), `${path}: ${ref}`).toBe(true)
      refs.push(resolved)
    }
  }
  expect(refs.filter((r) => r === 'assets/1.png')).toHaveLength(2)
})

it('single HTML exports inline fonts, pictures, large clips and slide sounds', async () => {
  for (const kind of ['site', 'app', 'design', 'deck'] as const) {
    const doc = project(kind)
    doc.pages[0]!.elements.push(
      createMedia({
        kind: 'video',
        src: `data:video/webm;base64,${btoa('v'.repeat(70_000))}`,
        mimeType: 'video/webm',
        poster: png,
      }),
    )
    if (kind === 'deck') doc.pages[0]!.transitionSound = 'applause'
    const files = buildHtmlFiles(doc, kind, embedded)
    const html = await singleHtmlFile(files, htmlPageFiles(doc, kind))
    const page = parse(html)
    expect(page.querySelector('link[rel="stylesheet"],script[src]')).toBeNull()
    expect(page.querySelector('img')!.getAttribute('src')).toBe(png)
    expect(page.querySelector('video')!.getAttribute('src')).toMatch(/^data:video\/webm;base64,/)
    expect(html).toContain('data:font/woff2;base64,')
    expect(html).not.toContain('gladoffice-file:')
    expect(html).not.toMatch(/url\(["']?(assets|fonts)\//)
    if (kind === 'deck') expect(html).toContain('data:audio/wav;base64,')
    const blob = await exportHtml(doc, kind, { format: 'single' })
    expect(blob.type).toBe('text/html')
    expect(await blob.text()).toContain('<!doctype html>')
  }
})

it('single HTML exports join pages with in-page links and independent page runtimes', async () => {
  for (const kind of ['site', 'app', 'design'] as const) {
    const doc = project(kind)
    const html = await singleHtmlFile(buildHtmlFiles(doc, kind, embedded), htmlPageFiles(doc, kind))
    const page = parse(html)
    expect(page.querySelectorAll('[data-html-page]')).toHaveLength(2)
    expect(page.body.textContent).toContain('Page 1')
    expect(page.body.textContent).toContain('Page 2')
    expect(page.querySelector('iframe')).toBeNull()
    if (kind === 'app') {
      doc.pages[1]!.autoLayout = {
        direction: 'column',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      }
      const files = buildHtmlFiles(doc, kind, embedded)
      const second = htmlPageFiles(doc, kind)[1]!
      expect(
        parse(files.get(second) as string).querySelector<HTMLMetaElement>('meta[name="viewport"]')!
          .content,
      ).toContain('viewport-fit=cover')
      const combined = parse(singleHtmlFile(files, htmlPageFiles(doc, kind)))
      expect(combined.querySelector<HTMLMetaElement>('meta[name="viewport"]')!.content).toContain(
        'viewport-fit=cover',
      )
    }
    const ids = [...page.querySelectorAll('[id]')].map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const link of page.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href')!
      expect(href).toMatch(/^#/)
      expect(page.getElementById(href.slice(1))).not.toBeNull()
    }
    expect(page.querySelectorAll('[data-html-page] script')).toHaveLength(2)
    expect(html).toContain('@scope')
  }
})

it('single HTML exports keep embeds live while Present keeps placeholders', async () => {
  const doc = project('site')
  const parsed = parseEmbedCode('<iframe src="https://www.youtube.com/embed/test"></iframe>')
  if ('error' in parsed) throw new Error(parsed.error)
  doc.pages[0]!.elements.push(createEmbed(parsed, { width: 640, height: 360 }))
  const files = buildHtmlFiles(doc, 'site')
  const html = await singleHtmlFile(files, htmlPageFiles(doc, 'site'))
  expect(parse(html).querySelector('iframe')!.getAttribute('src')).toBe(
    'https://www.youtube.com/embed/test',
  )
  expect(
    parse(presentedExport(files, htmlPageFiles(doc, 'site')).page('index.html')!).querySelector(
      'iframe',
    ),
  ).toBeNull()
})

it("a single HTML site's form controls still belong to their page's form", () => {
  const doc = project('site')
  doc.site = { form: { action: 'https://example.com/send' } }
  for (const page of doc.pages)
    page.elements.push(createFormControl('text'), createFormControl('button', { label: 'Send' }))
  const html = parse(singleHtmlFile(buildHtmlFiles(doc, 'site'), htmlPageFiles(doc, 'site')))
  const controls = [...html.querySelectorAll('[form]')]
  expect(controls).toHaveLength(4)
  for (const control of controls) {
    const form = html.getElementById(control.getAttribute('form')!)
    expect(form?.localName).toBe('form')
    // each page's controls go with that page's form
    expect(form!.closest('[data-html-page]')).toBe(control.closest('[data-html-page]'))
  }
})
