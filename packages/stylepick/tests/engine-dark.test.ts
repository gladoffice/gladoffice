// SPDX-License-Identifier: Apache-2.0
// Light and dark schemes (docs/spec/stylepick.md 5.10).
import {
  createDocument,
  createImage,
  createShape,
  createText,
  textureFill,
  type ArtboardDocument,
  type CanvasElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { contrast } from '../src/core/color'
import { otherSet, rolesOfDocument, schemeContrast, schemeOf } from '../src/engine/dark'
import { applyItems } from '../src/engine/items'
import { optionValues } from '../src/engine/resolve'
import type { ColourValues } from '../src/items/colour'
import { readJson } from '../tools/lib/data'

/** a light website: a cream ground, navy text, a grey caption, a brick button, a card */
function site(elements: CanvasElement[] = []): ArtboardDocument {
  const doc = createDocument({ width: 1200, height: 800, name: 'Site' })
  doc.kind = 'site'
  doc.pages[0]!.background = '#fbf6ec'
  doc.pages[0]!.elements = [
    createText({ id: 'title', role: 'title', text: 'A long enough title', color: '#1e2f5c', x: 40, y: 40, width: 600, height: 60, fontSize: 48 }),
    createText({ id: 'body', role: 'body', text: 'Body text that is the longest text on the page by far.', color: '#1e2f5c', x: 40, y: 120, width: 600, height: 60 }),
    createText({ id: 'note', role: 'caption', text: 'A caption', color: '#6b6b6b', x: 40, y: 200, width: 300, height: 30 }),
    createText({ id: 'kicker', role: 'eyebrow', text: 'NEW', color: '#b52925', x: 40, y: 10, width: 100, height: 20 }),
    createShape({ id: 'card', deco: 'card', fill: '#efe6d2', x: 700, y: 40, width: 400, height: 300 }),
    createText({ id: 'in-card', role: 'body', text: 'Card text', color: '#1e2f5c', x: 720, y: 60, width: 300, height: 40 }),
    createShape({ id: 'button', deco: 'accent', fill: '#b52925', x: 40, y: 300, width: 200, height: 50 }),
    createText({ id: 'cta', role: 'cta', text: 'Book', color: '#fbf6ec', x: 60, y: 310, width: 160, height: 30 }),
    ...elements,
  ]
  return doc
}

describe('light and dark schemes', () => {
  it('a document’s roles come from its own colours by role', () => {
    const { set, roles } = rolesOfDocument(site())
    expect(set).toBe('light')
    expect(roles).toMatchObject({
      ground: '#fbf6ec',
      surface: '#efe6d2',
      text: '#1e2f5c',
      muted: '#6b6b6b',
      primary: '#b52925',
    })
  })

  it('a dark document’s shown set is dark and its light set is derived', () => {
    const doc = site()
    doc.pages[0]!.background = '#14161c'
    for (const el of doc.pages[0]!.elements)
      if (el.type === 'text' && el.color === '#1e2f5c') el.color = '#f1ede4'
    const scheme = schemeOf(doc)
    expect(scheme.shown).toBe('dark')
    expect(scheme.dark.ground).toBe('#14161c')
    expect(scheme.dark.text).toBe('#f1ede4')
    expect(contrast(scheme.light.text, scheme.light.ground)).toBeGreaterThanOrEqual(4.5)
  })

  it('the derived dark set reads at AA', () => {
    const { roles } = rolesOfDocument(site())
    const dark = otherSet(roles, 'dark')
    for (const ink of ['text', 'muted', 'primary', 'accent', 'accent2'] as const) {
      expect(contrast(dark[ink], dark.ground)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(dark[ink], dark.surface)).toBeGreaterThanOrEqual(4.5)
    }
    // the ground keeps the light ground's warm hue: not grey
    expect(dark.ground).not.toBe('#000000')
  })

  it('a colour option is the document’s scheme', () => {
    const values = optionValues('colour', firstColourOption()) as ColourValues
    const scheme = schemeOf(site(), values)
    expect(scheme.light.ground).toBe(values.light.ground.toLowerCase())
    expect(scheme.dark.text).toBe(values.dark.text.toLowerCase())
    expect(scheme.shown).toBeUndefined()
  })

  it('applying a colour option records both sets', () => {
    const id = firstColourOption()
    const values = optionValues('colour', id) as ColourValues
    const { doc } = applyItems(site(), { colour: { id, values } })
    expect(doc.colorScheme?.light.text).toBe(values.light.text.toLowerCase())
    expect(doc.colorScheme?.dark.ground).toBe(values.dark.ground.toLowerCase())
  })

  it('the contrast check lists text below AA in either scheme and skips text on pictures', () => {
    const doc = site([
      createText({ id: 'faint', role: 'body', text: 'Hard to read', color: '#e8e0cc', x: 40, y: 400, width: 300, height: 30 }),
      createImage({ id: 'photo', src: 'data:image/png;base64,AAAA', x: 600, y: 400, width: 400, height: 300 }),
      createText({ id: 'on-photo', role: 'body', text: 'On the picture', color: '#fbf6ec', x: 650, y: 450, width: 200, height: 30 }),
      createText({ id: 'literal', role: 'body', text: 'A colour of its own', color: '#3a4a40', x: 40, y: 500, width: 300, height: 30 }),
    ])
    const failures = schemeContrast(doc, schemeOf(doc))
    const at = (set: string) => failures.filter((f) => f.set === set).map((f) => f.id)
    expect(at('light')).toContain('faint')
    // a colour not tied to a role follows the lightness curve and is made readable on the
    // dark ground (editors.md, Light and dark colours, Every other colour)
    expect(at('dark')).not.toContain('literal')
    expect(failures.some((f) => f.id === 'on-photo')).toBe(false)
    expect(at('dark')).not.toContain('body')
    expect(at('dark')).not.toContain('cta')
  })

  it('the contrast check reads a texture as part of its backdrop in both schemes', () => {
    const doc = site()
    expect(schemeContrast(doc, schemeOf(doc)).map((f) => f.id)).not.toContain('body')
    // a heavy navy grain over the cream page: the navy body text no longer reads on it
    doc.pages[0]!.backgroundImage = textureFill({
      kind: 'noise',
      seed: 1,
      scale: 1,
      contrast: 1,
      colors: ['#1e2f5c', '#3a4a70'],
      blend: 'normal',
      opacity: 0.9,
      base: '#fbf6ec',
    })
    const failures = schemeContrast(doc, schemeOf(doc))
    const at = (set: string) => failures.filter((f) => f.set === set).map((f) => f.id)
    expect(at('light')).toContain('body')
    // in dark the grain follows the ground and darkens it as much: the pale text reads
    expect(at('dark')).not.toContain('body')
    // a photo fill is a picture: the text on it is skipped
    doc.pages[0]!.backgroundImage = undefined
    doc.pages[0]!.elements.push(
      createShape({
        id: 'framed',
        fill: '#fbf6ec',
        fillImage: { src: 'data:image/webp;base64,UklGRg==', mode: 'stretch' },
        x: 40,
        y: 600,
        width: 400,
        height: 150,
      } as never),
      createText({
        id: 'on-framed',
        role: 'body',
        text: 'On the photo',
        color: '#fbf6ec',
        x: 60,
        y: 650,
        width: 300,
        height: 30,
      }),
    )
    expect(schemeContrast(doc, schemeOf(doc)).some((f) => f.id === 'on-framed')).toBe(false)
  })
})

function firstColourOption(): string {
  return readJson<{ id: string }[]>('data/items/colour.json')[0]!.id
}
