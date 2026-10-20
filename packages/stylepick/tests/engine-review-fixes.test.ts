// SPDX-License-Identifier: Apache-2.0
// The final review's fix pass (reviews/claude/stylepick-step3-final-review.md, 1–4, 6, 9).
import {
  normalizeText,
  type ArtboardDocument,
  type CanvasElement,
  type Page,
  type ShapeElement,
  type TableElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { resolveStyle, restyle, type ResolvedStyle } from '../src/engine/resolve'
import { writeDeco } from '../src/engine/deco'
import { writeMotion } from '../src/engine/motion'
import { ROLE_TABLE } from '../src/engine/roles'
import { backdropOf, rolesOf } from '../src/engine/scheme'
import { writeTable, writeText, type WriteCtx } from '../src/engine/text'

const base = resolveStyle('bauhaus', { fonts: 'sora-figtree' })
const roles = rolesOf(base.values.colour, 'light')
const ctx = (elements: CanvasElement[], style: ResolvedStyle = base): WriteCtx => ({
  roles,
  style,
  page: { id: 'p', background: '#fff', elements } as Page,
  skip: (el, p) => !!el.custom?.includes(p),
  lineScale: 1,
})
const box = { x: 0, y: 0, rotation: 0, opacity: 1 }
const text = (more: Partial<TextElement> = {}): TextElement =>
  ({
    id: 't',
    type: 'text',
    ...box,
    x: 100,
    y: 100,
    width: 200,
    height: 40,
    text: 'Harbour lights',
    fontFamily: 'Old',
    fontSize: 30,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color: '#123456',
    ...more,
  }) as TextElement

describe('final review fixes', () => {
  it('1: ornaments, textures and drawings are no backdrop', () => {
    const t = text()
    const picture = {
      id: 'i',
      type: 'image',
      role: 'picture',
      ...box,
      width: 500,
      height: 500,
    } as CanvasElement
    for (const deco of ['ornament', 'texture', 'drawing'])
      expect(
        backdropOf(t, {
          id: 'p',
          background: '#fff',
          elements: [
            picture,
            { id: 'o', type: 'shape', deco, ...box, width: 500, height: 500 } as CanvasElement,
            t,
          ],
        } as Page),
      ).toBe('picture')
  })

  it('2: transparent and none text colours stay', () => {
    const t = text({
      color: 'transparent',
      strokeColor: '#000',
      paragraphs: [{ runs: [{ text: 'Harbour lights', color: 'none' }] }],
    })
    writeText(t, ROLE_TABLE.title, ctx([t]))
    expect([t.color, t.paragraphs![0]!.runs[0]!.color]).toEqual(['transparent', 'none'])
  })

  it('3: a card outline owns the compound line', () => {
    const style = {
      ...base,
      values: {
        ...base.values,
        lines: { ...base.values.lines, strokeCompound: 'dbl' as const },
        shapes: { ...base.values.shapes, outline: { width: 2, role: 'line' as const } },
      },
    }
    const card = {
      id: 'c',
      type: 'shape',
      shapeId: 'rect',
      ...box,
      width: 10,
      height: 10,
      fill: '#fff',
      strokeWidth: 0,
    } as ShapeElement
    writeDeco(card, 'card', ctx([card], style))
    expect(card.strokeCompound).toBe('dbl')
  })

  it('4: a run font differs from its base, so editing keeps the emphasis', () => {
    const t = text({
      role: 'body',
      paragraphs: [{ runs: [{ text: 'Harbour ' }, { text: 'lights', fontFamily: 'Old Accent' }] }],
    })
    const doc = {
      schema: 3,
      id: 'd',
      name: 'd',
      width: 1000,
      height: 600,
      pages: [{ id: 'p', background: '#ffffff', elements: [t] }],
      createdAt: 0,
      updatedAt: 0,
    } as ArtboardDocument
    const once = restyle(doc, base).doc
    const edited = once.pages[0]!.elements.find((e) => e.id === 't') as TextElement
    normalizeText(edited)
    const runs = edited.paragraphs?.[0]?.runs ?? []
    expect(runs.some((r) => r.fontFamily !== undefined)).toBe(true)
    expect(runs.find((r) => r.fontFamily)!.fontFamily).not.toBe(edited.fontFamily)
  })

  it('6: a hidden ornament blank takes no entrance slot', () => {
    const els = [
      {
        id: 'o',
        type: 'shape',
        deco: 'ornament',
        ornamentKind: 'edge',
        hidden: true,
        ...box,
        width: 10,
        height: 10,
      },
      { ...text({ role: 'body' }), y: 50 },
    ] as CanvasElement[]
    const style = resolveStyle('bauhaus', { motion: 'spring-pop' })
    const c = ctx(els, style)
    writeMotion(c.page, c)
    expect('animation' in c.page.elements[0]!).toBe(false)
    expect(c.page.elements[1]!.animation!.order).toBe(0)
  })

  it('9: table cells keep runs the user formatted', () => {
    const table = {
      id: 'tb',
      type: 'table',
      ...box,
      width: 100,
      height: 20,
      columns: [100],
      padding: 2,
      borderColor: '#999',
      borderWidth: 1,
      fontFamily: 'A',
      fontSize: 12,
      fontWeight: 400,
      italic: false,
      underline: false,
      strike: false,
      color: '#000',
      align: 'left',
      lineHeight: 1.2,
      letterSpacing: 0,
      custom: ['runs'],
      rows: [
        {
          height: 20,
          cells: [{ text: 'x', paragraphs: [{ runs: [{ text: 'x', color: '#ff0000' }] }] }],
        },
      ],
    } as TableElement
    writeTable(table, ctx([table]))
    expect(table.rows[0]!.cells[0]!.paragraphs![0]!.runs[0]!.color).toBe('#ff0000')
  })
})
