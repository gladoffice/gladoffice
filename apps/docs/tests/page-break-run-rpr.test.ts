// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TextSelection } from '@tiptap/pm/state'
import JSZip from 'jszip'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

// A run holding only a page break still has its own rPr (Word sizes the break
// line by it). The editor models the break as a hardBreak node: without marks
// the round trip produced a bare run, so every break-only paragraph looked
// edited and was regenerated without its formatting.
const BODY =
  '<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:br w:type="page"/></w:r></w:p>' +
  '<w:p><w:r><w:rPr><w:i/></w:rPr><w:br w:type="page"/></w:r>' +
  '<w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>Chapter</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t>plain</w:t></w:r></w:p>'

async function openDoc() {
  const bytes = await buildDocx({ bodyXml: BODY })
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { bytes, parsed, editor }
}

/** an editor on a page with the stylesheet's rules for column breaks */
function onPage(blocks: Parameters<typeof blocksToPmDoc>[0]) {
  const host = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element: host,
    extensions: editorExtensions,
    content: blocksToPmDoc(blocks) as never,
  })
  editor.view.dom.classList.add('doc-page')
  const style = document.head.appendChild(document.createElement('style'))
  // Only column-break rules are needed; unrelated modern stylesheet syntax
  // is outside jsdom's CSS parser.
  const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
  style.textContent = [...css.matchAll(/([^{}]*\.doc-page[^{}]*br\.doc-col-br[^{}]*)\{([^}]*)\}/g)]
    .map((m) => `${m[1]}{${m[2]}}`)
    .join('\n')
  const close = () => {
    style.remove()
    editor.destroy()
    host.remove()
  }
  return { editor, close }
}

describe('break-only runs keep their rPr', () => {
  it('10-columns starts the manual sidebar without a blank first line', async () => {
    const parsed = await parseDocx(
      new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/docs/10-columns.docx'))),
    )
    const { editor, close } = onPage(parsed.blocks)
    try {
      const br = editor.view.dom.querySelector<HTMLElement>('br.doc-col-br')!
      expect(br.parentElement!.textContent).toBe('Sidebar column')
      // Word puts the text at y=72pt on page 2, without a break line above it.
      expect(getComputedStyle(br).display, br.parentElement!.outerHTML).toBe('none')
      expect(
        (editor.getJSON() as PmNode).content!.some((p) =>
          p.content?.some((n) => n.attrs?.colBreak),
        ),
      ).toBe(true)
    } finally {
      close()
    }
  })

  it('a column break is hidden where it would add a line, and ends the line of text before it', async () => {
    const run = (content: string, rPr = '') =>
      `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}${content}</w:r>`
    const br = '<w:br w:type="column"/>'
    const sized = '<w:sz w:val="32"/>'
    const cases: [string, string][] = [
      [run(`${br}<w:t>first</w:t>`), 'none'],
      [run(br, '<w:b/>') + run('<w:t>first in a run of its own</w:t>'), 'none'],
      [run(`<w:t>text</w:t>${br}<w:t>more</w:t>`), 'inline'],
      [run(`<w:t>text</w:t>${br}`, sized) + run('<w:t>more</w:t>'), 'inline'],
      [run(`<w:t>text</w:t>${br}`, sized), 'none'],
      [run(br), 'inline'],
    ]
    const cell = run(`<w:t>in a table</w:t>${br}`, sized) + run('<w:t>more</w:t>')
    const bodyXml =
      cases.map(([runs]) => `<w:p>${runs}</w:p>`).join('') +
      `<w:tbl><w:tr><w:tc><w:p>${cell}</w:p></w:tc></w:tr></w:tbl>`
    cases.push([cell, 'none'])
    const parsed = await parseDocx(await buildDocx({ bodyXml }))
    const { editor, close } = onPage(parsed.blocks)
    try {
      const shown = [...editor.view.dom.querySelectorAll('br.doc-col-br')].map(
        (el) => getComputedStyle(el).display,
      )
      expect(shown.map((display) => (display === 'none' ? 'none' : 'inline'))).toEqual(
        cases.map(([, display]) => display),
      )
    } finally {
      close()
    }
  })

  it('untouched page-break paragraphs stay on the original-bytes path', async () => {
    const { bytes, parsed, editor } = await openDoc()
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(0)
    expect(await saveDocx(parsed, plan.saveBlocks)).toEqual(bytes)
    editor.destroy()
  })

  it('an edited paragraph re-emits its break run with the original rPr', async () => {
    const { parsed, editor } = await openDoc()
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'Chapter') at = pos + node.text.length
    })
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)).insertText(' 1', at),
    )
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(1)
    const block = plan.saveBlocks[1]
    if (block.kind !== 'generated') throw new Error(`expected generated, got ${block.kind}`)
    expect(block.block.runs.map((r) => [r.text, !!r.italic, r.sizeHalfPoints ?? null])).toEqual([
      ['\f', true, null],
      ['Chapter 1', false, 24],
    ])
    const zip = await JSZip.loadAsync(await saveDocx(parsed, plan.saveBlocks))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:rPr><w:i/></w:rPr><w:br w:type="page"/>')
    editor.destroy()
  })
})
