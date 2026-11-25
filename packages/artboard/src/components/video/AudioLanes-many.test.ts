// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A template's Sound effects lane with hundreds of clips (docs/spec/video.md, 3, Audio rows,
// Many clips): only the clips near the visible range are drawn. The timings it logs are
// jsdom's, a relative measure (before/after), not a browser's frame cost.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { AudioClip } from '../../types'
import { createDocument } from '../../utils/factory'
import { audioLanes } from '../../video/rows'
import AudioLanes from './AudioLanes.svelte'
import { timeline } from './state.svelte'

vi.mock('../../video/preview-audio', async (load) => ({
  ...(await load<typeof import('../../video/preview-audio')>()),
  clipSamples: vi.fn(async () => null),
}))

const raf = globalThis.requestAnimationFrame
beforeEach(() => {
  globalThis.requestAnimationFrame = ((f: FrameRequestCallback) => (f(0), 1)) as never
})
afterEach(() => {
  globalThis.requestAnimationFrame = raf
  timeline.clip = null
  document.body.replaceChildren()
})

/** 411 short synthesized clips over a 45 s video (the most a template carries) */
function many(count = 411, length = 45_000): AudioClip[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `s${i}`,
    track: 'sfx' as const,
    name: `Tick ${i}`,
    src: '',
    start: Math.round((i * length) / count),
    duration: 20 + ((i * 37) % 580),
  }))
}

/** the lanes in a scroller 1,200 px wide (the timeline's tracks), at `zoom` px a second */
function mount(zoom = 160) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 45_000
  doc.audio = many()
  editor.loadDoc(doc)
  timeline.snap = false
  timeline.setZoom(zoom)
  const scroller = document.createElement('div')
  scroller.className = 'artboard-scroll'
  Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 1200 })
  document.body.append(scroller)
  const props = () => ({
    lanes: audioLanes(editor.doc),
    px: (ms: number) => (ms * timeline.zoom) / 1000,
    label: 168,
    ends: [45_000],
    onAddClip: vi.fn(),
  })
  const t0 = performance.now()
  const view = render(AudioLanes, { target: scroller, props: props() })
  flushSync()
  const mounted = performance.now() - t0
  const drawn = () => scroller.querySelectorAll('[data-clip]').length
  return { view, scroller, props, mounted, drawn }
}

/** ms one call of `step(i)` takes, the mean of ten */
async function mean(step: (i: number) => unknown): Promise<number> {
  const t = performance.now()
  for (let i = 0; i < 10; i++) {
    await step(i)
    flushSync()
  }
  return (performance.now() - t) / 10
}

it('only the clips near the visible range are drawn', async () => {
  // a first mount warms the module up, so the timings below compare like with like
  mount().view.unmount()
  document.body.replaceChildren()
  const { view, scroller, props, mounted, drawn } = mount()
  // a 1,200 px view and half a view on each side: about 11 s of the 45 s at 160 px/s
  const first = drawn()
  expect(first).toBeLessThan(150)
  expect(first).toBeGreaterThan(0)
  // scrolling to the end, 660 px a step, draws the clips there and drops the first ones
  const scrolled = await mean((i) => {
    scroller.scrollLeft = 660 * (i + 1)
    scroller.dispatchEvent(new Event('scroll'))
  })
  expect(scroller.querySelector('[data-clip="s0"]')).toBeNull()
  expect(scroller.querySelector('[data-clip="s410"]')).toBeTruthy()
  // zooming in and out about the view's start (as Ctrl+wheel keeps the time under the
  // pointer) redraws only what is near the view
  scroller.scrollLeft = 0
  scroller.dispatchEvent(new Event('scroll'))
  flushSync()
  const zoomed = await mean((i) => {
    timeline.setZoom(i % 2 ? 160 : 200)
    return view.rerender(props())
  })
  // a drag's frames: the document changes, the lanes redraw
  const block = scroller.querySelector<HTMLElement>('[data-clip]')!
  await fireEvent.pointerDown(block, { button: 0, pointerId: 1, clientX: 100 })
  const frame = await mean(async (i) => {
    await fireEvent.pointerMove(block, { pointerId: 1, clientX: 110 + i * 10 })
    return view.rerender(props())
  })
  await fireEvent.pointerUp(block, { pointerId: 1, clientX: 200 })
  // zooming out to the whole video draws them all (there is no room left to save)
  scroller.scrollLeft = 0
  scroller.dispatchEvent(new Event('scroll'))
  timeline.setZoom(10)
  await view.rerender(props())
  flushSync()
  expect(drawn()).toBe(411)
  process.stderr.write(
    `411 clips: mount ${mounted.toFixed(1)} ms (${first} drawn), scroll step ${scrolled.toFixed(1)} ms, zoom step ${zoomed.toFixed(1)} ms, drag frame ${frame.toFixed(1)} ms\n`,
  )
  view.unmount()
})
