// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The audio rows of the timeline (docs/spec/video.md, 3, Audio rows): a clip's drag and
// trim, its keys, and its settings popover (volume, fades, loop, Delete).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { AudioClip } from '../../types'
import { createDocument } from '../../utils/factory'
import { audioLanes } from '../../video/rows'
import AudioLanes from './AudioLanes.svelte'
import { timeline } from './state.svelte'
import { pick } from '../../../tests/select'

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

it('trimming the start of a clip at 2× moves its source offset twice as far, never before the source start', async () => {
  const { view, refresh, el } = lanes({ ...TUNE, rate: 2 })
  const trim = () => el().querySelector<HTMLElement>('[data-clip-trim="start"]')!
  let start = trim()
  await fireEvent.pointerDown(start, { button: 0, pointerId: 1, clientX: 100 })
  await fireEvent.pointerMove(start, { pointerId: 1, clientX: 120 })
  await fireEvent.pointerUp(start, { pointerId: 1, clientX: 120 })
  expect([clip()!.start, clip()!.duration, clip()!.offset]).toEqual([1200, 2800, 900])
  // back past the source's start: 900 ms of source is 450 ms of timeline at 2×
  await refresh()
  start = trim()
  await fireEvent.pointerDown(start, { button: 0, pointerId: 2, clientX: 120 })
  await fireEvent.pointerMove(start, { pointerId: 2, clientX: 0 })
  await fireEvent.pointerUp(start, { pointerId: 2, clientX: 0 })
  expect([clip()!.start, clip()!.duration, clip()!.offset ?? 0]).toEqual([750, 3250, 0])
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
  const speed = pop().querySelector<HTMLButtonElement>('[data-clip-speed]')!
  expect(speed.value).toBe('1')
  pick(speed, '2')
  expect(clip()!.rate).toBe(2)
  const exact = pop().querySelector<HTMLInputElement>('input[data-clip-rate]')!
  exact.value = '0.8'
  await fireEvent.change(exact)
  expect(clip()!.rate).toBe(0.8)
  expect(editor.past.length - steps).toBe(2)
  pick(pop().querySelector('[data-clip-speed]')!, '1')
  expect(clip()!.rate).toBeUndefined()
  editor.undo()
  expect(clip()!.rate).toBe(0.8)
  view.unmount()
})

it('Duck under voice is on by default, edits its numbers and turns off as duck false and on again', async () => {
  const { view, refresh } = lanes()
  timeline.clip = 'tune'
  flushSync()
  const pop = () => view.container.querySelector<HTMLElement>('[data-clip-popover]')!
  const toggle = () => pop().querySelector<HTMLInputElement>('input[data-clip-duck]')!
  expect(toggle().checked).toBe(true)
  expect(clip()).not.toHaveProperty('duck')
  const field = (name: string) =>
    pop().querySelector<HTMLInputElement>(`input[data-clip-duck-${name}]`)!
  expect(field('amount').value).toBe('12')
  expect(field('attack').value).toBe('150')
  expect(field('release').value).toBe('400')
  field('amount').value = '18'
  await fireEvent.change(field('amount'))
  await refresh()
  expect(clip()!.duck).toEqual({ amount: 18, attack: 150, release: 400 })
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
  expect(clip()!.duck).toMatchObject({ amount: 40 })
  toggle().checked = false
  await fireEvent.change(toggle())
  await refresh()
  expect(clip()!.duck).toBe(false)
  expect(toggle().checked).toBe(false)
  expect(field('amount')).toBeNull()
  toggle().checked = true
  await fireEvent.change(toggle())
  await refresh()
  expect(clip()).not.toHaveProperty('duck')
  expect(toggle().checked).toBe(true)
  expect(field('amount').value).toBe('12')
  expect(field('attack').value).toBe('150')
  expect(field('release').value).toBe('400')
  editor.undo()
  expect(clip()!.duck).toBe(false)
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

// ── many clips (video.md, 3, Audio rows, Many clips)

const sfx = (id: string, start: number, duration = 200): AudioClip => ({
  id,
  track: 'sfx',
  name: id,
  src: '',
  start,
  duration,
})

/** the clips on their lanes at 100 px a second, each lane's track 40 px high from y 0 */
function several(clips: AudioClip[]) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 10_000
  doc.audio = structuredClone(clips)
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
  // no layout in jsdom: Music, Sound effects and Voice tracks are rows 40 px high at x 0
  const order = ['music', 'sfx', 'voice']
  for (const lane of view.container.querySelectorAll<HTMLElement>('[data-audio-lane]')) {
    const top = order.indexOf(lane.dataset.audioLane!) * 40
    const track = lane.querySelector<HTMLElement>('.lane-track')!
    track.getBoundingClientRect = () => new DOMRect(0, top, 1000, 40)
  }
  const refresh = () => view.rerender(props())
  const el = (id: string) => view.container.querySelector<HTMLElement>(`[data-clip="${id}"]`)!
  const track = (lane: string) =>
    view.container.querySelector<HTMLElement>(`[data-audio-lane="${lane}"] .lane-track`)!
  return { view, refresh, el, track }
}

const byId = (id: string) => editor.doc.audio?.find((c) => c.id === id)
const picked = () => [...timeline.picked].sort()

async function click(el: HTMLElement, mods: Partial<PointerEventInit> = {}, x = 0) {
  await fireEvent.pointerDown(el, { button: 0, pointerId: 9, clientX: x, ...mods })
  await fireEvent.pointerUp(el, { pointerId: 9, clientX: x, ...mods })
  flushSync()
}

it('a 20 ms clip is at least 12 px wide and keeps its own click beside a neighbour', async () => {
  const { view, el } = several([sfx('a', 1000, 20), sfx('b', 1030, 20), sfx('long', 0, 3000)])
  expect(el('a').style.width).toBe('12px')
  expect(el('b').style.width).toBe('12px')
  // too narrow for its edges: a press anywhere on it moves it
  expect(el('a').querySelector('[data-clip-trim]')).toBeNull()
  expect(el('long').querySelector('[data-clip-trim]')).toBeTruthy()
  // a shorter clip lies over a longer one, a later one over an earlier one of its length
  const order = [...view.container.querySelectorAll<HTMLElement>('[data-clip]')].map(
    (n) => n.dataset.clip,
  )
  expect(order).toEqual(['long', 'a', 'b'])
  await click(el('b'))
  expect(timeline.clip).toBe('b')
  await click(el('a'))
  expect(timeline.clip).toBe('a')
  view.unmount()
})

it('Shift or Ctrl-click adds a clip to the selection and takes it out', async () => {
  const { view, el } = several([sfx('a', 1000), sfx('b', 2000), sfx('c', 3000)])
  await click(el('a'))
  expect(picked()).toEqual(['a'])
  await click(el('b'), { shiftKey: true })
  expect(picked()).toEqual(['a', 'b'])
  expect(timeline.clip).toBe('b')
  expect(el('a').getAttribute('aria-pressed')).toBe('true')
  await click(el('a'), { ctrlKey: true })
  expect(picked()).toEqual(['b'])
  await click(el('c'), { metaKey: true })
  expect(picked()).toEqual(['b', 'c'])
  // a plain click picks that clip alone
  await click(el('b'))
  expect(picked()).toEqual(['b'])
  view.unmount()
})

it('a box drag over empty lane space selects the clips it touches', async () => {
  const music = { ...sfx('m', 1500, 1000), track: 'music' as const }
  const { view, track } = several([sfx('s1', 1000), sfx('s2', 2000), sfx('s3', 5000), music])
  const box = async (x0: number, x1: number, mods: Partial<PointerEventInit> = {}) => {
    const t = track('sfx')
    await fireEvent.pointerDown(t, { button: 0, pointerId: 4, clientX: x0, clientY: 50, ...mods })
    await fireEvent.pointerMove(t, { pointerId: 4, clientX: x1, clientY: 70, ...mods })
    flushSync()
    await fireEvent.pointerUp(t, { pointerId: 4, clientX: x1, clientY: 70, ...mods })
    flushSync()
  }
  // 90 to 250 px on the Sound effects lane: 0.9 s to 2.5 s, not the Music clip above
  await box(90, 250)
  expect(picked()).toEqual(['s1', 's2'])
  expect(view.container.querySelector('[data-lane-box]')).toBeNull()
  // with Shift, added to the selection
  await box(480, 520, { shiftKey: true })
  expect(picked()).toEqual(['s1', 's2', 's3'])
  // the earliest takes the popover and the keys: Delete removes them all
  await tick()
  expect(timeline.clip).toBe('s1')
  expect(document.activeElement?.getAttribute('data-clip')).toBe('s1')
  // a click on empty lane space clears it
  await click(track('sfx'), {}, 700)
  expect(picked()).toEqual([])
  expect(editor.past.length).toBe(0)
  view.unmount()
})

it('the selected clips move together in one undo step', async () => {
  const { view, el } = several([sfx('a', 1000), sfx('b', 2000), sfx('c', 300)])
  await click(el('a'))
  await click(el('b'), { shiftKey: true })
  await fireEvent.pointerDown(el('a'), { button: 0, pointerId: 1, clientX: 100 })
  await fireEvent.pointerMove(el('a'), { pointerId: 1, clientX: 150 })
  await fireEvent.pointerUp(el('a'), { pointerId: 1, clientX: 150 })
  expect([byId('a')!.start, byId('b')!.start, byId('c')!.start]).toEqual([1500, 2500, 300])
  expect(picked()).toEqual(['a', 'b'])
  editor.undo()
  expect([byId('a')!.start, byId('b')!.start]).toEqual([1000, 2000])
  // none goes before 0: the group stops when its first clip reaches it
  await fireEvent.pointerDown(el('b'), { button: 0, pointerId: 2, clientX: 300 })
  await fireEvent.pointerMove(el('b'), { pointerId: 2, clientX: 0 })
  await fireEvent.pointerUp(el('b'), { pointerId: 2, clientX: 0 })
  expect([byId('a')!.start, byId('b')!.start]).toEqual([0, 1000])
  view.unmount()
})

it('Delete removes every selected clip in one undo step', async () => {
  const { view, refresh, el } = several([sfx('a', 1000), sfx('b', 2000), sfx('c', 3000)])
  await click(el('a'))
  await click(el('c'), { shiftKey: true })
  await fireEvent.keyDown(el('c'), { key: 'Delete' })
  expect(editor.doc.audio!.map((c) => c.id)).toEqual(['b'])
  expect(picked()).toEqual([])
  editor.undo()
  expect(editor.doc.audio!.map((c) => c.id).sort()).toEqual(['a', 'b', 'c'])
  // the popover's Delete too
  await refresh()
  await click(el('a'))
  await click(el('b'), { shiftKey: true })
  const pop = view.container.querySelector<HTMLElement>('[data-clip-popover]')!
  await fireEvent.click(pop.querySelector<HTMLButtonElement>('[data-clip-delete]')!)
  expect(editor.doc.audio!.map((c) => c.id)).toEqual(['c'])
  editor.undo()
  expect(editor.doc.audio!.length).toBe(3)
  view.unmount()
})

it("the popover's volume sets every selected clip in one undo step", async () => {
  const { view, el } = several([sfx('a', 1000), sfx('b', 2000), sfx('c', 3000)])
  await click(el('a'))
  await click(el('b'), { shiftKey: true })
  const pop = view.container.querySelector<HTMLElement>('[data-clip-popover]')!
  expect(pop.querySelector('[data-clip-count]')!.textContent).toContain('2')
  const steps = editor.past.length
  const volume = pop.querySelector<HTMLInputElement>('input[aria-label="Volume"]')!
  volume.value = '40'
  await fireEvent.change(volume)
  expect([byId('a')!.volume, byId('b')!.volume, byId('c')!.volume]).toEqual([0.4, 0.4, undefined])
  expect(editor.past.length - steps).toBe(1)
  editor.undo()
  expect([byId('a')!.volume, byId('b')!.volume]).toEqual([undefined, undefined])
  view.unmount()
})
