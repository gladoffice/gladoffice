// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import type { ParsedDocFull, StyleDisplay, StyleInfo } from '@gladoffice/docx-engine'
import { docStyleCss } from '../src/renderer/doc-style-css'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

function parsedWith(styleId: string, display: StyleDisplay): ParsedDocFull {
  const styles = new Map<string, StyleInfo>()
  styles.set('Normal', {
    styleId: 'Normal',
    name: 'Normal',
    type: 'paragraph',
    isDefault: true,
  } as StyleInfo)
  styles.set(styleId, {
    styleId,
    name: styleId,
    type: 'paragraph',
    basedOn: 'Normal',
    display,
  } as StyleInfo)
  return { styles, docDefaults: {}, blocks: [] } as unknown as ParsedDocFull
}

describe('docStyleCss paragraph borders', () => {
  it('draws style-level w:pBdr sides with the direct-border look', () => {
    const css = docStyleCss(
      parsedWith('HDR', { borderSides: { b: { color: '1F4E79', szPt: 6 }, t: {} } }),
    )
    expect(css).toContain(
      '[data-style="HDR"] { border-top:1px solid #000;border-bottom:8px solid #1F4E79;padding-top:0;padding-bottom:0 }',
    )
  })

  it('draws double, triple and dashed lines, a double one three times as wide as its w:sz', () => {
    const line = (val: string) => ({ val, szPt: 1.5 })
    const borderSides = { t: line('double'), b: line('dashSmallGap'), l: line('triple') }
    const css = docStyleCss(parsedWith('HDR', { borderSides }))
    expect(css).toContain('border-top:6px double #000;border-bottom:2px dashed #000')
    expect(css).toContain('border-left:10px double #000')
  })

  it('pads only the drawn sides, by w:space, as longhands (a direct side on another edge layers per side)', () => {
    const css = docStyleCss(
      parsedWith('Title', { borderSides: { b: { color: '4F81BD', szPt: 1, spacePt: 4 } } }),
    )
    expect(css).toContain(
      '[data-style="Title"] { border-bottom:1px solid #4F81BD;padding-bottom:4pt }',
    )
    const boxed = docStyleCss(
      parsedWith('Box', { borderSides: { t: { spacePt: 1 }, l: { spacePt: 4 }, b: {}, r: {} } }),
    )
    expect(boxed).toContain('padding-top:1pt;padding-bottom:0 }')
    // not on list items, whose left padding is their indent
    expect(boxed).toContain(
      '[data-style="Box"].doc-para-frame) { padding-right:4px;padding-left:4px }',
    )
  })

  it("a style's side lines and fill stand outside the text, whatever indent the paragraph has", () => {
    const css = docStyleCss(
      parsedWith('Box', {
        indentLeftTwips: 720,
        indentFirstLineTwips: -360,
        borderSides: { l: { spacePt: 4, szPt: 1.5 } },
      }),
    )
    expect(css).toContain('margin-inline-start:36.0pt;--doc-ind-start:36.0pt')
    expect(css).toContain('text-indent:-18.0pt;--doc-hang:18pt')
    const rule = css.split('\n').find((r) => r.includes('--doc-line-start:2px'))!
    expect(rule).toContain('[data-style="Box"]:not(.doc-li, .doc-li-stray, .doc-para-frame)')
    expect(rule).toContain('--doc-gap-start:5.4pt')
    expect(rule).toMatch(/margin-inline:calc\([^;]+\) !important/)
    // a line under the text needs no room beside it, its hanging first line does
    const under = docStyleCss(parsedWith('Title', { borderSides: { b: {} } }))
    expect(under).toContain('padding-inline:calc(var(--doc-hang,0px)')
    expect(under).not.toContain('--doc-line-start:')
  })

  it('emits nothing for a side reset to none', () => {
    const css = docStyleCss(parsedWith('Off', { borderSides: { b: null } }))
    expect(css).not.toContain('border-')
    expect(css).not.toContain('padding:')
  })
})
