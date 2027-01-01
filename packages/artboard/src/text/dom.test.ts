// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fontStack } from '@gladoffice/fonts/fallback'
import { describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import {
  readEditorDom,
  runCss,
  selectionOffsets,
  selectOffsets,
  spaceEditorDom,
  writeEditorDom,
} from './dom'
import { setParagraphs, styleRange } from './runs'

const host = (html = '') => {
  const div = document.createElement('div')
  div.innerHTML = html
  document.body.replaceChildren(div)
  return div
}

describe('the editor DOM serializes to runs and back', () => {
  it('round-trips styled paragraphs', () => {
    const el = createText({ text: 'Hello world\n\nend', fontSize: 20 })
    styleRange(el, 6, 11, { fontWeight: 700, color: '#ff0000' })
    const h = host()
    writeEditorDom(h, el)
    expect(h.children).toHaveLength(3)
    expect(h.querySelector('[data-run]')?.textContent).toBe('world')
    const back = createText({ fontSize: 20 })
    setParagraphs(back, readEditorDom(h))
    expect(back.text).toBe(el.text)
    expect(back.paragraphs).toEqual(el.paragraphs)
  })

  it('the editing box gives its ends no space when a paragraph is added, and keeps it in the model', () => {
    const spaced = (text: string) => ({ runs: [{ text }], spaceBefore: 10, spaceAfter: 20 })
    const h = host()
    writeEditorDom(h, { ...createText(), paragraphs: [spaced('One'), spaced('Two')] })
    const last = h.lastElementChild as HTMLElement
    expect([last.style.paddingTop, last.style.paddingBottom]).toEqual(['10px', ''])
    h.append(last.cloneNode(true))
    spaceEditorDom(h)
    expect(last.style.paddingBottom).toBe('20px')
    expect((h.firstElementChild as HTMLElement).style.paddingTop).toBe('')
    expect(readEditorDom(h).map((p) => [p.spaceBefore, p.spaceAfter])).toEqual([
      [10, 20],
      [10, 20],
      [10, 20],
    ])
  })

  it('writes plain text without spans', () => {
    const h = host()
    writeEditorDom(h, createText({ text: 'a\nb' }))
    expect(h.innerHTML).toBe('<div>a</div><div>b</div>')
  })

  it.each([
    ['bare text', 'abc', 'abc'],
    ['blocks', '<div>a</div><div>b</div>', 'a\nb'],
    ['text then blocks (Chrome after Enter)', 'a<div>b</div><div>c</div>', 'a\nb\nc'],
    ['an empty line', '<div>a</div><div><br></div><div>b</div>', 'a\n\nb'],
    ['a trailing br only holds the line', '<div>a<br></div>', 'a'],
    ['soft breaks', 'a<br>b', 'a\nb'],
    ['a soft break at the end', 'a<br><br>', 'a\n'],
    ['newlines in text', '<div>a\nb</div>', 'a\nb'],
    ['an empty box', '<br>', ''],
    ['nothing', '', ''],
    ['paragraphs', '<p>a</p><p>b</p>', 'a\nb'],
  ])('reads %s', (_label, html, expected) => {
    const back = createText()
    setParagraphs(back, readEditorDom(host(html)))
    expect(back.text).toBe(expected)
  })

  it('reads run styles from spans, nested elements and browser tags', () => {
    const h = host(
      '<div><span data-run=\'{"color":"#ff0000"}\'>re<b>d</b></span> <i>it</i><span data-run="{bad">x</span></div>',
    )
    expect(readEditorDom(h)).toEqual([
      {
        runs: [
          { text: 're', color: '#ff0000' },
          { text: 'd', color: '#ff0000', fontWeight: 700 },
          { text: ' ' },
          { text: 'it', italic: true },
          { text: 'x' },
        ],
      },
    ])
  })

  it('keeps the style of an empty styled line', () => {
    const h = host('<div>a</div><div><span data-run=\'{"fontSize":40}\'><br></span></div>')
    expect(readEditorDom(h)).toEqual([
      { runs: [{ text: 'a' }] },
      { runs: [{ text: '', fontSize: 40 }] },
    ])
  })

  it('maps selections to plain-text offsets and back', () => {
    const el = createText({ text: 'Hello world\n\nend' })
    styleRange(el, 6, 11, { fontWeight: 700 })
    const h = host()
    writeEditorDom(h, el)
    for (const [s, e] of [
      [0, 0],
      [2, 8],
      [6, 11],
      [11, 13],
      [12, 12],
      [13, 16],
      [16, 16],
    ]) {
      selectOffsets(h, s, e)
      expect(selectionOffsets(h, document.getSelection())).toEqual({ start: s, end: e })
    }
  })

  it('maps browser-shaped selections', () => {
    const h = host('a<div>bc</div><div><br></div>')
    const sel = document.getSelection()!
    const range = document.createRange()
    range.setStart(h.childNodes[1].firstChild!, 1)
    range.setEnd(h.childNodes[2], 0)
    sel.removeAllRanges()
    sel.addRange(range)
    expect(selectionOffsets(h, sel)).toEqual({ start: 3, end: 5 })
    // outside the box
    range.selectNodeContents(document.body)
    sel.removeAllRanges()
    sel.addRange(range)
    expect(selectionOffsets(h.firstChild as HTMLElement, sel)).toBeNull()
  })

  it('gives run spans only their overrides, with the resolved decoration', () => {
    const el = createText({ text: 'ab', underline: true })
    expect(runCss(el, { color: '#ff0000' })).toBe('color:#ff0000;text-decoration:underline')
    expect(runCss(el, { underline: false, fontFamily: 'Lora' })).toBe(
      `font-family:${fontStack('Lora')}`,
    )
  })
})
