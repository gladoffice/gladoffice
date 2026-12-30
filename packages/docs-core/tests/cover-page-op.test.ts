// SPDX-License-Identifier: Apache-2.0
// setCoverPage (docs/spec/docs-shared-agent.md, Editor commands as tools): Insert › Cover Page
// and Remove Current Cover Page, the gallery's own cover blocks.
import { beforeAll, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { opsGuide } from '../src/ai/protocol'
import { coverPageRange } from '../src/editor/cover-pages'
import { setModuleLang } from '../src/i18n/locale'

// the gallery's placeholders follow the UI language
setModuleLang('en')
beforeAll(() => loadMoreOps())

function editorWith(html: string): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: html,
  })
}
const texts = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.forEach((node) => out.push(node.textContent))
  return out
}

it('setCoverPage inserts a gallery cover with the given texts, replaces it and removes it', () => {
  const editor = editorWith('<p>Body text.</p>')
  const done = executeOps(editor, [
    { op: 'setCoverPage', preset: 'classic', title: 'Tidal Report', author: 'Ana Lee' },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  expect(coverPageRange(editor.state.doc)?.from).toBe(0)
  const withCover = texts(editor)
  expect(withCover).toContain('Tidal Report')
  expect(withCover).toContain('Ana Lee')
  expect(withCover.at(-1)).toBe('Body text.')
  expect(executeOps(editor, [{ op: 'setCoverPage', preset: 'dark' }]).ok).toBe(true)
  expect(texts(editor).filter((text) => text === 'Body text.')).toHaveLength(1)
  expect(texts(editor)).not.toContain('Tidal Report')
  expect(texts(editor)).toContain('Document title')
  expect(executeOps(editor, [{ op: 'setCoverPage', preset: null }]).ok).toBe(true)
  expect(texts(editor)).toEqual(['Body text.'])
  editor.destroy()
})

it('setCoverPage keeps given texts that spell a placeholder word', () => {
  const editor = editorWith('<p>Body text.</p>')
  const done = executeOps(editor, [
    { op: 'setCoverPage', preset: 'classic', title: 'Author Guidelines', author: 'Ana Lee' },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  expect(texts(editor)).toContain('Author Guidelines')
  expect(texts(editor)).toContain('Ana Lee')
  editor.destroy()
})

it('setCoverPage names the sample text it leaves on the cover, and an empty text leaves it out', () => {
  const editor = editorWith('<p>Body text.</p>')
  const cover = (op: Record<string, unknown>) =>
    JSON.stringify(executeOps(editor, [{ op: 'setCoverPage', ...op }]))
  const some = cover({ preset: 'classic', title: 'Tidal Report', author: 'Ana Lee' })
  expect(texts(editor)).toContain('Document subtitle')
  expect(some).toContain('sample text is left on it: subtitle')
  expect(cover({ preset: 'classic' })).toContain(
    'sample text is left on it: title, subtitle, author',
  )
  const all = { title: 'Tidal Report', subtitle: '', author: 'Ana Lee' }
  expect(cover({ preset: 'classic', ...all })).not.toContain('sample text')
  expect(texts(editor)).not.toContain('Document subtitle')
  // an author who shares the line with the date goes with the dot between them
  expect(cover({ preset: 'banded', ...all, author: '' })).not.toContain('sample text')
  expect(texts(editor).join('\n')).not.toContain('·')
  // this preset has no line for an author
  expect(cover({ preset: 'minimal', title: 'Tidal Report', subtitle: '' })).not.toContain(
    'sample text',
  )
  expect(executeOps(editor, [{ op: 'setCoverPage', preset: 'classic', title: 7 }]).ok).toBe(false)
  editor.destroy()
})

it('setCoverPage refuses an unknown preset and a removal without a cover', () => {
  const editor = editorWith('<p>Body text.</p>')
  const unknown = executeOps(editor, [{ op: 'setCoverPage', preset: 'fancy' }])
  expect(unknown.ok).toBe(false)
  expect(unknown.error).toContain('classic')
  expect(executeOps(editor, [{ op: 'setCoverPage', preset: null }]).ok).toBe(false)
  expect(texts(editor)).toEqual(['Body text.'])
  editor.destroy()
})

it("the Docs guide's cover advice goes through setCoverPage, never plain paragraphs", () => {
  const lines = opsGuide().split('\n')
  // the advice line itself: the op's own signature line also names a cover page
  const advice = lines.filter((line) => line.startsWith('- "Add a cover page"'))
  expect(advice).toHaveLength(1)
  expect(advice[0]).toContain('one setCoverPage')
  expect(lines.filter((line) => /cover page/i.test(line)).join('\n')).not.toContain(
    'pageBreakBefore',
  )
})
