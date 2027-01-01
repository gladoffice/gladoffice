// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 10: whole-paragraph revisions and deleted paragraph
// marks in the Markup views (corpus 22-accept-across, CZ002-Multi-Paragraphs-Mod, RP045).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const here = dirname(fileURLToPath(import.meta.url))
const css = readFileSync(join(here, '../src/renderer/styles-track-changes.css'), 'utf8')
const mount = readFileSync(join(here, '../src/web/mount.ts'), 'utf8')

/** the declarations of the rule whose selector list contains `selector` */
function declsFor(selector: string, source = css): string {
  const plain = source.replace(/\/\*[\s\S]*?\*\//g, '')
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

it('a hidden row that merged cells go through keeps its place in the grid', () => {
  for (const [view, kind] of [
    ['rev-balloon', 'del'],
    ['rev-display-simple', 'del'],
    ['rev-display-none', 'del'],
    ['rev-display-original', 'ins'],
  ]) {
    const row = `.${view} table:has([rowspan]) tr.row-rev-${kind}`
    expect(declsFor(row)).toMatch(/display:\s*table-row;\s*visibility:\s*collapse/)
    expect(declsFor(`${row} > * > *`)).toMatch(/display:\s*none/)
  }
})

it('a paragraph with moved text is styled by its runs only, in every view', async () => {
  // redline-move: Simple Markup hid "baseline" with the "move it" that moved away
  const sheets = (css + readFileSync(join(here, '../src/renderer/styles.css'), 'utf8')).replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
  // the selectors of every rule that hides what it matches
  const hiding = [...sheets.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => /(?:^|;)\s*display:\s*none/.test(m[2]))
    .flatMap((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim()))
    .filter((s) => s && !s.startsWith('@') && !/::?(?:before|after|marker)/.test(s))
  const by = 'w:author="A"'
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml:
        '<w:p><w:r><w:t xml:space="preserve">Keep </w:t></w:r>' +
        `<w:moveFrom w:id="1" ${by}><w:r><w:t>move it</w:t></w:r></w:moveFrom>` +
        '<w:r><w:t xml:space="preserve"> baseline </w:t></w:r>' +
        `<w:moveTo w:id="2" ${by}><w:r><w:t>move it</w:t></w:r></w:moveTo></w:p>`,
    }),
  )
  const frame = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element: frame.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  const shown = (view: string) => {
    frame.className = `rev-display-${view}`
    const hidden = (node: Node | null): boolean =>
      !!node &&
      node !== frame &&
      ((node instanceof Element && hiding.some((s) => node.matches(s))) || hidden(node.parentNode))
    const walker = document.createTreeWalker(editor.view.dom, NodeFilter.SHOW_TEXT)
    let text = ''
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (!hidden(node.parentNode)) text += node.textContent
    return text.replace(/\s+/g, ' ').trim()
  }
  try {
    expect(shown('all')).toBe('Keep move it baseline move it')
    expect(shown('simple')).toBe('Keep baseline move it')
    expect(shown('none')).toBe('Keep baseline move it')
    expect(shown('original')).toBe('Keep move it baseline')
  } finally {
    editor.destroy()
    frame.remove()
  }
})

it('a paragraph whose mark is deleted runs on into the next one in the final views', () => {
  const joined = declsFor(
    '.rev-display-simple .doc-para-mark-del:not(.doc-para-del-collapse, .doc-li) + :is(p, h1, h2, h3, h4, h5, h6)',
  )
  expect(joined).toMatch(/display:\s*inline/)
  // past the deleted paragraphs between the two (tdf141660)
  for (const [view, kind] of [
    ['simple', 'del'],
    ['none', 'del'],
    ['original', 'ins'],
  ]) {
    expect(
      declsFor(`.rev-display-${view} .doc-para-${kind}-through + :is(p, h1, h2, h3, h4, h5, h6)`),
    ).toMatch(/display:\s*inline/)
    // and these stay hidden, though the one before them joins
    expect(
      declsFor(
        `.rev-display-${view} .doc-para-mark-${kind}.doc-para-${kind}-collapse.doc-para-${kind}-through`,
      ),
    ).toMatch(/display:\s*none/)
    // nor does the editor's own line break after a footnote mark part the two
    expect(
      declsFor(`.rev-display-${view} .doc-para-mark-${kind} > .ProseMirror-trailingBreak`),
    ).toMatch(/display:\s*none/)
  }
  // Original shows an inserted mark as rejected
  const rejected = declsFor(
    '.rev-display-original .doc-para-mark-ins:not(.doc-para-ins-collapse, .doc-li) + :is(p, h1, h2, h3, h4, h5, h6)',
  )
  expect(rejected).toMatch(/display:\s*inline/)
  expect(declsFor('.rev-display-original .doc-para-ins-collapse')).toMatch(/display:\s*none/)
  expect(mount).toMatch(/import '\.\.\/renderer\/styles-track-changes\.css'/)
})

it('a paragraph that loses all its words but not its mark keeps an empty line', () => {
  for (const view of ['.rev-balloon .doc-para-del', '.rev-display-original .doc-para-ins'])
    expect(declsFor(`${view}-empty:not(.doc-li)::before`)).toContain(String.raw`'\200b'`)
  for (const view of ['none', 'simple'])
    expect(declsFor(`.rev-display-${view} .doc-para-del-empty:not(.doc-li)::before`)).toContain(
      String.raw`'\200b'`,
    )
})

// docs/spec/docs-pdf-export.md, Markup: No Markup shades no commented text, as Word
it('No Markup shows no comment highlight', () => {
  const main = readFileSync(join(here, '../src/renderer/styles.css'), 'utf8')
  expect(declsFor('.rev-display-none .doc-comment', main)).toMatch(/background:\s*none/)
})
