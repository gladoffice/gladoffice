// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part B, The PDF/UA mark.
import { afterEach, expect, it, vi } from 'vitest'
import { SheetTags } from '../src/web/pdf-export/tags'

/** jsdom has no layout: an element's box is its `data-rect`, and a text's that of its element. */
function layOut() {
  const box = (element: Element | null) => {
    const [x, y, width, height] = (element?.getAttribute('data-rect') ?? '0,0,0,0').split(',')
    return new DOMRect(Number(x), Number(y), Number(width), Number(height))
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return box(this)
  })
  Range.prototype.getClientRects = function (this: Range) {
    return [box(this.startContainer.parentElement)] as unknown as DOMRectList
  }
}

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** the tags of a sheet with `content`, whose words are all drawn as text but for `pictured` */
function tagged(content: string, header = '', pictured = '.pictured') {
  layOut()
  document.body.innerHTML = `<div class="pv-page" data-rect="0,0,600,800">${header}<div class="pv-content" data-rect="0,0,600,800">${content}</div></div>`
  const sheet = document.querySelector<HTMLElement>('.pv-page')!
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  const inPicture = new Set<Text>()
  while (walker.nextNode()) {
    const text = walker.currentNode as Text
    if (text.parentElement!.closest('.hidden')) continue
    if (text.parentElement!.closest(pictured)) inPicture.add(text)
    else texts.push(text)
  }
  const tags = new SheetTags('en')
  const { runs } = tags.runs(sheet, texts, inPicture)
  return { complete: tags.complete, runs }
}

/** whether all that a sheet with `content` shows has an element */
const complete = (content: string, header = '') => tagged(content, header).complete

it('a chart without an alternative text has its title and labels for one', () => {
  const chart = (holder = '') =>
    tagged(
      `<div data-pv-block="0" data-doc-protected="" ${holder}><div class="doc-chart-frame" data-rect="0,0,300,200">` +
        '<div class="doc-chart-title" data-rect="0,0,300,20">Sales\n by quarter</div>' +
        '<div class="hidden">Draft</div><svg><text class="pictured" data-rect="0,180,20,10">Q1</text>' +
        '<text class="pictured" data-rect="40,180,20,10">Q2</text></svg></div></div>',
    ).runs.map(({ tag }) => [tag.role, tag.alt])
  expect(chart()).toEqual([['Figure', 'Sales by quarter, Q1, Q2']])
  expect(chart('data-alt="Sales grew"')).toEqual([['Figure', 'Sales grew']])
})
const shape = (inner = '', box = '10,10,50,50', holder = '') =>
  `<div data-pv-block="0" data-rect="0,0,600,800" ${holder}><div class="doc-textbox" data-rect="${box}">${inner}</div></div>`

it('a shape without words that a sheet shows is content without an element', () => {
  expect(complete('<p data-pv-block="0" data-rect="0,0,90,20">Words</p>')).toBe(true)
  expect(complete(shape())).toBe(false)
  expect(complete(shape('', '10,10,50,50', 'data-alt="An arrow"'))).toBe(false)
  expect(complete(shape('<div class="doc-textbox-para" data-rect="10,10,50,20">Words</div>'))).toBe(
    true,
  )
  expect(complete(shape('<img alt="A lake" data-rect="10,10,50,50">'))).toBe(true)
  // what says nothing, or is not on the sheet, is not missing
  expect(complete(shape('', '10,10,50,50', 'data-decorative="1"'))).toBe(true)
  expect(complete(shape('', '900,10,50,50'))).toBe(true)
})

it('what the end of a sheet cuts is missing when its tag is', () => {
  expect(complete(shape('', '10,720,50,200'))).toBe(false)
  const picture = (box: string) => shape(`<img alt="A lake" data-rect="${box}">`, box)
  expect(complete(picture('10,720,50,200'))).toBe(false)
  expect(complete(picture('10,700,50,150'))).toBe(true)
})

it('a table that is not tagged as one is missing, in a text box, a header or a footer', () => {
  const row = '<div class="page-hf-row"><div class="page-hf-cell">Leeds</div></div>'
  expect(complete(shape(row))).toBe(false)
  expect(complete(`<p data-pv-block="0">Words</p>`, `<div class="page-hf">${row}</div>`)).toBe(
    false,
  )
})
