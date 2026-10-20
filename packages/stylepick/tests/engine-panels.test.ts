// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  ArtboardDocument,
  CanvasElement,
  ShapeElement,
  TextElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { applyStyle, resolveStyle } from '../src/engine'
import { rolesOf } from '../src/engine/scheme'

const ROOT = join(import.meta.dirname, '..', '..')
const template = (id: string): ArtboardDocument => {
  const t = JSON.parse(readFileSync(join(ROOT, `templates/templates/${id}.json`), 'utf8'))
  return {
    schema: 3,
    id,
    name: t.name,
    width: t.width,
    height: t.height,
    pages: t.pages,
    createdAt: 0,
    updatedAt: 0,
  } as ArtboardDocument
}
const byId = (d: ArtboardDocument, id: string) => d.pages[0]!.elements.find((e) => e.id === id)!
const box = { rotation: 0, opacity: 1 }
const text = (id: string, x: number, y: number, color: string, more = {}): TextElement =>
  ({
    id,
    type: 'text',
    role: 'body',
    x,
    y,
    width: 200,
    height: 40,
    ...box,
    text: 'Harbour lights',
    fontFamily: 'A',
    fontSize: 20,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color,
    ...more,
  }) as TextElement
const card = (id: string, y: number, fill: string): ShapeElement =>
  ({
    id,
    type: 'shape',
    deco: 'card',
    shapeId: 'rect',
    x: 0,
    y,
    width: 1000,
    height: 200,
    ...box,
    fill,
    strokeWidth: 0,
  }) as ShapeElement
const docOf = (background: string, elements: CanvasElement[]) =>
  ({
    schema: 3,
    id: 'd',
    name: 'd',
    width: 1000,
    height: 600,
    pages: [{ id: 'p', background, elements }],
    createdAt: 0,
    updatedAt: 0,
  }) as ArtboardDocument

const style = resolveStyle('bauhaus')
const light = rolesOf(style.values.colour, 'light')
const dark = rolesOf(style.values.colour, 'dark')

describe('a colour set per panel', () => {
  it('keeps the poster light bottom panel light on its dark page', () => {
    const out = applyStyle(template('busan-ocean-film-astra150'), style).doc
    expect(out.pages[0]!.background).toBe(dark.ground)
    expect((byId(out, 's7') as ShapeElement).fill).toBe(light.surface)
    expect((byId(out, 't8') as TextElement).color).toBe(light.text)
  })

  it('gives a dark band on a light page the dark set', () => {
    const out = applyStyle(
      docOf('#ffffff', [
        card('band', 400, '#202020'),
        text('on', 100, 450, '#ffffff'),
        text('off', 100, 100, '#000000'),
      ]),
      style,
    ).doc
    expect((byId(out, 'band') as ShapeElement).fill).toBe(dark.surface)
    expect((byId(out, 'on') as TextElement).color).toBe(dark.text)
    expect((byId(out, 'off') as TextElement).color).toBe(light.text)
  })

  it('reads a translucent full-bleed ground through to the background', () => {
    const scrim = {
      ...card('g', 0, 'rgba(75,27,23,0.18)'),
      deco: 'ground',
      height: 600,
    } as ShapeElement
    const out = applyStyle(docOf('#f4efe6', [scrim]), style).doc
    expect(out.pages[0]!.background).toBe(light.ground)
  })

  it('restyles the pages left out of a pages restyle like the others', () => {
    const d = docOf('#ffffff', [text('t', 0, 0, '#111111')])
    d.pages.push({ id: 'p2', background: '#ffffff', elements: [] })
    const ascii = applyStyle(d, resolveStyle('ascii')).doc
    // the editor keeps the document's old style record after a pages restyle (editors.md)
    const one = { ...applyStyle(ascii, style, { pages: [0] }).doc, style: ascii.style }
    expect(applyStyle(one, style).doc.pages).toEqual(applyStyle(d, style).doc.pages)
  })
})

describe('text on photos', () => {
  const picture = {
    id: 'pic',
    type: 'image',
    role: 'picture',
    x: 0,
    y: 0,
    width: 1000,
    height: 600,
    ...box,
    src: 'x',
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
    flipH: false,
    flipV: false,
  } as CanvasElement

  it('keeps light text light and dark text dark, in the new style colours', () => {
    const out = applyStyle(
      docOf('#ffffff', [
        picture,
        text('pale', 10, 10, '#f5f5f5'),
        text('ink', 10, 300, '#101010'),
        text('clear', 10, 500, 'transparent'),
      ]),
      style,
    ).doc
    expect((byId(out, 'pale') as TextElement).color).toBe(dark.text)
    expect((byId(out, 'ink') as TextElement).color).toBe(light.text)
    expect((byId(out, 'clear') as TextElement).color).toBe('transparent')
  })

  it('stays stable through a style whose light set has light text', () => {
    const d = docOf('#ffffff', [picture, text('ink', 10, 300, '#101010')])
    const via = applyStyle(applyStyle(d, resolveStyle('ascii')).doc, style).doc
    expect((byId(via, 'ink') as TextElement).color).toBe(light.text)
  })
})
