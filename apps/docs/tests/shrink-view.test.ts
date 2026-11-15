// SPDX-License-Identifier: Apache-2.0
// The measure → decorate loop the CJK punctuation and justify shrink extensions share
// (packages/docs-core/src/editor/shrink-view.ts): the decide rules have their own tests
// (cjk-punct-shrink.test.ts, justify-shrink.test.ts); these pin the plugin's lifecycle.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { PluginKey } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  DOC_CSS_COMMITTED_EVENT,
  cjkPunctShrinkPluginKey,
} from '@gladoffice/docs-core/editor/cjk-punct-shrink'
import { justifyShrinkPluginKey } from '@gladoffice/docs-core/editor/justify-shrink'
import { PHASED_CONTENT_SETTLED_EVENT } from '@gladoffice/docs-core/phased-content'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function editorWith(text: string) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', attrs: { align: 'justify' }, content: [{ type: 'text', text }] },
      ],
    },
  })
  editors.push(editor)
  return editor
}

const cases: Array<{
  name: string
  key: PluginKey<DecorationSet>
  storage: 'cjkPunctShrink' | 'justifyShrink'
  text: string
}> = [
  {
    name: 'CJK punctuation',
    key: cjkPunctShrinkPluginKey,
    storage: 'cjkPunctShrink',
    text: '日本語の文章、句読点。「括弧」も。',
  },
  {
    name: 'justify',
    key: justifyShrinkPluginKey,
    storage: 'justifyShrink',
    text: 'un paragraphe justifié avec des espaces',
  },
]

const decorations = () => [
  Decoration.inline(1, 3, { class: 'probe', style: 'color:red' }),
  Decoration.inline(4, 6, { class: 'probe', style: 'color:red' }),
]

describe.each(cases)('$name shrink view', ({ key, storage, text }) => {
  it('clears its decorations while switched off, without an undo step', () => {
    const editor = editorWith(text)
    editor.view.dispatch(editor.state.tr.setMeta(key, decorations()).setMeta('addToHistory', false))
    expect(key.getState(editor.state)).toBe(DecorationSet.empty)
    expect(editor.can().undo()).toBe(false)
  })

  it("keeps the meta array intact for 'transaction' listeners", () => {
    const editor = editorWith(text)
    ;(editor.storage[storage] as { enabled: boolean }).enabled = true
    const seen: unknown[] = []
    editor.on('transaction', ({ transaction }) => {
      const meta = transaction.getMeta(key) as unknown[] | undefined
      if (meta) seen.push(...meta)
    })
    const decos = decorations()
    editor.view.dispatch(editor.state.tr.setMeta(key, decos).setMeta('addToHistory', false))
    expect(seen.every((d) => d !== null)).toBe(true)
    expect(decos.every((d) => d !== null)).toBe(true)
  })

  it('retries an unmeasurable layout ten frames at most, keeping its decorations meanwhile', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const editor = editorWith(text)
    ;(editor.storage[storage] as { enabled: boolean }).enabled = true
    editor.view.dispatch(editor.state.tr.setMeta(key, decorations()).setMeta('addToHistory', false))
    // jsdom lays nothing out: every paragraph measures as not ready
    let ran = 0
    while (frames.length > 0 && ran < 50) {
      frames.shift()!(0)
      ran++
    }
    expect(ran).toBe(10)
    expect(key.getState(editor.state)!.find()).toHaveLength(2)
  })

  it('stops listening for fonts, the document stylesheet and phased content when destroyed', () => {
    const removed = vi.spyOn(document, 'removeEventListener')
    const editor = editorWith(text)
    editor.destroy()
    const events = removed.mock.calls.map(([type]) => type)
    expect(events.filter((type) => type === DOC_CSS_COMMITTED_EVENT).length).toBeGreaterThanOrEqual(
      2,
    )
    expect(
      events.filter((type) => type === PHASED_CONTENT_SETTLED_EVENT).length,
    ).toBeGreaterThanOrEqual(2)
  })
})
