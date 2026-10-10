// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation, branding, and direct Svelte Ribbon regression coverage.
// Word shows the LTR/RTL paragraph buttons only with an RTL editing language;
// here that means an RTL UI language or an RTL paragraph under the selection.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { Lang } from '@gladoffice/i18n'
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
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'hello world' }] },
        {
          type: 'docParagraph',
          attrs: { bidi: true },
          content: [{ type: 'text', text: 'שלום' }],
        },
      ],
    },
  })
}

describe('paragraph direction buttons', () => {
  let editor: Editor
  let ribbon: NativeRibbon | undefined

  beforeEach(() => {
    stubRibbonResizeObserver()
    editor = makeEditor()
  })

  afterEach(() => {
    ribbon?.dispose()
    ribbon = undefined
    vi.unstubAllGlobals()
    editor.destroy()
  })

  function render(lang: Lang) {
    if (ribbon) ribbon.render({ lang })
    else ribbon = mountNativeRibbon(editor, lang)
    return ribbon.container.querySelector(`[aria-label="${translate(lang, 'ribbonDirRtlTip')}"]`)
  }

  function placeCursor(pos: number) {
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)))
  }

  it('hides them in an LTR paragraph under an LTR UI language', () => {
    placeCursor(2)
    expect(render('en')).toBeNull()
  })

  it('shows them when the cursor sits in an RTL paragraph', () => {
    placeCursor(editor.state.doc.content.size - 2)
    expect(render('en')).not.toBeNull()
  })

  it('always shows them under an RTL UI language', () => {
    placeCursor(2)
    expect(render('he')).not.toBeNull()
  })
})
