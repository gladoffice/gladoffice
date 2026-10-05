// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, GroupElement } from '../../types'
import { createDocument, createImage, createPage, createText } from '../../utils/factory'
import { extractAssets, pageSlugs } from './assets'
import { renderPageMarkup } from './render'

const PNG = `data:image/png;base64,${btoa('png-bytes')}`

function doc(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.pages.push(createPage(), createPage())
  return d
}

describe('extractAssets', () => {
  it('stores each picture once and points every use at the file', () => {
    const d = doc()
    const group = {
      ...createText(),
      type: 'group',
      children: [createImage({ src: PNG })],
    } as unknown as GroupElement
    d.pages[0].elements = [createImage({ src: PNG }), group]
    d.pages[1].elements = [createImage({ src: 'https://example.com/a.jpg' })]
    const { doc: out, files } = extractAssets(d)
    expect([...files.keys()]).toEqual(['assets/1.png'])
    expect(new TextDecoder().decode(files.get('assets/1.png'))).toBe('png-bytes')
    const srcs = [
      out.pages[0].elements[0],
      (out.pages[0].elements[1] as GroupElement).children[0],
    ].map((e) => (e as { src: string }).src)
    expect(srcs).toEqual(['assets/1.png', 'assets/1.png'])
    expect((out.pages[1].elements[0] as { src: string }).src).toBe('https://example.com/a.jpg')
    // the input is untouched
    expect((d.pages[0].elements[0] as { src: string }).src).toBe(PNG)
  })

  it('decodes non-base64 data URLs (svg)', () => {
    const d = doc()
    d.pages[0].elements = [createImage({ src: 'data:image/svg+xml,%3Csvg%2F%3E' })]
    const { files } = extractAssets(d)
    expect(new TextDecoder().decode(files.get('assets/1.svg'))).toBe('<svg/>')
  })
})

describe('pageSlugs', () => {
  it('first page is index; names become safe, unique file stems', () => {
    const d = doc()
    d.pages.push(createPage(), createPage())
    d.pages[0].name = 'Home'
    d.pages[1].name = 'About us'
    d.pages[2].name = 'About us'
    d.pages[3].name = '关于我们'
    d.pages[4].name = 'Café Menü'
    expect(pageSlugs(d)).toEqual(['index', 'about-us', 'about-us-2', 'page-4', 'cafe-menu'])
  })

  it('a page named index does not collide', () => {
    const d = doc()
    d.pages[1].name = 'Index'
    expect(pageSlugs(d)).toEqual(['index', 'index-2', 'page-3'])
  })
})

describe('renderPageMarkup', () => {
  it('wraps linked elements in anchors and drops links to missing pages', () => {
    const d = doc()
    const toPage = createText({ id: 'to-page', link: { page: d.pages[1].id } })
    const toUrl = createText({ id: 'to-url', link: { url: 'https://example.com' } })
    const dead = createText({ id: 'dead', link: { page: 'gone' } })
    d.pages[0].elements = [toPage, toUrl, dead]
    const html = renderPageMarkup(d, 0, (id) => (id === d.pages[1].id ? 'about.html' : null))
    const box = document.createElement('div')
    box.innerHTML = html
    const a = box.querySelector('a[data-el-id="to-page"]')
    expect(a?.getAttribute('href')).toBe('about.html')
    const ext = box.querySelector('a[data-el-id="to-url"]')
    expect(ext?.getAttribute('href')).toBe('https://example.com')
    expect(ext?.getAttribute('rel')).toBe('noopener')
    expect(ext?.getAttribute('target')).toBe('_blank')
    expect(box.querySelector('[data-el-id="dead"]')?.tagName).toBe('DIV')
    expect(box.querySelector('[data-oab-page]')).not.toBeNull()
  })
})
