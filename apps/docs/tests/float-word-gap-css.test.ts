// SPDX-License-Identifier: Apache-2.0
/**
 * Word moves a line below a side-wrapped picture when its first word does not fit
 * beside it (31-newsletter-layout: 63 pt beside the Leeds picture, narrower than
 * "Environmental"). The editor's inherited overflow-wrap:break-word would instead
 * shatter the word into the gap, so paragraphs beside such floats turn it off and
 * CSS float rules move the line down (docs/spec/docs-document-runtime.md).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = ['styles.css', 'styles-canvas.css']
  .map((file) => readFileSync(join(__dirname, '../src/renderer', file), 'utf8'))
  .join('\n')

describe('floating picture word gap', () => {
  it('a line whose first word does not fit beside a wrapped picture moves below it', () => {
    const rule = /([^{}]*)\{[^}]*overflow-wrap:\s*normal[^}]*\}/g
    const selectors = [...css.matchAll(rule)].map((m) => m[1]).join(' ')
    for (const mode of ['square', 'tight', 'through'])
      for (const side of ['left', 'right']) {
        expect(selectors, `run picture ${mode}-${side}`).toContain(
          `.doc-inline-img--wrap-${mode}-${side}`,
        )
        expect(selectors, `block picture ${mode}-${side}`).toContain(` .img-wrap-${mode}-${side}`)
      }
  })

  it('a picture floated at the start of a paragraph wraps the first line beside it', () => {
    const rule = /([^{}]*)\{[^}]*display:\s*none\s*!important[^}]*\}/g
    const selectors = [...css.matchAll(rule)].map((m) => m[1]).join(' ')
    expect(selectors).toContain('.ProseMirror-separator:first-child:has(')
    for (const mode of ['square', 'tight', 'through'])
      for (const side of ['left', 'right'])
        expect(selectors, `${mode}-${side}`).toContain(`+ .doc-inline-img--wrap-${mode}-${side}`)
  })
})
