// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A template's music that arrives while its video plays (docs/spec/video.md, 1 and 3).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createShape } from '../../utils/factory'
import { templateApplied } from '../../utils/template-sound'
import Timeline from './Timeline.svelte'
import { timeline } from './state.svelte'
import { addTemplateMusic } from './template-music'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
class NoObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= NoObserver as unknown as typeof ResizeObserver
globalThis.IntersectionObserver ??= NoObserver as unknown as typeof IntersectionObserver

afterEach(() => timeline.stopPreview())

it('music that joins the document while the video plays leaves it playing', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  const shape = createShape()
  doc.pages[0]!.elements.push(shape)
  editor.loadDoc(doc)
  const view = render(Timeline)
  flushSync()
  timeline.play()
  flushSync()
  expect(timeline.playing).toBe(true)
  await addTemplateMusic(
    [{ id: 'm', track: 'music', src: '', piece: 'tune', name: 'tune', start: 0, duration: 4000 }],
    { token: templateApplied(), base: editor.doc },
    async () => ({ src: 'data:audio/mpeg;base64,AA==', name: 'tune', duration: 4000 }),
  )
  expect(editor.doc.audio?.map((c) => c.piece)).toEqual(['tune'])
  flushSync()
  expect(timeline.playing).toBe(true)
  expect(timeline.previewing).toBe(true)
  // the canvas measures a text afterwards: the document is another object, the stamp stays
  editor.updateElements([shape.id], (el) => void (el.height += 1), { noHistory: true })
  flushSync()
  expect(timeline.playing).toBe(true)
  // the user's own edit does return to the canvas
  editor.updateElements([shape.id], (el) => void (el.x += 10))
  flushSync()
  expect(timeline.playing).toBe(false)
  expect(timeline.previewing).toBe(false)
  view.unmount()
})
