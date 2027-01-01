// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Annotate for AI in the editor (docs/spec/editors.md): the button, the bar and Send.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentLaunchRequest, Platform } from '@gladoffice/platform'
import { fireEvent } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../mount'
import { editor } from '../store/editorStore.svelte'
import { annotate } from '@gladoffice/annotate/state'
import { annotationImages } from './draw'
import { preview } from '../components/responsive/preview.svelte'
import { createDocument, createShape } from '../utils/factory'
import { loadLazyParts } from '../components/lazy-parts'

// the dialogs, panels and mode bars load when first shown; the app's idle preload fetches them early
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
  // jsdom has no PointerEvent: a mouse event carries the same fields the layer reads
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
  flushSync()
  return handle
}
const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)

it('the top bar offers Annotate for AI only to an outside AI without an in-app provider', async () => {
  const handle = await open()
  expect($('[data-annotate-open]')).toBeNull()
  // with an in-app provider Annotate starts from the dock's composer (shell.md, Agent dock)
  handle.setAi(true)
  flushSync()
  expect($('[data-annotate-open]')).toBeNull()
  handle.setOutsideAi(['Claude Code'])
  flushSync()
  expect($('[data-annotate-open]')).toBeNull()
  handle.setAi(false)
  flushSync()
  // an outside AI alone: the top bar keeps it, and Send names that AI
  await fireEvent.click($('[data-annotate-open]')!)
  flushSync()
  expect($('[data-annotate-bar]')).not.toBeNull()
  expect($('[data-annotate-send]')!.textContent).toContain('Send to Claude Code')
  expect($<HTMLButtonElement>('[data-annotate-send]')!.disabled).toBe(true)
  // it goes away with the last AI
  handle.setOutsideAi([])
  flushSync()
  expect($('[data-annotate-bar]')).toBeNull()
  expect($('[data-annotate-open]')).toBeNull()
  handle.dispose()
})

it('the annotate bar warns when the in-app model cannot read pictures', async () => {
  const handle = await open()
  handle.setAi(true)
  flushSync()
  handle.annotate!()
  flushSync()
  expect($('[data-annotate-no-pictures]')).toBeNull()
  handle.setAi(true, false)
  flushSync()
  expect($('[data-annotate-no-pictures]')!.textContent).toContain('cannot read images')
  handle.setAi(true, true)
  flushSync()
  expect($('[data-annotate-no-pictures]')).toBeNull()
  handle.dispose()
})

it('the annotate bar arms tools, places pins with notes and leaves with Esc', async () => {
  const requestAgent = vi.fn<(request: AgentLaunchRequest) => void>()
  const handle = await open({ agentSessionId: 's1', agentHost: { requestAgent } })
  handle.setAi(true)
  flushSync()
  const history = editor.past.length
  handle.annotate!()
  flushSync()
  const layer = $('[data-annotate-layer]')!
  expect(layer.hasAttribute('data-active')).toBe(true)
  // Marker is armed first; Rectangle arms itself
  expect($('[data-annotate-tool="pen"]')!.getAttribute('aria-pressed')).toBe('true')
  await fireEvent.click($('[data-annotate-tool="rect"]')!, { detail: 1 })
  flushSync()
  expect($('[data-annotate-tool="rect"]')!.getAttribute('aria-pressed')).toBe('true')
  // a drag draws the highlight in page px (the page sits at the pan offset, at the zoom)
  const at = (x: number, y: number) => ({
    clientX: editor.pan.x + x * editor.zoom,
    clientY: editor.pan.y + y * editor.zoom,
    button: 0,
  })
  await fireEvent.pointerDown(layer, at(100, 100))
  await fireEvent.pointerMove(layer, at(300, 250))
  await fireEvent.pointerUp(layer, at(300, 250))
  flushSync()
  expect(annotate.set!.marks).toHaveLength(1)
  expect(annotate.set!.marks[0]!.box.x).toBeCloseTo(100)
  expect(annotate.set!.marks[0]!.box.width).toBeCloseTo(200)
  expect(layer.querySelector('[data-mark="rect"]')).not.toBeNull()
  // Pin from the keyboard: at the centre of the page, its note focused
  await fireEvent.click($('[data-annotate-tool="pin"]')!, { detail: 0 })
  flushSync()
  await tick()
  await tick()
  expect(annotate.set!.pins[0]).toMatchObject({ x: 500, y: 400 })
  const note = $<HTMLInputElement>('[data-pin-note="1"]')!
  expect(document.activeElement).toBe(note)
  await fireEvent.input(note, { target: { value: 'bigger' } })
  // a click with Pin places the next one
  await fireEvent.pointerDown(layer, at(50, 60))
  flushSync()
  expect(annotate.set!.pins).toHaveLength(2)
  expect(layer.querySelectorAll('[data-pin]')).toHaveLength(2)
  // Remove pin takes that pin and its note out; a third placed and removed leaves two
  await fireEvent.pointerDown(layer, at(80, 90))
  flushSync()
  expect(annotate.set!.pins).toHaveLength(3)
  await fireEvent.click($('[aria-label="Remove pin 3"]')!)
  flushSync()
  expect(annotate.set!.pins).toHaveLength(2)
  expect(annotate.set!.pins[0]!.note).toBe('bigger')
  expect(layer.querySelectorAll('[data-pin]')).toHaveLength(2)
  await fireEvent.input($('[data-annotate-comment]')!, { target: { value: 'Tidy this up' } })
  // Send: the dock gets the launch with the text and both pictures
  const send = $<HTMLButtonElement>('[data-annotate-send]')!
  expect(send.textContent).toContain('Send to AI')
  await fireEvent.click(send)
  await vi.waitFor(() => expect(requestAgent).toHaveBeenCalledOnce())
  const request = requestAgent.mock.calls[0]![0]
  expect(request).toMatchObject({ sessionId: 's1', intent: 'send', instruction: 'Tidy this up' })
  expect(request.annotation!.images.map((image) => image.base64)).toEqual(['QUFB', 'QkJC'])
  expect(request.annotation!.text).toMatch(/^Tidy this up\n/)
  expect(request.annotation!.text).toContain('"note":"bigger"')
  expect(request.annotation!.display).toContain('Annotations on page 1: marks 1, pins 2')
  flushSync()
  // the marks stay, faded; nothing reached the document or its history
  expect($('[data-annotate-bar]')).toBeNull()
  expect($('[data-annotate-layer]')!.hasAttribute('data-faded')).toBe(true)
  expect(editor.past.length).toBe(history)
  // Esc leaves annotate mode, but not the one that cancels an input method's conversion
  handle.annotate!()
  flushSync()
  await fireEvent.keyDown($('[data-annotate-comment]')!, { key: 'Escape', isComposing: true })
  expect(annotate.active).toBe(true)
  await fireEvent.keyDown($('[data-annotate-comment]')!, { key: 'Escape' })
  flushSync()
  expect(annotate.active).toBe(false)
  expect($('[data-annotate-bar]')).toBeNull()
  handle.dispose()
  expect(annotate.set).toBeNull()
})

it('Done leaves annotate mode as Esc does, and nothing reaches the document', async () => {
  const handle = await open()
  handle.setAi(true)
  flushSync()
  const history = editor.past.length
  handle.annotate!()
  flushSync()
  expect(annotate.active).toBe(true)
  expect($('[data-annotate-layer]')!.hasAttribute('data-active')).toBe(true)
  // a pin with a note, so there is something Done must put away
  await fireEvent.click($('[data-annotate-tool="pin"]')!, { detail: 0 })
  flushSync()
  expect(annotate.set!.pins).toHaveLength(1)
  await fireEvent.click($('[data-annotate-done]')!)
  flushSync()
  expect(annotate.active).toBe(false)
  expect($('[data-annotate-bar]')).toBeNull()
  expect($('[data-annotate-layer]')?.hasAttribute('data-active') ?? false).toBe(false)
  // the canvas takes clicks again, the history untouched
  expect(editor.past.length).toBe(history)
  handle.dispose()
})

it('a keyboard pin lands at the centre of a page taller than the design', async () => {
  const handle = await open()
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.height = 2400
  editor.loadDoc(doc)
  handle.setAi(true)
  flushSync()
  handle.annotate!()
  flushSync()
  await fireEvent.click($('[data-annotate-tool="pin"]')!, { detail: 0 })
  flushSync()
  expect(annotate.set!.pins[0]).toMatchObject({ x: 500, y: 1200 })
  handle.dispose()
})

it('annotating is not offered in Slide Master view', async () => {
  const onAnnotate = vi.fn()
  const handle = await open({ blank: { width: 1920, height: 1080, kind: 'deck' }, onAnnotate })
  handle.setAi(true)
  flushSync()
  handle.annotate!()
  flushSync()
  expect(annotate.active).toBe(true)
  editor.enterMasterView()
  flushSync()
  expect(annotate.active).toBe(false)
  expect($('[data-annotate-bar]')).toBeNull()
  expect(onAnnotate).toHaveBeenLastCalledWith({ offered: false, active: false })
  // the dock's Annotate does nothing there
  handle.annotate!()
  flushSync()
  expect(annotate.active).toBe(false)
  editor.closeMasterView()
  flushSync()
  expect(onAnnotate).toHaveBeenLastCalledWith({ offered: true, active: false })
  handle.dispose()
})

it('the editor reports whether it offers annotate mode and whether it is on', async () => {
  const onAnnotate = vi.fn()
  annotate.setApp(false) // the earlier tests leave the shared state's AI on
  const handle = await open({ onAnnotate })
  expect(onAnnotate).toHaveBeenLastCalledWith({ offered: false, active: false })
  handle.setAi(true)
  flushSync()
  expect(onAnnotate).toHaveBeenLastCalledWith({ offered: true, active: false })
  handle.annotate!()
  flushSync()
  expect(onAnnotate).toHaveBeenLastCalledWith({ offered: true, active: true })
  // the dock's button again turns it off
  handle.annotate!()
  flushSync()
  expect(onAnnotate).toHaveBeenLastCalledWith({ offered: true, active: false })
  handle.setAi(false)
  flushSync()
  expect(onAnnotate).toHaveBeenLastCalledWith({ offered: false, active: false })
  const calls = onAnnotate.mock.calls.length
  handle.dispose()
  handle.setAi?.(true)
  flushSync()
  expect(onAnnotate).toHaveBeenCalledTimes(calls)
  annotate.setApp(false)
})

it('marks on a responsive preview are sent as the preview draws the page', async () => {
  const requestAgent = vi.fn<(request: AgentLaunchRequest) => void>()
  const handle = await open({
    agentSessionId: 's1',
    agentHost: { requestAgent },
    blank: { width: 1000, height: 800, kind: 'site' },
  })
  const doc = { ...createDocument({ width: 1000, height: 800 }), kind: 'site' as const }
  doc.pages[0]!.elements = [
    Object.assign(createShape({ x: 600, y: 100, width: 100, height: 100 }), {
      id: 'box',
      responsive: { phone: { x: 20 } },
    }),
  ]
  editor.loadDoc(doc)
  handle.setAi(true)
  flushSync()
  preview.show(390)
  flushSync()
  expect(preview.active).toBe(true)
  try {
    handle.annotate!()
    flushSync()
    await fireEvent.click($('[data-annotate-tool="pin"]')!, { detail: 1 })
    flushSync()
    const layer = $('[data-annotate-layer]')!
    await fireEvent.pointerDown(layer, {
      clientX: editor.pan.x + 50 * editor.zoom,
      clientY: editor.pan.y + 150 * editor.zoom,
      button: 0,
    })
    flushSync()
    expect(annotate.set).toMatchObject({ width: 390 })
    await fireEvent.click($('[data-annotate-send]')!)
    await vi.waitFor(() => expect(requestAgent).toHaveBeenCalledOnce())
    const text = requestAgent.mock.calls[0]![0].annotation!.text
    const json = JSON.parse(/```json\n(.*)\n```/s.exec(text)![1]!)
    expect(json.page.width).toBe(390)
    expect(json.preview).toEqual({ width: 390, breakpoint: 'phone' })
    expect(json.pins[0].elements.map((e: { id: string }) => e.id)).toEqual(['box'])
    // the pictures are drawn at the same width
    const call = vi.mocked(annotationImages).mock.calls.at(-1)!
    expect(call[3]).toMatchObject({ width: 390 })
  } finally {
    preview.reset()
    handle.dispose()
  }
})

it('the annotate bar sits beside the canvas, not over the page, and its pins scroll', async () => {
  const handle = await open()
  handle.setAi(true)
  flushSync()
  handle.annotate!()
  flushSync()
  const bar = $('[data-annotate-bar]')!
  // outside the canvas area: the page is fitted beside it, nothing covers its top
  expect(bar.closest('[data-canvas-area]')).toBeNull()
  expect($('[data-canvas-area]')).not.toBeNull()
  await fireEvent.click($('[data-annotate-tool="pin"]')!, { detail: 0 })
  flushSync()
  // the pin notes scroll inside the bar instead of growing it
  expect($('[data-annotate-pins]')!.classList.contains('annotate-pins')).toBe(true)
  const source = readFileSync(
    join(import.meta.dirname, '../../../annotate/src/AnnotateBar.svelte'),
    'utf8',
  )
  const rule = source.slice(source.indexOf('  .annotate-pins {'))
  expect(rule.slice(0, rule.indexOf('}'))).toContain('overflow-y: auto')
  handle.dispose()
})
