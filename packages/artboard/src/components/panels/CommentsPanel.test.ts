// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Comments (docs/spec/editors.md, Comments).
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { setLang } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import CommentsPanel from './CommentsPanel.svelte'

afterEach(async () => {
  await setLang('en')
  document.body.replaceChildren()
})

describe('comments panel', () => {
  it("a comment's time follows the app language, live", async () => {
    const at = '2026-10-01T15:30:00Z'
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.comments = [{ id: 'c', author: 'Ada', text: 'Hi', at, x: 0, y: 0 }]
    editor.loadDoc(doc)
    await setLang('de')
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(CommentsPanel, { target })
    flushSync()
    expect(target.textContent).toContain(new Date(at).toLocaleString('de'))
    await setLang('fr')
    await tick()
    expect(target.textContent).toContain(new Date(at).toLocaleString('fr'))
    void unmount(app)
  })
})
