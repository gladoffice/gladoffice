// SPDX-License-Identifier: Apache-2.0
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ArtboardDocument, CanvasElement, TextElement } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { applyStyle, resolveStyle } from '../src/engine'

const text = (id: string, x: number, more: Partial<TextElement> = {}): TextElement =>
  ({
    id,
    type: 'text',
    x,
    y: 100,
    width: 400,
    height: 60,
    rotation: 0,
    opacity: 1,
    text: 'Harbour lights',
    fontFamily: 'Old',
    fontSize: 40,
    fontWeight: 300,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color: '#111111',
    ...more,
  }) as TextElement
const docOf = (elements: CanvasElement[]): ArtboardDocument =>
  ({
    schema: 3,
    id: 'd',
    name: 'd',
    width: 1000,
    height: 600,
    pages: [{ id: 'p', background: '#ffffff', elements }],
    createdAt: 0,
    updatedAt: 0,
  }) as ArtboardDocument

describe('artboard model wiring', () => {
  const style = resolveStyle('bauhaus')

  it('lets a shadow copy of a heading follow it into refit, colours untouched', () => {
    const shadow = text('shadow', 104, { color: '#00000066', strokeColor: '#ffffff' })
    const { doc, refit } = applyStyle(docOf([shadow, text('title', 100, { role: 'title' })]), style)
    const [copy, original] = ['shadow', 'title'].map(
      (id) => doc.pages[0]!.elements.find((e) => e.id === id) as TextElement,
    )
    expect([copy!.fontFamily, copy!.fontWeight]).toEqual([
      original!.fontFamily,
      original!.fontWeight,
    ])
    expect([copy!.color, copy!.strokeColor]).toEqual(['#00000066', '#ffffff'])
    expect(refit).toEqual(['shadow', 'title'])
  })

  it('never touches a drawing, alone or as a group', () => {
    const line = {
      id: 'l',
      type: 'line',
      deco: 'drawing',
      x: 0,
      y: 0,
      width: 50,
      height: 0,
      rotation: 0,
      opacity: 1,
      stroke: '#123456',
      strokeWidth: 3,
      strokeStyle: 'solid',
      strokeKind: 'chalk',
      startCap: 'none',
      endCap: 'none',
    } as CanvasElement
    const group = {
      id: 'g',
      type: 'group',
      deco: 'drawing',
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      rotation: 0,
      opacity: 1,
      children: [{ ...line, id: 'l2', deco: undefined }],
    } as CanvasElement
    const { doc } = applyStyle(docOf([line, group]), style)
    expect(doc.pages[0]!.elements.filter((e) => e.id === 'l' || e.id === 'g')).toEqual([
      line,
      group,
    ])
  })

  it('imports artboard only through its model entry', () => {
    const dir = join(import.meta.dirname, '../src/engine')
    for (const f of readdirSync(dir))
      expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(
        /@gladoffice\/artboard\/(?!model')|artboard\/src/,
      )
  })
})
