// SPDX-License-Identifier: Apache-2.0
/**
 * Text box paragraphs and an inline text box's anchor paragraph take the document's
 * default paragraph spacing, as in Word (docs/spec/docs-layout-fields.md, Text boxes;
 * fixtures/docs/08-textboxes-shapes.docx).
 */
import { describe, expect, it } from 'vitest'
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import { docStyleCss } from '../src/renderer/doc-style-css'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

function parsedWith(afterTwips: number): ParsedDocFull {
  return {
    styles: new Map(),
    docDefaults: { sizeHalfPoints: 22, spaceAfterTwips: afterTwips },
    blocks: [],
  } as unknown as ParsedDocFull
}

/** the declarations of the first rule whose selector list names `selector` */
function ruleFor(css: string, selector: string): string | null {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(',').map((s) => s.trim())
    if (selectors.includes(selector)) return match[2]!
  }
  return null
}

describe('text box paragraph spacing', () => {
  it('text box paragraphs take the document default paragraph spacing', () => {
    const rule = ruleFor(docStyleCss(parsedWith(160)), '.doc-page .doc-textbox-para')
    expect(rule).toContain('margin-bottom:8.0pt')
    expect(rule).toContain('margin-top:0.0pt')
  })

  it("an inline text box's anchor paragraph keeps its paragraph spacing", () => {
    const css = docStyleCss(parsedWith(160))
    const rule = ruleFor(
      css,
      '.doc-page .doc-protected-textboxes:not(.doc-protected-floating):not(.doc-protected-wrapside)',
    )
    expect(rule).toContain('margin-bottom:8.0pt')
  })

  it("the text beside a side-wrapped box keeps its paragraph's spacing", () => {
    const css = docStyleCss(parsedWith(160))
    expect(ruleFor(css, '.doc-page .doc-protected-wrapside > .doc-textbox-stray')).toContain(
      'margin-bottom:8.0pt',
    )
  })
})
