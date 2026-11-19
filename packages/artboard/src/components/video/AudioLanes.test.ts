// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The audio rows of the timeline (docs/spec/video.md, 3, Audio rows): a clip's drag and
// trim, its keys, and its settings popover (volume, fades, loop, Delete).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { AudioClip } from '../../types'
import { createDocument } from '../../utils/factory'
import { audioLanes } from '../../video/rows'
import AudioLanes from './AudioLanes.svelte'
import { timeline } from './state.svelte'

// the waveform is drawn from decoded samples, which a test does not need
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

const TUNE: AudioClip = {
  id: 'tune',
  track: 'music',
  name: 'Tune',
  src: 'data:audio/wav;base64,AA==',
  start: 1000,
  duration: 3000,
  offset: 500,
}

/** a 10 s video with the clip on the Music lane, drawn at 100 px a second */
function lanes(clip: AudioClip = TUNE) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  doc.audio = [structuredClone(clip)]
  editor.loadDoc(doc)
  timeline.snap = false
  timeline.setZoom(100)
  timeline.clip = null
  const props = () => ({
    lanes: audioLanes(editor.doc),
    px: (ms: number) => ms / 10,
    label: 168,
    ends: [10_000],
    onAddClip: vi.fn(),
  })
  const view = render(AudioLanes, props())
  flushSync()
  const refresh = () => view.rerender(props())
  const el = () => view.container.querySelector<HTMLElement>('[data-clip="tune"]')!
  return { view, refresh, el }
}

const clip = () => editor.doc.audio?.find((c) => c.id === 'tune')

it('dragging a clip moves it, and its edges trim its start (with the source) and its end', async () => {
  const { view, refresh, el } = lanes()
  await fireEvent.pointerDown(el(), { button: 0, pointerId: 1, clientX: 100 })
  await fireEvent.pointerMove(el(), { pointerId: 1, clientX: 150 })
  await fireEvent.pointerUp(el(), { pointerId: 1, clientX: 150 })
  expect([clip()!.start, clip()!.duration, clip()!.offset]).toEqual([1500, 3000, 500])
  // one drag is one undo step
  editor.undo()
  expect(clip()!.start).toBe(1000)
  await refresh()
  const start = el().querySelector<HTMLElement>('[data-clip-trim="start"]')!
  await fireEvent.pointerDown(start, { button: 0, pointerId: 2, clientX: 100 })
  await fireEvent.pointerMove(start, { pointerId: 2, clientX: 120 })
  await fireEvent.pointerUp(start, { pointerId: 2, clientX: 120 })
  expect([clip()!.start, clip()!.duration, clip()!.offset]).toEqual([1200, 2800, 700])
  await refresh()
  const end = el().querySelector<HTMLElement>('[data-clip-trim="end"]')!
  await fireEvent.pointerDown(end, { button: 0, pointerId: 3, clientX: 400 })
  await fireEvent.pointerMove(end, { pointerId: 3, clientX: 350 })
  await fireEvent.pointerUp(end, { pointerId: 3, clientX: 350 })
  expect([clip()!.start, clip()!.duration]).toEqual([1200, 2300])
  view.unmount()
})

it("a clip's keys: arrows move it, Alt+arrows change its length, Enter opens its settings, Delete removes it", async () => {
  const { view, refresh, el } = lanes()
  await fireEvent.keyDown(el(), { key: 'ArrowRight' })
  expect(clip()!.start).toBe(1100)
  await refresh()
  await fireEvent.keyDown(el(), { key: 'ArrowLeft', shiftKey: true })
  expect(clip()!.start).toBe(100)
  await refresh()
  await fireEvent.keyDown(el(), { key: 'ArrowRight', altKey: true })
  expect(clip()!.duration).toBe(3100)
  await fireEvent.keyDown(el(), { key: 'Enter' })
  expect(timeline.clip).toBe('tune')
  flushSync()
  expect(view.container.querySelector('[data-clip-popover]')).toBeTruthy()
  await fireEvent.keyDown(el(), { key: 'Delete' })
  expect(clip()).toBeUndefined()
  expect(timeline.clip).toBeNull()
  editor.undo()
  expect(clip()!.id).toBe('tune')
  view.unmount()
})

it("the settings popover sets the clip's volume, fades and loop, and Delete removes it", async () => {
  const { view } = lanes()
  timeline.clip = 'tune'
  flushSync()
  const pop = view.container.querySelector<HTMLElement>('[data-clip-popover]')!
  const volume = pop.querySelector<HTMLInputElement>('input[aria-label="Volume"]')!
  volume.value = '40'
  await fireEvent.change(volume)
  expect(clip()!.volume).toBeCloseTo(0.4)
  const [fadeIn, fadeOut] = pop.querySelectorAll<HTMLInputElement>('input.fade')
  fadeIn!.value = '0.8'
  await fireEvent.change(fadeIn!)
  fadeOut!.value = '1.2'
  await fireEvent.change(fadeOut!)
  expect([clip()!.fadeIn, clip()!.fadeOut]).toEqual([800, 1200])
  const loop = pop.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  loop.checked = true
  await fireEvent.change(loop)
  expect(clip()!.loop).toBe(true)
  loop.checked = false
  await fireEvent.change(loop)
  expect(clip()!.loop).toBeFalsy()
  await fireEvent.click(pop.querySelector<HTMLButtonElement>('[data-clip-delete]')!)
  expect(clip()).toBeUndefined()
  expect(timeline.clip).toBeNull()
  // the delete and the loop changes are one undo step each
  editor.undo()
  expect(clip()!.loop).toBeFalsy()
  editor.undo()
  expect(clip()!.loop).toBe(true)
  editor.undo()
  expect(clip()!.loop).toBeFalsy()
  view.unmount()
})

it("the popover's Speed sets the clip's rate and 1× removes it", async () => {
  const { view } = lanes()
  timeline.clip = 'tune'
  flushSync()
  const pop = () => view.container.querySelector<HTMLElement>('[data-clip-popover]')!
  const steps = editor.past.length
  const speed = pop().querySelector<HTMLSelectElement>('select[data-clip-speed]')!
  expect(speed.value).toBe('1')
  speed.value = '2'
  await fireEvent.change(speed)
  expect(clip()!.rate).toBe(2)
  const exact = pop().querySelector<HTMLInputElement>('input[data-clip-rate]')!
  exact.value = '0.8'
  await fireEvent.change(exact)
  expect(clip()!.rate).toBe(0.8)
  expect(editor.past.length - steps).toBe(2)
  const again = pop().querySelector<HTMLSelectElement>('select[data-clip-speed]')!
  again.value = '1'
  await fireEvent.change(again)
  expect(clip()!.rate).toBeUndefined()
  editor.undo()
  expect(clip()!.rate).toBe(0.8)
  view.unmount()
})

it('Duck under voice turns ducking on with the defaults, edits its numbers and turns it off', async () => {
  const { view, refresh } = lanes()
  timeline.clip = 'tune'
  flushSync()
  const pop = () => view.container.querySelector<HTMLElement>('[data-clip-popover]')!
  // off by default: no duck numbers shown, none in the document
  expect(pop().querySelector('[data-clip-duck-amount]')).toBeNull()
  const duck = pop().querySelector<HTMLInputElement>('input[data-clip-duck]')!
  expect(duck.checked).toBe(false)
  duck.checked = true
  await fireEvent.change(duck)
  await refresh()
  expect(clip()!.duck).toEqual({ amount: 12, attack: 150, release: 400 })
  const field = (name: string) =>
    pop().querySelector<HTMLInputElement>(`input[data-clip-duck-${name}]`)!
  expect(field('amount').value).toBe('12')
  field('amount').value = '18'
  await fireEvent.change(field('amount'))
  await refresh()
  field('attack').value = '80'
  await fireEvent.change(field('attack'))
  await refresh()
  field('release').value = '900'
  await fireEvent.change(field('release'))
  await refresh()
  expect(clip()!.duck).toEqual({ amount: 18, attack: 80, release: 900 })
  // out of range: fitted (fitDuck)
  field('amount').value = '99'
  await fireEvent.change(field('amount'))
  expect(clip()!.duck!.amount).toBe(40)
  const off = pop().querySelector<HTMLInputElement>('input[data-clip-duck]')!
  off.checked = false
  await fireEvent.change(off)
  expect(clip()!.duck).toBeUndefined()
  editor.undo()
  expect(clip()!.duck!.amount).toBe(40)
  view.unmount()
})

it('only a Music clip shows Duck under voice', async () => {
  const { view } = lanes({ ...TUNE, track: 'voice' })
  timeline.clip = 'tune'
  flushSync()
  const pop = view.container.querySelector<HTMLElement>('[data-clip-popover]')!
  expect(pop.querySelector('[data-clip-duck]')).toBeNull()
  expect(pop.querySelector('[data-clip-speed]')).toBeTruthy()
  view.unmount()
})
