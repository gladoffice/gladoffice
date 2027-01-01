// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/document-accessibility.md, Part D: what the checker asks for reaches the HTML export.
import { afterAll, expect, it } from 'vitest'
import { createChart } from '../../chart/data'
import type { CanvasElement, DocKind } from '../../types'
import { createDocument, createGroup, createImage, createText } from '../../utils/factory'
import { buildHtmlFiles } from './bundle'

// a drawn chart loads this by itself, which must not outlast the file
afterAll(() => import('@gladoffice/pptx-artboard/chart'))

const PNG = 'data:image/png;base64,AA=='
const image = (id: string, extra = {}) => createImage({ id, src: PNG, ...extra })
const link = { url: 'https://example.org/shop' }

function exported(kind: DocKind, elements: CanvasElement[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = elements
  doc.kind = kind
  const html = buildHtmlFiles(doc, kind, undefined, 'en').get('index.html') as string
  const page = new DOMParser().parseFromString(html, 'text/html')
  return (id: string) => page.querySelector(`[data-el-id="${id}"]`)!
}

it("a presentation's HTML says its pictures, charts and groups, and its title is a heading", () => {
  const at = exported('deck', [
    createText({ id: 'title', text: 'Plan', role: 'title' }),
    image('photo', { alt: 'A lake' }),
    image('formula', { equation: 'x^2' }),
    image('ornament', { alt: '' }),
    image('silent', { equation: 'E=mc^2', alt: '' }),
    { ...createChart(), id: 'chart', alt: 'Sales rise' } as CanvasElement,
    { ...createChart(), id: 'plain' } as CanvasElement,
    { ...createGroup({ children: [image('boat')] }), id: 'boats', alt: 'Two boats' },
    { ...createGroup({ children: [image('dot')] }), id: 'dots', alt: '' },
    { ...createGroup({ children: [image('door', { link })] }), id: 'doors', alt: 'Ways in' },
  ])
  const said = (id: string) => [at(id).getAttribute('role'), at(id).getAttribute('aria-label')]
  expect(at('title').getAttribute('role')).toBe('heading')
  const pictures = ['photo', 'formula', 'ornament', 'silent']
  expect(pictures.map((id) => at(id).querySelector('img')!.alt)).toEqual(['A lake', 'x^2', '', ''])
  expect(said('chart')).toEqual(['img', 'Sales rise'])
  expect(said('plain')[1]).toContain('Series 1')
  expect(said('boats')).toEqual(['img', 'Two boats'])
  expect(at('dots').getAttribute('aria-hidden')).toBe('true')
  expect(said('doors')).toEqual(['group', 'Ways in'])
})

it("a website's chart and linked picture say what the user wrote", () => {
  const at = exported('site', [
    image('shop', { alt: 'The shop on Mill Lane', link }),
    image('bare', { link }),
    { ...createChart(), id: 'chart', alt: 'Sales rise' } as CanvasElement,
    { ...createChart(), id: 'ornament', alt: '' } as CanvasElement,
  ])
  expect(at('shop').querySelector('img')!.alt).toBe('The shop on Mill Lane')
  expect(at('bare').querySelector('img')!.alt).toBe(link.url)
  const figure = (id: string) => at(id).closest('figure') ?? at(id).querySelector('figure')!
  expect(figure('chart').getAttribute('aria-label')).toBe('Sales rise')
  expect(figure('ornament').getAttribute('aria-hidden')).toBe('true')
})
