// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The show (docs/spec/editors.md, Slide timings: Rehearse Timings).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { finishDialog, overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import PresentMode from './PresentMode.svelte'

afterEach(() => {
  ui.presenting = false
  ui.rehearse = false
  document.body.replaceChildren()
})

describe('present mode', () => {
  it("leaving a rehearsal with the browser's Esc asks about the timings and ends it", () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = [createPage(), createPage(), createPage()]
    editor.loadDoc(doc)
    ui.rehearse = true
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    // the browser leaves full screen on Esc and keeps the key from the page
    document.dispatchEvent(new Event('fullscreenchange'))
    flushSync()
    expect(ui.presenting).toBe(false)
    expect(ui.rehearse).toBe(false)
    expect(editor.pageIndex).toBe(1)
    expect(overlays.dialog?.title).toBe('Keep the new slide timings?')
    finishDialog('discard')
    void unmount(app)
  })

  it('leaving with Esc in the page asks about the timings once', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = [createPage(), createPage()]
    editor.loadDoc(doc)
    ui.rehearse = true
    ui.presenting = true
    const app = mount(PresentMode, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    expect(overlays.dialog?.title).toBe('Keep the new slide timings?')
    finishDialog('discard')
    // leaving full screen follows the page's own Esc: no second question
    document.dispatchEvent(new Event('fullscreenchange'))
    flushSync()
    expect(overlays.dialog).toBeNull()
    void unmount(app)
  })
})
