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

  /** a page with a resolved thread (one reply) and an open comment */
  function threads() {
    const at = '2026-10-01T15:30:00Z'
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.comments = [
      { id: 'c', author: 'Ada', text: 'Hi', at, x: 0, y: 0, resolved: true },
      { id: 'o', author: 'Bo', text: 'Open', at, x: 40, y: 0 },
      { id: 'r', author: 'AI', text: 'Fixed', at, x: 0, y: 0, parent: 'c' },
    ]
    editor.loadDoc(doc)
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(CommentsPanel, { target })
    flushSync()
    return { target, app }
  }

  it('a thread of PowerPoint 365 has no Delete', () => {
    const { target, app } = threads()
    editor.loadDoc({
      ...editor.documentNow,
      pages: editor.documentNow.pages.map((p) => ({
        ...p,
        comments: p.comments!.map((c) => (c.id === 'o' ? c : { ...c, readOnly: true })),
      })),
    })
    flushSync()
    const items = [...target.querySelectorAll('[data-comment]')]
    expect(items.map((li) => !!li.querySelector('.delete'))).toEqual([false, true])
    void unmount(app)
  })

  it('the pane shows replies under their thread and a resolved thread as done', () => {
    const { target, app } = threads()
    const items = [...target.querySelectorAll<HTMLElement>('[data-comment]')]
    expect(items.map((li) => li.querySelector('.comment-text')!.textContent)).toEqual([
      'Hi',
      'Open',
    ])
    const reply = items[0]!.querySelector('[data-comment-reply]')!
    expect(reply.textContent).toContain('Fixed')
    expect(items[0]!.hasAttribute('data-resolved')).toBe(true)
    expect(items[0]!.textContent).toContain('Done')
    expect(items[1]!.hasAttribute('data-resolved')).toBe(false)
    void unmount(app)
  })

  it("deleting a thread's first comment deletes its replies", () => {
    const { target, app } = threads()
    target.querySelector<HTMLButtonElement>('[data-comment] .delete')!.click()
    flushSync()
    expect(editor.page?.comments?.map((c) => c.id)).toEqual(['o'])
    void unmount(app)
  })
})
