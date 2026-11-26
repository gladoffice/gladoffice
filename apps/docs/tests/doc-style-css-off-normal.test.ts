// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ParsedDocFull, StyleDisplay, StyleInfo } from '@gladoffice/docx-engine'
import { docStyleCss } from '../src/renderer/doc-style-css'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

// Rec2015_018: Normal ("N-DO NOT USE") is red; Body Text is based on nothing
function parsed(basedOn: string | undefined, display: StyleDisplay = {}): ParsedDocFull {
  const styles = new Map<string, StyleInfo>()
  styles.set('Normal', {
    styleId: 'Normal',
    name: 'Normal',
    type: 'paragraph',
    isDefault: true,
    display: { color: 'FF0000', sizeHalfPoints: 24, bold: true },
  } as StyleInfo)
  styles.set('BodyText', {
    styleId: 'BodyText',
    name: 'Body Text',
    type: 'paragraph',
    ...(basedOn ? { basedOn } : {}),
    display,
  } as StyleInfo)
  return {
    styles,
    docDefaults: { sizeHalfPoints: 20 },
    blocks: [],
    numbering: new Map(),
  } as unknown as ParsedDocFull
}

const rule = (css: string) => css.match(/\[data-style="BodyText"\] \{([^}]*)\}/)?.[1] ?? ''

describe('paragraph styles off the Normal chain', () => {
  it('a style off the Normal chain resets the colour and size Normal sets', () => {
    const own = rule(docStyleCss(parsed(undefined)))
    expect(own).toContain('color:var(--docs-paper-ink)')
    expect(own).toContain('font-size:10pt')
    expect(own).toContain('font-weight:400')
    // its own values still win
    const red = rule(docStyleCss(parsed(undefined, { color: '00FF00', sizeHalfPoints: 18 })))
    expect(red).toContain('color:#00FF00')
    expect(red).toContain('font-size:9pt')
    expect(red).not.toContain('paper-ink')
  })

  it('a style based on Normal keeps inheriting them', () => {
    const css = rule(docStyleCss(parsed('Normal')))
    expect(css).not.toContain('color:')
    expect(css).not.toContain('font-size:')
    expect(css).not.toContain('font-weight:')
  })
})
