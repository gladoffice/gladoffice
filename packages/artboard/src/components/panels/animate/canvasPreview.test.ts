// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Animate panel's page preview plays the page's light fields on the editing canvas
// (docs/spec/editors/design-objects.md, Light fields), with a fake player.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LightFieldElement, Page } from '../../../types'
import { createPage } from '../../../utils/factory'

const page: { current: Page } = { current: createPage() }
vi.mock('../../../store/editorStore.svelte', () => ({
  editor: {
    get page() {
      return page.current
    },
  },
  findElement: () => null,
}))
vi.mock('../../../animation/player', () => ({
  artboardPlayer: () => ({
    reset: () => {},
    playAuto: () => Promise.resolve(),
    next: () => false,
    cancel: () => {},
  }),
}))

const { canvasPreview } = await import('./canvasPreview')
const { lightFieldUi, previewFieldsMs } = await import('../../../lightfield/live.svelte')

const field = (keys: number[]): LightFieldElement => ({
  id: 'lf',
  type: 'lightfield',
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  rotation: 0,
  opacity: 1,
  field: {
    layers: [{ kind: 'strands' }],
    keys: { 'layers.0.reveal': keys.map((at) => ({ at, value: at / 1000 })) },
  },
})

const timeline = { auto: [], clicks: [], loops: [], hovers: [], scrolls: [] } as never

describe('the page preview and light fields', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div class="artboard-viewport"></div>'
  })
  afterEach(() => {
    vi.useRealTimers()
    lightFieldUi.preview = false
  })

  it('the page preview plays the light fields on the canvas until their keys have played', async () => {
    page.current = { ...createPage(), elements: [field([300, 2400])] }
    expect(previewFieldsMs(page.current)).toBe(3400)
    const { previewOnCanvas } = canvasPreview()
    previewOnCanvas(timeline, true)
    expect(lightFieldUi.preview).toBe(true)
    await vi.advanceTimersByTimeAsync(2000)
    // the steps are done after 900 ms; the fields play on to their last key and a second
    expect(lightFieldUi.preview).toBe(true)
    await vi.advanceTimersByTimeAsync(1500)
    expect(lightFieldUi.preview).toBe(false)
    // at most 8 s, and an element's own preview never plays them
    page.current = { ...createPage(), elements: [field([60000])] }
    expect(previewFieldsMs(page.current)).toBe(8000)
    previewOnCanvas(timeline)
    expect(lightFieldUi.preview).toBe(false)
    // a page without a light field: nothing changes
    page.current = createPage()
    expect(previewFieldsMs(page.current)).toBe(0)
    previewOnCanvas(timeline, true)
    expect(lightFieldUi.preview).toBe(false)
  })
})
