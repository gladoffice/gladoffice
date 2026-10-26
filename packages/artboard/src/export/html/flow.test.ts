// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, AutoLayout, CanvasElement } from '../../types'
import { setOverride } from '../../layout/breakpoints'
import { createDocument, createShape, createText } from '../../utils/factory'
import { buildHtmlFiles } from './bundle'

const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'row',
  gap: 24,
  padding: { t: 10, r: 20, b: 10, l: 20 },
  align: 'start',
  justify: 'start',
  ...more,
})

function site(elements: CanvasElement[], auto = true): ArtboardDocument {
  const doc = createDocument({ name: 'Site', width: 1440, height: 900 })
  doc.kind = 'site'
  doc.pages[0]!.elements = elements
  if (auto) doc.pages[0]!.autoLayout = al({ direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 } })
  return doc
}

const group = (id: string, children: CanvasElement[], more: object = {}): CanvasElement =>
  ({ id, type: 'group', x: 0, y: 0, width: 1440, height: 200, rotation: 0, opacity: 1, children, ...more }) as never

const page = (doc: ArtboardDocument) => buildHtmlFiles(doc, 'site').get('index.html') as string

describe('flow export (docs/spec/auto-layout.md, CSS export)', () => {
  it('an auto-layout group exports as flex', () => {
    const html = page(site([group('row', [createShape({ id: 'a' }), createShape({ id: 'b' })], { autoLayout: al() })]))
    expect(html).toContain('display:flex;flex-direction:row;column-gap:calc(24 * var(--s, 1px))')
    expect(html).toContain('al-in')
    expect(html).not.toContain('artboard-scale" style="transform')
  })

  it('fill exports as flex-grow', () => {
    const a = { ...createShape({ id: 'a' }), layout: { width: 'fill' as const, grow: 3 } }
    const html = page(site([group('row', [a], { autoLayout: al() })]))
    expect(html).toMatch(/<div[^>]*data-el-id="a"[^>]*flex: ?3 1 0px/)
  })

  it('a fixed box in a column never outgrows its line less its side margins', () => {
    const a = { ...createShape({ id: 'a', width: 800 }), layout: { width: 'fixed' as const, margin: { t: 0, r: 0, b: 0, l: 460 } } }
    const b = { ...createShape({ id: 'b', width: 800 }), layout: { width: 'fixed' as const } }
    const html = page(site([group('col', [a, b], { autoLayout: al({ direction: 'column' }) })]))
    expect(html).toMatch(/<div[^>]*data-el-id="a"[^>]*max-width: ?calc\(100% - calc\(460 \* var\(--s, 1px\)\)\)/)
    expect(html).toMatch(/<div[^>]*data-el-id="b"[^>]*max-width: ?100%/)
  })

  it('breakpoint overrides become media rules', () => {
    const row = setOverride(group('row', [createShape({ id: 'a' })], { autoLayout: al() }), 'phone', {
      autoLayout: { direction: 'column' },
    })
    const html = page(site([row]))
    expect(html).toMatch(/@media \(max-width:639\.98px\)\{\n[^}]*\[data-el-id="row"\]>\.al-in\{flex-direction:column!important/)
  })

  it('a collapsed nav exports a details menu', () => {
    const link = (id: string) => ({ ...createText({ id, text: id, role: 'nav' }), link: { page: doc.pages[0]!.id } })
    const doc = site([])
    const nav = setOverride(group('nav', [link('Home'), link('About')], { autoLayout: al() }), 'tablet', { collapse: true })
    doc.pages[0]!.elements = [nav]
    const html = page(doc)
    expect(html).toContain('<details class="al-menu"')
    // a menu only adds rules: scoped to the tablet's own range (the phone states its own)
    expect(html).toMatch(/@media \(min-width:640px\) and \(max-width:1023\.98px\)\{[^@]*\[data-el-id="nav"\]>\.al-in\{display:none!important/)
    expect(html).toMatch(/@media \(max-width:639\.98px\)\{[^@]*\[data-el-id="nav"\]>\.al-in\{display:none!important/)
  })

  it('links never take the browser\'s underline or colour', () => {
    const doc = site([])
    const t = { ...createText({ id: 'go', text: 'Go', role: 'nav' }), link: { page: doc.pages[0]!.id } }
    doc.pages[0]!.elements = [group('row', [t], { autoLayout: al() })]
    for (const html of [page(doc), page({ ...doc, pages: [{ ...doc.pages[0]!, autoLayout: undefined }] })]) {
      expect(html).toContain('a.artboard-el,a.artboard-el:visited{color:inherit;text-decoration:none}')
      expect(html).toMatch(/<a [^>]*class="[^"]*artboard-el[^"]*"[^>]*data-el-id="go"|<a [^>]*data-el-id="go"[^>]*class="[^"]*artboard-el/)
    }
  })

  it('exact layout keeps the fixed export for pages with auto layout', () => {
    const doc = site([group('row', [createShape({ id: 'a' })], { autoLayout: al() })])
    const fixed = buildHtmlFiles(doc, 'site', undefined, 'en', 'Pause', undefined, true).get('index.html') as string
    expect(fixed).not.toContain('al-page')
    expect(fixed).toContain('data-width="1440"')
    expect(page(doc)).toContain('al-page')
  })

  it('pages without auto layout keep the fixed export', () => {
    const html = page(site([createShape({ id: 'a' })], false))
    expect(html).not.toContain('al-page')
    expect(html).toContain('data-width="1440"')
  })

  it('system motion exports CSS that removes pin spacers and sticking under reduced motion', () => {
    const html = page(site([createShape({ id: 'a' })]))
    expect(html).toMatch(
      /@media \(prefers-reduced-motion:reduce\)\{\s*\.al-pin::after\{display:none\}\s*\.al-pinned,\.al-stick\{position:relative!important;top:auto!important\}/,
    )
  })

  it('always motion keeps desktop pin spacers under reduced motion', () => {
    const doc = site([createShape({ id: 'a' })])
    doc.motion = { policy: 'always' }
    const html = page(doc)
    expect(html).not.toMatch(/@media \(prefers-reduced-motion:reduce\)\{\s*\.al-pin::after/)
    expect(html).toContain('.al-pin::after{content:')
  })

  it('never motion emits no flow pin or sticky-stack structure', () => {
    const doc = site([
      group('pin', [createShape()], {
        animation: { effect: 'pin-scrub', trigger: 'scroll', duration: 1000, delay: 0 },
      }),
      createShape({
        id: 'card',
        y: 300,
        animation: { effect: 'sticky-stack', trigger: 'scroll', duration: 1000, delay: 0, order: 0 },
      }),
    ])
    const full = document.createElement('div')
    full.innerHTML = page(doc)
    expect(full.querySelector('.al-pin')).not.toBeNull()
    expect(full.querySelector('.al-stick')).not.toBeNull()
    doc.motion = { policy: 'never' }
    const off = document.createElement('div')
    off.innerHTML = page(doc)
    expect(off.querySelector('.al-pin,.al-pinned,.al-stick')).toBeNull()
  })

  it('Korean flow text keeps words together with an overlong-word fallback', () => {
    const html = page(
      site([
        createText({
          id: 'title',
          text: '소리를 키우기보다, 앉을 자리를 바꿉니다.',
          role: 'title',
        }),
      ]),
    )
    expect(html).toContain('lang="ko"')
    expect(html).toContain(
      '.al-page [data-el-type="text"]:lang(ko),.al-page [data-el-type="text"]:lang(ko) [style*="word-break"]{word-break:keep-all!important;overflow-wrap:anywhere}',
    )
  })
})
