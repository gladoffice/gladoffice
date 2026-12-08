// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement, Page, TableElement, TextElement } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { createDocument } from '@gladoffice/artboard/utils/factory'
import { ensureContrast } from '../src/core/color'
import { resolveStyle, restyle } from '../src/engine/resolve'
import { ROLE_TABLE } from '../src/engine/roles'
import { onAccent, rolesOf } from '../src/engine/scheme'
import { scriptOf, writeCopy, writeTable, writeText, type WriteCtx } from '../src/engine/text'

const style = resolveStyle('bauhaus', { fonts: 'fraunces-dm-sans' })
const fonts = style.values.fonts
const roles = rolesOf(style.values.colour, 'light')

const text = (more: Partial<TextElement> = {}): TextElement =>
  ({
    id: 't',
    type: 'text',
    x: 100,
    y: 100,
    width: 200,
    height: 50,
    rotation: 0,
    opacity: 1,
    text: 'Harbour lights',
    fontFamily: 'Old Face',
    fontSize: 32,
    fontWeight: 300,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color: '#123456',
    ...more,
  }) as TextElement
const ctxFor = (elements: CanvasElement[]): WriteCtx => ({
  roles,
  style,
  page: { id: 'p', background: '#fff', elements } as Page,
  skip: (el, p) => !!el.custom?.includes(p),
  lineScale: 1,
})
const write = (el: TextElement, role: keyof typeof ROLE_TABLE, others: CanvasElement[] = []) =>
  writeText(el, ROLE_TABLE[role], ctxFor([...others, el]))

describe('scripts', () => {
  it('take the dominant script by letters', () => {
    expect(scriptOf('Hello world')).toBe('latin')
    expect(scriptOf('秋日展览 2026')).toBe('zh-Hans')
    expect(scriptOf('秋の展覧会')).toBe('ja')
    expect(scriptOf('가을 전시')).toBe('ko')
    expect(scriptOf('معرض الخريف')).toBe('arabic')
    expect(scriptOf('Осенняя выставка')).toBe('cyrillic')
    expect(scriptOf('')).toBe('latin')
    expect(scriptOf('ab Ω')).toBe('latin')
  })

  it('take a CJK face for any CJK letter, which Latin faces lack', () => {
    expect(scriptOf('ab 秋日')).toBe('zh-Hans')
    expect(scriptOf('かな  OK\nABCD  OK')).toBe('ja')
    expect(scriptOf('Seoul 가을')).toBe('ko')
  })
})

describe('text', () => {
  it('writes the heading face and weight, the body face only', () => {
    const h = text()
    expect(write(h, 'title')).toBe(true)
    expect([h.fontFamily, h.fontWeight, h.color]).toEqual([
      fonts.heading.family,
      fonts.heading.weight,
      roles.text,
    ])
    const b = text()
    write(b, 'body')
    expect([b.fontFamily, b.fontWeight]).toEqual([fonts.body.family, 300])
  })

  it('uses the script faces', () => {
    const zh = text({ text: '秋日展览' })
    write(zh, 'body')
    expect(zh.fontFamily).toBe(fonts.scripts['zh-Hans'].body.family)
    const ar = text({ text: 'معرض الخريف' })
    write(ar, 'title')
    expect(ar.fontFamily).toBe(fonts.scripts.arabic.heading.family)
    const q = text({ text: '秋日展览' })
    write(q, 'quote')
    expect(q.fontFamily).toBe(fonts.scripts['zh-Hans'].heading.family)
    const mixed = text({ text: 'かな  OK\nABCD  OK' })
    write(mixed, 'body')
    expect(mixed.fontFamily).toBe(fonts.scripts.ja.body.family)
  })

  it('sets quotes in the accent face', () => {
    const q = text()
    write(q, 'quote')
    expect([q.fontFamily, q.fontWeight]).toEqual([fonts.accent!.family, fonts.accent!.weight])
    const plain = resolveStyle('bauhaus', { fonts: 'sora-figtree' })
    const p = text()
    writeText(p, ROLE_TABLE.quote, { ...ctxFor([p]), style: plain })
    expect([p.fontFamily, p.fontWeight]).toEqual([
      plain.values.fonts.heading.family,
      plain.values.fonts.heading.weight,
    ])
  })

  it('colours by the table, keeps alpha, and reads the backdrop', () => {
    const s = text({ color: '#12345680' })
    write(s, 'subtitle')
    expect(s.color).toBe(`${roles.muted}80`)
    const e = text()
    write(e, 'eyebrow')
    expect(e.color).toBe(roles.primary)
    const c = text()
    write(c, 'cta')
    expect(c.color).toBe(roles.primary)
    const pic = {
      id: 'i',
      type: 'image',
      role: 'picture',
      x: 0,
      y: 0,
      width: 500,
      height: 500,
      rotation: 0,
      opacity: 1,
    }
    const over = text({ bulletColor: '#111111' })
    write(over, 'body', [pic as CanvasElement])
    // on a photo: dark text stays dark, in the new style's text colour; bullets untouched
    expect([over.color, over.bulletColor]).toEqual([roles.text, '#111111'])
    const accent = {
      id: 'a',
      type: 'shape',
      deco: 'accent',
      x: 0,
      y: 0,
      width: 500,
      height: 500,
      rotation: 0,
      opacity: 1,
    }
    const onIt = text()
    write(onIt, 'cta', [accent as CanvasElement])
    expect(onIt.color).toBe(onAccent(roles))
  })

  it('writes the bullet colour only when present', () => {
    const b = text({ bulletColor: '#000000' })
    write(b, 'list')
    expect(b.bulletColor).toBe(roles.primary)
    const n = text()
    write(n, 'list')
    expect('bulletColor' in n).toBe(false)
  })

  it('rewrites run overrides by presence', () => {
    const t = text({
      paragraphs: [
        {
          runs: [
            { text: 'Harbour ' },
            { text: 'lights', color: '#ff0000', fontFamily: 'X', fontWeight: 900 },
          ],
        },
      ],
    })
    write(t, 'body')
    expect(t.paragraphs![0]!.runs).toEqual([
      { text: 'Harbour ' },
      { text: 'lights', color: roles.primary, fontFamily: fonts.accent!.family, fontWeight: 900 },
    ])
    const e = text({ paragraphs: [{ runs: [{ text: 'Harbour lights', color: '#ff0000' }] }] })
    write(e, 'eyebrow')
    // the accent, made to read on the white page as large text (5.8.1)
    expect(e.paragraphs![0]!.runs[0]!.color).toBe(ensureContrast(roles.accent, '#ffffff', 3))
  })

  it('leaves what the user set', () => {
    const runs = [{ runs: [{ text: 'Harbour lights', color: '#ff0000' }] }]
    const t = text({ custom: ['runs', 'color'], paragraphs: structuredClone(runs) })
    write(t, 'title')
    expect(t.paragraphs).toEqual(runs)
    expect(t.color).toBe('#123456')
    expect(t.fontFamily).toBe(fonts.heading.family)
  })

  it('reports a refit only when a face changed', () => {
    const t = text()
    expect(write(t, 'title')).toBe(true)
    expect(write(t, 'title')).toBe(false)
  })

  it('lets a text copy follow its original', () => {
    const original = text()
    write(original, 'title')
    const copy = text({ id: 'c', color: '#000000', strokeColor: '#ffffff' })
    expect(writeCopy(copy, original, ctxFor([copy]))).toBe(true)
    expect([copy.fontFamily, copy.fontWeight, copy.color, copy.strokeColor]).toEqual([
      original.fontFamily,
      original.fontWeight,
      '#000000',
      '#ffffff',
    ])
  })
})

describe('tables', () => {
  const table = (): TableElement =>
    ({
      id: 'tb',
      type: 'table',
      x: 0,
      y: 0,
      width: 300,
      height: 100,
      rotation: 0,
      opacity: 1,
      columns: [150, 150],
      padding: 4,
      borderColor: '#999999',
      borderWidth: 1,
      fontFamily: 'Old',
      fontSize: 14,
      fontWeight: 400,
      italic: false,
      underline: false,
      strike: false,
      color: '#000000',
      align: 'left',
      lineHeight: 1.2,
      letterSpacing: 0,
      look: { style: 'banded-blue', header: true, banded: true },
      styleId: '{guid}',
      rows: [
        {
          height: 50,
          cells: [
            { text: 'a', fill: '#eeeeee', borders: { top: { color: '#ff0000', width: 1 } } },
            {
              text: 'b',
              paragraphs: [{ runs: [{ text: 'b', color: '#00ff00', fontFamily: 'Y' }] }],
            },
          ],
        },
      ],
    }) as TableElement

  it('writes body font, text colour, line borders and surface cells', () => {
    const t = table()
    writeTable(t, ctxFor([t]))
    expect([t.fontFamily, t.color, t.borderColor]).toEqual([
      fonts.body.family,
      roles.text,
      roles.line,
    ])
    const [a, b] = t.rows[0]!.cells
    expect(a!.fill).toBe(roles.surface)
    expect(a!.borders!.top!.color).toBe(roles.line)
    expect('fill' in b!).toBe(false)
    expect(b!.paragraphs![0]!.runs[0]).toEqual({
      text: 'b',
      color: roles.primary,
      fontFamily: fonts.accent!.family,
    })
    expect([t.look, t.styleId]).toEqual([
      { style: 'banded-blue', header: true, banded: true },
      '{guid}',
    ])
  })

  it('restyles plain-colour table cells and preserves gradient fills', () => {
    const t = table()
    t.role = 'table'
    const gradient = {
      type: 'linear' as const,
      angle: 45,
      stops: [
        { offset: 0, color: '#ff0000' },
        { offset: 1, color: '#0000ff80' },
      ],
    }
    t.rows[0]!.cells[1]!.fill = gradient
    const doc = createDocument({ width: 1000, height: 600, name: 'Table fills' })
    doc.pages = [{ ...ctxFor([t]).page, background: roles.ground }]

    const page = restyle(doc, style).doc.pages[0]!
    const out = page.elements.find((el) => el.id === t.id) as TableElement

    expect(out.rows[0]!.cells.map((cell) => cell.fill)).toEqual([roles.surface, gradient])
  })

  it('keeps cells the user styled', () => {
    const t = { ...table(), custom: ['rows'] }
    const before = structuredClone(t.rows)
    writeTable(t, ctxFor([t]))
    expect(t.rows).toEqual(before)
  })
})
