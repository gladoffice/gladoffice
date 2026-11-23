// SPDX-License-Identifier: Apache-2.0
// Text glow (docs/spec/editors/design-styles.md, Text glow; audit B4).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { applyDesignOps } from '../agent/design-ops'
import { textCss } from '../components/canvas/bridge'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { pageToSvg } from './svg'

function doc(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.pages[0]!.elements.push(createText({ id: 't', text: 'Neon' }))
  return d
}
const text = (d: ArtboardDocument) => d.pages[0]!.elements[0] as TextElement

describe('text glow', () => {
  it('setEffects puts a glow on text', () => {
    const out = applyDesignOps(doc(), [
      { op: 'setEffects', id: 't', glow: { color: '#ff00ff', size: 12, opacity: 0.5 } },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    expect(text(out.doc).glow).toEqual({ color: '#ff00ff80', size: 12 })
    // without opacity the colour stays as given; null removes it
    const plain = applyDesignOps(out.doc, [
      { op: 'setEffects', id: 't', glow: { color: '#00ffff', size: 6 } },
    ])
    if ('failure' in plain) throw new Error(plain.failure.error)
    expect(text(plain.doc).glow).toEqual({ color: '#00ffff', size: 6 })
    const gone = applyDesignOps(plain.doc, [{ op: 'setEffects', id: 't', glow: null }])
    if ('failure' in gone) throw new Error(gone.failure.error)
    expect('glow' in text(gone.doc)).toBe(false)
  })

  it('setEffects refuses soft edges on text', () => {
    const out = applyDesignOps(doc(), [{ op: 'setEffects', id: 't', softEdge: 4 }])
    expect('failure' in out && out.failure.error).toMatch(/soft edges and reflection/)
  })

  it('a text glow draws as a text shadow on the glyphs', () => {
    const el = createText({ text: 'Neon', glow: { color: '#ff00ff80', size: 12 } })
    expect(textCss(el)).toContain('text-shadow:0 0 6px #ff00ff80, 0 0 6px #ff00ff80')
    const both = createText({
      text: 'Neon',
      shadow: { x: 2, y: 2, blur: 4, color: '#000000' },
      glow: { color: '#ff00ff', size: 10 },
    })
    expect(textCss(both)).toContain(
      'text-shadow:2px 2px 4px #000000, 0 0 5px #ff00ff, 0 0 5px #ff00ff',
    )
  })

  it('a text glow survives a .glad round trip', () => {
    const d = doc()
    text(d).glow = { color: '#ff00ff80', size: 12 }
    expect(text(parseGladOfficeFile(serializeDoc(d))).glow).toEqual({
      color: '#ff00ff80',
      size: 12,
    })
  })

  it('the SVG export draws a text glow', () => {
    const d = doc()
    text(d).glow = { color: '#ff00ff', size: 12 }
    const svg = pageToSvg(d, 0)
    expect(svg).toMatch(/<feDropShadow dx="0" dy="0" stdDeviation="3" flood-color="#ff00ff"\/>/)
    expect(svg).toMatch(/<text[^>]* filter="url\(#[^)]+\)"/)
  })
})
