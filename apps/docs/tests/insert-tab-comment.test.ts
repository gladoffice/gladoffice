// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved core imports and direct Svelte Ribbon regression coverage.
// Insert → Comment must start a new comment (not just toggle the pane), and it
// follows the Review-tab gate: live under the comments-only restriction, dead
// when a protection forbids commenting or there is nothing to anchor on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import {
  mountNativeRibbon,
  stubRibbonResizeObserver,
  type NativeRibbon,
} from './helpers/native-ribbon'

function makeEditor(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'hello world' }] }],
    },
  })
}

describe('Insert → Comment', () => {
  let editor: Editor
  let ribbon: NativeRibbon | undefined
  let container: HTMLElement
  const onNewComment = vi.fn()

  beforeEach(() => {
    stubRibbonResizeObserver()
    editor = makeEditor()
  })

  afterEach(() => {
    ribbon?.dispose()
    ribbon = undefined
    vi.unstubAllGlobals()
    editor.destroy()
    onNewComment.mockClear()
  })

  function renderInsertTab(overrides: Record<string, unknown>) {
    if (ribbon) ribbon.render({ onNewComment, ...overrides })
    else ribbon = mountNativeRibbon(editor, 'en', { onNewComment, ...overrides })
    container = ribbon.container
    const insertTab = [...container.querySelectorAll<HTMLButtonElement>('.ribbon-tab')].find(
      (b) => b.textContent === translate('en', 'ribbonTabInsert'),
    )!
    flushSync(() => insertTab.click())
    return [...container.querySelectorAll<HTMLButtonElement>('button.rb-big')].find(
      (b) => b.textContent === translate('en', 'ribbonComment'),
    )!
  }

  it('starts a new comment when an anchor is available', () => {
    const btn = renderInsertTab({ canComment: true })
    expect(btn.disabled).toBe(false)
    flushSync(() => btn.click())
    expect(onNewComment).toHaveBeenCalledTimes(1)
  })

  it('is disabled with nothing to anchor on', () => {
    const btn = renderInsertTab({ canComment: false })
    expect(btn.disabled).toBe(true)
  })

  it('stays live under the comments-only restriction', () => {
    const btn = renderInsertTab({ canComment: true, isProtected: true, commentsAllowed: true })
    expect(btn.disabled).toBe(false)
  })

  it('is disabled when a protection forbids commenting', () => {
    const btn = renderInsertTab({ canComment: true, isProtected: true, commentsAllowed: false })
    expect(btn.disabled).toBe(true)
  })
})
