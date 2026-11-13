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
import { createDocument } from '../../utils/factory'
import AnimatePanel from '../panels/AnimatePanel.svelte'
import TextPanel from '../panels/TextPanel.svelte'
import MediaControls from '../toolbar/MediaControls.svelte'

vi.mock('../../sound/player', () => ({ previewSound: vi.fn() }))
vi.setConfig({ testTimeout: 30_000 })

afterEach(() => document.body.replaceChildren())

const load = (kind: DocKind) => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind })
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
