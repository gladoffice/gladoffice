// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The show waits for the player of PowerPoint's own effects (docs/spec/pptx-mapping.md,
// Animation presets), also when its own code is there already.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { registerArtboardCapabilities, type PptxPlayerModule } from '../host/capabilities'
import type { ElementAnimation } from '../types'
import { createText } from '../utils/factory'
import { closeEditor, openEditor, stubBrowser } from './test-editor'
import { ui } from './uiState.svelte'

beforeAll(stubBrowser)
afterEach(() => {
  ui.presenting = false
  closeEditor()
})

const text = (pptxPreset?: string) => {
  const el = createText({ id: 'x', text: 'Hi', x: 0, y: 0, width: 100, height: 40 })
  el.animation = {
    ...{ effect: 'rise', duration: 1000, delay: 0, trigger: 'click', order: 1 },
    ...(pptxPreset ? { pptxPreset } : {}),
  } as ElementAnimation
  return el
}
const show = () => document.querySelector('.present-mode')

it('a second show, whose code is loaded, waits for the player too', async () => {
  await openEditor([text()])
  ui.presenting = true
  await vi.waitFor(() => expect(show()).not.toBeNull(), 20_000)
  ui.presenting = false
  flushSync()
  closeEditor()

  let arrive = (_: PptxPlayerModule) => {}
  const player = new Promise<PptxPlayerModule>((done) => (arrive = done))
  registerArtboardCapabilities({ pptxPlayer: () => player })
  await openEditor([text('entr:42:0')])
  ui.presenting = true
  flushSync()
  expect(show()).toBeNull()
  arrive({ presetMotion: () => undefined })
  await vi.waitFor(() => expect(show()).not.toBeNull(), 20_000)
}, 60_000)
