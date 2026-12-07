// SPDX-License-Identifier: Apache-2.0
/**
 * The line-box strut faces (docs/spec/docs-layout-fields.md, East Asian line boxes) reuse
 * the bundled blank face. A production build serves fonts.css from `assets/` with URLs
 * relative to it; copied as written into the document's inline stylesheet, the URL
 * resolved against the page instead, the strut face failed to load and CJK lines fell
 * back to the system face's box (27 px a line instead of 24, corpus 10 five pages).
 * Its own file: the blank face's source is cached per module.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import { docStyleCss } from '../src/renderer/doc-style-css'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

afterEach(() => {
  vi.restoreAllMocks()
})

function stubMetricsCanvas(ascent: number, descent: number) {
  const fake = {
    font: '',
    measureText: () => ({ fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    fake as unknown as CanvasRenderingContext2D,
  )
}

/** A built fonts.css, linked from the build's assets folder (jsdom loads no linked sheets). */
function linkBuiltFontsCss() {
  const blank = {
    type: CSSRule.FONT_FACE_RULE,
    style: {
      getPropertyValue: (name: string) =>
        name === 'font-family'
          ? "'GladOffice PUA Blank'"
          : name === 'src'
            ? 'url("GladOfficePUABlank--CeUPNb7.woff2") format("woff2")'
            : '',
    },
  }
  const sheet = { href: 'https://gladoffice.test/app/assets/fonts-BirOjFN4.css', cssRules: [blank] }
  vi.spyOn(document, 'styleSheets', 'get').mockReturnValue([
    sheet,
  ] as unknown as StyleSheetList)
}

describe('strut face source', () => {
  it('the strut face loads the blank face from where the built stylesheet links it', () => {
    stubMetricsCanvas(1160, 288)
    linkBuiltFontsCss()
    const parsed = {
      styles: new Map(),
      docDefaults: { asciiFont: 'Calibri', eastAsiaFont: '宋体' },
      blocks: [],
    } as unknown as ParsedDocFull
    const css = docStyleCss(parsed)
    expect(css).toContain(
      "@font-face { font-family:'GladOffice Grid Strut'; " +
        'src:url("https://gladoffice.test/app/assets/GladOfficePUABlank--CeUPNb7.woff2") format("woff2")',
    )
  })
})
