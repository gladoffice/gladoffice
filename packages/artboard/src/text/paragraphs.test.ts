// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Paragraph properties (schema 3): align, spaceBefore, spaceAfter and level per paragraph.
import { flushSync, mount, unmount } from 'svelte'
import { describe, expect, it } from 'vitest'
import ElementNode from '../components/canvas/ElementNode.svelte'
import { parseOab, serializeDoc } from '../export/oab'
import { pageToSvg } from '../export/svg'
import type { TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { readEditorDom, writeEditorDom } from './dom'
import { alignBox, normalizeText, setParagraphs, styleRange, textParagraphs } from './runs'

const deck = () => {
  const el = createText({ text: 'Title\nOne\nTwo', fontSize: 20, lineHeight: 1, align: 'left' })
  setParagraphs(el, [
    { runs: [{ text: 'Title' }], align: 'center', spaceAfter: 12 },
    { runs: [{ text: 'One' }], level: 1 },
    { runs: [{ text: 'Two' }], level: 1, spaceBefore: 6, align: 'left' },
  ])
  return el
}

describe('paragraph properties survive editing, save and export', () => {
  it('stay canonical: kept without run overrides, dropped when equal to the box', () => {
    const el = deck()
    expect(el.paragraphs!.map(({ runs: _runs, ...p }) => p)).toEqual([
      { align: 'center', spaceAfter: 12 },
      { level: 1 },
      // left is the box's own alignment
      { level: 1, spaceBefore: 6 },
    ])
    // without any property, plain text needs no paragraphs
    setParagraphs(el, [{ runs: [{ text: 'Title' }] }, { runs: [{ text: 'One' }], level: 0 }])
    expect(el.paragraphs).toBeUndefined()
  })

  it('styling runs keeps them', () => {
    const el = deck()
    styleRange(el, 0, 5, { fontWeight: 700 })
    expect(textParagraphs(el)[0]).toMatchObject({ align: 'center', spaceAfter: 12 })
    expect(textParagraphs(el)[2]).toMatchObject({ level: 1, spaceBefore: 6 })
  })

  it('the editor DOM carries them per paragraph, and a split paragraph keeps them', () => {
    const el = deck()
    const host = document.createElement('div')
    writeEditorDom(host, el)
    // Enter in a contenteditable clones the paragraph's block with its attributes
    const second = host.children[1]!
    const clone = second.cloneNode(false) as HTMLElement
    clone.textContent = 'and a half'
    second.after(clone)
    const read = readEditorDom(host)
    expect(read.map((p) => p.runs.map((r) => r.text).join(''))).toEqual([
      'Title',
      'One',
      'and a half',
      'Two',
    ])
    expect(read[2]).toMatchObject({ level: 1 })
    expect(read[0]).toMatchObject({ align: 'center', spaceAfter: 12 })
  })

  it('save and load keep them and drop bad values', () => {
    const doc = createDocument({ name: 'p', width: 800, height: 600 })
    const el = deck()
    doc.pages[0].elements.push(el)
    const back = parseOab(serializeDoc(doc)).pages[0].elements[0] as TextElement
    expect(back.paragraphs).toEqual(el.paragraphs)
    const raw = JSON.parse(serializeDoc(doc))
    Object.assign(raw.pages[0].elements[0].paragraphs[0], {
      align: 'sideways',
      spaceAfter: 'lots',
      level: 42,
    })
    const cleaned = parseOab(JSON.stringify(raw)).pages[0].elements[0] as TextElement
    expect(cleaned.paragraphs![0]).toEqual({ runs: [{ text: 'Title' }] })
  })

  it('svg export spaces and aligns paragraphs', () => {
    const doc = createDocument({ name: 'p', width: 800, height: 600 })
    const el = deck()
    el.width = 400
    doc.pages[0].elements.push(el)
    const spans = [
      ...new DOMParser()
        .parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
        .querySelectorAll('tspan'),
    ]
    const [title, one, two] = spans.map((s) => ({
      x: Number(s.getAttribute('x')),
      y: Number(s.getAttribute('y')),
    }))
    // the title is centred; One starts 12px lower than an unspaced line would
    expect(title!.x).toBe(200)
    expect(one!.y - title!.y).toBeCloseTo(20 + 12, 5)
    expect(two!.y - one!.y).toBeCloseTo(20 + 6, 5)
  })

  it('the canvas lays them out', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const app = mount(ElementNode, { target: host, props: { el: deck() } })
    flushSync()
    const blocks = host.querySelectorAll<HTMLElement>('[data-para]')
    expect(blocks).toHaveLength(3)
    expect(blocks[0]!.style.textAlign).toBe('center')
    expect(blocks[0]!.style.paddingBottom).toBe('12px')
    expect(blocks[2]!.style.paddingTop).toBe('6px')
    expect(blocks[1]!.getAttribute('style')).toMatch(/padding-inline-start: ?1.4em/)
    void unmount(app)
    host.remove()
  })
})

describe('alignBox', () => {
  it('aligning the box clears paragraphs aligned on their own', () => {
    const el = deck()
    alignBox(el, 'right')
    expect(el.align).toBe('right')
    expect(textParagraphs(el).map((p) => p.align)).toEqual([undefined, undefined, undefined])
    expect(textParagraphs(el)[0]).toMatchObject({ spaceAfter: 12 })
  })
})

describe('normalizeText', () => {
  it('a paragraph property alone keeps the paragraphs', () => {
    const el = createText({ text: 'a\nb' })
    el.paragraphs = [{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }], spaceBefore: 4 }]
    normalizeText(el)
    expect(el.paragraphs?.[1]).toEqual({ runs: [{ text: 'b' }], spaceBefore: 4 })
  })
})
