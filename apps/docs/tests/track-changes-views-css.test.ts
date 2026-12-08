// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 10: whole-paragraph revisions and deleted paragraph
// marks in the Markup views (corpus 22-accept-across, CZ002-Multi-Paragraphs-Mod, RP045).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const css = readFileSync(join(here, '../src/renderer/styles-track-changes.css'), 'utf8')
const mount = readFileSync(join(here, '../src/web/mount.ts'), 'utf8')

/** the declarations of the rule whose selector list contains `selector` */
function declsFor(selector: string): string {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of plain.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    // split the list on the commas outside :is(...)
    const selectors = m[1].split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, ' '))
    if (selectors.includes(selector)) return m[2]
  }
  return ''
}

it('the final views hide deleted paragraphs and show inserted ones as plain text', () => {
  for (const view of ['simple', 'none']) {
    expect(declsFor(`.rev-display-${view} .doc-block-del`)).toMatch(/display:\s*none/)
    expect(declsFor(`.rev-display-${view} .doc-para-del-collapse`)).toMatch(/display:\s*none/)
    expect(declsFor(`.rev-display-${view} .doc-block-ins`)).toMatch(/text-decoration:\s*none/)
  }
  expect(declsFor('.rev-display-original .doc-block-ins')).toMatch(/display:\s*none/)
  expect(declsFor('.doc-block-del')).toMatch(/line-through/)
})

it('a paragraph with moved text is styled by its runs only, in every view', () => {
  // redline-move: Simple Markup hid "baseline" with the "move it" that moved away
  const sheets = css + readFileSync(join(here, '../src/renderer/styles.css'), 'utf8')
  expect(sheets.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\.has-move-(?:from|to)\b[^{}]*\{/)
})

it('a paragraph whose mark is deleted runs on into the next one in the final views', () => {
  const joined = declsFor(
    '.rev-display-simple :is(p, h1, h2, h3, h4, h5, h6).doc-para-mark-del:not(.doc-para-del-collapse) + :is(p, h1, h2, h3, h4, h5, h6)',
  )
  expect(joined).toMatch(/display:\s*inline/)
  expect(mount).toMatch(/import '\.\.\/renderer\/styles-track-changes\.css'/)
})
