// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video document speaks of scenes and leaves out what only a slide show uses
// (docs/spec/video.md, 2, Words).
import { render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMedia } from '../../media/media'
import { editor } from '../../store/editorStore.svelte'
import type { DocKind } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { deletePageWithUndo } from '../actions'
import ExportDialog from '../dialogs/ExportDialog.svelte'
import ResizeDialog from '../dialogs/ResizeDialog.svelte'
import AnimatePanel from '../panels/AnimatePanel.svelte'
import ElementsPanel from '../panels/ElementsPanel.svelte'
import BackgroundPanel from '../toolbar/BackgroundPanel.svelte'
import StatusBar from '../panels/StatusBar.svelte'
import TextPanel from '../panels/TextPanel.svelte'
import MediaControls from '../toolbar/MediaControls.svelte'
import { ui } from '../uiState.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

vi.mock('../../sound/player', () => ({ previewSound: vi.fn() }))
vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
vi.setConfig({ testTimeout: 30_000 })

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const load = (kind: DocKind, pages = 1) => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind }
  for (let i = 1; i < pages; i++) doc.pages.push(createPage())
  editor.loadDoc(doc)
  editor.select([])
}
const settled = async () => {
  flushSync()
  await vi.dynamicImportSettled()
  await tick()
  flushSync()
}
const has = (selector: string) => !!document.querySelector(selector)
const hasText = (text: string) => document.body.textContent?.includes(text) ?? false

describe('slide-show controls in a video', () => {
  it('a video leaves out Advance after, Slide number, Header & Footer and the show autoplay', async () => {
    for (const kind of ['video', 'deck'] as const) {
      load(kind)
      const animate = render(AnimatePanel)
      await settled()
      const advance = has('[data-advance-after]')
      animate.unmount()
      const text = render(TextPanel)
      await settled()
      const footer = [has('[data-insert-slide-number]'), has('[data-open-header-footer]')]
      text.unmount()
      const media = render(MediaControls, {
        el: createMedia({ kind: 'video', src: 'data:video/mp4;base64,', mimeType: 'video/mp4' }),
      })
      await settled()
      const autoplay =
        hasText('Start automatically in a show') ||
        has('[aria-label="Start automatically in a show"]')
      media.unmount()
      const shown = kind === 'deck'
      expect({ kind, advance, footer, autoplay }).toEqual({
        kind,
        advance: shown,
        footer: [shown, shown],
        autoplay: shown,
      })
    }
  })
})

describe('scene wording in a video', () => {
  /** the words each part shows, in a video and in a design */
  const words = async (kind: DocKind) => {
    load(kind, 2)
    const out: string[] = []
    const status = render(StatusBar)
    flushSync()
    const pagesButton = document.querySelector<HTMLElement>('button[aria-pressed]')!
    out.push(pagesButton.textContent!.trim(), pagesButton.title)
    status.unmount()
    const animate = render(AnimatePanel)
    await settled()
    const text = document.body.textContent!
    out.push(
      ...[
        'In this scene',
        'On this page',
        'Preview scene',
        'Preview page',
        // (the transition picker's own group is the shared "Page transition")
        'Scene transition',
        'Apply to all scenes',
        'Apply to all pages',
      ].filter((w) => text.includes(w)),
    )
    out.push(
      ...[...document.querySelectorAll('button')]
        .map((b) => b.textContent!.trim())
        .filter((b) => b.startsWith('Auto-animate')),
    )
    animate.unmount()
    clearToast()
    deletePageWithUndo(1)
    out.push(lastToast()!.text)
    load(kind, 2)
    const exp = render(ExportDialog)
    ui.dialog = 'export'
    await settled()
    if (kind !== 'video') document.querySelector<HTMLElement>('[title="Export as Video"]')!.click()
    await settled()
    const dialog = document.querySelector('dialog')!.textContent!
    out.push(...['Current scene', 'Current page'].filter((w) => dialog.includes(w)))
    exp.unmount()
    ui.dialog = 'resize'
    const resize = render(ResizeDialog)
    await settled()
    out.push(document.querySelector('dialog h2')?.textContent?.trim() ?? '')
    resize.unmount()
    return out
  }

  it('a video says scene where a design says page', async () => {
    expect(await words('video')).toEqual([
      'Scene 1 / 2',
      // a video's pages bar starts folded (docs/spec/video.md, 2)
      'Show scenes',
      'In this scene',
      'Scene transition',
      'Apply to all scenes',
      'Auto-animate this scene',
      'Auto-animate all scenes',
      'Scene deleted',
      'Current scene',
      'Resize video',
    ])
    expect(await words('design')).toEqual([
      'Page 1 / 2',
      'Hide pages',
      'On this page',
      'Apply to all pages',
      'Auto-animate this page',
      'Auto-animate all pages',
      'Page deleted',
      'Current page',
      'Resize design',
    ])
  })
})

describe('one place for sound in a video', () => {
  it('a video leaves out Insert audio and both Add background music buttons', async () => {
    for (const kind of ['video', 'design', 'deck'] as const) {
      load(kind)
      const elements = render(ElementsPanel)
      await settled()
      const insert = [has('[data-insert-media="video"]'), has('[data-insert-media="audio"]')]
      const music = has('[data-background-music]')
      elements.unmount()
      const background = render(BackgroundPanel)
      await settled()
      const bgMusic = has('[data-background-music]')
      background.unmount()
      const shown = kind !== 'video'
      expect({ kind, insert, music, bgMusic }).toEqual({
        kind,
        insert: [true, shown],
        music: shown,
        bgMusic: shown,
      })
    }
  })
})
