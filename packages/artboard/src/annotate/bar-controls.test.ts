// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The annotate bar's colours, Clear and Done (docs/spec/editors.md, Annotate for AI).
import type { AgentLaunchRequest, Platform } from '@gladoffice/platform'
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../mount'
import { editor } from '../store/editorStore.svelte'
import { annotate } from './state.svelte'
import { loadLazyParts } from '../components/lazy-parts'

beforeAll(() => loadLazyParts())

// drawing the page needs a browser: the pictures are stand-ins here
vi.mock('./draw', () => ({
  annotationImages: vi.fn(async () => ({
    annotated: { base64: 'QUFB', mime: 'image/png' },
    clean: { base64: 'QkJC', mime: 'image/png' },
  })),
}))

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
  globalThis.PointerEvent ??= MouseEvent as never
})

afterEach(() => {
  document.body.replaceChildren()
})

async function open(over: Partial<ArtboardEditorContext> = {}) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const handle = await mountEditor(el, {
    platform: {
      settings: { get: async (_: string, d: unknown) => d, set: async () => {} },
    } as never as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
    blank: { width: 1000, height: 800 },
    ...over,
  })
  handle.setAi(true)
  flushSync()
  await fireEvent.click($('[data-command="toolbar.top.Annotate for AI"]')!)
  flushSync()
  return handle
}
const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
/** a pin placed with the layer at page point (x, y) */
async function pin(x: number, y: number) {
  await fireEvent.click($('[data-command="annotate.Pin"]')!, { detail: 1 })
  await fireEvent.pointerDown($('[data-annotate-layer]')!, {
    clientX: editor.pan.x + x * editor.zoom,
    clientY: editor.pan.y + y * editor.zoom,
    button: 0,
  })
  flushSync()
}

it('Red, Blue and Green colour the next marks', async () => {
  const handle = await open()
  const colour = (command: 'annotate.Red' | 'annotate.Green') => $(`[data-command="${command}"]`)!
  expect(colour('annotate.Red').getAttribute('aria-checked')).toBe('true')
  await fireEvent.click(colour('annotate.Green'))
  flushSync()
  expect(annotate.color).toBe('green')
  expect(colour('annotate.Green').getAttribute('aria-checked')).toBe('true')
  expect(colour('annotate.Red').getAttribute('aria-checked')).toBe('false')
  await pin(100, 100)
  await fireEvent.click(colour('annotate.Red'))
  flushSync()
  expect(colour('annotate.Red').getAttribute('aria-checked')).toBe('true')
  await pin(200, 200)
  // a marker stroke takes the colour too
  await fireEvent.click(colour('annotate.Green'))
  await fireEvent.click($('[data-command="annotate.Rectangle"]')!, { detail: 1 })
  const layer = $('[data-annotate-layer]')!
  const at = (x: number, y: number) => ({
    clientX: editor.pan.x + x * editor.zoom,
    clientY: editor.pan.y + y * editor.zoom,
    button: 0,
  })
  await fireEvent.pointerDown(layer, at(300, 300))
  await fireEvent.pointerMove(layer, at(400, 400))
  await fireEvent.pointerUp(layer, at(400, 400))
  flushSync()
  expect(annotate.set!.pins.map((p) => p.color)).toEqual(['green', 'red'])
  expect(annotate.set!.marks.map((m) => m.color)).toEqual(['green'])
  handle.dispose()
})

it('Done leaves annotate mode and keeps the marks', async () => {
  const handle = await open()
  await pin(100, 100)
  await fireEvent.click($('[data-command="annotate.Done"]')!)
  flushSync()
  expect(annotate.active).toBe(false)
  expect($('[data-annotate-bar]')).toBeNull()
  expect(annotate.set!.pins).toHaveLength(1)
  handle.dispose()
})

it('Clear removes the marks being drawn', async () => {
  const handle = await open()
  const clear = () => $<HTMLButtonElement>('[data-command="annotate.Clear"]')!
  // nothing to clear yet
  expect(clear().disabled).toBe(true)
  await pin(100, 100)
  expect(clear().disabled).toBe(false)
  await fireEvent.click(clear())
  flushSync()
  expect(annotate.set).toBeNull()
  expect($('[data-annotate-layer] [data-pin]')).toBeNull()
  expect(clear().disabled).toBe(true)
  // the bar stays open
  expect(annotate.active).toBe(true)
  handle.dispose()
})

it('Clear after Send removes the sent marks, which an AI can then no longer read', async () => {
  const requestAgent = vi.fn<(request: AgentLaunchRequest) => void>()
  const handle = await open({ agentSessionId: 's1', agentHost: { requestAgent } })
  await pin(100, 100)
  await fireEvent.click($('[data-annotate-send]')!)
  await vi.waitFor(() => expect(requestAgent).toHaveBeenCalledOnce())
  flushSync()
  expect(annotate.sent).not.toBeNull()
  expect($('[data-annotate-layer]')!.hasAttribute('data-faded')).toBe(true)
  // back in annotate mode, Clear takes the faded set away
  await fireEvent.click($('[data-command="toolbar.top.Annotate for AI"]')!)
  flushSync()
  await fireEvent.click($('[data-command="annotate.Clear"]')!)
  flushSync()
  expect([annotate.set, annotate.sent, annotate.faded]).toEqual([null, null, false])
  expect($('[data-annotate-layer]')!.hasAttribute('data-faded')).toBe(false)
  expect($('[data-annotate-layer] [data-pin]')).toBeNull()
  handle.dispose()
})
